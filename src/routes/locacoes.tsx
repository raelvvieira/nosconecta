import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Sidebar } from "@/components/finance/Sidebar";
import { Segmentado } from "@/components/locacao/Segmentado";
import { PageHeading } from "@/components/layout/PageHeading";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  cancelarLocacaoDaEquipe,
  concluirLocacao,
  decidirLocacao,
  listarLocacoes,
  listarPacientesDosLocatarios,
  listarProntuarioParaEquipe,
  type LocacaoDaEquipe,
} from "@/lib/locacao/locacao.functions";
import { horasEntre, totalDaLocacao } from "@/lib/locacao/regras";
import { formatBRL } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/locacoes")({
  ssr: false,
  head: () => ({ meta: [{ title: "Locações · NÓS Conecta" }] }),
  errorComponent: ({ error }) => (
    <ResponsiveRouteState error={error} title="Não foi possível carregar as locações" />
  ),
  notFoundComponent: () => <ResponsiveRouteState title="Página não encontrada" notFound />,
  component: Locacoes,
});

const STATUS: Record<string, { rotulo: string; classe: string }> = {
  pending: { rotulo: "Aguardando confirmação", classe: "bg-warning-soft text-warning" },
  approved: { rotulo: "Confirmada", classe: "bg-success-soft text-success" },
  rejected: { rotulo: "Recusada", classe: "bg-muted text-muted-foreground" },
  cancelled: { rotulo: "Cancelada", classe: "bg-muted text-muted-foreground" },
  completed: { rotulo: "Concluída", classe: "bg-violet-soft text-violet" },
};
const dataBr = (s: string) => s.slice(0, 10).split("-").reverse().join("/");
const num = (t: string) => Number(String(t).replace(",", "."));

function Locacoes() {
  const qc = useQueryClient();
  const listar = useServerFn(listarLocacoes);
  const decidir = useServerFn(decidirLocacao);
  const concluir = useServerFn(concluirLocacao);
  const cancelar = useServerFn(cancelarLocacaoDaEquipe);
  const listarPac = useServerFn(listarPacientesDosLocatarios);
  const q = useQuery({ queryKey: ["locacoes-equipe"], queryFn: () => listar(), retry: false });
  const pacQ = useQuery({
    queryKey: ["pacientes-locatarios"],
    queryFn: () => listarPac(),
    retry: false,
  });
  const [prontAberto, setProntAberto] = useState<string | null>(null);
  const [fechando, setFechando] = useState<LocacaoDaEquipe | null>(null);
  const [cobranca, setCobranca] = useState<"hora" | "turno">("hora");
  const [horas, setHoras] = useState("");
  const [valorHora, setValorHora] = useState("");
  const [valorTurno, setValorTurno] = useState("");

  const recarregar = () => {
    qc.invalidateQueries({ queryKey: ["locacoes-equipe"] });
    // A grade da agenda mostra a reserva (pendente ou confirmada).
    qc.invalidateQueries({ queryKey: ["agenda-overview"] });
  };
  const aoErro = (e: Error) => toast.error(e.message);

  const decide = useMutation({
    mutationFn: (v: { id: string; aprovar: boolean }) => decidir({ data: v }),
    onSuccess: recarregar,
    onError: aoErro,
  });
  const cancela = useMutation({
    mutationFn: (id: string) => cancelar({ data: { id } }),
    onSuccess: recarregar,
    onError: aoErro,
  });
  const fecha = useMutation({
    mutationFn: () =>
      concluir({
        data:
          cobranca === "turno"
            ? { id: fechando!.id, cobranca, valorTurno: num(valorTurno) }
            : { id: fechando!.id, cobranca, horasReais: num(horas), valorHora: num(valorHora) },
      }),
    onSuccess: (r) => {
      toast.success(`Locação confirmada: ${formatBRL(r.total)} lançados no financeiro.`);
      setFechando(null);
      recarregar();
    },
    onError: aoErro,
  });

  function abrirConfirmacao(l: LocacaoDaEquipe) {
    const reservadas = horasEntre(l.inicio, l.fim);
    setFechando(l);
    setCobranca(l.cobranca ?? l.modo);
    setHoras(String(reservadas).replace(".", ","));
    setValorHora(String(l.valorHoraPadrao).replace(".", ","));
    setValorTurno(String(totalDaLocacao(reservadas, l.valorHoraPadrao)).replace(".", ","));
  }
  const total =
    cobranca === "turno"
      ? Math.max(0, num(valorTurno) || 0)
      : totalDaLocacao(num(horas), num(valorHora));

  const grupos = useMemo(() => {
    const lista = q.data ?? [];
    const asc = (a: LocacaoDaEquipe, b: LocacaoDaEquipe) => a.inicio.localeCompare(b.inicio);
    return [
      {
        titulo: "Aguardando confirmação",
        itens: lista.filter((l) => l.status === "pending").sort(asc),
      },
      { titulo: "Confirmadas", itens: lista.filter((l) => l.status === "approved").sort(asc) },
      {
        titulo: "Histórico",
        itens: lista
          .filter((l) => !["pending", "approved"].includes(l.status))
          .sort((a, b) => b.inicio.localeCompare(a.inicio)),
      },
    ];
  }, [q.data]);

  return (
    <div className="app-bg flex h-dvh overflow-hidden">
      <Sidebar />
      <main className="custom-scroll min-w-0 flex-1 overflow-y-auto px-4 py-6 pb-nav md:px-6 md:py-8 lg:px-10 lg:pb-8">
        <PageHeading
          title="Locações"
          subtitle="Pedidos de sala dos locatários. Confirme o horário e, depois, o valor — por hora ou por turno."
        />

        <div className="mt-6 space-y-8">
          {q.isPending && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {q.isError && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
          {q.data?.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nenhuma locação ainda. Convide um locatário em Configurações › Pessoal.
            </p>
          )}
          {grupos
            .filter((g) => g.itens.length > 0)
            .map((g) => (
              <section key={g.titulo}>
                <h2 className="text-2xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  {g.titulo} · {g.itens.length}
                </h2>
                <div className="mt-2 space-y-2">
                  {g.itens.map((l) => (
                    <div
                      key={l.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3.5 shadow-1"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold tracking-[-0.01em]">
                          {l.locatario || "Locatário"}
                          {l.perfil ? (
                            <span className="font-normal text-muted-foreground"> · {l.perfil}</span>
                          ) : null}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
                          {l.sala} · {dataBr(l.inicio)} · {l.inicio.slice(11)}–{l.fim.slice(11)} ·{" "}
                          {l.tipo}
                          {l.paciente ? ` · paciente ${l.paciente}` : ""}
                        </p>
                        <span
                          className={cn(
                            "mt-1.5 inline-block rounded-full px-2.5 py-0.5 text-2xs font-medium",
                            STATUS[l.status]?.classe,
                          )}
                        >
                          {STATUS[l.status]?.rotulo}
                          {l.status === "completed" && l.total != null
                            ? ` · ${formatBRL(l.total)}`
                            : ""}
                        </span>
                        {l.observacao && (
                          <p className="mt-1 text-xs text-muted-foreground">“{l.observacao}”</p>
                        )}
                      </div>
                      <div className="flex gap-2">
                        {l.status === "pending" && (
                          <>
                            <Button
                              size="sm"
                              variant="premium"
                              className="press rounded-full"
                              disabled={decide.isPending}
                              onClick={() => decide.mutate({ id: l.id, aprovar: true })}
                            >
                              Confirmar horário
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="press rounded-full"
                              disabled={decide.isPending}
                              onClick={() => decide.mutate({ id: l.id, aprovar: false })}
                            >
                              Recusar
                            </Button>
                          </>
                        )}
                        {l.status === "approved" && (
                          <>
                            <Button
                              size="sm"
                              variant="premium"
                              className="press rounded-full"
                              onClick={() => abrirConfirmacao(l)}
                            >
                              Lançar valor
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="press rounded-full"
                              disabled={cancela.isPending}
                              onClick={() => cancela.mutate(l.id)}
                            >
                              Cancelar
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}

          <section>
            <h2 className="text-2xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Pacientes dos locatários
            </h2>
            <div className="mt-2 space-y-2">
              {(pacQ.data ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">Nenhum ainda.</p>
              )}
              {(pacQ.data ?? []).map((p) => (
                <div key={p.id} className="rounded-2xl bg-card px-4 py-3.5 shadow-1">
                  <button
                    type="button"
                    className="press flex w-full items-center gap-2 text-left"
                    onClick={() => setProntAberto(prontAberto === p.id ? null : p.id)}
                    aria-expanded={prontAberto === p.id}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{p.nome}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        Origem: Locatário {p.locatario}
                        {p.telefone ? ` · ${p.telefone}` : ""}
                        {p.tambemDaClinica ? " · provavelmente também é paciente da clínica" : ""}
                      </span>
                    </span>
                    <ChevronRight
                      className={cn(
                        "ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
                        prontAberto === p.id && "rotate-90",
                      )}
                    />
                  </button>
                  {prontAberto === p.id && <ProntuarioParaEquipe pacienteId={p.id} />}
                </div>
              ))}
            </div>
          </section>
        </div>

        <Dialog open={!!fechando} onOpenChange={(o) => !o && setFechando(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Lançar valor da locação</DialogTitle>
              <DialogDescription>
                {fechando?.locatario} · {fechando?.sala} · {fechando?.tipo}. O valor entra no
                financeiro como receita de Locação.
              </DialogDescription>
            </DialogHeader>
            <Segmentado
              rotulo="Cobrança"
              valor={cobranca}
              aoMudar={setCobranca}
              opcoes={[
                { id: "hora", rotulo: "Por hora" },
                { id: "turno", rotulo: "Por turno" },
              ]}
            />
            {cobranca === "hora" ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="loc-horas">Horas usadas</Label>
                  <Input
                    id="loc-horas"
                    inputMode="decimal"
                    value={horas}
                    onChange={(e) => setHoras(e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="loc-valor">Valor da hora (R$)</Label>
                  <Input
                    id="loc-valor"
                    inputMode="decimal"
                    value={valorHora}
                    onChange={(e) => setValorHora(e.target.value)}
                    className="mt-1"
                  />
                </div>
              </div>
            ) : (
              <div>
                <Label htmlFor="loc-turno">Valor do turno (R$)</Label>
                <Input
                  id="loc-turno"
                  inputMode="decimal"
                  value={valorTurno}
                  onChange={(e) => setValorTurno(e.target.value)}
                  className="mt-1"
                />
              </div>
            )}
            <p className="text-sm">
              Total: <strong className="tabular-nums">{formatBRL(total)}</strong>
            </p>
            <Button
              variant="premium"
              className="press rounded-full"
              disabled={fecha.isPending || !(total >= 0)}
              onClick={() => fecha.mutate()}
            >
              {fecha.isPending ? "Lançando…" : "Confirmar e lançar"}
            </Button>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}

function ProntuarioParaEquipe({ pacienteId }: { pacienteId: string }) {
  const listar = useServerFn(listarProntuarioParaEquipe);
  const q = useQuery({
    queryKey: ["loc-prontuario-equipe", pacienteId],
    queryFn: () => listar({ data: { pacienteId } }),
    retry: false,
  });
  return (
    <div className="mt-3 space-y-2 rounded-xl bg-muted/50 p-2.5">
      {q.isPending && <p className="text-xs text-muted-foreground">Carregando…</p>}
      {q.data?.length === 0 && <p className="text-xs text-muted-foreground">Sem registros.</p>}
      {q.data?.map((r) => (
        <div key={r.id} className="rounded-lg bg-card p-2.5 text-sm shadow-1">
          <p className="text-2xs text-muted-foreground">{r.data.split("-").reverse().join("/")}</p>
          <p className="whitespace-pre-wrap">{r.texto}</p>
        </div>
      ))}
    </div>
  );
}
