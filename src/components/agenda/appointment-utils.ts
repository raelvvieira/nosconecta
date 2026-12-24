import type { AppointmentStatus, AppointmentType } from "./types";

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  confirmed: "Confirmado",
  pending: "Pendente",
  in_progress: "Em andamento",
  completed: "Concluído",
  missed: "Faltou",
  cancelled: "Cancelado",
};

export const TYPE_LABEL: Record<AppointmentType, string> = {
  consultation: "Consulta",
  evaluation: "Avaliação",
  procedure: "Procedimento",
  return: "Retorno",
  emergency: "Emergência",
};

/**
 * Cor do bloco de agendamento por situação.
 *
 * Era uma paleta paralela em hex e rgba — verde `#22C55E`, roxo `#8B7CFF`,
 * laranja `#FF8A4C` — que não é a do resto do app: a agenda ficava com um
 * verde e um roxo próprios, ao lado de telas usando `--success` e `--violet`.
 * Agora sai tudo dos mesmos tokens de status.
 *
 * `color-mix` no fundo e na borda em vez de rgba fixo: assim, mexer no token
 * de status acerta o bloco da agenda junto, em vez de deixá-lo para trás.
 */
export function statusStyle(
  status: AppointmentStatus,
  /** Retorno ainda por confirmar é lilás; confirmado volta ao verde de sempre. */
  tipo?: string | null,
): {
  bg: string;
  border: string;
  badge: string;
  text: string;
} {
  const doToken = (token: string) => ({
    bg: `color-mix(in oklab, var(${token}) 9%, transparent)`,
    border: `color-mix(in oklab, var(${token}) 20%, transparent)`,
    badge: `var(${token})`,
    // Texto sobre o fundo claro: uma versão bem escurecida do próprio status,
    // porque o token puro sobre 9% de si mesmo não alcança contraste de leitura.
    text: `color-mix(in oklab, var(${token}) 72%, var(--foreground))`,
  });

  switch (status) {
    case "confirmed":
    case "completed":
      return doToken("--success");
    case "in_progress":
      return doToken("--violet");
    case "pending":
      if (tipo === "return") {
        // Lilás, mais suave que o violeta de "em andamento", para os dois não
        // se confundirem no calendário.
        return {
          bg: "color-mix(in oklab, var(--violet) 8%, white)",
          border: "color-mix(in oklab, var(--violet) 22%, white)",
          badge: "color-mix(in oklab, var(--violet) 60%, white)",
          text: "color-mix(in oklab, var(--violet) 78%, var(--foreground))",
        };
      }
      return doToken("--warning");
    case "missed":
      return doToken("--danger");
    case "cancelled":
      return {
        bg: "var(--surface-muted)",
        border: "var(--divider)",
        badge: "var(--foreground-subtle)",
        text: "var(--muted-foreground)",
      };
  }
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export const HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
export const HOUR_HEIGHT = 64;
export const START_HOUR = 7;

export function apptTop(startTime: string): number {
  return (timeToMinutes(startTime) - START_HOUR * 60) * (HOUR_HEIGHT / 60);
}

/**
 * Compromisso de dia inteiro: grava de 00:00 a 23:59.
 *
 * O dia todo, e não só o horário de atendimento: a agenda que a IA lê marca
 * como ocupado o que estiver entre início e fim, e um bloqueio que cobre só a
 * manhã deixa a tarde livre para ela oferecer. Foi o que aconteceu com
 * feriados lançados em pedaços de 4 horas.
 */
export const DIA_INTEIRO = { inicio: "00:00", fim: "23:59" } as const;

export function ehDiaInteiro(startTime?: string | null, endTime?: string | null): boolean {
  return (
    String(startTime ?? "").slice(0, 5) === DIA_INTEIRO.inicio &&
    String(endTime ?? "").slice(0, 5) === DIA_INTEIRO.fim
  );
}

/** Recorta uma faixa ao que a grade mostra (de `deHora` a `ateHora`). */
export function faixaNaGrade(
  startTime: string,
  endTime: string,
  deHora: number,
  ateHora: number,
): { inicio: string; fim: string } {
  const min = deHora * 60;
  const max = ateHora * 60;
  const i = Math.min(Math.max(timeToMinutes(startTime), min), max);
  const f = Math.min(Math.max(timeToMinutes(endTime), min), max);
  return { inicio: minutesToTime(i), fim: minutesToTime(Math.max(f, i)) };
}

export function apptHeight(startTime: string, endTime: string): number {
  return (timeToMinutes(endTime) - timeToMinutes(startTime)) * (HOUR_HEIGHT / 60);
}
