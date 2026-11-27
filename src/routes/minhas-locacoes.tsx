import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, LogOut, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import {
  adicionarAoMeuProntuario,
  arquivarMeuPaciente,
  cancelarMinhaLocacao,
  listarMeuProntuario,
  listarMeusPacientes,
  minhasLocacoes,
  ocupacaoDasSalas,
  pedirLocacao,
  salasDoLocatario,
  salvarMeuPaciente,
  type PacienteDoLocatario,
} from "@/lib/locacao/locacao.functions";
import {
  OPCOES_DE_HORAS,
  TURNOS,
  janelaDoTurno,
  sobrepoe,
  type CategoriaDaSala,
  type TurnoId,
} from "@/lib/locacao/regras";
import { clinicNowStamp, clinicTodayStr } from "@/lib/date";
import { Segmentado } from "@/components/locacao/Segmentado";
import { cn } from "@/lib/utils";

// A única página do locatário. Ele escolhe o dia, se quer locar por hora ou por
// turno, e a sala. Vê só "livre", "ocupado" ou "meu" — nunca quem ocupa, nem
// preço: o valor é combinado e controlado pela clínica.

export const Route = createFileRoute("/minhas-locacoes")({
  ssr: false,
  head: () => ({ meta: [{ title: "Locação de salas · NÓS Conecta" }] }),
  errorComponent: ({ error }) => (
    <ResponsiveRouteState error={error} title="Não foi possível carregar as salas" />
  ),
  notFoundComponent: () => <ResponsiveRouteState title="Página não encontrada" notFound />,
  component: MinhasLocacoes,
});

const PASSO = 30;
const ABRE = 7 * 60;
const FECHA = 21 * 60;
const SLOTS = Array.from({ length: (FECHA - ABRE) / PASSO }, (_, i) => ABRE + i * PASSO);
const hhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const horasTexto = (h: number) => `${String(h).replace(".", ",")} h`;
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

const STATUS: Record<string, { rotulo: string; classe: string }> = {
  pending: { rotulo: "Aguardando confirmação", classe: "bg-warning-soft text-warning" },
  approved: { rotulo: "Confirmada", classe: "bg-success-soft text-success" },
  rejected: { rotulo: "Recusada", classe: "bg-muted text-muted-foreground" },
  cancelled: { rotulo: "Cancelada", classe: "bg-muted text-muted-foreground" },
  completed: { rotulo: "Concluída", classe: "bg-muted text-muted-foreground" },
};

const FILTROS: { id: "todas" | CategoriaDaSala; rotulo: string }[] = [
  { id: "todas", rotulo: "Todas" },
  { id: "estetica", rotulo: "Estética" },
  { id: "odontologia", rotulo: "Odontologia" },
];

/** Os próximos 14 dias, para escolher com um toque. */
function proximosDias(): { iso: string; semana: string; dia: string; mes: string }[] {
  const base = clinicTodayStr();
  const [a, m, d] = base.split("-").map(Number);
  const nomes = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const meses = [
    "jan",
    "fev",
    "mar",
    "abr",
    "mai",
    "jun",
    "jul",
    "ago",
    "set",
    "out",
    "nov",
    "dez",
  ];
  return Array.from({ length: 14 }, (_, i) => {
    const dt = new Date(Date.UTC(a, m - 1, d + i));
    return {
      iso: dt.toISOString().slice(0, 10),
      semana: nomes[dt.getUTCDay()],
      dia: String(dt.getUTCDate()),
      mes: meses[dt.getUTCMonth()],
    };
  });
}

type Selecao =
  | { tipo: "hora"; roomId: string; a: number; horas: number }
  | { tipo: "turno"; roomId: string; turno: TurnoId };

function MinhasLocacoes() {
  const qc = useQueryClient();
  const getSalas = useServerFn(salasDoLocatario);
  const getOcupacao = useServerFn(ocupacaoDasSalas);
  const getMinhas = useServerFn(minhasLocacoes);
  const doPedir = useServerFn(pedirLocacao);
  const doCancelar = useServerFn(cancelarMinhaLocacao);
  const getPacientes = useServerFn(listarMeusPacientes);
  const doSalvarPaciente = useServerFn(salvarMeuPaciente);
  const doArquivar = useServerFn(arquivarMeuPaciente);

  const dias = useMemo(proximosDias, []);
  const [dia, setDia] = useState(clinicTodayStr());
  const [modo, setModo] = useState<"hora" | "turno">("hora");
  const [filtro, setFiltro] = useState<"todas" | CategoriaDaSala>("todas");
  const [sel, setSel] = useState<Selecao | null>(null);
  const [obs, setObs] = useState("");
  const [pacienteId, setPacienteId] = useState("");
  const [edit, setEdit] = useState<Partial<PacienteDoLocatario> | null>(null);
  const [abertoPront, setAbertoPront] = useState<string | null>(null);

  const salasQ = useQuery({ queryKey: ["loc-salas"], queryFn: () => getSalas(), retry: false });
  const ocupQ = useQuery({
    queryKey: ["loc-ocupacao", dia],
    queryFn: () => getOcupacao({ data: { de: dia, ate: dia } }),
    retry: false,
  });
  const pacientesQ = useQuery({
    queryKey: ["loc-pacientes"],
    queryFn: () => getPacientes(),
    retry: false,
  });
  const minhasQ = useQuery({ queryKey: ["loc-minhas"], queryFn: () => getMinhas(), retry: false });

  // Próximas primeiro (da mais perto para a mais longe), depois as anteriores.
  const minhasOrdenadas = useMemo(() => {
    const agora = clinicNowStamp();
    const lista = minhasQ.data ?? [];
    const prox = lista
      .filter((l) => l.fim >= agora && (l.status === "pending" || l.status === "approved"))
      .sort((a, b) => a.inicio.localeCompare(b.inicio));
    const resto = lista
      .filter((l) => !prox.includes(l))
      .sort((a, b) => b.inicio.localeCompare(a.inicio));
    return [...prox, ...resto];
  }, [minhasQ.data]);

  const salas = (salasQ.data?.salas ?? []).filter(
    (s) => filtro === "todas" || s.categoria === filtro,
  );

  const ocupadoNaFaixa = (roomId: string, inicio: string, fim: string) =>
    (ocupQ.data ?? []).find(
      (b) => b.roomId === roomId && sobrepoe({ inicio, fim }, { inicio: b.inicio, fim: b.fim }),
    );
  const ocupadoNoSlot = (roomId: string, min: number) =>
    ocupadoNaFaixa(roomId, `${dia}T${hhmm(min)}`, `${dia}T${hhmm(min + PASSO)}`);

  // O intervalo que a seleção representa.
  const faixa = useMemo(() => {
    if (!sel) return null;
    if (sel.tipo === "turno") return janelaDoTurno(sel.turno, dia);
    return { inicio: `${dia}T${hhmm(sel.a)}`, fim: `${dia}T${hhmm(sel.a + sel.horas * 60)}` };
  }, [sel, dia]);
  const livre = !!sel && !!faixa && !ocupadoNaFaixa(sel.roomId, faixa.inicio, faixa.fim);
  const passou = !!faixa && faixa.inicio < clinicNowStamp();

  function trocarDia(iso: string) {
    setDia(iso);
    setSel(null);
  }
  function trocarModo(m: "hora" | "turno") {
    setModo(m);
    setSel(null);
  }

  const invalidar = () => {
    qc.invalidateQueries({ queryKey: ["loc-ocupacao"] });
    qc.invalidateQueries({ queryKey: ["loc-minhas"] });
  };

  const pedir = useMutation({
    mutationFn: () =>
      doPedir({
        data: {
          roomId: sel!.roomId,
          inicio: faixa!.inicio,
          fim: faixa!.fim,
          turno: sel!.tipo === "turno" ? sel!.turno : null,
          observacao: obs,
          pacienteId: pacienteId || null,
        },
      }),
    onSuccess: () => {
      toast.success("Pedido enviado. A clínica vai confirmar o horário.");
      setSel(null);
      setObs("");
      setPacienteId("");
      invalidar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const salvarPaciente = useMutation({
    mutationFn: () =>
      doSalvarPaciente({
        data: {
          id: edit?.id,
          nome: edit?.nome ?? "",
          telefone: edit?.telefone ?? null,
          email: edit?.email ?? null,
          nascimento: edit?.nascimento ?? null,
          observacao: edit?.observacao ?? null,
        },
      }),
    onSuccess: () => {
      toast.success("Paciente salvo.");
      setEdit(null);
      qc.invalidateQueries({ queryKey: ["loc-pacientes"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const arquivar = useMutation({
    mutationFn: (id: string) => doArquivar({ data: { id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["loc-pacientes"] }),
    onError: (e: Error) => toast.error(e.message),
  });
  const cancelar = useMutation({
    mutationFn: (id: string) => doCancelar({ data: { id } }),
    onSuccess: () => {
      toast.success("Reserva cancelada.");
      invalidar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function tocarSlot(roomId: string, min: number) {
    if (ocupadoNoSlot(roomId, min)) return;
    setSel({ tipo: "hora", roomId, a: min, horas: 1 });
  }
  function mudarHoras(delta: 1 | -1) {
    if (!sel || sel.tipo !== "hora") return;
    const i = OPCOES_DE_HORAS.indexOf(sel.horas as (typeof OPCOES_DE_HORAS)[number]);
    const prox = OPCOES_DE_HORAS[Math.min(OPCOES_DE_HORAS.length - 1, Math.max(0, i + delta))];
    setSel({ ...sel, horas: prox });
  }

  const nomeDaSala = (id: string) => salasQ.data?.salas.find((x) => x.id === id)?.nome ?? "";

  return (
    <div className="app-bg min-h-dvh px-4 pb-40 pt-8 md:px-8">
      <div className="mx-auto max-w-3xl">
        <header className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
              {salasQ.data?.unidade || "Locação de salas"}
            </p>
            <h1 className="mt-1 text-[2rem] font-semibold leading-[1.05] tracking-[-0.025em]">
              Reserve sua sala
            </h1>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="press shrink-0 rounded-full"
            onClick={async () => {
              await supabase.auth.signOut();
              window.location.href = "/auth";
            }}
          >
            <LogOut className="h-4 w-4" /> Sair
          </Button>
        </header>

        {/* 1 · Dia */}
        <section className="mt-7" aria-label="Escolha o dia">
          <div className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:px-0">
            {dias.map((d) => {
              const ativo = d.iso === dia;
              return (
                <button
                  key={d.iso}
                  type="button"
                  onClick={() => trocarDia(d.iso)}
                  aria-pressed={ativo}
                  className={cn(
                    "press flex w-[3.6rem] shrink-0 snap-start flex-col items-center rounded-2xl px-2 py-2.5 transition-colors duration-200",
                    ativo
                      ? "bg-foreground text-background shadow-2"
                      : "bg-card text-foreground shadow-1",
                  )}
                >
                  <span className="text-2xs font-medium uppercase opacity-70">{d.semana}</span>
                  <span className="text-xl font-semibold leading-tight tabular-nums">{d.dia}</span>
                  <span className="text-2xs opacity-70">{d.mes}</span>
                </button>
              );
            })}
            <label className="press relative flex w-[3.6rem] shrink-0 cursor-pointer flex-col items-center justify-center rounded-2xl bg-card px-2 py-2.5 text-xs text-muted-foreground shadow-1">
              Outra
              <input
                type="date"
                min={clinicTodayStr()}
                value={dia}
                onChange={(e) => e.target.value && trocarDia(e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
                aria-label="Outra data"
              />
            </label>
          </div>
        </section>

        {/* 2 · Por hora ou por turno */}
        <section className="mt-5 flex flex-wrap items-center gap-3">
          <div className="w-full sm:w-72">
            <Segmentado
              rotulo="Tipo de locação"
              valor={modo}
              aoMudar={trocarModo}
              opcoes={[
                { id: "hora", rotulo: "Por hora" },
                { id: "turno", rotulo: "Por turno" },
              ]}
            />
          </div>
          <div className="flex gap-1.5" role="group" aria-label="Tipo de sala">
            {FILTROS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFiltro(f.id)}
                aria-pressed={filtro === f.id}
                className={cn(
                  "press rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-200",
                  filtro === f.id
                    ? "bg-foreground text-background"
                    : "bg-card text-muted-foreground shadow-1",
                )}
              >
                {f.rotulo}
              </button>
            ))}
          </div>
        </section>

        {/* 3 · Salas */}
        {salasQ.isError ? (
          <p className="mt-8 text-sm text-destructive">{(salasQ.error as Error).message}</p>
        ) : salasQ.isPending ? (
          <p className="mt-8 text-sm text-muted-foreground">Carregando salas…</p>
        ) : salas.length === 0 ? (
          <p className="mt-8 text-sm text-muted-foreground">Nenhuma sala neste filtro.</p>
        ) : (
          <div className="mt-6 space-y-3">
            {salas.map((s) => (
              <section key={s.id} className="rounded-3xl bg-card p-5 shadow-2">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-base font-semibold tracking-[-0.01em]">{s.nome}</h2>
                  <span className="text-2xs font-medium uppercase tracking-[0.1em] text-muted-foreground">
                    {s.categoria === "estetica"
                      ? "Estética"
                      : s.categoria === "odontologia"
                        ? "Odontologia"
                        : "Sala"}
                  </span>
                </div>

                {modo === "turno" ? (
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    {TURNOS.map((t) => {
                      const j = janelaDoTurno(t.id, dia)!;
                      const b = ocupadoNaFaixa(s.id, j.inicio, j.fim);
                      const mine = b?.de === "mine";
                      const ativo =
                        sel?.tipo === "turno" && sel.roomId === s.id && sel.turno === t.id;
                      const passado = j.inicio < clinicNowStamp();
                      return (
                        <button
                          key={t.id}
                          type="button"
                          disabled={!!b || passado}
                          onClick={() => setSel({ tipo: "turno", roomId: s.id, turno: t.id })}
                          aria-pressed={ativo}
                          className={cn(
                            "press flex flex-col items-center rounded-2xl px-2 py-3.5 text-center transition-[background-color,color,transform] duration-200",
                            ativo
                              ? "bg-gradient-primary text-white shadow-2"
                              : mine
                                ? "bg-violet-soft text-violet"
                                : b || passado
                                  ? "cursor-not-allowed bg-muted/60 text-muted-foreground/60"
                                  : "bg-success-soft text-success hover:brightness-[0.98]",
                          )}
                        >
                          <span className="text-sm font-semibold">{t.rotulo}</span>
                          <span className="mt-0.5 text-2xs tabular-nums opacity-80">
                            {t.inicio} – {t.fim}
                          </span>
                          <span className="mt-1 text-2xs opacity-70">
                            {mine ? "Sua reserva" : b ? "Ocupado" : passado ? "Passou" : "Livre"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                    {SLOTS.map((m) => {
                      const b = ocupadoNoSlot(s.id, m);
                      const passado = `${dia}T${hhmm(m)}` < clinicNowStamp();
                      const dentro =
                        sel?.tipo === "hora" &&
                        sel.roomId === s.id &&
                        m >= sel.a &&
                        m < sel.a + sel.horas * 60;
                      return (
                        <button
                          key={m}
                          type="button"
                          disabled={!!b || passado}
                          onClick={() => tocarSlot(s.id, m)}
                          aria-label={`${hhmm(m)} ${b ? (b.de === "mine" ? "sua reserva" : "ocupado") : "livre"}`}
                          className={cn(
                            "press rounded-xl py-2 text-xs font-medium tabular-nums transition-colors duration-150",
                            dentro
                              ? "bg-gradient-primary text-white shadow-1"
                              : b?.de === "mine"
                                ? "bg-violet-soft text-violet"
                                : b || passado
                                  ? "cursor-not-allowed bg-muted/60 text-muted-foreground/50"
                                  : "bg-success-soft text-success hover:brightness-[0.98]",
                          )}
                        >
                          {hhmm(m)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
            <p className="px-1 text-xs text-muted-foreground">
              {modo === "hora"
                ? "Toque no horário de início e escolha quantas horas quer."
                : "Escolha o turno em que quer usar a sala."}{" "}
              Verde: livre · Cinza: ocupado · Roxo: sua reserva.
            </p>
          </div>
        )}

        {/* Minha agenda */}
        <section className="mt-10">
          <h2 className="text-xl font-semibold tracking-[-0.02em]">Minha agenda</h2>
          <div className="mt-3 space-y-2">
            {minhasOrdenadas.length === 0 && (
              <p className="text-sm text-muted-foreground">Você ainda não tem reservas.</p>
            )}
            {minhasOrdenadas.map((l) => (
              <div
                key={l.id}
                className="flex items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3.5 shadow-1"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{l.sala}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
                    {dataBr(l.inicio)} · {l.inicio.slice(11)}–{l.fim.slice(11)} · {l.tipo}
                    {l.paciente ? ` · ${l.paciente}` : ""}
                  </p>
                  <span
                    className={cn(
                      "mt-1.5 inline-block rounded-full px-2.5 py-0.5 text-2xs font-medium",
                      STATUS[l.status]?.classe,
                    )}
                  >
                    {STATUS[l.status]?.rotulo}
                  </span>
                </div>
                {l.podeCancelar && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="press shrink-0 rounded-full"
                    disabled={cancelar.isPending}
                    onClick={() => cancelar.mutate(l.id)}
                  >
                    Cancelar
                  </Button>
                )}
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            O cancelamento é possível até 24 horas antes do horário.
          </p>
        </section>

        {/* Meus pacientes */}
        <section className="mt-10">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold tracking-[-0.02em]">Meus pacientes</h2>
            <Button
              size="sm"
              variant="outline"
              className="press rounded-full"
              onClick={() => setEdit({})}
            >
              <Plus className="h-4 w-4" /> Adicionar
            </Button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Estes pacientes são seus. A clínica também os vê, com a origem “Locatário”.
          </p>
          {edit && (
            <form
              className="mt-3 space-y-2 rounded-3xl bg-card p-4 shadow-2"
              onSubmit={(e) => {
                e.preventDefault();
                salvarPaciente.mutate();
              }}
            >
              <Input
                value={edit.nome ?? ""}
                onChange={(e) => setEdit({ ...edit, nome: e.target.value })}
                placeholder="Nome do paciente"
                maxLength={120}
                required
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Input
                  value={edit.telefone ?? ""}
                  onChange={(e) => setEdit({ ...edit, telefone: e.target.value })}
                  placeholder="WhatsApp (com DDD)"
                  inputMode="tel"
                />
                <Input
                  value={edit.email ?? ""}
                  onChange={(e) => setEdit({ ...edit, email: e.target.value })}
                  placeholder="E-mail"
                  type="email"
                />
              </div>
              <Input
                type="date"
                value={edit.nascimento ?? ""}
                onChange={(e) => setEdit({ ...edit, nascimento: e.target.value || null })}
                aria-label="Nascimento"
                className="sm:w-56"
              />
              <Input
                value={edit.observacao ?? ""}
                onChange={(e) => setEdit({ ...edit, observacao: e.target.value })}
                placeholder="Observação (opcional)"
                maxLength={500}
              />
              <div className="flex gap-2">
                <Button
                  type="submit"
                  variant="premium"
                  className="press rounded-full"
                  disabled={salvarPaciente.isPending}
                >
                  {salvarPaciente.isPending ? "Salvando…" : "Salvar"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="press rounded-full"
                  onClick={() => setEdit(null)}
                >
                  Cancelar
                </Button>
              </div>
            </form>
          )}
          <div className="mt-3 space-y-2">
            {(pacientesQ.data ?? []).length === 0 && !edit && (
              <p className="text-sm text-muted-foreground">Nenhum paciente cadastrado ainda.</p>
            )}
            {(pacientesQ.data ?? []).map((p) => (
              <div key={p.id}>
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3.5 shadow-1">
                  <button
                    type="button"
                    className="press flex min-w-0 flex-1 items-center gap-2 text-left"
                    onClick={() => setAbertoPront(abertoPront === p.id ? null : p.id)}
                    aria-expanded={abertoPront === p.id}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{p.nome}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[p.telefone, p.email].filter(Boolean).join(" · ") || "Sem contato"}
                      </span>
                    </span>
                    <ChevronRight
                      className={cn(
                        "ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
                        abertoPront === p.id && "rotate-90",
                      )}
                    />
                  </button>
                  <div className="flex shrink-0 gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="press rounded-full"
                      onClick={() => setEdit(p)}
                    >
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="press rounded-full"
                      disabled={arquivar.isPending}
                      onClick={() => arquivar.mutate(p.id)}
                    >
                      Remover
                    </Button>
                  </div>
                </div>
                {abertoPront === p.id && <ProntuarioDoPaciente pacienteId={p.id} />}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Painel de reserva: material translúcido que sobe de baixo. */}
      <div
        className={cn(
          "fixed inset-x-0 bottom-0 z-30 px-3 pb-3 transition-[transform,opacity] duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:translate-y-0 motion-reduce:transition-opacity",
          sel ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-8 opacity-0",
        )}
        aria-hidden={!sel}
      >
        {sel && faixa && (
          <div className="mx-auto max-w-3xl rounded-[1.75rem] border border-white/60 bg-card/80 p-4 shadow-[0_18px_50px_rgba(24,24,30,0.16)] backdrop-blur-2xl backdrop-saturate-150">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-[-0.01em]">
                  {nomeDaSala(sel.roomId)}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {dataBr(dia)} · {faixa.inicio.slice(11)} às {faixa.fim.slice(11)}
                  {sel.tipo === "turno"
                    ? ` · ${TURNOS.find((t) => t.id === sel.turno)?.rotulo}`
                    : ""}
                </p>
              </div>
              {sel.tipo === "hora" && (
                <div
                  className="flex shrink-0 items-center gap-1 rounded-full bg-muted/80 p-1"
                  role="group"
                  aria-label="Quantas horas"
                >
                  <button
                    type="button"
                    onClick={() => mudarHoras(-1)}
                    disabled={sel.horas <= OPCOES_DE_HORAS[0]}
                    aria-label="Menos tempo"
                    className="press grid h-8 w-8 place-items-center rounded-full bg-card shadow-1 disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="min-w-[3.2rem] text-center text-sm font-semibold tabular-nums">
                    {horasTexto(sel.horas)}
                  </span>
                  <button
                    type="button"
                    onClick={() => mudarHoras(1)}
                    disabled={sel.horas >= OPCOES_DE_HORAS[OPCOES_DE_HORAS.length - 1]}
                    aria-label="Mais tempo"
                    className="press grid h-8 w-8 place-items-center rounded-full bg-card shadow-1 disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            {!livre && (
              <p className="mt-2 text-xs text-destructive">Há horário ocupado nessa faixa.</p>
            )}
            {passou && <p className="mt-2 text-xs text-destructive">Esse horário já passou.</p>}

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <select
                value={pacienteId}
                onChange={(e) => setPacienteId(e.target.value)}
                className="h-10 rounded-xl border border-border bg-background/70 px-3 text-sm"
                aria-label="Paciente"
              >
                <option value="">Paciente (opcional)</option>
                {(pacientesQ.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
              <Input
                value={obs}
                onChange={(e) => setObs(e.target.value)}
                placeholder="Observação (opcional)"
                maxLength={300}
                className="bg-background/70"
              />
            </div>

            <div className="mt-3 flex gap-2">
              <Button
                variant="premium"
                className="press h-11 flex-1 rounded-full text-sm"
                disabled={!livre || passou || pedir.isPending}
                onClick={() => pedir.mutate()}
              >
                {pedir.isPending ? (
                  "Enviando…"
                ) : (
                  <>
                    <Check className="h-4 w-4" /> Pedir este horário
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                className="press h-11 rounded-full"
                onClick={() => setSel(null)}
              >
                Limpar
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ProntuarioDoPaciente({ pacienteId }: { pacienteId: string }) {
  const qc = useQueryClient();
  const listar = useServerFn(listarMeuProntuario);
  const adicionar = useServerFn(adicionarAoMeuProntuario);
  const [texto, setTexto] = useState("");
  const q = useQuery({
    queryKey: ["loc-prontuario", pacienteId],
    queryFn: () => listar({ data: { pacienteId } }),
    retry: false,
  });
  const salvar = useMutation({
    mutationFn: () => adicionar({ data: { pacienteId, texto } }),
    onSuccess: () => {
      setTexto("");
      qc.invalidateQueries({ queryKey: ["loc-prontuario", pacienteId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="mt-1 space-y-2 rounded-xl border border-border/70 bg-muted/40 p-3">
      <textarea
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder="Novo registro do atendimento (queixa, conduta, observações…)"
        rows={3}
        maxLength={5000}
        className="w-full rounded-lg border border-border bg-background p-2 text-sm"
      />
      <Button
        size="sm"
        variant="premium"
        disabled={!texto.trim() || salvar.isPending}
        onClick={() => salvar.mutate()}
      >
        {salvar.isPending ? "Salvando…" : "Adicionar ao prontuário"}
      </Button>
      <div className="space-y-2">
        {(q.data ?? []).length === 0 && (
          <p className="text-xs text-muted-foreground">Nenhum registro ainda.</p>
        )}
        {(q.data ?? []).map((r) => (
          <div key={r.id} className="rounded-lg bg-card p-2 text-sm">
            <p className="text-2xs text-muted-foreground">
              {r.data.split("-").reverse().join("/")}
            </p>
            <p className="whitespace-pre-wrap">{r.texto}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
