/** Só o que é desta unidade. `null` = as duas. O que não tem unidade (registro
 *  antigo) aparece sempre: sumir com ele esconderia um horário ocupado. */
export function daUnidade<T extends { unitId?: string | null }>(
  itens: T[],
  unidade: string | null,
): T[] {
  return unidade ? itens.filter((i) => !i.unitId || i.unitId === unidade) : itens;
}
