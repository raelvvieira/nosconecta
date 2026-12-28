/**
 * De quem é o financeiro que esta pessoa vê.
 *
 * A Sócia da unidade (NÓS Porto Alegre) tem o próprio caixa: vê só os
 * lançamentos com o cadastro de profissional dela. Nos lançamentos o banco já
 * recorta sozinho (RLS). Este valor existe para os TOTAIS do painel, que rodam
 * como SECURITY DEFINER e passariam por cima da RLS — sem o filtro, ela veria
 * a receita da unidade inteira, a das colegas junto.
 *
 * Nulo = quem vê o financeiro inteiro da unidade (todos os outros níveis).
 */
export async function profissionalDoFinanceiro(context: {
  memberRole?: string | null;
  supabase: unknown;
}): Promise<string | null> {
  if (context.memberRole !== "socia") return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- função do banco sem tipo gerado
  const { data, error } = await (context.supabase as any).rpc("meu_profissional_id");
  // Sem cadastro de profissional, falhar é o certo: devolver nulo mostraria
  // a unidade inteira para quem só pode ver o próprio.
  if (error || !data) {
    throw new Error("Seu cadastro ainda não está ligado a um profissional. Fale com a clínica.");
  }
  return String(data);
}
