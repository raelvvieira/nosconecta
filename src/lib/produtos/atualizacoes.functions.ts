/* eslint-disable @typescript-eslint/no-explicit-any -- linhas do banco */
import { createServerFn } from "@tanstack/react-start";
import { exigeConfiguracoes } from "@/lib/auth/area.middleware";

/**
 * Os avisos de atualização dos produtos (16/12): o que a Leitura percebeu nas
 * mensagens da equipe. Só o administrador vê e decide.
 */

export type CampoDoProduto =
  | "preco"
  | "descricao"
  | "como_e_feito"
  | "cuidados"
  | "perguntas_frequentes";

export interface AtualizacaoDoProduto {
  id: string;
  produtoId: string;
  produto: string;
  campo: CampoDoProduto;
  valorAtual: string | null;
  valorSugerido: string;
  evidencia: string;
  criadaEm: string;
}

const COLUNA: Record<CampoDoProduto, string> = {
  preco: "price",
  descricao: "descricao",
  como_e_feito: "como_e_feito",
  cuidados: "cuidados",
  perguntas_frequentes: "perguntas_frequentes",
};

export const listarAtualizacoes = createServerFn({ method: "GET" })
  .middleware([exigeConfiguracoes])
  .handler(async ({ context }): Promise<AtualizacaoDoProduto[]> => {
    if (!context.isAdmin) return [];
    const supabase: any = context.supabase;
    const { data, error } = await supabase
      .from("produto_atualizacoes")
      .select(
        "id, procedure_id, campo, valor_atual, valor_sugerido, evidencia, created_at, clinic_procedures(name)",
      )
      .eq("owner_id", context.ownerId)
      .eq("estado", "pendente")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return ((data ?? []) as any[]).map((r) => ({
      id: String(r.id),
      produtoId: String(r.procedure_id),
      produto: String(r.clinic_procedures?.name ?? "Produto"),
      campo: r.campo,
      valorAtual: r.valor_atual ?? null,
      valorSugerido: String(r.valor_sugerido ?? ""),
      evidencia: String(r.evidencia ?? ""),
      criadaEm: String(r.created_at),
    }));
  });

export const decidirAtualizacao = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator((input: { id: string; acao: "aceitar" | "descartar"; valor?: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(String(input?.id ?? ""))) throw new Error("Aviso inválido.");
    return {
      id: input.id,
      acao: input.acao === "aceitar" ? ("aceitar" as const) : ("descartar" as const),
      valor: String(input.valor ?? "")
        .trim()
        .slice(0, 3000),
    };
  })
  .handler(async ({ data, context }) => {
    if (!context.isAdmin) throw new Error("Só o administrador atualiza os produtos.");
    const supabase: any = context.supabase;
    const { data: a } = await supabase
      .from("produto_atualizacoes")
      .select("id, procedure_id, campo, valor_sugerido")
      .eq("id", data.id)
      .eq("owner_id", context.ownerId)
      .eq("estado", "pendente")
      .maybeSingle();
    if (!a) throw new Error("Aviso não encontrado ou já decidido.");

    if (data.acao === "aceitar") {
      const campo = a.campo as CampoDoProduto;
      const bruto = data.valor || String(a.valor_sugerido ?? "");
      let valor: string | number = bruto;
      if (campo === "preco") {
        const n = Number(bruto.replace(/\./g, "").replace(",", "."));
        const direto = Number(bruto);
        valor = Number.isFinite(direto) && direto > 0 ? direto : n;
        if (!Number.isFinite(valor) || valor <= 0) throw new Error("Preço inválido.");
      } else if (!bruto) {
        throw new Error("O texto está vazio.");
      }
      const { error } = await supabase
        .from("clinic_procedures")
        .update({ [COLUNA[campo]]: valor, updated_at: new Date().toISOString() })
        .eq("id", a.procedure_id)
        .eq("owner_id", context.ownerId);
      if (error) throw new Error(error.message);
    }

    const { error } = await supabase
      .from("produto_atualizacoes")
      .update({
        estado: data.acao === "aceitar" ? "aceita" : "descartada",
        decidida_em: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
