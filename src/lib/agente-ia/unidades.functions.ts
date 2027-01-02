import { createServerFn } from "@tanstack/react-start";
import { exigeAgenteIa } from "@/lib/auth/area.middleware";

// A assistente no número de cada unidade, e os preços de lá. As tabelas são
// novas e ainda não estão em `types.ts`, daí os `any`. Quem grava o banco
// confere de novo: só o administrador.

export interface LunaNaUnidade {
  unitId: string;
  nome: string;
  ligada: boolean;
  /** Ids das dentistas que ela pode oferecer. */
  dentistas: string[];
  horasDaEquipe: number;
  soDeAnuncio: boolean;
  soParaNaoPaciente: boolean;
  soParaConversaNova: boolean;
}

export interface LunaPorUnidade {
  unidades: LunaNaUnidade[];
  equipe: { id: string; nome: string }[];
  principal: string;
}

export interface VariacaoDaUnidade {
  nome: string;
  preco: number;
}

export interface PrecoNaUnidade {
  /** Id da linha própria da unidade; nulo = vale o preço da principal. */
  id: string | null;
  procedureId: string | null;
  nome: string;
  categoria: string | null;
  preco: number | null;
  precoAte: number | null;
  aPartirDe: boolean;
  condicao: string;
  nota: string;
  variantes: VariacaoDaUnidade[];
  oferecido: boolean;
}

function soAdministrador(context: any) {
  if (!context.isAdmin && !context.emVisita)
    throw new Error("Só o administrador mexe na assistente das unidades.");
}

const positivo = (v: unknown): number | null => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

export const listarLunaPorUnidade = createServerFn({ method: "GET" })
  .middleware([exigeAgenteIa])
  .handler(async ({ context }): Promise<LunaPorUnidade> => {
    soAdministrador(context);
    const supabase: any = context.supabase;
    const [unidades, configs, agente, equipe] = await Promise.all([
      supabase
        .from("clinic_units")
        .select("id, name, is_default")
        .eq("owner_id", context.ownerId)
        .eq("active", true)
        .order("name"),
      supabase.from("luna_da_unidade").select("*").eq("owner_id", context.ownerId),
      supabase
        .from("ai_agents")
        .select("luna_nas_unidades")
        .eq("owner_id", context.ownerId)
        .maybeSingle(),
      supabase
        .from("professionals")
        .select("id, name")
        .eq("owner_id", context.ownerId)
        .eq("active", true)
        .order("name"),
    ]);
    for (const r of [unidades, configs, agente, equipe])
      if (r.error) throw new Error(r.error.message);
    const ligadas: string[] = agente.data?.luna_nas_unidades ?? [];
    return {
      principal: (unidades.data ?? []).find((u: any) => u.is_default)?.name ?? "principal",
      equipe: (equipe.data ?? []).map((p: any) => ({ id: p.id, nome: p.name })),
      unidades: (unidades.data ?? [])
        .filter((u: any) => !u.is_default)
        .map((u: any): LunaNaUnidade => {
          const c = (configs.data ?? []).find((x: any) => x.unit_id === u.id);
          return {
            unitId: u.id,
            nome: u.name,
            ligada: !!c && ligadas.includes(u.id),
            dentistas: c?.dentistas ?? [],
            horasDaEquipe: c?.horas_da_equipe ?? 72,
            soDeAnuncio: c?.so_de_anuncio === true,
            soParaNaoPaciente: c?.so_para_nao_paciente === true,
            soParaConversaNova: c?.so_para_conversa_nova === true,
          };
        }),
    };
  });

export const salvarLunaDaUnidade = createServerFn({ method: "POST" })
  .middleware([exigeAgenteIa])
  .inputValidator((input: Omit<LunaNaUnidade, "nome">) => {
    if (!input.unitId) throw new Error("Escolha a unidade.");
    if (input.ligada && !input.dentistas.length)
      throw new Error("Escolha ao menos uma dentista antes de ligar.");
    return input;
  })
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    soAdministrador(context);
    const supabase: any = context.supabase;
    const { error } = await supabase.from("luna_da_unidade").upsert({
      unit_id: data.unitId,
      owner_id: context.ownerId,
      dentistas: data.dentistas,
      horas_da_equipe: Math.min(720, Math.max(1, Math.round(Number(data.horasDaEquipe) || 72))),
      so_de_anuncio: data.soDeAnuncio,
      so_para_nao_paciente: data.soParaNaoPaciente,
      so_para_conversa_nova: data.soParaConversaNova,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);

    const { data: agente, error: erroAgente } = await supabase
      .from("ai_agents")
      .select("id, luna_nas_unidades")
      .eq("owner_id", context.ownerId)
      .maybeSingle();
    if (erroAgente) throw new Error(erroAgente.message);
    const antes: string[] = agente?.luna_nas_unidades ?? [];
    if (agente && antes.includes(data.unitId) !== data.ligada) {
      const { error: erroLigar } = await supabase
        .from("ai_agents")
        .update({
          luna_nas_unidades: data.ligada
            ? [...antes, data.unitId]
            : antes.filter((u) => u !== data.unitId),
        })
        .eq("id", agente.id);
      if (erroLigar) throw new Error(erroLigar.message);
    }
    return { ok: true };
  });

export const precosPorUnidade = createServerFn({ method: "POST" })
  .middleware([exigeAgenteIa])
  .inputValidator((input: { unitId: string }) => input)
  .handler(async ({ data, context }): Promise<PrecoNaUnidade[]> => {
    soAdministrador(context);
    const supabase: any = context.supabase;
    const [produtos, variacoes, proprios] = await Promise.all([
      supabase
        .from("clinic_procedures")
        .select("id, name, category, price, price_from")
        .eq("owner_id", context.ownerId)
        .eq("active", true)
        .order("name"),
      supabase
        .from("procedure_variants")
        .select("procedure_id, nome, preco")
        .eq("owner_id", context.ownerId)
        .eq("ativo", true)
        .order("ordem"),
      supabase
        .from("precos_da_unidade")
        .select("*")
        .eq("owner_id", context.ownerId)
        .eq("unit_id", data.unitId)
        .order("created_at"),
    ]);
    for (const r of [produtos, variacoes, proprios]) if (r.error) throw new Error(r.error.message);

    const linha = (l: any, p: any | null, daPrincipal: VariacaoDaUnidade[]): PrecoNaUnidade => ({
      id: l.id,
      procedureId: l.procedure_id,
      nome: p?.name ?? l.nome ?? "",
      categoria: p?.category ?? null,
      preco: positivo(l.preco),
      precoAte: positivo(l.preco_ate),
      aPartirDe: l.a_partir_de === true,
      condicao: l.condicao ?? "",
      nota: l.nota ?? "",
      variantes: Array.isArray(l.variantes) ? l.variantes : daPrincipal,
      oferecido: l.oferecido !== false,
    });
    const doCatalogo = (produtos.data ?? []).map((p: any): PrecoNaUnidade => {
      const daPrincipal = (variacoes.data ?? [])
        .filter((v: any) => v.procedure_id === p.id && Number(v.preco) > 0)
        .map((v: any) => ({ nome: String(v.nome ?? ""), preco: Number(v.preco) }));
      const l = (proprios.data ?? []).find((x: any) => x.procedure_id === p.id);
      if (l) return linha(l, p, daPrincipal);
      return {
        id: null,
        procedureId: p.id,
        nome: p.name,
        categoria: p.category ?? null,
        preco: positivo(p.price),
        precoAte: null,
        aPartirDe: p.price_from === true,
        condicao: "",
        nota: "",
        variantes: daPrincipal,
        oferecido: true,
      };
    });
    const soDaqui = (proprios.data ?? [])
      .filter((l: any) => !l.procedure_id)
      .map((l: any) => linha(l, null, []));
    return [...soDaqui, ...doCatalogo];
  });

export const salvarPrecoDaUnidade = createServerFn({ method: "POST" })
  .middleware([exigeAgenteIa])
  .inputValidator((input: { unitId: string; item: PrecoNaUnidade }) => {
    const { item } = input;
    if (!input.unitId) throw new Error("Escolha a unidade.");
    if (!item.procedureId && !item.nome.trim()) throw new Error("Escreva o nome do item.");
    const temVariacao = item.variantes.some((v) => v.nome.trim() && positivo(v.preco));
    if (item.oferecido && !positivo(item.preco) && !temVariacao)
      throw new Error("Escreva o preço.");
    if (positivo(item.precoAte) && Number(item.precoAte) <= Number(item.preco ?? 0))
      throw new Error("O valor máximo precisa ser maior que o mínimo.");
    return input;
  })
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    soAdministrador(context);
    const supabase: any = context.supabase;
    const { item } = data;
    const campos = {
      owner_id: context.ownerId,
      unit_id: data.unitId,
      procedure_id: item.procedureId,
      nome: item.procedureId ? null : item.nome.trim().slice(0, 160),
      preco: positivo(item.preco),
      preco_ate: positivo(item.precoAte),
      a_partir_de: item.aPartirDe && !positivo(item.precoAte),
      condicao: item.condicao.trim().slice(0, 240) || null,
      nota: item.nota.trim().slice(0, 500) || null,
      variantes: item.variantes
        .filter((v) => v.nome.trim() && positivo(v.preco))
        .slice(0, 30)
        .map((v) => ({ nome: v.nome.trim().slice(0, 120), preco: positivo(v.preco) })),
      oferecido: item.oferecido,
      updated_at: new Date().toISOString(),
    };
    const tabela = supabase.from("precos_da_unidade");
    const { error } = item.id
      ? await tabela.update(campos).eq("id", item.id).eq("owner_id", context.ownerId)
      : item.procedureId
        ? await tabela.upsert(campos, { onConflict: "unit_id,procedure_id" })
        : await tabela.insert(campos);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Apaga o preço próprio: o produto volta a valer o preço da principal, e o
 *  item que só existe na unidade sai da lista. */
export const apagarPrecoDaUnidade = createServerFn({ method: "POST" })
  .middleware([exigeAgenteIa])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    soAdministrador(context);
    const supabase: any = context.supabase;
    const { error } = await supabase
      .from("precos_da_unidade")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
