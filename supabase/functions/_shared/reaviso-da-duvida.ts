// O reaviso da dúvida encaminhada.
//
// ── O buraco que ele fecha ──────────────────────────────────────────────
//
// Quando a assistente não sabe responder, ela diz ao paciente que vai
// consultar a equipe e o sistema manda UM aviso. Se ninguém vê esse aviso,
// nada mais acontece: em 15/12 havia 93 dúvidas abertas, a mais antiga de
// outubro. O reaviso avisa de novo enquanto o paciente ainda está esperando.
//
// ── Os limites, e por quê ───────────────────────────────────────────────
//
// - Para quando alguém da equipe fala na conversa depois da dúvida. É o sinal
//   de que ela foi vista, e não depende de ninguém lembrar de clicar em
//   "resolvida".
// - No máximo `MAXIMO_DE_REAVISOS` vezes. Aviso que não para de tocar vira
//   aviso desligado.
// - Só no horário de atendimento. Celular tocando às 23h não faz ninguém
//   responder mais rápido, só faz a pessoa silenciar o sistema.
// - Só dúvida de até 24 horas. As antigas não voltam a tocar no dia em que o
//   reaviso é ligado.
//
// Módulo puro: sem banco e sem relógio próprio.

export const MAXIMO_DE_REAVISOS = 2;
const UM_MINUTO = 60_000;
const VALIDADE_DA_DUVIDA = 24 * 60 * UM_MINUTO;

export interface DuvidaParaReavisar {
  /** Quando a assistente encaminhou. */
  pendenteEm: string | null;
  /** Quantos reavisos já saíram. */
  reavisos: number;
  ultimoReavisoEm: string | null;
  /** A última vez que alguém da equipe escreveu nesta conversa. */
  equipeFalouEm: string | null;
}

/** 8h às 20h, de segunda a sábado, no fuso do consultório. */
export function noHorarioDeAtendimento(agora: Date, fuso = "America/Sao_Paulo"): boolean {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: fuso,
    weekday: "short",
    hour: "numeric",
    hour12: false,
  }).formatToParts(agora);
  const dia = partes.find((p) => p.type === "weekday")?.value ?? "";
  const hora = Number(partes.find((p) => p.type === "hour")?.value ?? "0") % 24;
  return dia !== "Sun" && hora >= 8 && hora < 20;
}

/**
 * Sai um reaviso agora?
 *
 * `minutos` é a espera configurada no consultório; nulo ou zero = desligado.
 */
export function deveReavisar(
  d: DuvidaParaReavisar,
  agora: Date,
  minutos: number | null | undefined,
  fuso = "America/Sao_Paulo",
): boolean {
  if (!minutos || minutos <= 0) return false;
  if (!d.pendenteEm) return false;
  const pendente = Date.parse(d.pendenteEm);
  if (!Number.isFinite(pendente)) return false;
  const t = agora.getTime();
  if (t - pendente > VALIDADE_DA_DUVIDA) return false;
  if ((d.reavisos ?? 0) >= MAXIMO_DE_REAVISOS) return false;
  if (d.equipeFalouEm && Date.parse(d.equipeFalouEm) >= pendente) return false;
  // Conta do último aviso que tocou: o primeiro, ou o reaviso anterior.
  const ultimo = d.ultimoReavisoEm ? Math.max(Date.parse(d.ultimoReavisoEm), pendente) : pendente;
  if (t - ultimo < minutos * UM_MINUTO) return false;
  return noHorarioDeAtendimento(agora, fuso);
}

/** "40 minutos", "2 horas". */
export function haQuantoTempo(pendenteEm: string, agora: Date): string {
  const min = Math.max(1, Math.round((agora.getTime() - Date.parse(pendenteEm)) / UM_MINUTO));
  if (min < 90) return `${min} minutos`;
  const h = Math.round(min / 60);
  return `${h} horas`;
}

/**
 * O texto do reaviso.
 *
 * Sem a pergunta, de propósito: ela pode ter dado de saúde ("estou grávida,
 * posso fazer?") e este texto aparece na tela bloqueada do celular. A pergunta
 * está na conversa, para quem abrir.
 */
export function textoDoReaviso(
  contato: string | null | undefined,
  pendenteEm: string,
  agora: Date,
  ultimo: boolean,
): { title: string; body: string } {
  const nome = String(contato ?? "").trim() || "Um contato";
  return {
    title: `${nome} está esperando resposta há ${haQuantoTempo(pendenteEm, agora)}`,
    body: ultimo
      ? "Último aviso desta dúvida. Abra a conversa para responder."
      : "A dúvida encaminhada ainda não foi respondida. Abra a conversa para ver.",
  };
}
