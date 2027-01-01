// Quando o sistema pode se recarregar sozinho. Só a decisão, sem navegador:
// é o que `tests/atualizar-sozinho.ts` exercita.

/** Uma recarga já feita para esta versão, guardada na aba. */
export type Tentativa = { versao: string; quando: number };

/** Recarregou e continuou na versão antiga: espera antes de insistir. */
const ESPERA_PARA_REPETIR = 10 * 60_000;

/** O servidor está numa versão diferente da que esta aba carregou? */
export function temVersaoNova(daAba: string | undefined, noAr: unknown): noAr is string {
  return !!daAba && typeof noAr === "string" && noAr.length > 0 && noAr !== daAba;
}

/** Evita o laço de recarga enquanto a publicação termina de se espalhar. */
export function podeTentar(anterior: Tentativa | null, versao: string, agora: number): boolean {
  if (!anterior || anterior.versao !== versao) return true;
  return agora - anterior.quando >= ESPERA_PARA_REPETIR;
}

export type Situacao = {
  /** Janela, gaveta, menu ou formulário aberto. */
  janelaAberta: boolean;
  /** Algo preenchido e ainda na tela. */
  campoPreenchido: boolean;
  /** Salvamento ou envio em andamento. */
  salvando: boolean;
  /** Áudio tocando ou sendo gravado, ou arquivo esperando envio. */
  midia: boolean;
};

/** Qualquer coisa que se perderia na recarga segura a atualização. */
export function estaLivre(s: Situacao): boolean {
  return !s.janelaAberta && !s.campoPreenchido && !s.salvando && !s.midia;
}
