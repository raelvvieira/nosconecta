// Envio de push para os aparelhos de uma clínica, respeitando as
// preferências por tipo.
//
// Fica em _shared (e não dentro de push-send) porque o cron de conversas
// também precisa enviar — e importar de uma function que tem `Deno.serve` no
// topo subiria um segundo servidor junto.
import { sendPush, type PushSubscriptionRecord } from "./webpush.ts";

const PREFERENCE_COLUMN = {
  whatsapp_message: "whatsapp_message",
  daily_agenda: "daily_agenda",
  appointment_reply: "appointment_reply",
  deal_result: "deal_result",
  // Push disparado por uma automação personalizada. Tipo próprio, e não
  // reaproveitando um dos quatro acima, pra que a preferência de
  // "resultado de negociação" não controle silenciosamente algo que a
  // clínica configurou noutro lugar.
  automation: "automation",
  // A Luna encaminhou uma dúvida e está esperando alguém confirmar. Tipo
  // próprio, e não reaproveitando `whatsapp_message`, pela mesma razão do
  // `automation` acima: quem desliga o aviso de mensagem nova porque o celular
  // vibra demais não está pedindo para deixar de saber que a Luna travou numa
  // pergunta. Entre 28/09 e 15/10 ela encaminhou 50 dúvidas e nenhuma chegou a
  // ninguém.
  luna_duvida: "luna_duvida",
  // O relatório semanal do Olho de Deus ficou pronto. Tipo próprio pela mesma
  // razão dos dois acima — e porque um relatório que ninguém sabe que chegou é
  // a mesma falha das dúvidas que a Luna encaminhava para o vazio.
  olho_relatorio: "olho_relatorio",
  // A assistente chegou a 80% ou a 100% das conversas do mês. Usa a mesma
  // preferência das dúvidas da Luna ("avisos da assistente"): quem quer saber
  // que ela travou numa pergunta quer saber também que ela parou de abrir
  // conversa nova.
  luna_franquia: "luna_duvida",
} as const;

export type PushType = keyof typeof PREFERENCE_COLUMN;

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export function vapidConfig(): VapidConfig | null {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT") ?? "mailto:contato@nosconecta.app";
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
}

async function wantsType(supabase: any, ownerId: string, type: PushType): Promise<boolean> {
  const { data } = await supabase
    .from("push_preferences")
    .select(PREFERENCE_COLUMN[type])
    .eq("owner_id", ownerId)
    .maybeSingle();
  // Sem linha = nunca configurou = recebe tudo, que é o mesmo default da
  // tabela. Os dois caminhos concordam.
  if (!data) return true;
  return (data as Record<string, boolean>)[PREFERENCE_COLUMN[type]] !== false;
}

export interface PushNotification {
  title: string;
  body: string;
  url?: string;
  /** A conversa de que o aviso fala. Com ela, só vibra o aparelho de quem pode
   *  ver essa conversa (nível e unidade) — o texto do paciente aparece na tela
   *  bloqueada. */
  soDaConversa?: string;
}

/** Pedido para o aviso também virar linha na caixa da clínica (o sino).
 *
 *  Opcional e explícito no ponto de chamada, e NÃO automático para todo push,
 *  por um motivo concreto: `push-poll-conversations` manda um push por mensagem
 *  de WhatsApp recebida. Ligado à caixa, ele afogaria o sino em minutos — e a
 *  conversa já é a caixa de entrada dela. */
export interface CaixaDeAvisos {
  /** Amarra o aviso ao agendamento, que é o que permite a etiqueta na agenda. */
  appointmentId?: string | null;
  patientId?: string | null;
  /** A conversa de que o aviso fala: dela sai a unidade. */
  conversationId?: string | null;
}

/** Grava o aviso na caixa da clínica.
 *
 *  Roda ANTES de qualquer verificação de push, e é isso que importa: sem VAPID,
 *  com o tipo desligado ou sem nenhum aparelho inscrito, `pushToOwner` retorna
 *  cedo — e era exatamente aí que o aviso sumia. A caixa é o registro durável;
 *  o push é só a tentativa de entrega.
 *
 *  A preferência de push não silencia a caixa de propósito: desligar o push diz
 *  "não vibre meu celular", não "esconda isso do sistema".
 *
 *  Falha nunca derruba o envio: o push é a parte que a pessoa está esperando. */
async function gravarNaCaixa(
  supabase: any,
  ownerId: string,
  type: PushType,
  notification: PushNotification,
  caixa: CaixaDeAvisos,
): Promise<void> {
  try {
    // Sem agendamento nem paciente, quem diz a unidade é a conversa. Com um
    // deles, o banco preenche sozinho (gatilho `aviso_herda_unidade`).
    const conversa = caixa.conversationId ?? notification.soDaConversa;
    const { data: unidade } =
      conversa && !caixa.appointmentId
        ? await supabase.rpc("unidade_da_conversa", { _owner: ownerId, _conversa: conversa })
        : { data: null };
    await supabase.from("clinic_notifications").insert({
      owner_id: ownerId,
      unit_id: unidade ?? null,
      kind: type,
      title: notification.title,
      body: notification.body,
      url: notification.url ?? null,
      appointment_id: caixa.appointmentId ?? null,
      patient_id: caixa.patientId ?? null,
    });
  } catch (e) {
    console.error("[push] falha ao gravar aviso na caixa:", e);
  }
}

export async function pushToOwner(
  supabase: any,
  ownerId: string,
  type: PushType,
  notification: PushNotification,
  caixa?: CaixaDeAvisos,
) {
  if (caixa) await gravarNaCaixa(supabase, ownerId, type, notification, caixa);

  const vapid = vapidConfig();
  if (!vapid) return { ok: true, skipped: "VAPID não configurado", sent: 0 };

  if (!(await wantsType(supabase, ownerId, type))) {
    return { ok: true, skipped: "tipo desativado pela clínica", sent: 0 };
  }

  let consulta = supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("owner_id", ownerId);
  if (notification.soDaConversa) {
    const { data: quem, error: erroQuem } = await supabase.rpc("quem_ve_conversa", {
      _owner: ownerId,
      _conversa: notification.soDaConversa,
    });
    // Sem saber quem pode ver, ninguém recebe: o aviso leva texto de paciente.
    if (erroQuem) throw new Error(erroQuem.message);
    consulta = consulta.in("user_id", (quem ?? []).map(String));
  } else if (caixa?.appointmentId) {
    // Aviso de consulta leva nome de paciente: só vibra para quem é da unidade.
    const { data: consultaDoAviso, error: erroConsulta } = await supabase
      .from("appointments")
      .select("unit_id")
      .eq("id", caixa.appointmentId)
      .maybeSingle();
    if (erroConsulta) throw new Error(erroConsulta.message);
    if (consultaDoAviso?.unit_id) {
      const { data: quem, error: erroQuem } = await supabase.rpc("quem_ve_unidade", {
        _owner: ownerId,
        _unidade: consultaDoAviso.unit_id,
      });
      if (erroQuem) throw new Error(erroQuem.message);
      consulta = consulta.in("user_id", (quem ?? []).map(String));
    }
  }
  const { data: subscriptions, error } = await consulta;
  if (error) throw new Error(error.message);
  if (!subscriptions?.length) return { ok: true, skipped: "nenhum aparelho inscrito", sent: 0 };

  const payload = {
    title: notification.title,
    body: notification.body,
    url: notification.url ?? "/",
    type,
    tag: type,
  };

  const results = await Promise.all(
    subscriptions.map(async (row: any) => {
      const subscription: PushSubscriptionRecord = {
        endpoint: row.endpoint,
        p256dh: row.p256dh,
        auth: row.auth,
      };
      const result = await sendPush(subscription, payload, vapid);

      // 404/410 = o navegador está dizendo que esse aparelho não existe mais
      // (app desinstalado, dados limpos). Sem apagar, a tabela vira lixo e
      // cada envio fica mais lento.
      if (result.gone) {
        await supabase.from("push_subscriptions").delete().eq("id", row.id);
      } else if (result.ok) {
        await supabase
          .from("push_subscriptions")
          .update({ last_seen_at: new Date().toISOString() })
          .eq("id", row.id);
      }
      return result;
    }),
  );

  return {
    ok: true,
    sent: results.filter((r) => r.ok).length,
    total: results.length,
    removed: results.filter((r) => r.gone).length,
  };
}
