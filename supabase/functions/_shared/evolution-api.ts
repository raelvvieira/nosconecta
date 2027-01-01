// A porta para a Evolution própria: credenciais e chamada HTTP, num lugar só.
//
// Nasceu dentro de `wa-conexao/index.ts`, quando só ela falava com a
// Evolution. Agora o envio de mensagem também fala — e duas cópias da mesma
// leitura de segredo divergem em silêncio: uma ganha um timeout novo, a outra
// não; uma trata o erro da Evolution, a outra devolve "[object Object]".
//
// O `supabase` entra sempre como parâmetro, nunca por closure de módulo: este
// arquivo é importado por mais de uma Edge Function e cada uma tem o seu.

import { type EscolhaDaConexao, conexaoQueAtende } from "./evolution-rota.ts";
import { idDaConversa, marcaDaConversa, unidadeDaConversa } from "./conversa-por-numero.ts";

const BASE = (Deno.env.get("EVOLUTION_API_URL") ?? "").replace(/\/+$/, "");
const CHAVE = Deno.env.get("EVOLUTION_API_KEY") ?? "";

export const FALTA_CONFIGURAR =
  "A conexão própria de WhatsApp ainda não foi configurada. " +
  "Faltam EVOLUTION_API_URL e EVOLUTION_API_KEY nos segredos.";

/** `true` quando os segredos existem — nenhuma chamada é feita. */
export function evolutionConfigurada(): boolean {
  return Boolean(BASE && CHAVE);
}

export async function evolutionFetch(
  caminho: string,
  init: RequestInit = {},
  timeoutMs = 25_000,
): Promise<any> {
  if (!evolutionConfigurada()) throw new Error(FALTA_CONFIGURAR);
  const res = await fetch(`${BASE}${caminho}`, {
    ...init,
    headers: { apikey: CHAVE, "content-type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    // A mensagem da Evolution vem em formatos diferentes conforme o erro.
    const detalhe = json?.response?.message ?? json?.message ?? json?.error ?? `HTTP ${res.status}`;
    const erro = new Error(typeof detalhe === "string" ? detalhe : JSON.stringify(detalhe));
    (erro as any).status = res.status;
    throw erro;
  }
  return json;
}

/**
 * A conexão que atende esta clínica.
 *
 * Pergunta ao ESTADO, não a uma bandeira de configuração: `status` é escrito
 * pelo `wa-webhook` no evento `connection.update` e pela `wa-conexao` a cada
 * consulta. Voltar atrás, se a conexão der problema, é desconectar o número —
 * não um deploy.
 *
 * Traz TODAS as abertas, e não a mais recente: a regra de qual delas atende
 * mora em `evolution-rota.ts`, que é pura e tem teste. Pegar a mais recente
 * aqui seria justamente o engano que aquele arquivo existe para impedir — o
 * chip de teste é, por definição, o que acabou de ser pareado.
 */
export async function conexaoParaEnviar(
  supabase: any,
  ownerId: string,
  /** A unidade de quem vai receber. Ver `conexaoQueAtende`. */
  unidade?: string | null,
): Promise<EscolhaDaConexao> {
  if (!evolutionConfigurada()) {
    return { instancia: null, motivo: "nenhuma conexão aberta" };
  }

  const { data, error } = await supabase
    .from("wa_instances")
    .select("instance_name, phone_e164, unit_id")
    .eq("owner_id", ownerId)
    .eq("status", "open");
  if (error) {
    // Não dá para saber o que está conectado. Tratar como "nenhuma" e não
    // mandar: o erro aparece na fila, com motivo. Chutar aqui mandaria pela
    // instância errada.
    console.warn("[evolution-api] não deu para ler wa_instances:", error.message);
    return { instancia: null, motivo: "nenhuma conexão aberta" };
  }

  return conexaoQueAtende(
    (data ?? []).map((linha: any) => ({
      instancia: String(linha.instance_name ?? ""),
      telefone: linha.phone_e164 ?? null,
      unidade: linha.unit_id ?? null,
    })),
    unidade,
    unidade ? null : (await unidadesDaClinica(supabase, ownerId)).principal,
  );
}

/** As unidades da clínica e qual é a principal. Erro de leitura vira "não
 *  sei": sem principal, a escolha volta à regra antiga, que nunca chuta. */
export async function unidadesDaClinica(
  supabase: any,
  ownerId: string,
): Promise<{ principal: string | null; todas: string[] }> {
  const { data, error } = await supabase
    .from("clinic_units")
    .select("id, is_default")
    .eq("owner_id", ownerId);
  if (error || !data) return { principal: null, todas: [] };
  const todas = data.map((u: any) => String(u.id));
  const principal = data.find((u: any) => u.is_default)?.id ?? null;
  return { principal: principal ? String(principal) : null, todas };
}

/**
 * A conexão que responde ESTA conversa: o número que ela usou.
 *
 * Ver `conversa-por-numero.ts`. Conversa com marca de uma unidade que não
 * existe mais não sai por número nenhum.
 */
export async function conexaoDaConversa(
  supabase: any,
  ownerId: string,
  conversationId: string | null | undefined,
): Promise<EscolhaDaConexao> {
  // Sem marca: a conversa é do número principal — e a escolha "sem unidade"
  // já resolve isso, inclusive para clínica que nunca marcou unidade em
  // número nenhum (lá, exigir a unidade travaria tudo).
  if (!marcaDaConversa(conversationId)) return conexaoParaEnviar(supabase, ownerId, null);
  const { principal, todas } = await unidadesDaClinica(supabase, ownerId);
  const unidade = unidadeDaConversa(conversationId, todas, principal);
  if (!unidade) return { instancia: null, motivo: "nenhuma conexão aberta nesta unidade" };
  return conexaoParaEnviar(supabase, ownerId, unidade);
}

/**
 * Como esta instância marca as conversas dela.
 *
 * Quem RECEBE o evento (webhook) e quem acabou de ENVIAR (o espelho) sabem a
 * instância, não a unidade: é a unidade da instância que diz se o id da
 * conversa ganha marca. Instância sem unidade, ou da principal: sem marca.
 */
export async function marcadorDaInstancia(
  supabase: any,
  ownerId: string,
  instancia: string,
): Promise<{ marcar: (jid: string) => string; unidade: string | null }> {
  const [{ data }, { principal }] = await Promise.all([
    supabase
      .from("wa_instances")
      .select("unit_id")
      .eq("owner_id", ownerId)
      .eq("instance_name", instancia)
      .maybeSingle(),
    unidadesDaClinica(supabase, ownerId),
  ]);
  const unidade = data?.unit_id ? String(data.unit_id) : null;
  return { marcar: (jid: string) => idDaConversa(jid, unidade, principal), unidade };
}

/** A escolha para um alvo de envio: o número da conversa, ou o da unidade
 *  informada, ou o principal. */
export async function conexaoDoAlvo(
  supabase: any,
  ownerId: string,
  alvo: { conversation_id?: string | null; unidade?: string | null },
): Promise<EscolhaDaConexao> {
  if (alvo.conversation_id && marcaDaConversa(alvo.conversation_id)) {
    return conexaoDaConversa(supabase, ownerId, alvo.conversation_id);
  }
  if (!alvo.unidade) return conexaoParaEnviar(supabase, ownerId, null);
  // Lembrete, recibo: a unidade é de quem recebe, não de uma conversa. Unidade
  // ainda sem número próprio fala pelo principal — é como sempre foi, e é
  // melhor que o lembrete não sair.
  //
  // Unidade que TEM número não cai no principal (01/01): a clínica pediu que
  // tudo de Porto Alegre saia pelo número de lá. A conexão oscila por segundos
  // e volta sozinha, então espera-se um pouco antes de desistir; se não voltar,
  // o envio falha com o motivo em vez de sair pelo número da outra cidade.
  for (let tentativa = 0; ; tentativa++) {
    const daUnidade = await conexaoParaEnviar(supabase, ownerId, alvo.unidade);
    if (daUnidade.instancia || daUnidade.motivo !== "nenhuma conexão aberta nesta unidade") {
      return daUnidade;
    }
    const { data: propria, error } = await supabase
      .from("wa_instances")
      .select("phone_e164")
      .eq("owner_id", ownerId)
      .eq("unit_id", alvo.unidade)
      .not("phone_e164", "is", null)
      .limit(1);
    if (!error && !propria?.length) break;
    if (error || tentativa >= 3) return daUnidade;
    await new Promise((r) => setTimeout(r, 4_000));
  }
  return conexaoParaEnviar(supabase, ownerId, null);
}

/** O nome da instância conectada, ou `null`. Para quem só precisa saber se há
 *  uma — o estado da tela, por exemplo — e não vai enviar nada. */
export async function instanciaConectada(supabase: any, ownerId: string): Promise<string | null> {
  return (await conexaoParaEnviar(supabase, ownerId)).instancia;
}
