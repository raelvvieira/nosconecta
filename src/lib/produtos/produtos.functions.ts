/* eslint-disable @typescript-eslint/no-explicit-any -- linhas do banco */
import { createServerFn } from "@tanstack/react-start";
import { exigeAgenteIa, exigeConfiguracoes } from "@/lib/auth/area.middleware";
import { localDateStr } from "@/lib/date";

/**
 * Produtos como base única (16/12).
 *
 * O produto guarda o que a IA sabe dele (o que é, como é feito, cuidados,
 * perguntas comuns) e as variações, cada uma com o seu preço. As ofertas
 * apontam para o produto pelo `procedimentoId` de cada item — não copiam a
 * descrição nem o preço de tabela.
 */

export interface VarianteDoProduto {
  id?: string;
  nome: string;
  preco: number;
  duracaoMinutos: number | null;
}

export interface OfertaDoProduto {
  id: string;
  nome: string;
  estado: string;
  inicio: string | null;
  fim: string | null;
  /** O preço do item que é este produto, dentro da oferta. */
  precoVista: number | null;
}

export interface DetalheDoProduto {
  descricao: string;
  comoEFeito: string;
  cuidados: string;
  perguntasFrequentes: string;
  variantes: VarianteDoProduto[];
  ofertas: OfertaDoProduto[];
}

const uuid = /^[0-9a-f-]{36}$/i;
const texto = (t: unknown, max: number) =>
  String(t ?? "")
    .trim()
    .slice(0, max);
const chave = (t: unknown) =>
  String(t ?? "")
    .trim()
    .toLowerCase();

export const detalheDoProduto = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator((input: { id: string }) => {
    if (!uuid.test(String(input?.id ?? ""))) throw new Error("Produto inválido.");
    return { id: input.id };
  })
  .handler(async ({ data, context }): Promise<DetalheDoProduto> => {
    const supabase: any = context.supabase;
    const [{ data: p }, { data: vs }, { data: ofertas }] = await Promise.all([
      supabase
        .from("clinic_procedures")
        .select("*")
        .eq("id", data.id)
        .eq("owner_id", context.ownerId)
        .maybeSingle(),
      supabase
        .from("procedure_variants")
        .select("id, nome, preco, duracao_minutos")
        .eq("procedure_id", data.id)
        .eq("owner_id", context.ownerId)
        .eq("ativo", true)
        .order("ordem"),
      supabase
        .from("ofertas")
        .select("id, nome, estado, inicio, fim, itens, tipo")
        .eq("owner_id", context.ownerId)
        .eq("tipo", "promocao")
        .order("created_at", { ascending: false }),
    ]);
    if (!p) throw new Error("Produto não encontrado.");

    // A oferta é deste produto quando um item aponta para ele — ou, nos itens
    // de antes do vínculo, quando o nome é o mesmo.
    const nome = chave(p.name);
    const minhas: OfertaDoProduto[] = [];
    for (const o of (ofertas ?? []) as any[]) {
      const itens = Array.isArray(o.itens) ? o.itens : [];
      const item = itens.find(
        (i: any) =>
          i?.procedimentoId === data.id || (!i?.procedimentoId && chave(i?.nome) === nome),
      );
      if (!item) continue;
      minhas.push({
        id: String(o.id),
        nome: String(o.nome ?? ""),
        estado: String(o.estado ?? "rascunho"),
        inicio: o.inicio ?? null,
        fim: o.fim ?? null,
        precoVista:
          item.precoVista === null || item.precoVista === undefined
            ? null
            : Number(item.precoVista),
      });
    }

    return {
      descricao: p.descricao ?? "",
      comoEFeito: p.como_e_feito ?? "",
      cuidados: p.cuidados ?? "",
      perguntasFrequentes: p.perguntas_frequentes ?? "",
      variantes: ((vs ?? []) as any[]).map((v) => ({
        id: String(v.id),
        nome: String(v.nome ?? ""),
        preco: Number(v.preco ?? 0),
        duracaoMinutos: v.duracao_minutos ?? null,
      })),
      ofertas: minhas,
    };
  });

export const salvarDetalheDoProduto = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator(
    (input: {
      id: string;
      descricao: string;
      comoEFeito: string;
      cuidados: string;
      perguntasFrequentes: string;
      variantes: VarianteDoProduto[];
    }) => {
      if (!uuid.test(String(input?.id ?? ""))) throw new Error("Produto inválido.");
      const variantes = (input.variantes ?? [])
        .map((v) => ({
          nome: texto(v.nome, 120),
          preco: Math.max(0, Number(v.preco) || 0),
          duracaoMinutos:
            v.duracaoMinutos && Number(v.duracaoMinutos) > 0
              ? Math.round(Number(v.duracaoMinutos))
              : null,
        }))
        .filter((v) => v.nome)
        .slice(0, 30);
      for (const v of variantes) {
        if (!(v.preco > 0)) throw new Error(`A variação "${v.nome}" precisa de preço.`);
      }
      return {
        id: input.id,
        descricao: texto(input.descricao, 2000),
        comoEFeito: texto(input.comoEFeito, 2000),
        cuidados: texto(input.cuidados, 1500),
        perguntasFrequentes: texto(input.perguntasFrequentes, 3000),
        variantes,
      };
    },
  )
  .handler(async ({ data, context }) => {
    const supabase: any = context.supabase;
    const { data: atualizado, error } = await supabase
      .from("clinic_procedures")
      .update({
        descricao: data.descricao || null,
        como_e_feito: data.comoEFeito || null,
        cuidados: data.cuidados || null,
        perguntas_frequentes: data.perguntasFrequentes || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("owner_id", context.ownerId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!atualizado) throw new Error("Produto não encontrado.");

    // As variações são trocadas inteiras: a tela manda a lista como ficou.
    const { error: erroApagar } = await supabase
      .from("procedure_variants")
      .delete()
      .eq("procedure_id", data.id)
      .eq("owner_id", context.ownerId);
    if (erroApagar) throw new Error(erroApagar.message);
    if (data.variantes.length) {
      const { error: erroGravar } = await supabase.from("procedure_variants").insert(
        data.variantes.map((v, ordem) => ({
          owner_id: context.ownerId,
          procedure_id: data.id,
          nome: v.nome,
          preco: v.preco,
          duracao_minutos: v.duracaoMinutos,
          ordem,
        })),
      );
      if (erroGravar) throw new Error(erroGravar.message);
    }
    return { ok: true as const };
  });

/** Os produtos ativos, para escolher o item de uma oferta. */
export const produtosParaOferta = createServerFn({ method: "GET" })
  .middleware([exigeAgenteIa])
  .handler(async ({ context }) => {
    const supabase: any = context.supabase;
    const { data } = await supabase
      .from("clinic_procedures")
      .select("id, name, price")
      .eq("owner_id", context.ownerId)
      .eq("active", true)
      .order("name");
    return ((data ?? []) as any[]).map((p) => ({
      id: String(p.id),
      nome: String(p.name ?? ""),
      preco: Number(p.price ?? 0),
    }));
  });

/**
 * Cria uma promoção já com este produto, em rascunho, valendo por 30 dias.
 * A tela abre a oferta em seguida para ajustar preço e textos.
 */
export const criarOfertaDoProduto = createServerFn({ method: "POST" })
  .middleware([exigeAgenteIa])
  .inputValidator((input: { id: string }) => {
    if (!uuid.test(String(input?.id ?? ""))) throw new Error("Produto inválido.");
    return { id: input.id };
  })
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    const supabase: any = context.supabase;
    const { data: p } = await supabase
      .from("clinic_procedures")
      .select("id, name, price")
      .eq("id", data.id)
      .eq("owner_id", context.ownerId)
      .maybeSingle();
    if (!p) throw new Error("Produto não encontrado.");
    const hoje = new Date();
    const fim = new Date(hoje.getTime() + 30 * 86_400_000);
    const { data: nova, error } = await supabase
      .from("ofertas")
      .insert({
        owner_id: context.ownerId,
        tipo: "promocao",
        estado: "rascunho",
        nome: `Oferta · ${String(p.name).slice(0, 60)}`,
        inicio: localDateStr(hoje),
        fim: localDateStr(fim),
        para_quem: "paciente",
        itens: [
          {
            nome: String(p.name),
            precoVista: Number(p.price ?? 0) || null,
            parcelas: null,
            valorParcela: null,
            procedimentoId: String(p.id),
          },
        ],
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: String(nova.id) };
  });
