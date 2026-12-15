/**
 * O que a Luna sabe dos produtos da clínica — um lugar só (16/12).
 *
 * Antes, a clínica marcava numa lista da página do Agente quais procedimentos
 * a Luna podia citar (`ai_agent_procedures`), e as descrições moravam em
 * outro canto. Agora a base é a de Produtos: todo produto ATIVO com preço (ou
 * com variação com preço) entra, com as variações e o que a clínica escreveu
 * sobre ele. Desativar o produto é o jeito de tirar da conversa.
 *
 * Produto com preço zero e sem variação fica de fora: a Luna diria "R$ 0,00".
 */
import type { ProcedimentoDoAgente } from "./instrucao-do-agente.ts";

const limpo = (t: unknown, max = 700): string | null => {
  const s = String(t ?? "").trim();
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

export interface ProdutoDoCatalogo extends ProcedimentoDoAgente {
  id: string;
}

export async function catalogoDaLuna(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  ownerId: string,
): Promise<ProdutoDoCatalogo[]> {
  const [{ data: produtos }, { data: variantes }] = await Promise.all([
    supabase
      .from("clinic_procedures")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("active", true)
      .order("category")
      .order("name"),
    supabase
      .from("procedure_variants")
      .select("procedure_id, nome, preco, duracao_minutos, ordem")
      .eq("owner_id", ownerId)
      .eq("ativo", true)
      .order("ordem"),
  ]);

  // deno-lint-ignore no-explicit-any
  const porProduto = new Map<string, any[]>();
  // deno-lint-ignore no-explicit-any
  for (const v of (variantes ?? []) as any[]) {
    const id = String(v.procedure_id);
    porProduto.set(id, [...(porProduto.get(id) ?? []), v]);
  }

  const vistos = new Set<string>();
  const lista: ProdutoDoCatalogo[] = [];
  // deno-lint-ignore no-explicit-any
  for (const p of (produtos ?? []) as any[]) {
    const vs = (porProduto.get(String(p.id)) ?? [])
      .filter((v) => Number(v.preco) > 0 && String(v.nome ?? "").trim())
      .map((v) => ({
        nome: String(v.nome).trim(),
        preco: Number(v.preco),
        duracaoMinutos: v.duracao_minutos ?? null,
      }));
    const preco = p.price === null || p.price === undefined ? null : Number(p.price);
    if (!(preco && preco > 0) && !vs.length) continue;
    // O mesmo nome duas vezes (cadastro repetido) entra uma vez só.
    const chave = String(p.name ?? "")
      .trim()
      .toLowerCase();
    if (!chave || vistos.has(chave)) continue;
    vistos.add(chave);
    lista.push({
      id: String(p.id),
      nome: String(p.name).trim(),
      preco: preco && preco > 0 ? preco : null,
      duracaoMinutos: p.duration_minutes ?? null,
      categoria: p.category ?? null,
      aPartirDe: p.price_from === true,
      variantes: vs,
      descricao: limpo(p.descricao),
      comoEFeito: limpo(p.como_e_feito),
      cuidados: limpo(p.cuidados, 500),
      perguntasFrequentes: limpo(p.perguntas_frequentes, 900),
    });
  }
  return lista;
}
