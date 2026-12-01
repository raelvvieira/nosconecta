import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  FORMAS,
  MAX_PARCELAS,
  MIN_PARCELAS,
  pedeParcelas,
  type FormaDePagamento,
} from "@/lib/agenda/forma-de-pagamento";
import { clinicTodayStr } from "@/lib/date";
import { formatBRL, parseBRLInput } from "@/lib/finance/format";
import {
  buscarPacientesParaReceber,
  cobrancasEmAbertoDoPaciente,
  receberDoPaciente,
} from "@/lib/finance/recebimento-rapido.functions";
import { cn } from "@/lib/utils";

const dataCurta = (iso: string) => iso.split("-").reverse().join("/");

const chip = (ativo: boolean) =>
  ativo
    ? "h-9 rounded-lg border border-foreground bg-foreground px-3 text-xs font-medium text-background"
    : "h-9 rounded-lg border border-border bg-white px-3 text-xs text-foreground-secondary";

/**
 * Receber de um paciente, numa janela, sem abrir o Financeiro.
 *
 * Serve a quem atende no balcão e não tem a área financeira: mostra só as
 * cobranças em aberto daquele paciente e deixa dar baixa ou lançar um valor
 * novo. Sem `paciente`, começa pela busca (botão do Início).
 */
export function ReceberDoPaciente({
  aberto,
  onFechar,
  paciente,
  verFinanceiro = false,
}: {
  aberto: boolean;
  onFechar: () => void;
  paciente?: { id: string; nome: string } | null;
  /** Mostra o atalho para a tela completa de Recebimentos. */
  verFinanceiro?: boolean;
}) {
  const qc = useQueryClient();
  const buscarFn = useServerFn(buscarPacientesParaReceber);
  const cobrancasFn = useServerFn(cobrancasEmAbertoDoPaciente);
  const receberFn = useServerFn(receberDoPaciente);

  const [escolhido, setEscolhido] = useState<{ id: string; nome: string } | null>(null);
  const [termo, setTermo] = useState("");
  const [termoPronto, setTermoPronto] = useState("");
  // null = recebimento novo; id = baixa naquela cobrança.
  const [cobrancaId, setCobrancaId] = useState<string | null>(null);
  const [valor, setValor] = useState("");
  const [descricao, setDescricao] = useState("");
  const [pagoEm, setPagoEm] = useState(clinicTodayStr());
  const [forma, setForma] = useState<FormaDePagamento | null>(null);
  const [parcelas, setParcelas] = useState<number | null>(null);

  const alvo = paciente ?? escolhido;

  // Cada abertura começa limpa: um valor esquecido da vez anterior viraria
  // um recebimento errado em outro paciente.
  useEffect(() => {
    if (!aberto) return;
    setEscolhido(null);
    setTermo("");
    setTermoPronto("");
    setCobrancaId(null);
    setValor("");
    setDescricao("");
    setPagoEm(clinicTodayStr());
    setForma(null);
    setParcelas(null);
  }, [aberto]);

  useEffect(() => {
    const t = setTimeout(() => setTermoPronto(termo.trim()), 250);
    return () => clearTimeout(t);
  }, [termo]);

  const busca = useQuery({
    queryKey: ["receber-busca", termoPronto],
    queryFn: () => buscarFn({ data: { termo: termoPronto } }),
    enabled: aberto && !alvo && termoPronto.length >= 2,
    staleTime: 20_000,
  });

  const cobrancas = useQuery({
    queryKey: ["receber-cobrancas", alvo?.id],
    queryFn: () => cobrancasFn({ data: { patientId: alvo!.id } }),
    enabled: aberto && !!alvo,
  });

  // Havendo cobrança em aberto, a primeira já vem marcada: é o caso comum
  // ("dar baixa"), e evita lançar em dobro o que já estava previsto.
  const primeira = cobrancas.data?.[0]?.id ?? null;
  useEffect(() => {
    setCobrancaId(primeira);
  }, [primeira, alvo?.id]);

  const receber = useMutation({
    mutationFn: () =>
      receberFn({
        data: {
          patientId: alvo!.id,
          cobrancaId,
          valor: cobrancaId ? null : parseBRLInput(valor),
          descricao: cobrancaId ? null : descricao,
          pagoEm,
          forma,
          parcelas,
        },
      }),
    onSuccess: (r) => {
      toast.success(`Recebimento de ${formatBRL(r.valor)} registrado`);
      qc.invalidateQueries({ queryKey: ["receber-cobrancas"] });
      qc.invalidateQueries({ queryKey: ["home-today"] });
      qc.invalidateQueries({ queryKey: ["receivables"] });
      qc.invalidateQueries({ queryKey: ["patient"] });
      onFechar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const n = parseBRLInput(valor);
  const valorOk = cobrancaId ? true : Number.isFinite(n) && n > 0;
  const parcelasOk = !pedeParcelas(forma) || !!parcelas;
  const pode = !!alvo && valorOk && parcelasOk && !!pagoEm && !receber.isPending;
  const selecionada = cobrancas.data?.find((c) => c.id === cobrancaId) ?? null;

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Registrar recebimento</DialogTitle>
        </DialogHeader>

        {!alvo ? (
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                placeholder="Nome do paciente"
                value={termo}
                onChange={(e) => setTermo(e.target.value)}
                className="pl-9"
              />
            </div>
            {busca.isFetching && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Procurando…
              </p>
            )}
            {busca.data && busca.data.length === 0 && !busca.isFetching && (
              <p className="text-sm text-muted-foreground">Nenhum paciente com esse nome.</p>
            )}
            <ul className="space-y-1">
              {(busca.data ?? []).map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setEscolhido({ id: p.id, nome: p.nome })}
                    className="press flex w-full items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5 text-left text-sm hover:bg-surface"
                  >
                    <span className="min-w-0 truncate font-medium">{p.nome}</span>
                    {p.telefone && (
                      <span className="shrink-0 text-xs text-muted-foreground">{p.telefone}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            {termoPronto.length < 2 && (
              <p className="text-sm text-muted-foreground">
                Digite o nome de quem pagou para começar.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              {!paciente && (
                <button
                  type="button"
                  aria-label="Trocar paciente"
                  onClick={() => setEscolhido(null)}
                  className="press grid h-8 w-8 shrink-0 place-items-center rounded-full border border-border text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <p className="min-w-0 truncate text-sm">
                De <span className="font-semibold">{alvo.nome}</span>
              </p>
            </div>

            <div className="space-y-1.5">
              <p className="text-3xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                O que está sendo pago
              </p>
              {cobrancas.isPending && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Vendo o que está em aberto…
                </p>
              )}
              {cobrancas.isError && (
                <p className="text-sm text-danger">
                  Não deu para ver as cobranças em aberto. Você ainda pode lançar um valor novo.
                </p>
              )}
              {(cobrancas.data ?? []).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={cobrancaId === c.id}
                  onClick={() => setCobrancaId(c.id)}
                  className={cn(
                    "press flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left",
                    cobrancaId === c.id
                      ? "border-foreground bg-surface"
                      : "border-border hover:bg-surface",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{c.descricao}</span>
                    <span
                      className={cn(
                        "block text-2xs",
                        c.atrasada ? "text-danger" : "text-muted-foreground",
                      )}
                    >
                      {c.atrasada ? "Venceu em" : "Vence em"} {dataCurta(c.vencimento)}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-sm font-semibold">
                    {formatBRL(c.valor)}
                    {cobrancaId === c.id && <Check className="h-4 w-4" />}
                  </span>
                </button>
              ))}
              <button
                type="button"
                aria-pressed={cobrancaId === null}
                onClick={() => setCobrancaId(null)}
                className={cn(
                  "press flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left text-sm",
                  cobrancaId === null
                    ? "border-foreground bg-surface font-medium"
                    : "border-border text-foreground-secondary hover:bg-surface",
                )}
              >
                Outro valor (recebimento novo)
                {cobrancaId === null && <Check className="h-4 w-4" />}
              </button>
            </div>

            {cobrancaId === null && (
              <div className="grid gap-2 sm:grid-cols-[1fr_1.6fr]">
                <label className="space-y-1">
                  <span className="text-2xs text-muted-foreground">Valor recebido</span>
                  <Input
                    inputMode="decimal"
                    placeholder="R$ 0,00"
                    value={valor}
                    onChange={(e) => setValor(e.target.value)}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-2xs text-muted-foreground">Referente a (opcional)</span>
                  <Input
                    placeholder="Ex.: clareamento"
                    value={descricao}
                    maxLength={160}
                    onChange={(e) => setDescricao(e.target.value)}
                  />
                </label>
              </div>
            )}

            <label className="block space-y-1">
              <span className="text-2xs text-muted-foreground">Pago em</span>
              <Input
                type="date"
                max={clinicTodayStr()}
                value={pagoEm}
                onChange={(e) => setPagoEm(e.target.value)}
              />
            </label>

            <div className="space-y-1.5">
              <p className="text-2xs text-muted-foreground">Como pagou</p>
              <div className="flex flex-wrap gap-1.5">
                {FORMAS.map((f) => (
                  <button
                    key={f.valor}
                    type="button"
                    aria-pressed={forma === f.valor}
                    onClick={() => {
                      setForma(forma === f.valor ? null : f.valor);
                      setParcelas(null);
                    }}
                    className={chip(forma === f.valor)}
                  >
                    {f.rotulo}
                  </button>
                ))}
              </div>
              {pedeParcelas(forma) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">Em quantas vezes?</span>
                  {Array.from(
                    { length: MAX_PARCELAS - MIN_PARCELAS + 1 },
                    (_, i) => i + MIN_PARCELAS,
                  ).map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={parcelas === p}
                      onClick={() => setParcelas(p)}
                      className={cn(chip(parcelas === p), "h-8 w-10 px-0")}
                    >
                      {p}x
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-1">
              <Button type="button" variant="outline" className="flex-1" onClick={onFechar}>
                Cancelar
              </Button>
              <Button
                type="button"
                variant="premium"
                className="flex-1"
                disabled={!pode}
                onClick={() => receber.mutate()}
              >
                {receber.isPending
                  ? "Salvando…"
                  : selecionada
                    ? `Dar baixa em ${formatBRL(selecionada.valor)}`
                    : "Registrar recebimento"}
              </Button>
            </div>
          </div>
        )}

        {verFinanceiro && (
          <Link
            to="/recebimentos"
            search={{ status: "all" }}
            className="block text-center text-xs text-muted-foreground underline-offset-2 hover:underline"
          >
            Abrir a tela completa de Recebimentos
          </Link>
        )}
      </DialogContent>
    </Dialog>
  );
}
