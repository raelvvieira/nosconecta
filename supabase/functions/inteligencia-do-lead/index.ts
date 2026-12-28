// A Inteligência do Lead: lê as conversas que mudaram e grava em que ponto
// cada uma está, quanto vale e a nota. As regras moram em
// `_shared/inteligencia-do-lead.ts`; aqui só o banco e o modelo.
//
// ── O que roda aqui ─────────────────────────────────────────────────────
//
// De 10 em 10 minutos: as pessoas que mandaram ou receberam mensagem desde a
// última leitura e já estão quietas há alguns minutos. Ler no meio de uma
// troca de mensagens daria uma leitura que muda na mensagem seguinte.
//
// Na primeira vez, as conversas dos últimos 30 dias vão sendo lidas aos
// poucos, `POR_RODADA` por vez, das mais recentes para as mais antigas.
//
// ── O que NÃO acontece aqui ─────────────────────────────────────────────
//
// Nenhuma mensagem é enviada e nada muda na agenda.
//
// ── Modelo ──────────────────────────────────────────────────────────────
//
// Usa `ai_agents.modelo_rotinas` (mais barato) quando configurado; sem ele, o
// mesmo modelo da conversa com o paciente.
import { marcaDaConversa } from "../_shared/conversa-por-numero.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { chamarModelo } from "../_shared/modelo-de-atendimento.ts";
import { anotarConsumo } from "../_shared/consumo-da-ia.ts";
import { catalogoDaLuna, type ProdutoDoCatalogo } from "../_shared/catalogo-de-produtos.ts";
import { trechosDaEquipe } from "../_shared/atualizacao-de-produtos.ts";
import { procurarAtualizacoes } from "../_shared/atualizacao-de-produtos-no-banco.ts";
import { soOSistema } from "../_shared/so-o-sistema.ts";
import { semIaNoConsultorio } from "../_shared/plano-no-banco.ts";
import { transcrever } from "../_shared/robo-do-financeiro.ts";
import {
  autorDaMensagem,
  fichaConferida,
  fichaGuardada,
  FORMATO_DA_FICHA,
  instrucaoDaFicha,
  leituraDoFunil,
  perguntaDaFicha,
  VERSAO_DA_LEITURA,
  type Ficha,
  type MensagemLida,
} from "../_shared/leitura-da-conversa.ts";
import {
  catalogoDeProcedimentos,
  foneCanonico,
  FORMATO_DA_LEITURA_DO_LEAD,
  instrucaoDaLeitura,
  leituraConferida,
  leituraGuardada,
  notaDoLead,
  perguntaDaLeitura,
  ritmoDaConversa,
  transcricaoNumerada,
  type MensagemDaConversa,
} from "../_shared/inteligencia-do-lead.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

/** Pessoas lidas por rodada, por consultório. Cada uma é uma chamada curta ao
 *  modelo; o que sobrar fica para os próximos 10 minutos. */
const POR_RODADA = 15;
/** Só lê depois de a conversa ficar quieta este tanto. */
const MINUTOS_QUIETA = 5;
/** Conversa mais velha que isto não entra na primeira leitura. */
const DIAS_PARA_TRAS = 30;
/** As últimas mensagens. Com a leitura anterior junto, o começo não se perde. */
const MENSAGENS_LIDAS = 50;
/** Leitura da conversa (ficha): só depois de 30 min de conversa parada. */
const MINUTOS_PARA_ESFRIAR = 30;
/** Mensagens já lidas que vão junto, só como contexto. */
const CONTEXTO_ANTIGO = 20;
/** Áudios transcritos por rodada (cada um é uma ida à OpenAI). */
const AUDIOS_POR_RODADA = 10;

interface Pessoa {
  fone: string;
  crmContactId: string;
  conversas: string[];
  ultima: string;
}

async function lerClinica(agente: {
  owner_id: string;
  api_key: string | null;
  model: string | null;
  modelo_rotinas?: string | null;
}) {
  const ownerId = agente.owner_id;
  const agora = Date.now();

  // ── Quem tem coisa nova ─────────────────────────────────────────────
  const { data: conversas, error } = await supabase
    .from("wa_conversations")
    .select("crm_conversation_id, crm_contact_id, last_message_at")
    .eq("owner_id", ownerId)
    .not("crm_conversation_id", "like", "%@g.us")
    .gte("last_message_at", new Date(agora - DIAS_PARA_TRAS * 86_400_000).toISOString())
    .lte("last_message_at", new Date(agora - MINUTOS_QUIETA * 60_000).toISOString())
    .order("last_message_at", { ascending: false })
    .limit(1000);
  if (error) return { ownerId, erro: error.message };
  if (!conversas?.length) return { ownerId, lidas: 0 };

  const idsDeContato = [...new Set(conversas.map((c) => String(c.crm_contact_id ?? "")))].filter(
    (id) => id && !id.endsWith("@lid") && !id.endsWith("@g.us"),
  );
  const telefones = new Map<string, string>();
  for (let i = 0; i < idsDeContato.length; i += 200) {
    const { data } = await supabase
      .from("wa_contacts")
      .select("crm_contact_id, phone_e164, phone_raw")
      .eq("owner_id", ownerId)
      .in("crm_contact_id", idsDeContato.slice(i, i + 200));
    for (const c of data ?? []) {
      const fone = foneCanonico(c.phone_e164 ?? c.phone_raw);
      if (fone) telefones.set(String(c.crm_contact_id), fone);
    }
  }

  // Uma pessoa pode ter mais de uma conversa (a herdada do CRM e a da conexão
  // própria): lidas juntas.
  const pessoas = new Map<string, Pessoa>();
  for (const c of conversas) {
    const fone = telefones.get(String(c.crm_contact_id ?? ""));
    if (!fone) continue;
    const p = pessoas.get(fone);
    if (p) {
      p.conversas.push(String(c.crm_conversation_id));
      if (c.last_message_at > p.ultima) p.ultima = c.last_message_at;
    } else {
      pessoas.set(fone, {
        fone,
        crmContactId: String(c.crm_contact_id),
        conversas: [String(c.crm_conversation_id)],
        ultima: String(c.last_message_at),
      });
    }
  }

  const fones = [...pessoas.keys()];
  const lidas = new Map<
    string,
    { lido_ate: string | null; leitura: unknown; etapa: string; nota: number | null }
  >();
  for (let i = 0; i < fones.length; i += 200) {
    const { data, error: erroLidas } = await supabase
      .from("lead_inteligencia")
      .select("fone, lido_ate, leitura, etapa, nota")
      .eq("owner_id", ownerId)
      .in("fone", fones.slice(i, i + 200));
    if (erroLidas) return { ownerId, erro: erroLidas.message };
    for (const l of data ?? []) lidas.set(String(l.fone), l);
  }

  const pendentes = [...pessoas.values()]
    .filter((p) => {
      const l = lidas.get(p.fone);
      return !l?.lido_ate || new Date(p.ultima).getTime() > new Date(l.lido_ate).getTime();
    })
    .sort((a, b) => (a.ultima < b.ultima ? 1 : -1))
    .slice(0, POR_RODADA);
  if (!pendentes.length) return { ownerId, lidas: 0 };

  // ── O que a instrução precisa saber da clínica ──────────────────────
  const [{ data: ficha }, { data: procs }, { data: unidades }] = await Promise.all([
    supabase.from("clinicas").select("nome").eq("owner_id", ownerId).maybeSingle(),
    supabase
      .from("clinic_procedures")
      .select("id, name, price, price_from")
      .eq("owner_id", ownerId)
      .eq("active", true)
      .order("name"),
    supabase
      .from("clinic_units")
      .select("name, address")
      .eq("owner_id", ownerId)
      .eq("active", true),
  ]);
  const catalogo = catalogoDeProcedimentos(
    (procs ?? []).map((p) => ({
      id: String(p.id),
      nome: String(p.name ?? ""),
      preco: p.price === null ? null : Number(p.price),
      aPartirDe: !!p.price_from,
    })),
  );
  const instrucao = instrucaoDaLeitura({
    clinica: String(ficha?.nome ?? "a clínica"),
    ondeAtende: (unidades ?? []).map((u) =>
      [u.name, u.address].filter((x) => String(x ?? "").trim()).join(" — "),
    ),
    catalogo,
  });

  // A Leitura da conversa (ficha v0.1) onde a chave do consultório estiver
  // ligada; nas outras, a leitura antiga continua como era.
  const { data: chave } = await supabase
    .from("clinicas")
    .select("leitura_da_conversa, perguntas_da_leitura")
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (chave?.leitura_da_conversa) {
    const perguntas = (Array.isArray(chave.perguntas_da_leitura) ? chave.perguntas_da_leitura : [])
      // deno-lint-ignore no-explicit-any
      .map((q: any) => ({
        id: String(q?.id ?? "").slice(0, 60),
        texto: String(q?.texto ?? "").slice(0, 200),
      }))
      .filter((q: { id: string; texto: string }) => q.id && q.texto)
      .slice(0, 10);
    return await lerComFicha(agente, pessoas, lidas, catalogo, perguntas, {
      clinica: String(ficha?.nome ?? "a clínica"),
      ondeAtende: (unidades ?? []).map((u) =>
        [u.name, u.address].filter((x) => String(x ?? "").trim()).join(" — "),
      ),
    });
  }

  let gravadas = 0;
  for (const p of pendentes) {
    const { data: linhas, error: erroMsgs } = await supabase
      .from("wa_messages")
      .select("id, from_me, body, is_private, sent_at")
      .eq("owner_id", ownerId)
      .in("crm_conversation_id", p.conversas)
      .order("sent_at", { ascending: false })
      .limit(MENSAGENS_LIDAS);
    if (erroMsgs) {
      console.warn(`[lead] mensagens de ${p.crmContactId}:`, erroMsgs.message);
      continue;
    }
    const msgs: MensagemDaConversa[] = [...(linhas ?? [])]
      .reverse()
      .filter((m) => !m.is_private && String(m.body ?? "").trim())
      .map((m) => ({
        id: String(m.id),
        daClinica: !!m.from_me,
        texto: String(m.body).trim(),
        em: String(m.sent_at ?? ""),
      }));

    const antes = lidas.get(p.fone);
    const anterior = leituraGuardada(antes?.leitura);

    // Sem nada da pessoa (só disparo, só figurinha) não há o que ler: marca
    // como vista para não voltar a cada 10 minutos.
    if (!msgs.some((m) => !m.daClinica)) {
      await supabase.from("lead_inteligencia").upsert(
        {
          owner_id: ownerId,
          fone: p.fone,
          crm_contact_id: p.crmContactId,
          conversation_id: p.conversas[0],
          lido_ate: p.ultima,
          atualizado_em: new Date().toISOString(),
        },
        { onConflict: "owner_id,fone" },
      );
      continue;
    }

    let texto: string;
    try {
      texto = await chamarModelo({
        chave: agente.api_key,
        // Organizar o funil é rotina de bastidor: modelo mais barato quando
        // configurado; sem ele, o mesmo da conversa.
        modelo: agente.modelo_rotinas?.trim() || agente.model,
        instrucao,
        pergunta: perguntaDaLeitura(anterior, transcricaoNumerada(msgs)),
        // Eram 700, e a resposta média saía com 692: o JSON era cortado no
        // meio e não dava para ler. O teto existe para segurar um caso fora da
        // curva, não para caber justo.
        maxTokens: 2500,
        formato: FORMATO_DA_LEITURA_DO_LEAD,
        nomeDoFormato: "leitura_do_lead",
        anotarUso: (uso) => void anotarConsumo(supabase, ownerId, "lead", uso),
      });
    } catch (e) {
      // Chave vencida ou modelo fora do ar: para este consultório agora e
      // tenta de novo daqui a 10 minutos.
      console.error(`[lead] modelo falhou em ${ownerId}:`, e instanceof Error ? e.message : e);
      break;
    }

    let bruto: unknown;
    try {
      bruto = JSON.parse(texto);
    } catch {
      // Marca como vista mesmo assim. Sem isto a mesma conversa voltava a cada
      // 10 minutos, para sempre: em novembro foram ~1.900 chamadas por dia para
      // gravar ~12 leituras, e foi isso que zerou o crédito da OpenAI em 01/12.
      // A leitura anterior fica como estava; mensagem nova traz a conversa de
      // volta, que é quando há o que ler de novo.
      console.warn(`[lead] resposta ilegível para ${p.crmContactId}`);
      await supabase.from("lead_inteligencia").upsert(
        {
          owner_id: ownerId,
          fone: p.fone,
          crm_contact_id: p.crmContactId,
          conversation_id: p.conversas[0],
          lido_ate: p.ultima,
          atualizado_em: new Date().toISOString(),
        },
        { onConflict: "owner_id,fone" },
      );
      continue;
    }

    const leitura = leituraConferida(bruto, msgs, catalogo, anterior);
    const ritmo = ritmoDaConversa(msgs);
    const nota = notaDoLead(leitura, ritmo, null).total;

    const { error: erroGravar } = await supabase.from("lead_inteligencia").upsert(
      {
        owner_id: ownerId,
        fone: p.fone,
        crm_contact_id: p.crmContactId,
        conversation_id: p.conversas[0],
        etapa: leitura.etapa,
        nota,
        valor: leitura.valor,
        procedimento_id: leitura.procedimentoId,
        leitura,
        ritmo,
        lido_ate: p.ultima,
        atualizado_em: new Date().toISOString(),
      },
      { onConflict: "owner_id,fone" },
    );
    if (erroGravar) {
      console.error(`[lead] não gravou ${p.crmContactId}:`, erroGravar.message);
      continue;
    }
    if (!antes || antes.etapa !== leitura.etapa || antes.nota !== nota) {
      await supabase.from("lead_inteligencia_historico").insert({
        owner_id: ownerId,
        fone: p.fone,
        etapa: leitura.etapa,
        nota,
        valor: leitura.valor,
      });
    }
    gravadas++;
  }

  return { ownerId, lidas: gravadas, faltam: Math.max(0, pessoas.size - lidas.size - gravadas) };
}

// ── A Leitura da conversa (ficha) ───────────────────────────────────────────

type Lidas = Map<
  string,
  { lido_ate: string | null; leitura: unknown; etapa: string; nota: number | null }
>;

async function lerComFicha(
  agente: {
    owner_id: string;
    api_key: string | null;
    model: string | null;
    modelo_rotinas?: string | null;
  },
  pessoas: Map<string, Pessoa>,
  lidas: Lidas,
  catalogo: ReturnType<typeof catalogoDeProcedimentos>,
  perguntasDoDono: { id: string; texto: string }[],
  clinica: { clinica: string; ondeAtende: string[] },
) {
  const ownerId = agente.owner_id;
  const esfriou = Date.now() - MINUTOS_PARA_ESFRIAR * 60_000;
  // Esfriou (30 min sem mensagem de ninguém) e tem coisa nova desde a leitura.
  const pendentes = [...pessoas.values()]
    .filter((p) => new Date(p.ultima).getTime() <= esfriou)
    .filter((p) => {
      const l = lidas.get(p.fone);
      return !l?.lido_ate || new Date(p.ultima).getTime() > new Date(l.lido_ate).getTime();
    })
    .sort((a, b) => (a.ultima < b.ultima ? 1 : -1))
    .slice(0, POR_RODADA);
  if (!pendentes.length) return { ownerId, lidas: 0, modo: "ficha" };

  const instrucao = instrucaoDaFicha({ ...clinica, catalogo });
  const produtos = catalogo.map((c) => c.nome);
  let gravadas = 0;
  let audios = 0;
  let catalogoDosProdutos: ProdutoDoCatalogo[] | null = null;

  for (const p of pendentes) {
    const marcarLida = () =>
      supabase.from("lead_inteligencia").upsert(
        {
          owner_id: ownerId,
          fone: p.fone,
          crm_contact_id: p.crmContactId,
          conversation_id: p.conversas[0],
          lido_ate: p.ultima,
          atualizado_em: new Date().toISOString(),
        },
        { onConflict: "owner_id,fone" },
      );

    const { data: linhas, error: erroMsgs } = await supabase
      .from("wa_messages")
      .select(
        "id, crm_message_id, from_me, body, is_private, sent_at, tem_anexo, attachments, transcricao",
      )
      .eq("owner_id", ownerId)
      .in("crm_conversation_id", p.conversas)
      .order("sent_at", { ascending: false })
      .limit(MENSAGENS_LIDAS + CONTEXTO_ANTIGO);
    if (erroMsgs) {
      console.warn(`[leitura] mensagens de ${p.crmContactId}:`, erroMsgs.message);
      continue;
    }
    const brutas = [...(linhas ?? [])].reverse().filter((m) => !m.is_private);

    // Quem escreveu cada mensagem da clínica: a IA (registrada pelo agente)
    // ou uma pessoa. Lembrete do sistema é reconhecido pelo texto.
    const ids = brutas
      .filter((m) => m.from_me)
      .flatMap((m) => [String(m.id), String(m.crm_message_id ?? "")]);
    const daIa = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabase
        .from("ai_agent_messages")
        .select("wa_message_id")
        .eq("owner_id", ownerId)
        .in("wa_message_id", ids.slice(i, i + 200).filter(Boolean));
      for (const r of data ?? []) daIa.add(String(r.wa_message_id));
    }

    const msgs: MensagemLida[] = [];
    for (const m of brutas) {
      // deno-lint-ignore no-explicit-any
      const anexos: any[] = Array.isArray(m.attachments) ? m.attachments : [];
      const ehAudio = anexos.some((a) => a?.tipo === "audio");
      let texto = String(m.body ?? "").trim();
      if (ehAudio && !m.from_me) {
        let transcrito = String(m.transcricao ?? "").trim();
        if (!transcrito && m.crm_message_id && audios < AUDIOS_POR_RODADA) {
          audios++;
          transcrito = (await transcrever(supabase, ownerId, String(m.crm_message_id))) ?? "";
          if (transcrito) {
            await supabase.from("wa_messages").update({ transcricao: transcrito }).eq("id", m.id);
          }
        }
        texto = transcrito ? `[áudio] ${transcrito}` : "[áudio sem transcrição]";
      } else if (!texto && m.tem_anexo) {
        const tipo = String(anexos[0]?.tipo ?? "arquivo");
        texto = `[${m.from_me ? "clínica" : "cliente"} enviou ${tipo === "image" || tipo === "imagem" ? "uma foto" : tipo === "video" ? "um vídeo" : "um arquivo"}]`;
      }
      if (!texto) continue;
      msgs.push({
        id: String(m.id),
        autor: autorDaMensagem({
          fromMe: !!m.from_me,
          daIa: daIa.has(String(m.id)) || daIa.has(String(m.crm_message_id ?? "")),
          texto,
        }),
        texto,
        em: String(m.sent_at ?? ""),
      });
    }

    const antes = lidas.get(p.fone);
    const lidoAte = antes?.lido_ate ? new Date(antes.lido_ate).getTime() : 0;
    const novas = msgs.filter((m) => new Date(m.em).getTime() > lidoAte);
    const contexto = msgs
      .filter((m) => new Date(m.em).getTime() <= lidoAte)
      .slice(-CONTEXTO_ANTIGO);

    // Regra 1: só lê se o CLIENTE escreveu desde a última leitura.
    if (!novas.some((m) => m.autor === "cliente")) {
      await marcarLida();
      continue;
    }

    const { data: ultimaFicha } = await supabase
      .from("conversa_fichas")
      .select("ficha")
      .eq("owner_id", ownerId)
      .eq("fone", p.fone)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const fichaAnterior: Ficha | null = fichaGuardada(ultimaFicha?.ficha);

    let uso: { entrada: number; saida: number; modelo: string } | null = null;
    const pedir = () =>
      chamarModelo({
        chave: agente.api_key,
        modelo: agente.modelo_rotinas?.trim() || agente.model,
        instrucao,
        pergunta: perguntaDaFicha({
          anterior: fichaAnterior,
          perguntasDoDono,
          contexto,
          novas,
        }),
        maxTokens: 3000,
        formato: FORMATO_DA_FICHA,
        nomeDoFormato: "ficha_da_conversa",
        anotarUso: (u) => {
          uso = { entrada: u.entrada, saida: u.saida, modelo: u.modelo };
          void anotarConsumo(supabase, ownerId, "lead", u);
        },
      });

    // Formato errado: tenta mais uma vez; falhou de novo, grava o erro.
    let bruto: unknown = null;
    let erro: string | null = null;
    for (let tentativa = 0; tentativa < 2 && bruto === null; tentativa++) {
      try {
        bruto = JSON.parse(await pedir());
      } catch (e) {
        erro = e instanceof Error ? e.message : String(e);
        if (/chave|modelo|quota|401|429/i.test(erro)) break;
      }
    }
    if (bruto === null) {
      await supabase.from("conversa_leitura_erros").insert({
        owner_id: ownerId,
        fone: p.fone,
        erro: String(erro ?? "resposta ilegível").slice(0, 500),
      });
      // Não volta a cada 10 minutos para a mesma conversa (crédito da OpenAI).
      await marcarLida();
      if (erro && /chave|quota|401|429/i.test(erro)) break;
      continue;
    }

    const { ficha: conferida, marcas } = fichaConferida(bruto, msgs, produtos);
    const anteriorLead = leituraGuardada(antes?.leitura);
    const leitura = leituraDoFunil(bruto, conferida, msgs, catalogo, anteriorLead);
    const ritmo = ritmoDaConversa(
      msgs.map((m) => ({ id: m.id, daClinica: m.autor !== "cliente", texto: m.texto, em: m.em })),
    );
    const nota = notaDoLead(leitura, ritmo, null).total;

    // deno-lint-ignore no-explicit-any
    const u = uso as any;
    const { error: erroFicha } = await supabase.from("conversa_fichas").upsert(
      {
        owner_id: ownerId,
        fone: p.fone,
        crm_contact_id: p.crmContactId,
        conversation_id: p.conversas[0],
        lida_ate: p.ultima,
        ficha: conferida,
        marcas,
        modelo: u?.modelo ?? null,
        versao: VERSAO_DA_LEITURA,
        tokens_entrada: u?.entrada ?? null,
        tokens_saida: u?.saida ?? null,
      },
      { onConflict: "owner_id,fone,lida_ate", ignoreDuplicates: true },
    );
    if (erroFicha) console.error(`[leitura] ficha de ${p.crmContactId}:`, erroFicha.message);

    // ── Produtos: a equipe explicou ou deu preço? ──────────────────────
    // Vira sugestão para o administrador (nada muda sozinho). Uma falha aqui
    // não derruba a leitura.
    //
    // Pessoa com conversa no número de outra unidade fica de fora (28/12): o
    // catálogo daqui é o da unidade principal, e o preço de Porto Alegre
    // viraria sugestão de trocar o de Florianópolis. Os preços de cada
    // unidade saem da leitura própria dela.
    const deOutraUnidade = p.conversas.some((c) => marcaDaConversa(c));
    const trechos = deOutraUnidade ? [] : trechosDaEquipe(novas);
    if (trechos.length) {
      try {
        catalogoDosProdutos ??= await catalogoDaLuna(supabase, ownerId);
        await procurarAtualizacoes(supabase, agente, catalogoDosProdutos, trechos, {
          fone: p.fone,
          conversationId: p.conversas[0] ?? null,
        });
      } catch (e) {
        console.warn(`[leitura] atualizações de produto de ${p.crmContactId}:`, e);
      }
    }

    // ── O distribuidor: o que a ficha muda na hora ──────────────────────
    // Pediu para parar: "não contatar" já, e a retomada antiga em andamento
    // morre junto. Só deixa a IA mais cuidadosa, então vale mesmo em sombra.
    if (conferida.pediu_para_parar?.valor === "sim") {
      const agoraIso = new Date().toISOString();
      await supabase
        .from("ai_agent_sessions")
        .update({ nao_contatar_em: agoraIso })
        .eq("owner_id", ownerId)
        .eq("contact_id", p.crmContactId)
        .is("nao_contatar_em", null);
      await supabase
        .from("ai_agent_sessions")
        .update({ recovery_status: "cancelada", recovery_motivo: "pediu para parar (leitura)" })
        .eq("owner_id", ownerId)
        .eq("contact_id", p.crmContactId)
        .in("recovery_status", ["ativa", "enviando"]);
    }

    const { error: erroGravar } = await supabase.from("lead_inteligencia").upsert(
      {
        owner_id: ownerId,
        fone: p.fone,
        crm_contact_id: p.crmContactId,
        conversation_id: p.conversas[0],
        etapa: leitura.etapa,
        nota,
        valor: leitura.valor,
        procedimento_id: leitura.procedimentoId,
        leitura,
        ritmo,
        lido_ate: p.ultima,
        atualizado_em: new Date().toISOString(),
      },
      { onConflict: "owner_id,fone" },
    );
    if (erroGravar) {
      console.error(`[leitura] não gravou ${p.crmContactId}:`, erroGravar.message);
      continue;
    }
    if (!antes || antes.etapa !== leitura.etapa || antes.nota !== nota) {
      await supabase.from("lead_inteligencia_historico").insert({
        owner_id: ownerId,
        fone: p.fone,
        etapa: leitura.etapa,
        nota,
        valor: leitura.valor,
      });
    }
    gravadas++;
  }
  return { ownerId, lidas: gravadas, audios, modo: "ficha" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const barrado = soOSistema(req);
  if (barrado) return barrado;
  try {
    const { data: agentes, error } = await supabase
      .from("ai_agents")
      .select("owner_id, api_key, model, modelo_rotinas");
    if (error) throw new Error(error.message);

    const resultado = [];
    for (const a of agentes ?? []) {
      // Um consultório não derruba os outros.
      try {
        const semIa = await semIaNoConsultorio(supabase, a.owner_id, new Date());
        resultado.push(semIa ? { ownerId: a.owner_id, motivo: semIa } : await lerClinica(a));
      } catch (e) {
        console.error(`[inteligencia-do-lead] falhou em ${a.owner_id}:`, e);
        resultado.push({ ownerId: a.owner_id, motivo: e instanceof Error ? e.message : "falhou" });
      }
    }
    return Response.json({ ok: true, clinicas: resultado });
  } catch (e) {
    console.error("[inteligencia-do-lead]", e);
    return Response.json({ error: String(e) }, { status: 500 });
  }
});
