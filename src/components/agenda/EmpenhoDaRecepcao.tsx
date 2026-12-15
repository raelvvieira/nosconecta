import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getEmpenhoDaRecepcao } from "@/lib/atendimentos/empenho.functions";
import { resumoDaAgenda } from "@/lib/agenda/resumo-da-agenda";
import type { Appointment } from "./types";

/** A meta diária de pessoas chamadas pela recepção. */
const META_DE_CHAMADAS = 30;

/**
 * O dia da recepção em três números, para ela mesma se acompanhar: pessoas
 * chamadas, agendamentos fechados e o dia seguinte confirmado. Um anel por
 * meta, quase sem texto; o que cada número conta fica na dica.
 */
export function EmpenhoDaRecepcao({
  appointments,
  date,
}: {
  appointments: Appointment[];
  date: string;
}) {
  const buscar = useServerFn(getEmpenhoDaRecepcao);
  const q = useQuery({
    queryKey: ["empenho-da-recepcao"],
    queryFn: () => buscar(),
    refetchInterval: 15 * 60_000,
    staleTime: 60_000,
    retry: false,
  });
  const dias = q.data ?? [];
  const hoje = dias[dias.length - 1];
  const { novos } = resumoDaAgenda(appointments);

  // "Amanhã": o próximo dia com paciente marcado (pula domingo vazio).
  const ativos = appointments.filter(
    (a) => a.date > date && a.status !== "cancelled" && a.status !== "missed",
  );
  const proximoDia = ativos.reduce<string | null>(
    (m, a) => (m === null || a.date < m ? a.date : m),
    null,
  );
  const doProximo = ativos.filter((a) => a.date === proximoDia);
  const confirmados = doProximo.filter(
    (a) => a.status === "confirmed" || a.status === "completed",
  ).length;

  return (
    <section
      aria-label="O dia da recepção"
      className="surface-card grid grid-cols-3 divide-x divide-border/60 py-4"
    >
      <Anel
        valor={hoje?.chamadas ?? 0}
        meta={META_DE_CHAMADAS}
        rotulo="Chamadas"
        detalhe={hoje ? `${hoje.novos} novos · ${hoje.daBase} da base` : "—"}
        dica="Pessoas para quem a recepção escreveu hoje no WhatsApp. A IA e os lembretes automáticos não contam."
      />
      <Anel
        valor={novos.hoje}
        meta={novos.metaDiaria}
        rotulo="Agendamentos"
        detalhe="fechados hoje"
        dica="Agendamentos novos registrados hoje."
      />
      <Anel
        valor={confirmados}
        meta={doProximo.length}
        rotulo="Confirmados"
        detalhe="do próximo dia"
        dica="Pacientes do próximo dia de agenda que já confirmaram."
      />
    </section>
  );
}

function Anel({
  valor,
  meta,
  rotulo,
  detalhe,
  dica,
}: {
  valor: number;
  meta: number;
  rotulo: string;
  detalhe: string;
  dica: string;
}) {
  const feito = meta > 0 && valor >= meta;
  const cor = feito ? "var(--success)" : "var(--coral)";
  const R = 20;
  const C = 2 * Math.PI * R;
  const pct = meta > 0 ? Math.min(1, valor / meta) : 0;
  return (
    <div className="flex items-center justify-center gap-3 px-3 sm:gap-4" title={dica}>
      <svg viewBox="0 0 48 48" className="h-12 w-12 shrink-0 -rotate-90" aria-hidden="true">
        <circle cx="24" cy="24" r={R} fill="none" strokeWidth="5" className="stroke-muted/70" />
        <circle
          cx="24"
          cy="24"
          r={R}
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          stroke={cor}
          strokeDasharray={`${pct * C} ${C}`}
          className="transition-[stroke-dasharray] duration-500"
        />
      </svg>
      <div className="min-w-0">
        <p className="text-2xl font-semibold leading-none tabular-nums text-foreground">
          {valor}
          <span className="text-sm font-medium text-muted-foreground"> / {meta}</span>
        </p>
        <p className="mt-1 truncate text-sm font-medium text-foreground">{rotulo}</p>
        <p className="truncate text-xs text-muted-foreground">{detalhe}</p>
      </div>
    </div>
  );
}
