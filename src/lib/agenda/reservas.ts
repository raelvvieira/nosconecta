import { DIA_INTEIRO, ehDiaInteiro } from "@/components/agenda/appointment-utils";
import type { BlockedTime } from "@/components/agenda/types";
import { overlaps } from "@/lib/date";

/**
 * Reserva de cadeira.
 *
 * A Lays e a Mari atendem em outros lugares e voltam para Porto Alegre em dias
 * certos. A reserva segura a cadeira para uma pessoa nesses dias: ela marca à
 * vontade ali dentro, e ninguém mais marca naquela cadeira.
 *
 * É o contrário do compromisso, que tira a própria pessoa da agenda. Por isso
 * mora na mesma tabela (`blocked_times`) com `tipo = 'reserva'`, e as regras
 * das duas nunca se misturam.
 */
export type PeriodoDaReserva = "dia" | "manha" | "tarde" | "horario";

export const FAIXA_DO_PERIODO: Record<
  Exclude<PeriodoDaReserva, "horario">,
  { inicio: string; fim: string }
> = {
  dia: DIA_INTEIRO,
  manha: { inicio: "07:00", fim: "12:00" },
  tarde: { inicio: "12:00", fim: "20:00" },
};

export function periodoDaReserva(inicio: string, fim: string): PeriodoDaReserva {
  if (ehDiaInteiro(inicio, fim)) return "dia";
  if (inicio === FAIXA_DO_PERIODO.manha.inicio && fim === FAIXA_DO_PERIODO.manha.fim)
    return "manha";
  if (inicio === FAIXA_DO_PERIODO.tarde.inicio && fim === FAIXA_DO_PERIODO.tarde.fim)
    return "tarde";
  return "horario";
}

/** "dia todo", "manhã", "tarde" ou "14:00 – 16:00". */
export function rotuloDoPeriodo(inicio: string, fim: string): string {
  const p = periodoDaReserva(inicio, fim);
  if (p === "dia") return "dia todo";
  if (p === "manha") return "manhã";
  if (p === "tarde") return "tarde";
  return `${inicio} – ${fim}`;
}

export const ehReserva = (b: Pick<BlockedTime, "tipo">): boolean => b.tipo === "reserva";

interface HorarioNaCadeira {
  date?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  roomId?: string | null;
  professionalId?: string | null;
}

type ReservaMinima = Pick<
  BlockedTime,
  "date" | "startTime" | "endTime" | "roomId" | "professionalId" | "tipo"
>;

/**
 * A reserva de OUTRA pessoa que impede este horário nesta cadeira.
 *
 * Sem cadeira escolhida não há o que barrar; sem profissional escolhido barra,
 * porque ninguém disse que é o dono da reserva quem vai atender.
 */
export function reservaDeOutraPessoa<T extends ReservaMinima>(
  alvo: HorarioNaCadeira,
  blocos: readonly T[],
): T | null {
  const { date, startTime, endTime, roomId } = alvo;
  if (!date || !startTime || !endTime || !roomId) return null;
  return (
    blocos.find(
      (b) =>
        ehReserva(b) &&
        b.date === date &&
        b.roomId === roomId &&
        b.professionalId !== (alvo.professionalId ?? "") &&
        overlaps(startTime, endTime, b.startTime, b.endTime),
    ) ?? null
  );
}
