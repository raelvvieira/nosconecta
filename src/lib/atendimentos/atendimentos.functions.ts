import {
  idDaConversa,
  marcaDaConversa,
} from "../../../supabase/functions/_shared/conversa-por-numero.ts";
import { createServerFn } from "@tanstack/react-start";
import { requireClinicMembership } from "@/lib/auth/clinic-context.middleware";
import { anexosDoEspelho, mapAttachments, type MessageAttachment } from "./anexos";
import { juntarMensagens } from "./thread";
import { erroDaEdgeFunction } from "@/lib/atendimentos/erro-de-edge-function";
import { normalizeBrazilianPhone } from "@/lib/atendimentos/phone";
import {
  chaveDaOrigem,
  ehOrigem,
  resolverOrigem,
  type OrigemDaConversa,
} from "@/lib/atendimentos/origem-do-lead";
import { exigeConversas } from "@/lib/auth/area.middleware";
import { figurinhasAprovadas } from "../../../supabase/functions/_shared/recuperacao.ts";
import { foneCanonico } from "../../../supabase/functions/_shared/inteligencia-do-lead.ts";

export type { MessageAttachment };

export interface ConversationRow {
  id: string;
  // Id do contato no CRM — exigido por /scheduled_actions (agendamento) e
  // pelas consultas por contato. Vinha na resposta e era descartado.
  contactId: string | null;
  contactName: string | null;
  phone: string | null;
  /**
   * Foto de perfil do contato, quando o CRM informa.
   *
   * `thumbnail` é o campo do Chatwoot, que é a base deste CRM (mesmos
   * `inbox_id`, `contact_inbox`, `source_id`, `message_type` 0/1). Ainda não
   * confirmado com o time do CRM que ele vem preenchido a partir do WhatsApp —
   * até lá, `null` aqui significa "não veio", e a tela mostra as iniciais como
   * sempre mostrou.
   */
  avatarUrl: string | null;
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  /**
   * Mensagens recebidas depois da última vez que alguém daqui abriu a conversa.
   *
   * Era o contador congelado do CRM antigo até 29/09: nunca subia, nunca
   * zerava, e aparecia ao lado da hora de hoje porque a lista soma as conversas
   * da mesma pessoa. Agora é mantido pelo banco, no mesmo gatilho que atualiza
   * a prévia, e zera quando a conversa é aberta.
   */
  unreadCount: number;
  /**
   * A última mensagem saiu daqui?
   *
   * `false` = o contato falou por último e ninguém respondeu. É isto que
   * sustenta o filtro "Sem resposta" — e ele não pode depender de leitura, ou
   * a pessoa some do filtro justamente porque alguém abriu, leu e não
   * respondeu.
   */
  lastMessageFromMe: boolean;
  /**
   * Situação da conversa no CRM.
   *
   * Passou a existir quando a listagem deixou de pedir só as abertas: até
   * então o CRM filtrava `status=open` por padrão e nós nem sabíamos, então
   * toda conversa que chegava aqui era aberta e o campo não fazia falta. Agora
   * que as resolvidas também vêm, sem isto não haveria como distinguir uma da
   * outra na tela.
   */
  status: "open" | "resolved" | "pending";
  /** De onde a pessoa veio: escolhida pela recepção ou estimada pelo WhatsApp. */
  origem: OrigemDaConversa;
}

export interface OutgoingAttachment {
  name: string;
  type: string;
  /** Base64 puro, sem o prefixo `data:...;base64,`. */
  data: string;
  /** Áudio gravado na hora — faz o WhatsApp exibir como mensagem de voz. */
  isRecordedAudio?: boolean;
}

export interface MessageRow {
  id: string;
  fromMe: boolean;
  body: string | null;
  /**
   * Arquivos da mensagem.
   *
   * Existia um buraco aqui: a leitura pegava só `content` e descartava o
   * resto, então NENHUMA imagem aparecia no chat — nem a que o paciente
   * mandava, nem a que a clínica enviava pelo compositor daqui. O disparo de
   * 25/08 saiu com a foto legendada para 199 pessoas (está gravado em
   * `whatsapp_broadcast_targets.sent_via`) e mesmo assim a conversa parecia
   * só texto, porque o problema nunca foi o envio.
   */
  attachments: MessageAttachment[];
  /** O que o áudio diz, transcrito pela Leitura da conversa. */
  transcricao?: string | null;
  status: "sent" | "received";
  timestamp: string;
  // Nota interna: registrada na conversa dentro do CRM, nunca enviada ao
  // contato. Precisa aparecer diferente na thread, senão parece uma
  // mensagem que o paciente recebeu.
  isPrivate: boolean;
  /** A mensagem é uma figurinha. É o que mostra, no chat, o botão de usá-la
   *  nos follow-ups da Luna. Ausente nas mensagens que não vêm do espelho. */
  figurinha?: boolean;
  /** O anúncio que a pessoa clicou, como o WhatsApp mostra em cima da primeira
   *  mensagem: miniatura, título, texto e link. */
  anuncio?: AnuncioDaMensagem | null;
}

export interface AnuncioDaMensagem {
  titulo: string | null;
  texto: string | null;
  /** Instagram ou Facebook do anúncio. */
  url: string | null;
  /** A miniatura já como `data:image/jpeg;base64,…`. */
  miniatura: string | null;
  video: boolean;
}

/**
 * O `externalAdReply` do evento da Evolution vira o cartão do chat.
 *
 * A miniatura chega como objeto de bytes (`{"0":255,"1":216,…}`), que é como
 * o JSON serializou o `Uint8Array` do WhatsApp; aqui ela vira data URL.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function anuncioDoEspelho(ad: any): AnuncioDaMensagem | null {
  if (!ad || typeof ad !== "object") return null;
  const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  // Os bytes vêm primeiro: o `thumbnailUrl` é um link da Meta que expira, e
  // uma conversa antiga mostraria imagem quebrada.
  let miniatura: string | null = null;
  const bytes = ad.thumbnail;
  if (bytes && typeof bytes === "object") {
    try {
      const lista = Array.isArray(bytes) ? bytes : Object.values(bytes);
      if (lista.length > 0 && lista.length < 200_000) {
        let bin = "";
        for (const b of lista) bin += String.fromCharCode(Number(b) & 255);
        miniatura = `data:image/jpeg;base64,${btoa(bin)}`;
      }
    } catch {
      miniatura = null;
    }
  }
  miniatura = miniatura ?? texto(ad.thumbnailUrl);
  const anuncio = {
    titulo: texto(ad.title),
    texto: texto(ad.body),
    url: texto(ad.sourceUrl) ?? texto(ad.mediaUrl),
    miniatura,
    video: Number(ad.mediaType) === 2,
  };
  return anuncio.titulo || anuncio.texto || anuncio.miniatura ? anuncio : null;
}

/** Um timeout do CRM não é um erro do sistema — é lentidão momentânea do
 *  outro lado. Damos uma segunda chance e, se ainda assim falhar, devolvemos
 *  uma mensagem legível em vez de deixar o `TimeoutError` cru estourar na
 *  tela. */
export async function callEdgeFunction(name: string, body: unknown, tentativa = 0): Promise<any> {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY ausentes");
  let res: Response;
  try {
    res = await fetch(`${url}/functions/v1/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${serviceKey}` },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(55_000),
    });
  } catch (err) {
    if (tentativa === 0) return callEdgeFunction(name, body, 1);
    throw new Error("O CRM demorou demais para responder. Tente novamente em instantes.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = String(json?.error ?? "");
    if ((res.status >= 500 || /timed out|timeout/i.test(msg)) && tentativa === 0) {
      return callEdgeFunction(name, body, 1);
    }
    throw erroDaEdgeFunction(name, res.status, json);
  }
  return json;
}

// message_type: 0 = incoming (do contato), 1 = outgoing (da clínica).
// Aceita número ou string porque o valor chegou como string em teste real —
// com a comparação estrita em número, TODA mensagem caía como recebida e as
// respostas da clínica apareciam do lado errado da conversa.
function mapMessage(row: any): MessageRow {
  const type = row?.message_type;
  const outgoing = type === 1 || type === "1" || type === "outgoing";
  return {
    id: String(row?.id),
    fromMe: outgoing,
    body: row?.content ?? null,
    attachments: mapAttachments(row?.attachments),
    status: outgoing ? "sent" : "received",
    timestamp: toIso(row?.created_at),
    isPrivate: row?.private === true || row?.private === "true",
  };
}

function toIso(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (typeof value === "string") return value;
  const n = Number(value);
  if (!n) return new Date().toISOString();
  const ms = n < 10_000_000_000 ? n * 1000 : n; // epoch seconds vs ms
  return new Date(ms).toISOString();
}

/**
 * A conexão de WhatsApp do CRM: não existe mais.
 *
 * Aqui viviam `getWhatsappInstance`, `getWhatsappInboxes`, `connectWhatsapp`,
 * `disconnectWhatsapp` e `setWhatsappInboxId` — a conexão feita PELO CRM, com
 * o modelo de "um número = uma caixa" dele, e a lista de caixas que existia só
 * para separar quem era do número de hoje de quem veio de um número antigo.
 *
 * Desde 18/09 o número da clínica é pareado direto na nossa conexão
 * (`wa-conexao`, `getWhatsappInstanceEvolution`), e a caixa do CRM ficou vazia:
 * o filtro por caixa já não filtrava nada e a tela de conectar já não
 * conectava. Código que não tem como funcionar é o que faz a próxima auditoria
 * custar caro.
 */

/**
 * A lista de conversas, lida do espelho local.
 *
 * ── Por que daqui e não do CRM ──────────────────────────────────────────
 *
 * A leitura do CRM é paginada e atravessa a rede a cada abertura da tela: o
 * chat inteiro espera por ela. E ela traz dois defeitos de nascença que não
 * dá para consertar do lado de lá — a listagem não inclui a última mensagem
 * (por isso TODA linha mostra "—") e o `created_at` que ela devolve é o da
 * CONVERSA, não o da última mensagem, então a ordem da caixa de entrada
 * está errada desde sempre.
 *
 * No espelho os dois são mantidos por gatilho sobre as mensagens de verdade.
 *
 * Devolve `null` quando o espelho ainda não tem nada — aí quem chama cai no
 * CRM, como sempre fez. Espelho vazio é "a carga ainda não rodou", não "esta
 * clínica não tem conversas".
 */
async function conversasDoEspelho(
  supabase: SupabaseDoContexto,
  ownerId: string,
): Promise<ConversationRow[] | null> {
  // DUAS consultas, e não um `select` com `wa_contacts(...)` embutido.
  //
  // O embutido é o jeito natural no PostgREST e era o que estava aqui — mas
  // ele exige uma CHAVE ESTRANGEIRA entre as duas tabelas, e ela não existe:
  // o espelho liga conversa e contato por `(owner_id, origem, crm_contact_id)`,
  // uma chave natural composta que nunca virou constraint. A resposta era
  // sempre a mesma:
  //
  //   PGRST200 — Could not find a relationship between 'wa_conversations'
  //   and 'wa_contacts' in the schema cache
  //
  // Ou seja: esta função NUNCA devolveu nada. Todo dia, desde que foi
  // escrita, ela caía no CRM — e o `catch` logo abaixo, que eu pus como rede
  // de segurança, foi exatamente o que escondeu isso por dias. Só apareceu
  // quando o CRM deixou de ter o WhatsApp e a caixa de entrada parou de
  // receber conversa nova.
  //
  // Juntar aqui no código não precisa de migration, não depende de o banco
  // conhecer a relação, e funciona para as duas origens.
  const { data: conversas, error } = await supabase
    .from("wa_conversations")
    .select(
      "origem, crm_conversation_id, crm_contact_id, status, unread_count, last_message_at, last_message_preview, last_message_from_me",
    )
    .eq("owner_id", ownerId)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(5000);

  if (error) {
    // Erro aqui NÃO derruba a tela — mas também não passa despercebido.
    console.error("[getConversations] espelho FALHOU, lendo do CRM:", error.code, error.message);
    return null;
  }
  if (!conversas?.length) return null;

  // Só os contatos DESTAS conversas, e em lotes.
  //
  // A primeira versão pedia a agenda inteira com `.limit(20000)` e ignorava o
  // erro — e o resultado na tela foi toda conversa chamada "Contato", com os
  // nomes intactos no banco. Pedir 4 mil linhas para usar mil, confiando num
  // teto que não é nosso, é frágil de um jeito que não aparece em teste
  // nenhum: some o nome, não some a conversa.
  //
  // São ~1050 ids; em lotes de 200 a URL não estoura e as chamadas vão
  // juntas.
  const ids = [
    ...new Set(
      (conversas as LinhaDeConversa[])
        .map((c) => c.crm_contact_id)
        .filter((id): id is string => !!id),
    ),
  ];

  const lotes: string[][] = [];
  for (let i = 0; i < ids.length; i += 200) lotes.push(ids.slice(i, i + 200));

  const respostas = await Promise.all(
    lotes.map((lote) =>
      supabase
        .from("wa_contacts")
        .select("origem, crm_contact_id, name, nome_definido, phone_raw, avatar_url, patient_id")
        .eq("owner_id", ownerId)
        .in("crm_contact_id", lote),
    ),
  );

  // A chave inclui a ORIGEM: o mesmo `crm_contact_id` pode existir nas duas,
  // e sem ela o contato de uma apareceria no nome da conversa da outra.
  const porContato = new Map<string, LinhaDeContato>();
  for (const resposta of respostas) {
    if (resposta.error) {
      // Sem o nome a conversa ainda aparece — mas o motivo não pode sumir,
      // que foi exatamente como "Contato" em toda linha durou até alguém
      // reparar na tela.
      console.error("[getConversations] contatos do espelho:", resposta.error.message);
      continue;
    }
    for (const c of (resposta.data ?? []) as LinhaDeContato[]) {
      porContato.set(`${c.origem}:${c.crm_contact_id}`, c);
    }
  }

  // O nome do CADASTRO vale mais que o do perfil do WhatsApp (11/12): o
  // Felipe aparecia como "Dypis", o apelido que ele usa no aplicativo. O
  // paciente é achado pelo contato vinculado à ficha (dos dois lados).
  const nomeDoPaciente = new Map<string, string>();
  const idsDePaciente = new Set<string>();
  for (const c of porContato.values()) if (c.patient_id) idsDePaciente.add(String(c.patient_id));
  const consultasDePaciente = [
    ...lotes.map((lote) =>
      supabase
        .from("patients")
        .select("id, name, crm_contact_id")
        .eq("owner_id", ownerId)
        .in("crm_contact_id", lote),
    ),
    ...(idsDePaciente.size
      ? [
          supabase
            .from("patients")
            .select("id, name, crm_contact_id")
            .eq("owner_id", ownerId)
            .in("id", [...idsDePaciente].slice(0, 500)),
        ]
      : []),
  ];
  const porPacienteId = new Map<string, string>();
  for (const r of await Promise.all(consultasDePaciente)) {
    if (r.error) {
      console.error("[getConversations] nomes dos pacientes:", r.error.message);
      continue;
    }
    for (const p of (r.data ?? []) as {
      id: string;
      name: string | null;
      crm_contact_id: string | null;
    }[]) {
      const nome = String(p.name ?? "").trim();
      if (!nome) continue;
      porPacienteId.set(String(p.id), nome);
      if (p.crm_contact_id) nomeDoPaciente.set(String(p.crm_contact_id), nome);
    }
  }

  const origens = await origensDasConversas(
    supabase,
    ownerId,
    (conversas as LinhaDeConversa[]).map((row) => ({
      id: String(row.crm_conversation_id),
      phone:
        (row.crm_contact_id ? porContato.get(`${row.origem}:${row.crm_contact_id}`) : undefined)
          ?.phone_raw ?? null,
    })),
  );

  return (conversas as LinhaDeConversa[]).map((row) => {
    const contato = row.crm_contact_id
      ? porContato.get(`${row.origem}:${row.crm_contact_id}`)
      : undefined;
    return {
      id: String(row.crm_conversation_id),
      contactId: row.crm_contact_id ? String(row.crm_contact_id) : null,
      contactName:
        (row.crm_contact_id ? nomeDoPaciente.get(String(row.crm_contact_id)) : undefined) ??
        (contato?.patient_id ? porPacienteId.get(String(contato.patient_id)) : undefined) ??
        (contato?.nome_definido?.trim() || undefined) ??
        contato?.name ??
        null,
      phone: contato?.phone_raw ?? null,
      avatarUrl: contato?.avatar_url ?? null,
      lastMessagePreview: row.last_message_preview ?? null,
      lastMessageAt: row.last_message_at ?? null,
      unreadCount: Number(row.unread_count ?? 0),
      lastMessageFromMe: row.last_message_from_me === true,
      status: row.status,
      origem: origens.get(String(row.crm_conversation_id)) ?? { tipo: "organico", manual: false },
    };
  });
}

/**
 * A origem de cada conversa: a escolha da recepção (por pessoa) ou, sem ela, o
 * que o WhatsApp provou (clique em anúncio, frase do botão da página).
 *
 * Falha aqui NÃO derruba a caixa de entrada: sem origem, todo mundo aparece
 * como orgânico, que é o estado de antes — e o erro vai para o log.
 */
async function origensDasConversas(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- `lead_origem` e a view nascem numa migração; o cliente tipado só as conhece quando o Lovable regenerar types.ts.
  supabase: any,
  ownerId: string,
  conversas: { id: string; phone: string | null }[],
): Promise<Map<string, OrigemDaConversa>> {
  const resultado = new Map<string, OrigemDaConversa>();
  const [auto, manual] = await Promise.all([
    supabase
      .from("conversa_origem_automatica")
      .select("conversation_id, origem")
      .eq("owner_id", ownerId),
    supabase.from("lead_origem").select("chave, origem").eq("owner_id", ownerId),
  ]);
  for (const r of [auto, manual]) {
    if (r.error && !/does not exist|schema cache/i.test(String(r.error.message ?? ""))) {
      console.error("[getConversations] origem do lead:", r.error.message);
    }
  }
  const sinaisPorConversa = new Map<string, string[]>();
  for (const a of (auto.data ?? []) as { conversation_id: string; origem: string }[]) {
    sinaisPorConversa.set(a.conversation_id, [
      ...(sinaisPorConversa.get(a.conversation_id) ?? []),
      a.origem,
    ]);
  }
  const manualPorChave = new Map<string, string>(
    ((manual.data ?? []) as { chave: string; origem: string }[]).map((m) => [m.chave, m.origem]),
  );

  // Os sinais valem para a PESSOA: quem clicou no anúncio numa conversa e
  // seguiu em outra do mesmo número continua sendo "Meta Ads".
  const sinaisPorChave = new Map<string, string[]>();
  for (const c of conversas) {
    const chave = chaveDaOrigem(c.phone, c.id);
    sinaisPorChave.set(chave, [
      ...(sinaisPorChave.get(chave) ?? []),
      ...(sinaisPorConversa.get(c.id) ?? []),
    ]);
  }
  for (const c of conversas) {
    const chave = chaveDaOrigem(c.phone, c.id);
    resultado.set(c.id, resolverOrigem(manualPorChave.get(chave), sinaisPorChave.get(chave) ?? []));
  }
  return resultado;
}

/**
 * Registra (ou limpa) a origem de uma pessoa. `origem: null` volta à estimada.
 * A chave é a mesma que a lista usa: telefone da pessoa, ou a conversa.
 */
export const definirOrigemDoLead = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator(
    (input: { phone: string | null; conversationId: string; origem: string | null }) => {
      if (!input?.conversationId) throw new Error("Conversa inválida");
      if (input.origem !== null && !ehOrigem(input.origem)) throw new Error("Origem inválida");
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tabela nova, ainda fora de types.ts.
    const supabase = context.supabase as any;
    const chave = chaveDaOrigem(data.phone, data.conversationId);
    if (data.origem === null) {
      const { error } = await supabase
        .from("lead_origem")
        .delete()
        .eq("owner_id", context.ownerId)
        .eq("chave", chave);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    const { error } = await supabase.from("lead_origem").upsert(
      {
        owner_id: context.ownerId,
        chave,
        origem: data.origem,
        definido_por: context.userId ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "owner_id,chave" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Só o que a lista pede de `wa_conversations`. */
interface LinhaDeConversa {
  origem: string;
  crm_conversation_id: string;
  crm_contact_id: string | null;
  inbox_id: string | null;
  status: ConversationRow["status"];
  unread_count: number | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_message_from_me: boolean | null;
}

/** Só o que a lista pede de `wa_contacts`. */
interface LinhaDeContato {
  origem: string;
  crm_contact_id: string;
  name: string | null;
  phone_raw: string | null;
  avatar_url: string | null;
  patient_id?: string | null;
  /** O nome que a clínica deu, no painel do chat. Vale mais que `name`. */
  nome_definido?: string | null;
}

/**
 * Abertas primeiro, e dentro de cada grupo a mais recente no topo.
 *
 * A ordem importa desde que as resolvidas também passaram a vir: sem ela uma
 * conversa encerrada há meses pode aparecer acima do atendimento de hoje, só
 * porque a fonte devolveu naquela ordem. Vale para as duas fontes — o banco
 * já ordena por data, mas não sabe que resolvida desce.
 */
function ordenarConversas(linhas: ConversationRow[]): ConversationRow[] {
  const peso = (c: ConversationRow) => (c.status === "resolved" ? 1 : 0);
  return linhas.sort(
    (a, b) => peso(a) - peso(b) || (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? ""),
  );
}

export const getConversations = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .handler(async ({ context }): Promise<ConversationRow[]> => {
    // O espelho é a fonte, e a única.
    //
    // Havia aqui uma reserva que lia o CRM quando o espelho falhasse. Ela era
    // pior do que não ter: quando a leitura do espelho quebrou por um erro de
    // consulta, o `catch` a mandou calada para o CRM e a caixa de entrada
    // passou DIAS mostrando os dados de lá — com todo mundo chamado "Contato"
    // — sem nenhum erro na tela para explicar. Agora o erro sobe.
    const espelhadas = await conversasDoEspelho(context.supabase, context.ownerId);
    return ordenarConversas(espelhadas ?? []);
  });

/**
 * A conversa de um paciente no chat do sistema — achada, ou criada vazia.
 *
 * ── Por que existe ──────────────────────────────────────────────────────
 *
 * "Abrir conversa" na agenda e na ficha só funcionava para quem já tinha
 * mensagem no espelho; os outros caíam num link do WhatsApp de fora. Na base,
 * 2.176 de 2.520 pacientes nunca trocaram mensagem por aqui. E o casamento do
 * telefone falhava até para quem tinha conversa: "5548999871294" (9 duplicado)
 * não era igual a "554899871294" (o que o WhatsApp guardou).
 *
 * Aqui o telefone passa pela mesma regra do funil (`foneCanonico`), que trata
 * o nono dígito, e o contato vinculado vale mais que o telefone.
 *
 * ── Conversa nova ───────────────────────────────────────────────────────
 *
 * Linha vazia em `wa_contacts` e `wa_conversations`, com o JID como id — o
 * mesmo formato que o webhook grava. É o que a tela do chat precisa para
 * abrir, e o envio já aceita o JID como destino. Quando a pessoa responder,
 * o webhook cai na mesma linha (upsert pela mesma chave).
 */
export const abrirConversaDoPaciente = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { patientId: string }) => {
    if (!input?.patientId) throw new Error("Paciente não informado.");
    return input;
  })
  .handler(async ({ data, context }): Promise<{ conversationId: string; nova: boolean }> => {
    const supabase: any = context.supabase;
    const { data: paciente, error } = await supabase
      .from("patients")
      .select("name, phone, crm_contact_id, unit_id, unidades_extras")
      .eq("id", data.patientId)
      .eq("owner_id", context.ownerId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!paciente) throw new Error("Paciente não encontrado.");

    const fone = foneCanonico(paciente.phone);
    const contato = String(paciente.crm_contact_id ?? "").trim();

    // 1. Pelo contato vinculado.
    if (contato) {
      const { data: porContato } = await supabase
        .from("wa_conversations")
        .select("crm_conversation_id")
        .eq("owner_id", context.ownerId)
        .eq("crm_contact_id", contato)
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(1);
      const achada = porContato?.[0]?.crm_conversation_id;
      if (achada) return { conversationId: String(achada), nova: false };
    }

    if (!fone) {
      throw new Error("Este paciente não tem um telefone válido para abrir a conversa.");
    }

    // 2. Pelo telefone, no formato canônico.
    const { data: candidatas } = await supabase
      .from("wa_conversations")
      .select("crm_conversation_id, last_message_at")
      .eq("owner_id", context.ownerId)
      .like("crm_conversation_id", `%${fone.slice(-8)}%@%`)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(20);
    const igual = (candidatas ?? []).find(
      (c: { crm_conversation_id: string }) =>
        foneCanonico(String(c.crm_conversation_id).split(/[:@]/)[0]) === fone,
    );
    if (igual) return { conversationId: String(igual.crm_conversation_id), nova: false };

    // 3. Nunca conversaram: nasce uma conversa vazia.
    const digitos = normalizeBrazilianPhone(String(paciente.phone ?? ""));
    if (!digitos)
      throw new Error("Este paciente não tem um telefone válido para abrir a conversa.");
    const jid = `${digitos}@s.whatsapp.net`;
    const agora = new Date().toISOString();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin: any = supabaseAdmin;
    // A conversa nasce no número da unidade do paciente, quando ela tem um.
    const [{ data: unidades }, { data: numeros }] = await Promise.all([
      admin.from("clinic_units").select("id, is_default").eq("owner_id", context.ownerId),
      admin
        .from("wa_instances")
        .select("unit_id")
        .eq("owner_id", context.ownerId)
        .not("phone_e164", "is", null),
    ]);
    const principal = (unidades ?? []).find((u: any) => u.is_default)?.id ?? null;
    // Paciente das duas unidades aberto por quem é só da outra: nasce no número
    // de quem abriu, senão a conversa sumiria da tela dessa pessoa.
    const daMinha =
      !context.isAdmin &&
      !!context.unitId &&
      paciente.unit_id !== context.unitId &&
      (paciente.unidades_extras ?? []).includes(context.unitId);
    const unidade: string | null = daMinha ? context.unitId : paciente.unit_id;
    const comNumero = (numeros ?? []).some((n: any) => n.unit_id === unidade);
    const conversa = idDaConversa(jid, comNumero ? unidade : null, principal);
    const { error: erroContato } = await admin.from("wa_contacts").upsert(
      {
        owner_id: context.ownerId,
        origem: "evolution",
        crm_contact_id: jid,
        name: String(paciente.name ?? "").trim() || null,
        phone_raw: digitos,
        synced_at: agora,
      },
      { onConflict: "owner_id,origem,crm_contact_id" },
    );
    if (erroContato) throw new Error(erroContato.message);
    const { error: erroConversa } = await admin.from("wa_conversations").upsert(
      {
        owner_id: context.ownerId,
        origem: "evolution",
        crm_conversation_id: conversa,
        crm_contact_id: jid,
        ...(conversa !== jid ? { unit_id: unidade } : {}),
        status: "open",
        messages_synced_at: agora,
        synced_at: agora,
      },
      { onConflict: "owner_id,origem,crm_conversation_id" },
    );
    if (erroConversa) throw new Error(erroConversa.message);
    return { conversationId: conversa, nova: true };
  });

export const getMessages = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { conversationId: string }) => input)
  /**
   * A thread de um NÚMERO — não de uma conversa.
   *
   * Cada fonte continua sendo a que sabe mais sobre a sua origem: a conversa
   * do CRM vem do CRM (o espelho só tem cópia parcial dela — mediana de uma
   * mensagem por conversa, porque a cópia é feita quando alguém abre), e a da
   * conexão própria vem do espelho, onde o webhook grava no instante em que a
   * mensagem chega.
   *
   * Buscar do espelho o que é do CRM perderia histórico em silêncio, que é o
   * pior jeito de perder.
   */
  .handler(async ({ data, context }): Promise<MessageRow[]> => {
    // ── Todas as conversas DESTE NÚMERO, numa thread só ──────────────────
    //
    // No WhatsApp o número é a conversa. As linhas separadas vinham do CRM —
    // encerrar e reabrir criava outra, e um contato salvo duas vezes criava
    // mais uma —, e a caixa de entrada já as mostra como uma linha só. Se a
    // thread continuasse abrindo apenas uma delas, "uma conversa" seria
    // verdade na lista e mentira ao abrir: metade do histórico ficaria fora
    // da tela sem nada dizer que existe.
    //
    // Na base são 88 pessoas com mais de uma conversa, no máximo 4. Para as
    // outras 868 isto é uma consulta a mais no espelho e nada mudou.
    const irmas = await conversasDoMesmoNumero(
      context.supabase,
      context.ownerId,
      data.conversationId,
    );

    const partes = await Promise.all(irmas.map((irma) => mensagensDaConversa(context, irma)));
    return juntarMensagens(partes);
  });

/** Uma conversa a buscar, e de onde. */
interface ConversaIrma {
  id: string;
  origem: string;
}

/**
 * As conversas que são a mesma pessoa — o mesmo telefone.
 *
 * Devolve sempre pelo menos a própria, inclusive quando o espelho não conhece
 * o id (conversa que só existe no CRM) ou quando a consulta falha. Juntar é
 * melhoria; não juntar não pode virar tela vazia.
 */
async function conversasDoMesmoNumero(
  supabase: SupabaseDoContexto,
  ownerId: string,
  conversationId: string,
): Promise<ConversaIrma[]> {
  const sozinha: ConversaIrma[] = [{ id: conversationId, origem: "desconhecida" }];
  try {
    const { data: atual } = await supabase
      .from("wa_conversas_por_pessoa")
      .select("pessoa")
      .eq("owner_id", ownerId)
      .eq("crm_conversation_id", conversationId)
      .limit(1)
      .maybeSingle();
    if (!atual?.pessoa) return sozinha;

    const { data, error } = await supabase
      .from("wa_conversas_por_pessoa")
      .select("crm_conversation_id, origem")
      .eq("owner_id", ownerId)
      .eq("pessoa", atual.pessoa)
      .limit(20);
    if (error) throw new Error(error.message);
    if (!data?.length) return sozinha;

    // Só as do MESMO número da clínica: quem escreve para Florianópolis e para
    // Porto Alegre tem duas conversas, e a resposta sai pelo número da que está
    // aberta. Juntar as duas esconderia por qual número se está falando.
    const marca = marcaDaConversa(conversationId);

    const doNumero = (data as { crm_conversation_id: string; origem: string }[]).filter(
      (r) => marcaDaConversa(r.crm_conversation_id) === marca,
    );
    if (!doNumero.length) return sozinha;
    return doNumero.map((r) => ({ id: String(r.crm_conversation_id), origem: r.origem }));
  } catch (e) {
    console.error("[getMessages] não deu para achar as conversas do número:", e);
    return sozinha;
  }
}

/**
 * As mensagens de UMA conversa.
 *
 * As duas origens saem do mesmo lugar agora. A da conexão própria sempre saiu:
 * o id dela é um `remoteJid`, que o CRM nunca viu. A herdada era lida ao vivo
 * lá, com o espelho como reserva — e essa leitura já não traz nada, porque a
 * conta não tem mais caixa de WhatsApp desde 18/09.
 *
 * O que ficou é a cópia: 4.456 mensagens e 1.051 conversas, paradas no dia da
 * migração. É o histórico inteiro que existia para ser copiado.
 */
async function mensagensDaConversa(
  context: { supabase: SupabaseDoContexto; ownerId: string },
  conversa: ConversaIrma,
): Promise<MessageRow[]> {
  return (
    (await mensagensDoEspelho(context.supabase, context.ownerId, conversa.id, conversa.origem)) ??
    []
  );
}

/** O cliente do Supabase como o contexto o entrega — sem os tipos gerados,
 *  porque `types.ts` é do Lovable e as consultas aqui usam `as any` desde o
 *  primeiro cartão do espelho. */
type SupabaseDoContexto = {
  from: (tabela: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

/** Só o que esta leitura pede da linha de `wa_messages`. */
interface LinhaDoEspelho {
  crm_message_id: string;
  from_me: boolean;
  body: string | null;
  is_private: boolean;
  attachments: unknown;
  sent_at: string;
  tipo?: string | null;
  anuncio?: unknown;
}

/**
 * A thread lida do espelho, ou `null` quando esta conversa não é de lá.
 *
 * `null` é "pergunte ao CRM", e é o que acontece para toda conversa que veio
 * do Wavy — inclusive quando a consulta falha. O espelho aqui só pode
 * ADICIONAR um caminho; ele nunca tira o que já funcionava.
 */
async function mensagensDoEspelho(
  supabase: SupabaseDoContexto,
  ownerId: string,
  conversationId: string,
  origem: string,
): Promise<MessageRow[] | null> {
  try {
    const { data, error } = await supabase
      .from("wa_messages")
      .select(
        "crm_message_id, from_me, body, is_private, attachments, sent_at, transcricao, tipo:payload->>messageType, anuncio:payload->contextInfo->externalAdReply",
      )
      .eq("owner_id", ownerId)
      .eq("origem", origem)
      .eq("crm_conversation_id", conversationId)
      .order("sent_at", { ascending: true })
      .limit(500);
    if (error) throw new Error(error.message);

    return (data ?? []).map((row: LinhaDoEspelho) => ({
      id: String(row.crm_message_id),
      fromMe: row.from_me === true,
      body: row.body ?? null,
      transcricao: (row as { transcricao?: string | null }).transcricao ?? null,
      attachments: anexosDoEspelho(row.attachments),
      status: row.from_me === true ? ("sent" as const) : ("received" as const),
      timestamp: row.sent_at,
      isPrivate: row.is_private === true,
      figurinha: row.tipo === "stickerMessage",
      anuncio: row.from_me === true ? null : anuncioDoEspelho(row.anuncio),
    }));
  } catch (e) {
    // Conversa da Evolution cujo espelho falhou vai cair no CRM e voltar
    // vazia — mas vazia com o motivo no log é melhor do que a tela inteira
    // quebrando numa consulta que é, por desenho, opcional.
    console.warn("[getMessages] espelho indisponível:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * O link aberto de uma foto, áudio ou documento que chegou pelo WhatsApp.
 *
 * O espelho guarda o link CRIPTOGRAFADO que vem no evento da Evolution; quem
 * decifra é `wa-midia`, uma vez por mensagem (ver o comentário de lá).
 */
export const abrirMidiaDoWhatsapp = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { messageId: string }) => input)
  .handler(async ({ data, context }) => {
    // Pela sessão da pessoa: a RLS só devolve a mensagem de conversa que ela vê.
    const supabase: any = context.supabase;
    const { data: visivel } = await supabase
      .from("wa_messages")
      .select("id")
      .eq("owner_id", context.ownerId)
      .eq("crm_message_id", data.messageId)
      .limit(1);
    if (!visivel?.length) return { url: null, erro: "Você não tem acesso a esta conversa." };
    const json = await callEdgeFunction("wa-midia", {
      ownerId: context.ownerId,
      messageId: data.messageId,
    });
    return {
      url: typeof json?.url === "string" ? json.url : null,
      erro: typeof json?.erro === "string" ? json.erro : null,
    };
  });

/**
 * Esta pessoa pode falar nesta conversa? O envio sai com a chave do sistema,
 * que passa por cima das travas do banco: sem esta pergunta, quem é só de uma
 * unidade mandaria mensagem pelo número da outra.
 */
async function exigirConversa(supabase: any, conversationId: string): Promise<void> {
  const { data, error } = await supabase.rpc("posso_ver_conversa", { _conversa: conversationId });
  if (error) throw new Error(error.message);
  if (data !== true) throw new Error("Você não tem acesso às conversas desta unidade.");
}

export const sendWhatsappMessage = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  // isPrivate = nota interna: registra na conversa dentro do CRM sem enviar
  // nada pro contato no WhatsApp.
  //
  // attachments vão em base64 porque server function e Edge Function só
  // trafegam JSON; a Edge Function remonta o arquivo e envia como
  // multipart/form-data pro CRM (não existe upload separado lá).
  .inputValidator(
    (input: {
      conversationId: string;
      text: string;
      isPrivate?: boolean;
      attachments?: OutgoingAttachment[];
    }) => input,
  )
  .handler(async ({ data, context }) => {
    await exigirConversa(context.supabase, data.conversationId);
    const json = await callEdgeFunction("wa-enviar", {
      ownerId: context.ownerId,
      conversationId: data.conversationId,
      content: data.text,
      isPrivate: !!data.isPrivate,
      attachments: data.attachments ?? [],
      // Uma pessoa escreveu: a assistente sai da conversa (ver `equipeAssumiu`).
      assumir: true,
    });
    return { ok: !!json.ok };
  });

export interface FigurinhaDoChat {
  id: string;
  animada: boolean;
  /** Link assinado, de uma hora. Nulo se o arquivo não abriu. */
  url: string | null;
}

/**
 * As figurinhas salvas no sistema (a biblioteca da assistente), para quem
 * atende escolher uma no chat. É a mesma lista dos follow-ups: aprovar uma
 * figurinha numa conversa ("Usar nos follow-ups") a coloca aqui também.
 */
export const getFigurinhasDoChat = createServerFn({ method: "GET" })
  .middleware([exigeConversas])
  .handler(async ({ context }): Promise<FigurinhaDoChat[]> => {
    const supabase: any = context.supabase;
    const { data: agente } = await supabase
      .from("ai_agents")
      .select("recovery_figurinhas")
      .eq("owner_id", context.ownerId)
      .maybeSingle();
    return Promise.all(
      figurinhasAprovadas(agente?.recovery_figurinhas).map(async (f) => {
        const r = await callEdgeFunction("wa-midia", {
          ownerId: context.ownerId,
          messageId: f.id,
        }).catch(() => null);
        return { id: f.id, animada: f.animada, url: typeof r?.url === "string" ? r.url : null };
      }),
    );
  });

/** Manda uma figurinha da biblioteca. Quem manda assume a conversa, como em
 *  qualquer mensagem da equipe (ver `equipeAssumiu` em `wa-enviar`). */
export const sendWhatsappSticker = createServerFn({ method: "POST" })
  .middleware([exigeConversas])
  .inputValidator((input: { conversationId: string; stickerId: string }) => {
    if (!input?.conversationId || !input?.stickerId) throw new Error("Figurinha não informada.");
    return input;
  })
  .handler(async ({ data, context }) => {
    await exigirConversa(context.supabase, data.conversationId);
    const json = await callEdgeFunction("wa-enviar", {
      ownerId: context.ownerId,
      conversationId: data.conversationId,
      content: "",
      isPrivate: false,
      attachments: [],
      assumir: true,
      figurinhaId: data.stickerId,
    });
    return { ok: !!json.ok };
  });

export interface ScheduledMessage {
  id: string;
  content: string | null;
  scheduledFor: string | null;
  status: string;
}

/**
 * A mensagem agendada do chat.
 *
 * ── Onde ela morava ─────────────────────────────────────────────────────
 *
 * Em `/api/v1/scheduled_actions`, na conta do CRM — um recurso genérico dele,
 * do qual só usávamos "mandar mensagem". Apagar a conta apagaria junto tudo o
 * que estivesse marcado para sair.
 *
 * ── Onde ela mora agora ─────────────────────────────────────────────────
 *
 * Na MESMA fila do disparo (`whatsapp_broadcasts` + `whatsapp_broadcast_targets`).
 * Uma mensagem agendada é uma fila de uma pessoa só, marcada para o futuro —
 * e a fila já sabe tudo o que o agendamento precisa: o cron que roda de minuto
 * em minuto, o cancelamento, o registro da falha, a cota do dia e o mesmo
 * caminho de envio.
 *
 * Criar uma tabela própria significaria escrever de novo cada uma dessas
 * coisas, e descobrir uma a uma, em produção, quais eu tinha esquecido.
 */
export const scheduleWhatsappMessage = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator(
    (input: {
      conversationId: string;
      contactId?: string | null;
      /** O número de quem recebe. É por ele que o envio endereça. */
      phone?: string | null;
      contactName?: string | null;
      text: string;
      scheduledFor: string;
    }) => {
      if (!input.text?.trim()) throw new Error("Escreva a mensagem antes de agendar.");
      const quando = new Date(input.scheduledFor).getTime();
      if (!Number.isFinite(quando)) throw new Error("Data de envio inválida.");
      // Um minuto de folga: o cron acorda de minuto em minuto, e marcar para
      // "agora" faria a mensagem sair antes de quem agendou terminar de ler a
      // confirmação na tela.
      if (quando < Date.now() + 60_000) {
        throw new Error("Escolha um horário pelo menos um minuto à frente.");
      }
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    await exigirConversa(context.supabase, data.conversationId);
    const { callBroadcast } = await import("./broadcast.server");
    await callBroadcast({
      ownerId: context.ownerId,
      action: "create",
      message: data.text,
      name: "Mensagem agendada",
      iniciarEm: data.scheduledFor,
      targets: [
        {
          contactId: data.contactId || data.conversationId,
          conversationId: data.conversationId,
          name: data.contactName ?? null,
          phone: data.phone ?? null,
        },
      ],
    });
    return { ok: true };
  });

/**
 * O que ainda está marcado para sair para esta pessoa.
 *
 * Lê a fila pela CONVERSA, e não pelo contato: o id de contato mudou de
 * significado quando a base saiu do CRM, e a conversa é o que a tela do chat
 * tem em mãos de qualquer jeito.
 */
export const getScheduledMessages = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { conversationId: string }) => input)
  .handler(async ({ data, context }): Promise<ScheduledMessage[]> => {
    const supabase: any = context.supabase;
    const { data: alvos, error } = await supabase
      .from("whatsapp_broadcast_targets")
      .select("id, status, scheduled_for, broadcast_id")
      .eq("owner_id", context.ownerId)
      .eq("conversation_id", data.conversationId)
      .eq("status", "pending")
      .order("scheduled_for", { ascending: true });
    if (error) throw new Error(error.message);
    if (!alvos?.length) return [];

    // O texto mora no lote, não no alvo — é por isso que corrigir a mensagem de
    // um disparo em andamento funciona.
    const { data: lotes, error: erroLotes } = await supabase
      .from("whatsapp_broadcasts")
      .select("id, message, status")
      .eq("owner_id", context.ownerId)
      .in("id", [...new Set(alvos.map((a: any) => a.broadcast_id))]);
    if (erroLotes) throw new Error(erroLotes.message);
    const porLote = new Map<string, { message: string | null; status: string }>(
      (lotes ?? []).map((l: any) => [String(l.id), { message: l.message, status: l.status }]),
    );

    return (
      alvos
        // Lote cancelado ainda deixa o alvo como `pending` até o próximo tique.
        // Mostrar o que não vai sair faria alguém contar com uma mensagem morta.
        .filter((a: any) => porLote.get(String(a.broadcast_id))?.status === "running")
        .map((a: any) => ({
          id: String(a.id),
          content: porLote.get(String(a.broadcast_id))?.message ?? null,
          scheduledFor: a.scheduled_for ?? null,
          // A tela filtra por "scheduled" — é o nome que ela conhece.
          status: "scheduled",
        }))
    );
  });

export const cancelScheduledMessage = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { scheduledId: string }) => input)
  .handler(async ({ data, context }) => {
    const supabase: any = context.supabase;
    const { error } = await supabase
      .from("whatsapp_broadcast_targets")
      .update({ status: "skipped", error: "Agendamento cancelado" })
      .eq("id", data.scheduledId)
      .eq("owner_id", context.ownerId)
      // Só o que ainda não saiu. Sem isto, cancelar depois do envio marcaria
      // como cancelada uma mensagem que o paciente já recebeu.
      .eq("status", "pending");
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Zera as não lidas de uma conversa — e das irmãs do mesmo número.
 *
 * ── Por que as irmãs junto ──────────────────────────────────────────────
 *
 * Quem abre uma conversa na tela abre a PESSOA. Um número costuma ter uma
 * linha herdada do CRM e outra da conexão própria, e a thread mostra as duas
 * juntas — é a mesma união que `getMessages` faz. Zerar só a linha clicada
 * deixaria a bolinha acesa com a mensagem que a pessoa acabou de ler.
 *
 * ── Por que não levanta erro ────────────────────────────────────────────
 *
 * Isto roda ao ABRIR a conversa, sem ninguém pedir. Uma falha aqui não pode
 * virar tela de erro por cima de uma conversa que carregou bem: o pior caso
 * aceitável é a bolinha continuar acesa.
 */
export const marcarConversaComoLida = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { conversationId: string }) => input)
  .handler(async ({ data, context }) => {
    const id = String(data.conversationId ?? "").trim();
    if (!id) return { ok: false, marcadas: 0 };

    try {
      const irmas = await conversasDoMesmoNumero(context.supabase, context.ownerId, id);
      const ids = [...new Set([id, ...irmas.map((c) => c.id)])].filter(Boolean);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a RPC nasceu depois do types.ts gerado pelo Lovable
      const supabase: any = context.supabase;
      const { data: marcadas, error } = await supabase.rpc("wa_marcar_lidas", {
        _owner: context.ownerId,
        _conversas: ids,
      });
      if (error) throw new Error(error.message);

      // ── E avisa o WhatsApp ───────────────────────────────────────────
      //
      // Sem isto a sincronia é de mão única: quem lê aqui continua vendo a
      // bolinha no celular. O caminho de volta (ler no celular apaga a bolinha
      // daqui) é o `wa-webhook`.
      //
      // Aguardado, e não solto: no Cloudflare Workers uma promessa ainda
      // pendente quando a resposta sai é cancelada — mesma razão escrita em
      // `push.server.ts`. E o erro morre aqui dentro: a marcação no aparelho é
      // acessório de uma conversa que já abriu bem.
      await avisarWhatsappQueLeu(context.ownerId, id);

      return { ok: true, marcadas: Number(marcadas ?? 0) };
    } catch (e) {
      console.error("[marcarConversaComoLida]", e instanceof Error ? e.message : e);
      return { ok: false, marcadas: 0 };
    }
  });

/**
 * Pede à Evolution que marque a conversa como lida no aparelho.
 *
 * A chave da Evolution é segredo do Supabase e não existe no aplicativo, então
 * quem fala com ela é a Edge Function. Aqui só se bate na porta.
 *
 * Nunca levanta. Uma falha aqui significa "a bolinha continuou acesa no
 * celular", que é exatamente o que acontecia antes desta função existir.
 */
async function avisarWhatsappQueLeu(ownerId: string, conversationId: string): Promise<void> {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return;
  try {
    await fetch(`${url}/functions/v1/wa-lida`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${serviceKey}` },
      body: JSON.stringify({ ownerId, conversationId }),
      // Curto de propósito: isto roda ao ABRIR a conversa, sem ninguém pedir.
      // Segurar a abertura por causa de uma marcação seria trocar um defeito
      // invisível por um visível.
      signal: AbortSignal.timeout(6000),
    });
  } catch (e) {
    console.warn("[wa-lida] não avisou o aparelho:", e instanceof Error ? e.message : e);
  }
}

/**
 * Renomeia a pessoa a partir do painel do chat (11/12).
 *
 * Com ficha: o nome do paciente (nome, primeiro nome e sobrenome). Sem ficha:
 * o nome que a clínica deu ao contato — guardado à parte, porque o WhatsApp
 * reescreve o nome do perfil a cada mensagem.
 */
export const renomearPessoa = createServerFn({ method: "POST" })
  .middleware([exigeConversas])
  .inputValidator(
    (input: { nome: string; patientId?: string | null; crmContactId?: string | null }) => {
      const nome = String(input?.nome ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120);
      if (!nome) throw new Error("Informe o nome.");
      if (!input?.patientId && !input?.crmContactId) throw new Error("Contato inválido.");
      return {
        nome,
        patientId: input.patientId ? String(input.patientId) : null,
        crmContactId: input.crmContactId ? String(input.crmContactId) : null,
      };
    },
  )
  .handler(async ({ data, context }) => {
    if (data.patientId) {
      const espaco = data.nome.indexOf(" ");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- colunas novas fora de types.ts
      const { data: linhas, error } = await (context.supabase as any)
        .from("patients")
        .update({
          name: data.nome,
          first_name: espaco < 0 ? data.nome : data.nome.slice(0, espaco),
          last_name: espaco < 0 ? null : data.nome.slice(espaco + 1),
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.patientId)
        .eq("owner_id", context.ownerId)
        .select("id");
      if (error) throw new Error(error.message);
      if (!linhas?.length) throw new Error("Paciente não encontrado.");
      return { ok: true as const };
    }
    const { clienteAdmin } = await import("@/lib/auth/cliente-admin");
    const admin = await clienteAdmin();
    const { data: linhas, error } = await admin
      .from("wa_contacts")
      .update({ nome_definido: data.nome })
      .eq("owner_id", context.ownerId)
      .eq("crm_contact_id", data.crmContactId)
      .select("id");
    if (error) throw new Error(error.message);
    if (!linhas?.length) throw new Error("Contato não encontrado.");
    return { ok: true as const };
  });
