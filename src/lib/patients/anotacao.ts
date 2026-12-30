import type { Evolucao } from "./clinical-record.functions";

/** "editada" aparece quando a alteração veio bem depois de a anotação nascer. */
export function foiEditada(ev: Pick<Evolucao, "createdAt" | "updatedAt">): boolean {
  return new Date(ev.updatedAt).getTime() - new Date(ev.createdAt).getTime() > 60_000;
}

/** Tamanho de uma anotação nova. */
export const MAXIMO_DA_ANOTACAO = 1000;

/** Ao corrigir, o limite nunca é menor que o texto que já está lá: as
 *  evoluções trazidas do sistema antigo passam de 1000, e cortar no limite
 *  apagaria o fim do prontuário na primeira letra digitada. */
export function limiteAoEditar(corpoAtual: string): number {
  return Math.max(MAXIMO_DA_ANOTACAO, corpoAtual.length + 500);
}
