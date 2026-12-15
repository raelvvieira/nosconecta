/**
 * A parte com banco e IA dos avisos de atualização dos produtos. As regras
 * moram em `atualizacao-de-produtos.ts`.
 */
import { chamarModelo } from "./modelo-de-atendimento.ts";
import { anotarConsumo } from "./consumo-da-ia.ts";
import type { ProdutoDoCatalogo } from "./catalogo-de-produtos.ts";
import {
  FORMATO_DAS_ATUALIZACOES,
  INSTRUCAO_DAS_ATUALIZACOES,
  ROTULO_DO_CAMPO,
  atualizacoesConferidas,
  listaDosProdutos,
} from "./atualizacao-de-produtos.ts";
import { semDadosPessoais } from "./leitura-da-conversa.ts";

export async function procurarAtualizacoes(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  agente: {
    owner_id: string;
    api_key: string | null;
    model: string | null;
    modelo_rotinas?: string | null;
  },
  catalogo: ProdutoDoCatalogo[],
  trechos: string[],
  conversa: { fone: string; conversationId: string | null },
): Promise<number> {
  if (!trechos.length || !catalogo.length) return 0;
  const ownerId = agente.owner_id;
  const { texto, porCodigo } = listaDosProdutos(catalogo);
  const limpos = trechos.map(semDadosPessoais);
  const resposta = await chamarModelo({
    chave: agente.api_key,
    modelo: agente.modelo_rotinas?.trim() || agente.model,
    instrucao: INSTRUCAO_DAS_ATUALIZACOES,
    pergunta: `PRODUTOS:\n${texto}\n\nMENSAGENS DA EQUIPE:\n${limpos.map((t, i) => `[${i + 1}] ${t}`).join("\n\n")}`,
    maxTokens: 2500,
    formato: FORMATO_DAS_ATUALIZACOES,
    nomeDoFormato: "atualizacoes_de_produtos",
    anotarUso: (u) => void anotarConsumo(supabase, ownerId, "lead", u),
  });
  const achadas = atualizacoesConferidas(JSON.parse(resposta || "{}"), limpos, porCodigo);
  let novas = 0;
  for (const a of achadas) {
    const { data: existente } = await supabase
      .from("produto_atualizacoes")
      .select("id")
      .eq("owner_id", ownerId)
      .eq("procedure_id", a.produtoId)
      .eq("campo", a.campo)
      .eq("estado", "pendente")
      .maybeSingle();
    const linha = {
      valor_atual: a.valorAtual,
      valor_sugerido: a.valorSugerido,
      evidencia: a.evidencia,
      fone: conversa.fone,
      conversation_id: conversa.conversationId,
      updated_at: new Date().toISOString(),
    };
    if (existente) {
      // A mais nova substitui a pendente do mesmo produto e campo.
      await supabase.from("produto_atualizacoes").update(linha).eq("id", existente.id);
      continue;
    }
    const { error } = await supabase.from("produto_atualizacoes").insert({
      ...linha,
      owner_id: ownerId,
      procedure_id: a.produtoId,
      campo: a.campo,
    });
    if (error) {
      console.warn("[atualizacoes] não gravou:", error.message);
      continue;
    }
    novas++;
    await supabase.from("clinic_notifications").insert({
      owner_id: ownerId,
      kind: "produto_atualizacao",
      title: `Atualização sugerida em "${a.produto}"`,
      body:
        a.campo === "preco"
          ? "A equipe passou um preço diferente do cadastrado. Revise para a IA usar."
          : `A equipe explicou ${ROTULO_DO_CAMPO[a.campo]} numa conversa. Revise para a IA usar.`,
      url: "/configuracoes?section=procedures",
    });
  }
  return novas;
}
