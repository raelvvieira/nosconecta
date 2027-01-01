import { createServerFn } from "@tanstack/react-start";
import { requireClinicMembership } from "@/lib/auth/clinic-context.middleware";
import { exigeAtendimentos } from "@/lib/auth/area.middleware";
import { horaEDia } from "@/lib/atendimentos/painel/metricas";
import { avaliarConexao, type AvisoDaConexao } from "@/lib/atendimentos/saude-da-conexao";
import { erroDaEdgeFunction } from "@/lib/atendimentos/erro-de-edge-function";

/**
 * A conexão de WhatsApp na Evolution própria.
 *
 * Separado de `atendimentos.functions.ts` de propósito: aquele arquivo fala
 * com o CRM, este fala com a nossa Evolution. Enquanto a virada não acontece
 * os dois existem lado a lado, e misturá-los faria uma tela mostrar o estado
 * de uma conexão achando que é o da outra.
 */

export interface ConexaoPropria {
  instancia: string;
  /** `open` conectado, `connecting` esperando o QR, `close` desconectado. */
  estado: "open" | "connecting" | "close";
  telefone: string | null;
  conectadoEm: string | null;
  /** Último evento recebido — o sinal de vida da conexão. */
  ultimoEvento: string | null;
}

/**
 * A unidade do número (28/12): cada unidade pode ter o seu. Sem unidade, o
 * número principal — o de sempre.
 *
 * Só administrador mexe no número de OUTRA unidade: conectar um número é
 * decidir por onde a clínica fala com pacientes, e desconectar derruba o
 * atendimento da unidade inteira.
 */
type ComUnidade = { unidade?: string | null } | undefined;
const lerUnidade = (input: ComUnidade) => ({
  unidade: typeof input?.unidade === "string" && input.unidade ? input.unidade : null,
});
function unidadePermitida(context: { isAdmin: boolean }, unidade: string | null): string | null {
  if (unidade && !context.isAdmin) {
    throw new Error("Só administradores mexem no número de uma unidade.");
  }
  return unidade;
}

export interface QrDaConexao {
  instancia: string;
  estado: string;
  /** Já pronto para a tag `img`, com o prefixo `data:` quando necessário. */
  qr: string | null;
  /** Código de pareamento, para quem prefere digitar a escanear. */
  codigo?: string | null;
}

async function chamar(
  ownerId: string,
  action: string,
  unidade: string | null = null,
): Promise<any> {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY ausentes");

  const res = await fetch(`${url}/functions/v1/wa-conexao`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${serviceKey}` },
    body: JSON.stringify({ ownerId, action, unidade }),
    signal: AbortSignal.timeout(30_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw erroDaEdgeFunction("wa-conexao", res.status, json);
  return json;
}

export const getConexaoPropria = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator(lerUnidade)
  .handler(async ({ data, context }): Promise<ConexaoPropria | null> => {
    // Ver se está conectado não é mexer no número: quem atende precisa saber.
    const { unidade } = data;
    // Consulta de estado é informativa: se a Evolution estiver fora do ar,
    // devolvemos nulo e a tela mostra "não foi possível verificar" em vez de
    // apagar a página inteira com um erro.
    try {
      const json = await chamar(context.ownerId, "status", unidade);
      return {
        instancia: json.instancia,
        estado: json.estado,
        telefone: json.telefone ?? null,
        conectadoEm: json.conectadoEm ?? null,
        ultimoEvento: json.ultimoEvento ?? null,
      };
    } catch (e) {
      console.warn("[getConexaoPropria] indisponível:", e);
      return null;
    }
  });

export const gerarQrDaConexao = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator(lerUnidade)
  .handler(async ({ data, context }): Promise<QrDaConexao> => {
    const json = await chamar(context.ownerId, "qrcode", unidadePermitida(context, data.unidade));
    return {
      instancia: json.instancia,
      estado: json.estado,
      qr: json.qr ?? null,
      codigo: json.codigo ?? null,
    };
  });

export const desconectarConexaoPropria = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator(lerUnidade)
  .handler(async ({ data, context }) => {
    await chamar(context.ownerId, "desconectar", unidadePermitida(context, data.unidade));
    return { ok: true };
  });

/**
 * Reiniciar a instância do WhatsApp sem desconectar o número. Só
 * administrador: derrubar a conexão por alguns segundos afeta a clínica toda.
 */
export const reiniciarConexaoPropria = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator(lerUnidade)
  .handler(async ({ data, context }): Promise<{ ok: true; estado: ConexaoPropria["estado"] }> => {
    if (!context.isAdmin) throw new Error("Apenas administradores podem reiniciar a conexão.");
    const json = await chamar(context.ownerId, "reiniciar", data.unidade);
    return { ok: true, estado: json.estado ?? "close" };
  });

export interface ResultadoDaAtualizacao {
  ok: boolean;
  motivo?: string;
  /** Quantas mensagens faltavam e foram gravadas no espelho. */
  gravadas?: number;
  /** Das gravadas, quantas são de pacientes (recebidas). */
  recebidas?: number;
  encontradas?: number;
  falhas?: number;
  /** Parou por tempo: vale rodar de novo. */
  incompleto?: boolean;
}

/**
 * "Atualizar conversas": busca na conexão do WhatsApp as mensagens das últimas
 * horas que não chegaram ao sistema e grava as que faltam. Só o espelho — não
 * avisa nem aciona a assistente, porque são mensagens antigas.
 */
export const atualizarConversas = createServerFn({ method: "POST" })
  .middleware([exigeAtendimentos])
  .inputValidator((input: { horas?: number } | undefined) => ({
    horas: Math.min(168, Math.max(1, Number(input?.horas) || 48)),
  }))
  .handler(async ({ data, context }): Promise<ResultadoDaAtualizacao> => {
    const { callEdgeFunction } = await import("@/lib/atendimentos/atendimentos.functions");
    return (await callEdgeFunction("wa-ressincronizar", {
      ownerId: context.ownerId,
      horas: data.horas,
    })) as ResultadoDaAtualizacao;
  });

/**
 * O aviso de saúde da conexão: desconectada, ou "aberta" mas sem receber nada
 * há horas em horário comercial. `null` = tudo certo (ou a pessoa não é da
 * área de atendimentos: aí não há o que avisar a ela).
 */
export const getAvisoDaConexao = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .handler(async ({ context }): Promise<AvisoDaConexao | null> => {
    const { podeVerArea } = await import("@/lib/auth/niveis-de-acesso");
    if (!podeVerArea(context.memberRole, "atendimentos", null, context.acessosExtras)) return null;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const adm: any = supabaseAdmin;
    const [{ data: instancias }, { data: ultima }] = await Promise.all([
      adm
        .from("wa_instances")
        .select("status, phone_e164, updated_at")
        .eq("owner_id", context.ownerId),
      adm
        .from("wa_messages")
        .select("sent_at")
        .eq("owner_id", context.ownerId)
        .eq("from_me", false)
        .like("crm_conversation_id", "%@s.whatsapp.net")
        .order("sent_at", { ascending: false })
        .limit(1),
    ]);
    const lista = (instancias ?? []) as {
      status: string | null;
      phone_e164: string | null;
      updated_at: string | null;
    }[];
    // Só conta a conexão que já teve um número: instância criada e nunca
    // conectada não é defeito.
    const usadas = lista.filter((i) => i.phone_e164);
    const agora = Date.now();
    // O WhatsApp oscila: a conexão passa alguns segundos em "connecting" e
    // volta sozinha, e o aviso de "desconectado" acendia com a conexão de pé
    // (11/12). Só conta como desconectado depois de 10 minutos sem voltar.
    const TOLERANCIA_MS = 10 * 60_000;
    const aberta = (i: (typeof usadas)[number]) =>
      i.status === "open" || (!!i.updated_at && agora - Date.parse(i.updated_at) < TOLERANCIA_MS);
    const status = usadas.length
      ? // Basta UM número parado para avisar: os pacientes dele estão sem resposta.
        usadas.every(aberta)
        ? "open"
        : (usadas.find((i) => !aberta(i))?.status ?? "close")
      : null;
    const { hora, dia } = horaEDia(agora);
    return avaliarConexao({
      status,
      ultimaRecebida: ultima?.[0]?.sent_at ? Date.parse(ultima[0].sent_at) : null,
      agora,
      hora,
      diaDaSemana: dia,
    });
  });
