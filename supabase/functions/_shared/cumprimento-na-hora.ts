// O "bom dia / boa tarde / boa noite" da abertura segue o relógio.
//
// ── Por que um filtro, e não um pedido ──────────────────────────────────
//
// O manual pede "o horário do dia, pela hora da conversa", mas o exemplo dele
// diz "Oii, boa tarde!" e o modelo copia o exemplo: em 17/12 saiu "Oii, boa
// tarde! Tudo bem?" às 6h47 da manhã. É o tipo de detalhe que denuncia máquina
// na primeira mensagem, então o código garante.
//
// ── O que NÃO pode ser tocado ───────────────────────────────────────────
//
// Só o cumprimento que ABRE a bolha ("Oii, boa tarde!", "Boa tarde!"). Um
// "boa noite" no meio da frase pode ser assunto ("te chamo amanhã, boa
// noite!"), e despedida não é cumprimento de chegada.

const ABERTURA = /^(\s*(?:o+i+e*|ol[áa])?[\s,!.]*)(bom dia|boa tarde|boa noite)/i;

/** A hora cheia em São Paulo, de 0 a 23. */
export function horaEmSaoPaulo(agora: Date): number {
  return (
    Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo",
        hour: "numeric",
        hourCycle: "h23",
      }).format(agora),
    ) % 24
  );
}

export function cumprimentoDaHora(hora: number): "bom dia" | "boa tarde" | "boa noite" {
  if (hora >= 5 && hora < 12) return "bom dia";
  if (hora >= 12 && hora < 18) return "boa tarde";
  return "boa noite";
}

/** Troca o cumprimento que abre a bolha pelo da hora, mantendo a maiúscula. */
export function cumprimentoNaHora(bolha: string, agora: Date): string {
  return String(bolha ?? "").replace(ABERTURA, (_tudo, antes: string, dito: string) => {
    const certo = cumprimentoDaHora(horaEmSaoPaulo(agora));
    const maiuscula = dito[0] === dito[0].toUpperCase();
    return antes + (maiuscula ? certo[0].toUpperCase() + certo.slice(1) : certo);
  });
}
