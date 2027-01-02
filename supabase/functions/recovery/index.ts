// O Recovery unificado: follow-up, retomada e reativação, um motor só.
//
// ── O que roda aqui ─────────────────────────────────────────────────────
//
// De 10 em 10 minutos, em cada conta com o Recovery em sombra ou ligado: para cada
// pessoa com ficha da Leitura da conversa, vê se um momento de avaliar venceu
// (os momentos dependem de como a conversa parou) e decide — primeiro pelas
// travas fixas, depois pela IA, que lê a ficha, a conversa e as tentativas
// anteriores. Cada decisão vira uma linha em `recovery_avaliacoes`.
//
// ── Modo sombra ─────────────────────────────────────────────────────────
//
// NENHUMA mensagem é enviada daqui. A linha é o registro do que o Recovery
// teria feito, para a equipe conferir antes de ele ganhar a chave de enviar.
// Enquanto isso o motor antigo (`agente-followup`) segue como está, então
// ninguém recebe nada em dobro.
//
// As regras moram em `_shared/recovery.ts` (com `tests/recovery.ts`).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { chamarModelo } from "../_shared/modelo-de-atendimento.ts";
import { anotarConsumo } from "../_shared/consumo-da-ia.ts";
import { soOSistema } from "../_shared/so-o-sistema.ts";
import { semIaNoConsultorio } from "../_shared/plano-no-banco.ts";
import { instrucaoDaLuna } from "../_shared/atendimento.ts";
import { foneCanonico } from "../_shared/inteligencia-do-lead.ts";
import { enviarWhatsapp } from "../_shared/whatsapp-send.ts";
import { marcaDaConversa } from "../_shared/conversa-por-numero.ts";
import { telefoneDoJid } from "../_shared/evolution-mapear.ts";
import { debitDailyUsage, getDailyUsage } from "../_shared/daily-quota.ts";
import { fichaGuardada, type Ficha } from "../_shared/leitura-da-conversa.ts";
import { esperaDeDigitacao, normalizarRitmo } from "../_shared/humanizacao.ts";
import { semTravessao } from "../_shared/sem-travessao.ts";
import { cumprimentoNaHora } from "../_shared/cumprimento-na-hora.ts";
import {
  bolhasDaMensagem,
  decisaoConferida,
  faseDoMomento,
  FORMATO_DA_DECISAO,
  equipeFalou,
  instrucaoDoRecovery,
  INTERVALO_MINIMO,
  MAXIMO_POR_DIA,
  MAXIMO_POR_SILENCIO,
  momentoQueVenceu,
  momentosDe,
  perguntaDoRecovery,
  prioridade,
  ritmoDaFicha,
  travaDoRecovery,
  VERSAO_DO_RECOVERY,
  type DecisaoDoRecovery,
} from "../_shared/recovery.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

/** Avaliações com IA por rodada, por conta. O resto fica para os próximos 10 min. */
const POR_RODADA = 12;
/** Ficha mais velha que isto não entra: reativação ainda está desligada. */
const DIAS_PARA_TRAS = 31;
/** Mensagens da conversa que a IA lê. */
const MENSAGENS = 30;
/** Avalia só dentro deste horário (São Paulo), como se fosse mandar. */
const JANELA = { inicio: 8, fim: 21 };

const HORA_SP = (d: Date) =>
  Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      hour: "numeric",
      hour12: false,
    }).format(d),
  ) % 24;

const quandoSP = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

interface Avaliacao {
  fone: string;
  parada_em: string;
  momento_min: number;
  decisao: string;
  abordagem: string | null;
  mensagem: string | null;
  modo: string | null;
  enviada_em: string | null;
  proxima_em: string | null;
  created_at: string;
}

async function avaliarConta(
  // deno-lint-ignore no-explicit-any
  agente: any,
  modoDaConta: "sombra" | "ligado",
  ligadoDesde: string | null,
) {
  const ownerId: string = agente.owner_id;
  const agora = new Date();
  if (HORA_SP(agora) < JANELA.inicio || HORA_SP(agora) >= JANELA.fim)
    return { ownerId, motivo: "fora da janela" };

  // ── As fichas mais recentes de cada pessoa ────────────────────────────
  const desde = new Date(agora.getTime() - DIAS_PARA_TRAS * 86_400_000).toISOString();
  const { data: linhas, error } = await supabase
    .from("conversa_fichas")
    .select("id, fone, crm_contact_id, conversation_id, lida_ate, ficha")
    .eq("owner_id", ownerId)
    .gte("lida_ate", desde)
    .order("created_at", { ascending: false })
    .limit(3000);
  if (error) return { ownerId, erro: error.message };
  // deno-lint-ignore no-explicit-any
  const atual = new Map<string, any>();
  for (const l of linhas ?? []) if (!atual.has(l.fone)) atual.set(String(l.fone), l);

  const { data: feitas } = await supabase
    .from("recovery_avaliacoes")
    .select(
      "fone, parada_em, momento_min, decisao, abordagem, mensagem, modo, enviada_em, proxima_em, created_at",
    )
    .eq("owner_id", ownerId)
    .gte("created_at", desde)
    .order("created_at", { ascending: true })
    .limit(5000);
  const avaliacoesDe = new Map<string, Avaliacao[]>();
  for (const a of (feitas ?? []) as Avaliacao[]) {
    const l = avaliacoesDe.get(a.fone) ?? [];
    l.push(a);
    avaliacoesDe.set(a.fone, l);
  }

  // ── Quem tem um momento vencendo (pela hora da leitura) ───────────────
  // A parada real só é conhecida lendo as mensagens; a hora da leitura é um
  // limite por baixo, que basta para não abrir a conversa de quem nem chegou
  // ao primeiro momento.
  const candidatos = [...atual.values()]
    .map((l) => {
      const ficha = fichaGuardada(l.ficha);
      if (!ficha) return null;
      const ritmo = ritmoDaFicha(ficha);
      const min = (agora.getTime() - new Date(l.lida_ate).getTime()) / 60_000;
      // Para o dia combinado, o momento é absoluto: com a hora da leitura no
      // lugar da parada, "venceu" continua querendo dizer "o dia chegou".
      const primeiro = momentosDe(ritmo, { ficha, paradaEm: l.lida_ate })[0];
      if (primeiro === undefined || min < primeiro) return null;
      return { linha: l, ficha, ritmo, prioridade: prioridade(ficha, min) };
    })
    .filter((c): c is NonNullable<typeof c> => !!c)
    .sort((a, b) => b.prioridade - a.prioridade);

  let instrucao: string | null = null;
  let comIa = 0;
  let porRegra = 0;
  let olhadas = 0;
  let enviadas = 0;

  for (const c of candidatos) {
    if (comIa >= POR_RODADA || olhadas >= POR_RODADA * 6) break;
    olhadas++;
    const l = c.linha;

    // ── A conversa ──────────────────────────────────────────────────────
    const { data: convs } = await supabase
      .from("wa_conversations")
      .select("crm_conversation_id")
      .eq("owner_id", ownerId)
      .eq("crm_contact_id", l.crm_contact_id);
    const idsConv = (convs ?? []).map((x) => String(x.crm_conversation_id));
    if (!idsConv.length) continue;
    const { data: brutas } = await supabase
      .from("wa_messages")
      .select("from_me, body, is_private, sent_at, transcricao, tem_anexo")
      .eq("owner_id", ownerId)
      .in("crm_conversation_id", idsConv)
      .eq("is_private", false)
      .order("sent_at", { ascending: false })
      .limit(MENSAGENS);
    const msgs = [...(brutas ?? [])].reverse();
    const real = msgs[msgs.length - 1];
    if (!real) continue;

    // O cliente escreveu depois da leitura: o ciclo acabou e a conversa voltou
    // para o atendimento normal. A próxima leitura cobre o resto.
    if (!real.from_me && new Date(real.sent_at) > new Date(l.lida_ate)) continue;

    // O relógio conta do último recado que NÃO é do próprio Recovery. Se a
    // mensagem dele recomeçasse o ciclo, o silêncio nunca teria fim nem limite.
    const dele = (a: Avaliacao) =>
      a.decisao === "mandar" && !!a.mensagem && (!!a.enviada_em || a.modo !== "ligado");
    const mandadas = (avaliacoesDe.get(l.fone) ?? []).filter(dele);
    // Cada bolha chega como uma mensagem separada no WhatsApp.
    const textosDele = new Set(
      mandadas.flatMap((a) => [
        String(a.mensagem).trim(),
        ...bolhasDaMensagem(a.mensagem),
        ...bolhasDaMensagem(a.mensagem).map(semTravessao),
      ]),
    );
    let ultima = real;
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m.from_me && textosDele.has(String(m.body ?? "").trim())) continue;
      ultima = m;
      break;
    }

    const parada = String(ultima.sent_at);
    const minutosParada = (agora.getTime() - new Date(parada).getTime()) / 60_000;
    const doCiclo = (avaliacoesDe.get(l.fone) ?? []).filter(
      (a) => new Date(a.parada_em).getTime() === new Date(parada).getTime(),
    );
    // Parar é para sempre: depois de uma trava de parar, nenhum ciclo novo.
    if ((avaliacoesDe.get(l.fone) ?? []).some((a) => a.decisao === "parar")) continue;
    const momentos = momentosDe(c.ritmo, { ficha: c.ficha, paradaEm: parada });
    let momento = momentoQueVenceu({
      ritmo: c.ritmo,
      minutosParada,
      jaAvaliados: doCiclo.map((a) => a.momento_min),
      momentos,
    });
    // Fora da tabela: a IA pediu para olhar de novo num momento escolhido por
    // ela, e esse momento chegou sem nenhuma avaliação depois.
    if (momento === null) {
      const pedido = [...doCiclo].reverse().find((a) => a.proxima_em);
      const em = pedido?.proxima_em ? new Date(pedido.proxima_em) : null;
      if (em && em <= agora && !doCiclo.some((a) => new Date(a.created_at) >= em))
        momento = Math.round(minutosParada);
    }
    if (momento === null) continue;
    // Um ciclo que já decidiu parar ou pausar não volta a ser avaliado.
    if (doCiclo.some((a) => a.decisao === "pausar")) continue;

    const fase = faseDoMomento(momento);
    // ── A cadência até aqui ─────────────────────────────────────────────
    const quandoFoi = (a: Avaliacao) => new Date(a.enviada_em ?? a.created_at).getTime();
    const noSilencio = doCiclo.filter(dele);
    const emUmDia = mandadas.filter((a) => quandoFoi(a) > agora.getTime() - 86_400_000);
    const ultimaDele = mandadas.length ? Math.max(...mandadas.map(quandoFoi)) : null;
    const cadencia = {
      ritmo: c.ritmo,
      fase,
      enviadasNoSilencio: noSilencio.length,
      enviadasEm24h: emUmDia.length,
      minutosDesdeAUltima:
        ultimaDele === null ? null : Math.round((agora.getTime() - ultimaDele) / 60_000),
    };
    const maximo = MAXIMO_POR_SILENCIO[c.ritmo];
    const ultimoMomento =
      momento >= (momentos[momentos.length - 1] ?? Infinity) || noSilencio.length >= maximo - 1;

    // ── Os fatos que as travas precisam ─────────────────────────────────
    const [{ data: sessao }, temAgendamentoFuturo] = await Promise.all([
      supabase
        .from("ai_agent_sessions")
        .select("nao_contatar_em")
        .eq("owner_id", ownerId)
        .eq("contact_id", l.crm_contact_id)
        .not("nao_contatar_em", "is", null)
        .limit(1)
        .maybeSingle(),
      agendamentoFuturo(ownerId, l.fone),
    ]);
    const textoUltima = String(ultima.body ?? ultima.transcricao ?? "").trim();
    const trava = travaDoRecovery({
      ficha: c.ficha,
      perguntaSemResposta: !ultima.from_me && /\?\s*$/.test(textoUltima),
      naoContatar: !!sessao?.nao_contatar_em,
      temAgendamentoFuturo,
      cadencia,
      equipeJaAvisada: doCiclo.some((a) => a.decisao === "chamar_equipe"),
    });

    // Ligado só vale para conversa que parou depois de ligar. As que já
    // estavam paradas seguem só avaliadas: ninguém recebe retomada de conversa
    // antiga de surpresa.
    // E só onde quem atende é a IA: se alguém da equipe escreveu, ele avalia
    // mas não envia.
    let modo: "sombra" | "ligado" =
      modoDaConta === "ligado" && ligadoDesde && new Date(parada) >= new Date(ligadoDesde)
        ? "ligado"
        : "sombra";
    // E só no número principal: a retomada escreve com o manual, os preços e a
    // agenda dele. Conversa do número de outra unidade fica só avaliada.
    if (marcaDaConversa(l.conversation_id)) modo = "sombra";
    if (modo === "ligado") {
      const { data: sessoesDaIa } = await supabase
        .from("ai_agent_sessions")
        .select("id")
        .eq("owner_id", ownerId)
        .eq("contact_id", l.crm_contact_id);
      const idsSessao = (sessoesDaIa ?? []).map((x) => String(x.id));
      const { data: daIa } = idsSessao.length
        ? await supabase
            .from("ai_agent_messages")
            .select("content")
            .eq("owner_id", ownerId)
            .in("session_id", idsSessao)
            .eq("direction", "saida")
            .order("created_at", { ascending: false })
            .limit(200)
        : { data: [] };
      const textosDaIa = new Set([
        ...textosDele,
        ...(daIa ?? []).map((x) => String(x.content ?? "").trim()),
      ]);
      if (equipeFalou(msgs, textosDaIa)) modo = "sombra";
    }
    const linhaBase = {
      owner_id: ownerId,
      fone: l.fone,
      crm_contact_id: l.crm_contact_id,
      conversation_id: l.conversation_id,
      ficha_id: l.id,
      parada_em: parada,
      momento_min: momento,
      fase,
      ritmo: c.ritmo,
      prioridade: c.prioridade,
      modo,
      versao: VERSAO_DO_RECOVERY,
    };

    if (trava) {
      await supabase
        .from("recovery_avaliacoes")
        .upsert(
          { ...linhaBase, decisao: trava.decisao, quem_decidiu: "regra", motivo: trava.motivo },
          { onConflict: "owner_id,fone,parada_em,momento_min", ignoreDuplicates: true },
        );
      porRegra++;
      continue;
    }

    // ── A IA decide ─────────────────────────────────────────────────────
    if (instrucao === null) {
      try {
        const montada = await instrucaoDaLuna(supabase, ownerId, agente, null, agora);
        instrucao = instrucaoDoRecovery(montada.texto);
      } catch (e) {
        console.error("[recovery] instrução:", e);
        return { ownerId, erro: "não montou a instrução" };
      }
    }
    const conversa = msgs
      .map((m) => {
        const t =
          String(m.body ?? "").trim() ||
          (m.transcricao ? `[áudio] ${m.transcricao}` : m.tem_anexo ? "[anexo]" : "");
        return t ? `${quandoSP(m.sent_at)} ${m.from_me ? "CLÍNICA" : "CLIENTE"}: ${t}` : "";
      })
      .filter(Boolean)
      .join("\n");
    const horas = [
      ...new Set(msgs.filter((m) => !m.from_me).map((m) => HORA_SP(new Date(m.sent_at)))),
    ].sort((a, b) => a - b);
    const haQuanto = cadencia.minutosDesdeAUltima;
    const textoDaCadencia = [
      `- Mensagens suas neste silêncio: ${noSilencio.length} de no máximo ${maximo}.`,
      `- Mensagens suas nas últimas 24 h: ${emUmDia.length} de no máximo ${MAXIMO_POR_DIA}.`,
      haQuanto === null
        ? "- Você ainda não mandou nada para esta pessoa."
        : `- Sua última mensagem foi há ${Math.round(haQuanto / 60)} h (mínimo entre mensagens nesta fase: ${Math.round(INTERVALO_MINIMO[fase] / 60)} h).`,
      horas.length
        ? `- Horas do dia em que a pessoa escreveu nesta conversa: ${horas.map((h) => `${h}h`).join(", ")}.`
        : "- Sem registro de horários da pessoa.",
    ].join("\n");
    const tentativas = mandadas.slice(-4).map((a) => ({
      em: quandoSP(a.created_at),
      abordagem: String(a.abordagem ?? ""),
      mensagem: bolhasDaMensagem(a.mensagem).join(" / "),
    }));

    let uso: { entrada: number; saida: number; modelo: string } | null = null;
    let decisao: DecisaoDoRecovery;
    try {
      const texto = await chamarModelo({
        chave: agente.api_key,
        modelo: agente.modelo_rotinas?.trim() || agente.model,
        instrucao,
        pergunta: perguntaDoRecovery({
          fase,
          ritmo: c.ritmo,
          momentoMin: momento,
          ultimoMomento,
          ficha: c.ficha as Ficha,
          conversa,
          tentativas,
          cadencia: textoDaCadencia,
          agora: quandoSP(agora.toISOString()),
        }),
        // Folga, não tamanho: nos modelos que raciocinam, o raciocínio conta
        // aqui, e um teto curto devolve a decisão vazia.
        maxTokens: 4000,
        // `chamarModelo` espera o esquema embrulhado. Passado cru, a OpenAI
        // recusava toda chamada e nenhuma conversa chegava a ser decidida pela IA.
        formato: { type: "json_schema", schema: FORMATO_DA_DECISAO },
        nomeDoFormato: "decisao_do_recovery",
        anotarUso: (u) => {
          uso = { entrada: u.entrada, saida: u.saida, modelo: u.modelo };
          void anotarConsumo(supabase, ownerId, "followup", u);
        },
      });
      decisao = decisaoConferida(JSON.parse(texto), {
        abordagensUsadas: tentativas.map((t) => t.abordagem),
        ultimoMomento,
      });
    } catch (e) {
      const erro = e instanceof Error ? e.message : String(e);
      console.warn(`[recovery] ${l.fone}:`, erro);
      if (/chave|quota|401|429/i.test(erro)) break;
      continue;
    }
    // O cumprimento segue o relógio já aqui, antes de gravar: o texto gravado
    // tem de ser o que sai, porque é por ele que o Recovery reconhece depois
    // as próprias mensagens.
    if (decisao.mensagem)
      decisao = {
        ...decisao,
        mensagem: bolhasDaMensagem(decisao.mensagem)
          .map((b) => cumprimentoNaHora(b, agora))
          .join("\n\n"),
      };
    comIa++;
    const u = uso as { entrada: number; saida: number; modelo: string } | null;
    const { data: gravada } = await supabase
      .from("recovery_avaliacoes")
      .upsert(
        {
          ...linhaBase,
          decisao: decisao.decisao,
          quem_decidiu: "ia",
          motivo: decisao.motivo,
          abordagem: decisao.abordagem === "nenhuma" ? null : decisao.abordagem,
          mensagem: decisao.mensagem || null,
          proxima_em: decisao.olharDeNovoMin
            ? new Date(agora.getTime() + decisao.olharDeNovoMin * 60_000).toISOString()
            : null,
          modelo: u?.modelo ?? null,
          tokens_entrada: u?.entrada ?? null,
          tokens_saida: u?.saida ?? null,
        },
        { onConflict: "owner_id,fone,parada_em,momento_min", ignoreDuplicates: true },
      )
      .select("id")
      .maybeSingle();

    // ── Com a chave de enviar ───────────────────────────────────────────
    if (modo === "ligado" && decisao.decisao === "mandar" && gravada?.id) {
      const resultado = await enviar({
        agente,
        avaliacaoId: gravada.id,
        conversationId: String(l.conversation_id ?? ""),
        idsConv,
        // A última mensagem de verdade (pode ser uma dele): o que importa é
        // ninguém ter escrito depois dela enquanto a IA decidia.
        parada: String(real.sent_at),
        mensagem: decisao.mensagem,
        abordagem: decisao.abordagem,
      });
      if (resultado === "enviada") enviadas++;
    }
  }
  return { ownerId, modo: modoDaConta, candidatos: candidatos.length, comIa, porRegra, enviadas };
}

/**
 * O envio de verdade, só no modo ligado.
 *
 * A decisão levou segundos; antes de mandar, confere tudo de novo: a pessoa
 * não escreveu nesse meio-tempo, o agente está ligado e há cota no número.
 * A linha em `ai_agent_messages` é gravada ANTES de enviar (quando a conversa
 * tem sessão da Luna), para o eco que volta pelo webhook ser reconhecido como
 * dela, e não como "a equipe assumiu".
 */
async function enviar(p: {
  // deno-lint-ignore no-explicit-any
  agente: any;
  avaliacaoId: string;
  conversationId: string;
  idsConv: string[];
  parada: string;
  mensagem: string;
  abordagem: string;
}): Promise<"enviada" | "nao"> {
  const ownerId: string = p.agente.owner_id;
  const naoSaiu = async (motivo: string) => {
    await supabase
      .from("recovery_avaliacoes")
      .update({ motivo: `não saiu: ${motivo}`.slice(0, 300) })
      .eq("id", p.avaliacaoId);
    return "nao" as const;
  };
  const agora = new Date();
  if (!p.agente.enabled) return naoSaiu("agente desligado");
  if (p.agente.circuit_open_until && new Date(p.agente.circuit_open_until) > agora)
    return naoSaiu("agente em pausa por erro");
  const telefone = telefoneDoJid(p.conversationId);
  if (!p.conversationId || !telefone) return naoSaiu("conversa sem número");

  const { data: depois } = await supabase
    .from("wa_messages")
    .select("id")
    .eq("owner_id", ownerId)
    .in("crm_conversation_id", p.idsConv)
    .gt("sent_at", p.parada)
    .limit(1);
  if (depois?.length) return naoSaiu("a conversa andou enquanto ele decidia");

  const { limit, usedToday } = await getDailyUsage(supabase, ownerId);
  if (usedToday >= limit) return naoSaiu("cota diária do número esgotada");

  const { data: sessao } = await supabase
    .from("ai_agent_sessions")
    .select("id")
    .eq("owner_id", ownerId)
    .eq("conversation_id", p.conversationId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  // Bolha por bolha, com a pausa de quem digita: o "Oii, bom dia!" chega
  // antes, sozinho, e o assunto vem na seguinte. Cada bolha ganha a sua linha
  // em `ai_agent_messages` ANTES de sair, para o eco dela ser reconhecido.
  const ritmo = normalizarRitmo({
    debounceSegundos: p.agente.debounce_seconds,
    segmentar: p.agente.segment_enabled,
    limite: p.agente.segment_limit,
    minimo: p.agente.segment_min_size,
    msPorCaractere: Number(p.agente.delay_per_character ?? 0),
  });
  const bolhas = bolhasDaMensagem(p.mensagem).map(semTravessao);
  let saiu = 0;
  for (const bolha of bolhas) {
    if (saiu > 0) {
      await new Promise((r) => setTimeout(r, Math.max(1500, esperaDeDigitacao(bolha, ritmo))));
      // A pessoa respondeu no meio: o resto não faz mais sentido.
      const { data: chegou } = await supabase
        .from("wa_messages")
        .select("id")
        .eq("owner_id", ownerId)
        .in("crm_conversation_id", p.idsConv)
        .eq("from_me", false)
        .gt("sent_at", agora.toISOString())
        .limit(1);
      if (chegou?.length) break;
    }
    let linhaId: string | null = null;
    if (sessao?.id) {
      const { data: linha } = await supabase
        .from("ai_agent_messages")
        .insert({
          owner_id: ownerId,
          session_id: sessao.id,
          direction: "saida",
          content: bolha,
          recovery_trilha: "RECOVERY",
          recovery_mecanismo: p.abordagem,
        })
        .select("id")
        .maybeSingle();
      linhaId = linha?.id ?? null;
    }
    try {
      const envio = await enviarWhatsapp(
        supabase,
        ownerId,
        { conversation_id: p.conversationId, phone: telefone },
        bolha,
        null,
      );
      if (linhaId && typeof envio?.messageId === "string") {
        await supabase
          .from("ai_agent_messages")
          .update({ wa_message_id: envio.messageId })
          .eq("id", linhaId);
      }
      saiu++;
    } catch (e) {
      if (linhaId) await supabase.from("ai_agent_messages").delete().eq("id", linhaId);
      // Se nem a primeira saiu, nada foi enviado. Se já saiu alguma, para aqui.
      if (!saiu) return naoSaiu(e instanceof Error ? e.message : String(e));
      break;
    }
  }
  if (!saiu) return naoSaiu("mensagem vazia");

  await debitDailyUsage(supabase, ownerId, "recovery", saiu);
  await supabase
    .from("recovery_avaliacoes")
    .update({ enviada_em: new Date().toISOString() })
    .eq("id", p.avaliacaoId);
  if (sessao?.id)
    await supabase
      .from("ai_agent_sessions")
      .update({ last_outbound_at: new Date().toISOString() })
      .eq("id", sessao.id);
  return "enviada";
}

/** Tem horário marcado de hoje em diante (não cancelado nem concluído)? */
async function agendamentoFuturo(ownerId: string, fone: string): Promise<boolean> {
  const fim = fone.slice(-8);
  const { data: pacientes } = await supabase
    .from("patients")
    .select("id, phone")
    .eq("owner_id", ownerId)
    .ilike("phone", `%${fim.slice(0, 4)}%${fim.slice(4)}%`)
    .limit(10);
  const ids = (pacientes ?? []).filter((p) => foneCanonico(p.phone) === fone).map((p) => p.id);
  if (!ids.length) return false;
  const hoje = new Date().toISOString().slice(0, 10);
  const { data } = await supabase
    .from("appointments")
    .select("id")
    .in("patient_id", ids)
    .gte("date", hoje)
    .not("status", "in", "(cancelled,completed)")
    .limit(1);
  return !!data?.length;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const barrado = soOSistema(req);
  if (barrado) return barrado;
  try {
    const { data: contas, error: erroContas } = await supabase
      .from("clinicas")
      .select("owner_id, recovery_modo, recovery_ligado_desde")
      .in("recovery_modo", ["sombra", "ligado"]);
    if (erroContas) throw new Error(erroContas.message);
    const modoDe = new Map(
      (contas ?? []).map((c) => [String(c.owner_id), c.recovery_modo as "sombra" | "ligado"]),
    );
    const desdeDe = new Map(
      (contas ?? []).map((c) => [String(c.owner_id), (c.recovery_ligado_desde as string) ?? null]),
    );
    const donos = [...modoDe.keys()];
    if (!donos.length) return Response.json({ ok: true, clinicas: [] });

    const { data: agentes, error } = await supabase
      .from("ai_agents")
      .select("*")
      .in("owner_id", donos);
    if (error) throw new Error(error.message);

    const resultado = [];
    for (const a of agentes ?? []) {
      try {
        const semIa = await semIaNoConsultorio(supabase, a.owner_id, new Date());
        resultado.push(
          semIa
            ? { ownerId: a.owner_id, motivo: semIa }
            : await avaliarConta(
                a,
                modoDe.get(String(a.owner_id)) ?? "sombra",
                desdeDe.get(String(a.owner_id)) ?? null,
              ),
        );
      } catch (e) {
        console.error(`[recovery] falhou em ${a.owner_id}:`, e);
        resultado.push({ ownerId: a.owner_id, motivo: e instanceof Error ? e.message : "falhou" });
      }
    }
    return Response.json({ ok: true, clinicas: resultado });
  } catch (e) {
    console.error("[recovery]", e);
    return Response.json({ error: String(e) }, { status: 500 });
  }
});
