import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MessagesSquare } from "lucide-react";
import { getEmpenhoDaRecepcao, type EmpenhoDoDia } from "@/lib/atendimentos/empenho.functions";

/** A meta diária de pessoas chamadas pela recepção. */
const META_DE_CHAMADAS = 30;

const diaCurto = (dia: string) =>
  new Date(`${dia}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");

/**
 * O empenho da recepção no WhatsApp: quantas pessoas ela chamou hoje, quantas
 * responderam, quantas eram novas ou da base e quantos agendamentos saíram.
 * Fica acima dos cards da agenda. Sem dados (ou sem acesso), não aparece.
 */
export function EmpenhoDaRecepcao() {
  const buscar = useServerFn(getEmpenhoDaRecepcao);
  const q = useQuery({
    queryKey: ["empenho-da-recepcao"],
    queryFn: () => buscar(),
    refetchInterval: 5 * 60_000,
    staleTime: 60_000,
    retry: false,
  });
  const dias: EmpenhoDoDia[] = q.data ?? [];
  const hoje = dias[dias.length - 1];
  if (!hoje) return null;

  const pct = Math.min(100, (hoje.chamadas / META_DE_CHAMADAS) * 100);
  const bateu = hoje.chamadas >= META_DE_CHAMADAS;
  const cor = bateu ? "var(--success)" : "var(--coral)";
  const semResposta = hoje.chamadas - hoje.atendidas;
  const teto = Math.max(META_DE_CHAMADAS, ...dias.map((d) => d.chamadas));
  const partes = (n: number) => (hoje.chamadas > 0 ? (n / hoje.chamadas) * 100 : 0);

  return (
    <section
      aria-label="Atendimentos da recepção hoje"
      className="surface-card grid gap-5 p-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1fr)] md:items-center"
    >
      {/* Quanto da meta de hoje */}
      <div className="flex items-start gap-3">
        <div
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
          style={{ background: `color-mix(in oklab, ${cor} 10%, transparent)` }}
        >
          <MessagesSquare className="h-5 w-5" style={{ color: cor }} strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-muted-foreground">Pessoas chamadas · hoje</p>
          <p className="mt-0.5 text-2xl font-semibold tabular-nums text-foreground">
            {hoje.chamadas}{" "}
            <span className="text-base text-muted-foreground">de {META_DE_CHAMADAS}</span>
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted/70">
            <div
              className="h-full rounded-full transition-[width]"
              style={{ width: `${pct}%`, background: cor }}
            />
          </div>
        </div>
      </div>

      {/* O que aconteceu com essas conversas */}
      <div className="min-w-0">
        <div className="flex h-2.5 overflow-hidden rounded-full bg-muted/70">
          <div style={{ width: `${partes(hoje.novos)}%`, background: "var(--violet)" }} />
          <div style={{ width: `${partes(hoje.daBase)}%`, background: "var(--coral)" }} />
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
          <Numero cor="var(--violet)" valor={hoje.novos} rotulo="novos" />
          <Numero cor="var(--coral)" valor={hoje.daBase} rotulo="da base" />
          <Numero valor={hoje.atendidas} rotulo="responderam" />
          <Numero valor={hoje.agendamentos} rotulo="agendamentos" />
        </dl>
        <p className="mt-2 text-xs text-muted-foreground">
          Conta quando a recepção escreve para a pessoa no WhatsApp; a IA e os lembretes automáticos
          ficam de fora.{semResposta > 0 ? ` ${semResposta} ainda sem resposta.` : ""}
        </p>
      </div>

      {/* Os últimos dias, para ver o ritmo */}
      <div className="flex h-20 items-end gap-1.5" aria-hidden="true">
        {dias.map((d) => (
          <div key={d.dia} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span className="text-2xs tabular-nums text-muted-foreground">{d.chamadas}</span>
            <div
              className="w-full rounded-md"
              style={{
                height: `${Math.max(3, (d.chamadas / teto) * 44)}px`,
                background:
                  d.chamadas >= META_DE_CHAMADAS
                    ? "var(--success)"
                    : d.dia === hoje.dia
                      ? "var(--coral)"
                      : "color-mix(in oklab, var(--foreground) 18%, transparent)",
              }}
            />
            <span className="text-2xs text-muted-foreground">{diaCurto(d.dia)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Numero({ valor, rotulo, cor }: { valor: number; rotulo: string; cor?: string }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {cor && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: cor }} />}
        {rotulo}
      </dt>
      <dd className="text-lg font-semibold tabular-nums text-foreground">{valor}</dd>
    </div>
  );
}
