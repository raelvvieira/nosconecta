// Um paciente pode ser atendido em mais de uma unidade: `unit_id` é a principal
// e `unidades_extras`, as outras em que a ficha também aparece.

/** Filtro do PostgREST: a ficha é da unidade, principal ou extra. */
export function fichasDaUnidade(unitId: string): string {
  return `unit_id.eq.${unitId},unidades_extras.cs.{${unitId}}`;
}

/**
 * Os valores que esta pessoa pode ver na ficha.
 *
 * A ficha compartilhada mostra o prontuário inteiro, mas dinheiro é de cada
 * unidade: quem não é da administração e abre um paciente de outra unidade vê
 * só o que foi lançado na sua. Na unidade principal nada muda.
 */
export function valoresVisiveis<T extends { unit_id?: string | null }>(
  valores: T[],
  quem: { isAdmin: boolean; unitId: string | null },
  unidadeDaFicha: string | null,
): T[] {
  if (quem.isAdmin || unidadeDaFicha === quem.unitId) return valores;
  return valores.filter((v) => v.unit_id === quem.unitId);
}
