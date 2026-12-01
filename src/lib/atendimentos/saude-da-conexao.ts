// A conexão do WhatsApp está entregando as mensagens?
//
// Em 29–30/11 a conexão ficou "aberta", enviando normalmente, e deixou de
// entregar o que chegava — um dia inteiro sem ninguém perceber. Estas regras
// transformam esse silêncio num aviso.

export interface AvisoDaConexao {
  tipo: "desconectado" | "silencio";
  titulo: string;
  texto: string;
}

/** Horas sem receber, em horário comercial, a partir das quais avisamos. */
export const HORAS_DE_SILENCIO = 3;

export function avaliarConexao(e: {
  /** Estado da conexão: "open" é conectada. `null` = nunca conectou. */
  status: string | null;
  /** Última mensagem RECEBIDA, em ms. `null` = nenhuma. */
  ultimaRecebida: number | null;
  agora: number;
  /** Hora (0–23) e dia da semana (0 = domingo) no fuso da clínica. */
  hora: number;
  diaDaSemana: number;
}): AvisoDaConexao | null {
  // Quem nunca conectou não está com defeito: só não usa.
  if (e.status === null) return null;
  if (e.status !== "open") {
    return {
      tipo: "desconectado",
      titulo: "WhatsApp desconectado",
      texto: "As mensagens não estão chegando nem saindo. Reconecte o número.",
    };
  }
  // Silêncio só é estranho em dia útil, e depois que o expediente já teve
  // tempo de receber alguma coisa (das 11h às 19h).
  const util = e.diaDaSemana >= 1 && e.diaDaSemana <= 5;
  if (!util || e.hora < 11 || e.hora >= 19) return null;
  const horas = e.ultimaRecebida === null ? Infinity : (e.agora - e.ultimaRecebida) / 3_600_000;
  if (horas < HORAS_DE_SILENCIO) return null;
  return {
    tipo: "silencio",
    titulo: "Nenhuma mensagem recebida há horas",
    texto:
      "A conexão do WhatsApp aparece como aberta, mas não chega mensagem há mais de " +
      `${HORAS_DE_SILENCIO} horas. Confira no celular e, se houver mensagens lá, reconecte e use "Atualizar conversas".`,
  };
}
