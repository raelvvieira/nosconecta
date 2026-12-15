/* eslint-disable @typescript-eslint/no-explicit-any -- linhas do banco */
import { createServerFn } from "@tanstack/react-start";
import { exigeConfiguracoes } from "@/lib/auth/area.middleware";
import {
  FORMATO_DA_FAXINA,
  INSTRUCAO_DA_FAXINA,
  gruposDaIa,
  listaParaIa,
  sugestoesPorRegra,
  type ItemDoGrupo,
  type ProdutoDaFaxina,
  type SugestaoNova,
} from "./faxina";

/**
 * A faxina dos produtos (16/12): gerar sugestões, listar, aplicar ou
 * descartar. Só o administrador — juntar e desativar mexe no que a agenda, o
 * financeiro e a assistente usam.
 */

function soAdministrador(context: { isAdmin?: boolean }) {
  if (!context.isAdmin) throw new Error("Só o administrador organiza os produtos.");
}

export interface ProdutoNaSugestao {
  id: string;
  nome: string;
  preco: number;
  usos: number;
  ativo: boolean;
}

export interface SugestaoDaFaxina {
  id: string;
  tipo: SugestaoNova["tipo"];
  titulo: string;
  motivo: string;
  quemSugeriu: "regra" | "ia";
  manterId: string | null;
  nome: string | null;
  itens: ItemDoGrupo[];
  desativar: string[];
  produtos: ProdutoNaSugestao[];
}

async function produtosComUso(supabase: any, ownerId: string, soAtivos: boolean) {
  let consulta = supabase
    .from("clinic_procedures")
    .select("id, name, price, duration_minutes, category, active")
    .eq("owner_id", ownerId)
    .order("name");
  if (soAtivos) consulta = consulta.eq("active", true);
  const [{ data: produtos, error }, { data: ags }, { data: aps }, { data: ts }, { data: vs }] =
    await Promise.all([
      consulta,
      supabase
        .from("appointments")
        .select("procedure_id")
        .eq("owner_id", ownerId)
        .not("procedure_id", "is", null),
      supabase
        .from("appointment_procedures")
        .select("procedure_id")
        .eq("owner_id", ownerId)
        .not("procedure_id", "is", null),
      supabase.from("treatment_items").select("procedure_id").not("procedure_id", "is", null),
      supabase
        .from("procedure_variants")
        .select("procedure_id")
        .eq("owner_id", ownerId)
        .eq("ativo", true),
    ]);
  if (error) throw new Error(error.message);
  const usos = new Map<string, number>();
  for (const r of [...(ags ?? []), ...(aps ?? []), ...(ts ?? [])] as any[]) {
    const k = String(r.procedure_id);
    usos.set(k, (usos.get(k) ?? 0) + 1);
  }
  const comVariacao = new Set(((vs ?? []) as any[]).map((v) => String(v.procedure_id)));
  return ((produtos ?? []) as any[]).map((p) => ({
    id: String(p.id),
    nome: String(p.name ?? "").trim(),
    preco: Number(p.price ?? 0),
    duracaoMinutos: p.duration_minutes ?? null,
    categoria: p.category ?? null,
    usos: usos.get(String(p.id)) ?? 0,
    temVariacoes: comVariacao.has(String(p.id)),
    ativo: p.active !== false,
  }));
}

export const sugestoesDaFaxina = createServerFn({ method: "GET" })
  .middleware([exigeConfiguracoes])
  .handler(async ({ context }): Promise<SugestaoDaFaxina[]> => {
    if (!context.isAdmin) return [];
    const supabase: any = context.supabase;
    const { data, error } = await supabase
      .from("produto_sugestoes")
      .select("*")
      .eq("owner_id", context.ownerId)
      .eq("estado", "pendente")
      .order("created_at");
    if (error) throw new Error(error.message);
    if (!data?.length) return [];
    const produtos = await produtosComUso(supabase, context.ownerId, false);
    const porId = new Map(produtos.map((p) => [p.id, p]));
    const ordem = { juntar: 0, repetido: 1, sem_preco: 2 } as const;
    return (data as any[])
      .map((s) => {
        const d = s.dados ?? {};
        const itens: ItemDoGrupo[] = Array.isArray(d.itens) ? d.itens : [];
        const desativar: string[] = Array.isArray(d.desativar) ? d.desativar : [];
        const ids = [
          ...new Set([d.manterId, ...itens.map((i) => i.id), ...desativar].filter(Boolean)),
        ];
        return {
          id: String(s.id),
          tipo: s.tipo,
          titulo: String(s.titulo ?? ""),
          motivo: String(s.motivo ?? ""),
          quemSugeriu: s.quem_sugeriu === "ia" ? "ia" : "regra",
          manterId: d.manterId ?? null,
          nome: d.nome ?? null,
          itens,
          desativar,
          produtos: ids
            .map((id) => porId.get(String(id)))
            .filter(Boolean)
            .map((p) => ({
              id: p!.id,
              nome: p!.nome,
              preco: p!.preco,
              usos: p!.usos,
              ativo: p!.ativo,
            })),
        } as SugestaoDaFaxina;
      })
      .sort((a, b) => ordem[a.tipo] - ordem[b.tipo]);
  });

/**
 * Lê a base e grava sugestões novas no lugar das pendentes. As regras sempre
 * rodam; a IA, quando há chave e modelo.
 */
export const gerarSugestoesDaFaxina = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .handler(async ({ context }) => {
    soAdministrador(context);
    const supabase: any = context.supabase;
    const produtos: ProdutoDaFaxina[] = await produtosComUso(supabase, context.ownerId, true);
    const porRegra = sugestoesPorRegra(produtos);

    // Os que já entraram numa sugestão de regra não vão para a IA de novo.
    const jaSugeridos = new Set<string>();
    for (const s of porRegra) {
      for (const id of [s.dados.manterId, ...(s.dados.desativar ?? [])])
        if (id) jaSugeridos.add(id);
    }

    let daIa: SugestaoNova[] = [];
    let avisoDaIa: string | null = null;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: agente } = await (supabaseAdmin as any)
        .from("ai_agents")
        .select("api_key, model")
        .eq("owner_id", context.ownerId)
        .maybeSingle();
      const propria = String(agente?.api_key ?? "").trim();
      const chave = propria || process.env.OPENAI_API_KEY || "";
      const modelo =
        String(agente?.model ?? "").trim() ||
        (propria ? "" : (process.env.OPENAI_MODELO_PADRAO ?? "").trim());
      const candidatos = produtos.filter((p) => !jaSugeridos.has(p.id) && p.preco > 0);
      if (!chave || !modelo) {
        avisoDaIa = "Sem chave da IA: só as sugestões por regra.";
      } else if (candidatos.length >= 2) {
        const { texto, porCodigo } = listaParaIa(candidatos);
        const corpo = (limite: "max_completion_tokens" | "max_tokens") => ({
          model: modelo,
          messages: [
            { role: "system", content: INSTRUCAO_DA_FAXINA },
            { role: "user", content: `LISTA:\n${texto}` },
          ],
          response_format: {
            type: "json_schema",
            json_schema: { name: "faxina_de_produtos", strict: true, schema: FORMATO_DA_FAXINA },
          },
          [limite]: 12000,
        });
        const postar = async (limite: "max_completion_tokens" | "max_tokens") => {
          const res = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${chave}` },
            body: JSON.stringify(corpo(limite)),
            signal: AbortSignal.timeout(120_000),
          });
          const json: any = await res.json().catch(() => null);
          return { res, json };
        };
        let { res, json } = await postar("max_completion_tokens");
        if (
          !res.ok &&
          /max_tokens|max_completion_tokens/i.test(String(json?.error?.message ?? ""))
        ) {
          ({ res, json } = await postar("max_tokens"));
        }
        if (!res.ok) {
          avisoDaIa = `A IA não respondeu: ${String(json?.error?.message ?? res.status).slice(0, 160)}`;
        } else {
          const conteudo = String(json?.choices?.[0]?.message?.content ?? "");
          daIa = gruposDaIa(JSON.parse(conteudo || "{}"), porCodigo, jaSugeridos);
          const u = json?.usage ?? {};
          await supabase
            .from("ai_uso")
            .insert({
              owner_id: context.ownerId,
              modelo,
              para: "faxina-de-produtos",
              tokens_entrada: Number(u.prompt_tokens ?? 0),
              tokens_cache: Number(u.prompt_tokens_details?.cached_tokens ?? 0),
              tokens_saida: Number(u.completion_tokens ?? 0),
            })
            .then(undefined, (e: unknown) => console.error("[faxina] consumo não gravado:", e));
        }
      }
    } catch (e) {
      avisoDaIa = `A IA não respondeu: ${(e as Error).message.slice(0, 160)}`;
    }

    const todas = [...daIa, ...porRegra];
    const { error: erroApagar } = await supabase
      .from("produto_sugestoes")
      .delete()
      .eq("owner_id", context.ownerId)
      .eq("estado", "pendente");
    if (erroApagar) throw new Error(erroApagar.message);
    if (todas.length) {
      const { error } = await supabase.from("produto_sugestoes").insert(
        todas.map((s) => ({
          owner_id: context.ownerId,
          tipo: s.tipo,
          titulo: s.titulo,
          motivo: s.motivo,
          dados: s.dados,
          quem_sugeriu: s.quemSugeriu,
        })),
      );
      if (error) throw new Error(error.message);
    }
    return { total: todas.length, daIa: daIa.length, avisoDaIa };
  });

export const decidirSugestao = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator(
    (input: {
      id: string;
      acao: "aplicar" | "descartar";
      /** Juntar: o nome final e os nomes das variações, como ficaram na tela. */
      nome?: string;
      itens?: ItemDoGrupo[];
    }) => {
      if (!/^[0-9a-f-]{36}$/i.test(String(input?.id ?? ""))) throw new Error("Sugestão inválida.");
      return {
        id: input.id,
        acao: input.acao === "aplicar" ? ("aplicar" as const) : ("descartar" as const),
        nome: String(input.nome ?? "")
          .trim()
          .slice(0, 120),
        itens: (input.itens ?? []).map((i) => ({
          id: String(i.id),
          variacao: String(i.variacao ?? "")
            .trim()
            .slice(0, 120),
        })),
      };
    },
  )
  .handler(async ({ data, context }) => {
    soAdministrador(context);
    const supabase: any = context.supabase;
    const { data: s } = await supabase
      .from("produto_sugestoes")
      .select("*")
      .eq("id", data.id)
      .eq("owner_id", context.ownerId)
      .eq("estado", "pendente")
      .maybeSingle();
    if (!s) throw new Error("Sugestão não encontrada ou já decidida.");

    if (data.acao === "aplicar") {
      const d = s.dados ?? {};
      if (s.tipo === "juntar") await juntar(supabase, context.ownerId, d, data);
      const desativar: string[] = (Array.isArray(d.desativar) ? d.desativar : []).filter(
        (id: string) => id !== d.manterId,
      );
      if (desativar.length) {
        const { error } = await supabase
          .from("clinic_procedures")
          .update({ active: false, updated_at: new Date().toISOString() })
          .eq("owner_id", context.ownerId)
          .in("id", desativar);
        if (error) throw new Error(error.message);
      }
    }

    const { error } = await supabase
      .from("produto_sugestoes")
      .update({
        estado: data.acao === "aplicar" ? "aplicada" : "descartada",
        decidida_em: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

/**
 * Juntar: o produto que fica ganha o nome novo e uma variação por item, com
 * o preço e a duração que cada item tinha. As variações que ele já tinha
 * continuam, na frente. Se ele não tinha descrição, herda a do primeiro item
 * que tinha.
 */
async function juntar(
  supabase: any,
  ownerId: string,
  d: any,
  pedido: { nome: string; itens: ItemDoGrupo[] },
) {
  const manterId = String(d.manterId ?? "");
  const originais: ItemDoGrupo[] = Array.isArray(d.itens) ? d.itens : [];
  if (!manterId || originais.length < 2) throw new Error("Sugestão incompleta.");
  // A tela pode ter renomeado as variações, mas não troca os produtos.
  const nomes = new Map(pedido.itens.map((i) => [i.id, i.variacao]));
  const itens = originais.map((i) => ({ id: i.id, variacao: nomes.get(i.id) || i.variacao }));

  const ids = itens.map((i) => i.id);
  const [{ data: produtos }, { data: existentes }] = await Promise.all([
    supabase.from("clinic_procedures").select("*").eq("owner_id", ownerId).in("id", ids),
    supabase
      .from("procedure_variants")
      .select("nome, preco, duracao_minutos, ordem")
      .eq("owner_id", ownerId)
      .eq("procedure_id", manterId)
      .eq("ativo", true)
      .order("ordem"),
  ]);
  const porId = new Map(((produtos ?? []) as any[]).map((p) => [String(p.id), p]));
  const fica = porId.get(manterId);
  if (!fica) throw new Error("O produto que fica não existe mais.");

  const variantes = [
    ...((existentes ?? []) as any[]).map((v) => ({
      nome: String(v.nome),
      preco: Number(v.preco),
      duracao_minutos: v.duracao_minutos ?? null,
    })),
    ...itens
      .map((i) => ({ i, p: porId.get(i.id) }))
      .filter((x) => x.p && Number(x.p.price) > 0)
      .map(({ i, p }) => ({
        nome: i.variacao,
        preco: Number(p.price),
        duracao_minutos: p.duration_minutes ?? null,
      })),
  ];
  if (!variantes.length) throw new Error("Nenhum item do grupo tem preço.");
  const precos = variantes.map((v) => v.preco);
  const menor = Math.min(...precos);
  const doador = itens.map((i) => porId.get(i.id)).find((p) => p?.descricao || p?.como_e_feito);

  const { error: erroProduto } = await supabase
    .from("clinic_procedures")
    .update({
      name: pedido.nome || d.nome || fica.name,
      price: menor,
      // Com preços diferentes, o do produto é o mínimo: "a partir de".
      price_from: new Set(precos).size > 1,
      descricao: fica.descricao ?? doador?.descricao ?? null,
      como_e_feito: fica.como_e_feito ?? doador?.como_e_feito ?? null,
      cuidados: fica.cuidados ?? doador?.cuidados ?? null,
      perguntas_frequentes: fica.perguntas_frequentes ?? doador?.perguntas_frequentes ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", manterId)
    .eq("owner_id", ownerId);
  if (erroProduto) throw new Error(erroProduto.message);

  const { error: erroApagar } = await supabase
    .from("procedure_variants")
    .delete()
    .eq("owner_id", ownerId)
    .eq("procedure_id", manterId);
  if (erroApagar) throw new Error(erroApagar.message);
  const { error: erroGravar } = await supabase.from("procedure_variants").insert(
    variantes.map((v, ordem) => ({
      owner_id: ownerId,
      procedure_id: manterId,
      nome: v.nome,
      preco: v.preco,
      duracao_minutos: v.duracao_minutos,
      ordem,
    })),
  );
  if (erroGravar) throw new Error(erroGravar.message);
}
