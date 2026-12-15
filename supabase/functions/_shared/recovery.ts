// O Recovery: um motor só para follow-up, retomada e reativação.
//
// ── A ideia ─────────────────────────────────────────────────────────────
//
// Não existem dois motores. "Follow-up" e "recovery" são o MESMO Recovery
// olhando a mesma conversa parada em momentos diferentes:
//
//   Continuidade  primeiras 24 h   terminar o que ficou em andamento
//   Retomada      dia 3 ao dia 30  a conversa esfriou; trazer um motivo novo
//   Reativação    depois de 30 d   só com pertinência e permissão (desligada)
//
// A Leitura da conversa descreve (a ficha: onde parou, como parou, quem ficou
// devendo). O Recovery decide. Em cada momento de avaliar ele pode mandar, não
// mandar, chamar alguém da equipe, pausar ou parar — e não mandar é resposta
// válida.
//
// ── O que mora aqui ─────────────────────────────────────────────────────
//
// Só o que não depende de banco nem de relógio: o ritmo da conversa, os
// momentos de avaliar, as travas que vêm ANTES de qualquer IA e a prioridade
// da fila. Tudo testado em `tests/recovery.ts`. Quem tem banco é a função
// `recovery`.
//
// Os momentos são palpites iniciais do método, ainda não validados: ficam
// numa tabela só para serem calibrados no piloto.

import type { Ficha } from "./leitura-da-conversa.ts";

export const VERSAO_DO_RECOVERY = "0.1";

/** Como a conversa parou, para decidir de quanto em quanto olhar de novo. */
export type Ritmo = "quente" | "morno" | "frio" | "vou_pensar" | "data" | "eu_te_chamo";

export type Fase = "continuidade" | "retomada" | "reativacao";

const HORA = 60;
const DIA = 24 * HORA;

/** Minutos depois da parada em que o Recovery AVALIA (não envia). */
export const MOMENTOS: Record<Ritmo, number[]> = {
  quente: [30, 3 * HORA, 1 * DIA, 3 * DIA, 7 * DIA],
  morno: [3 * HORA, 1 * DIA, 4 * DIA, 10 * DIA, 30 * DIA],
  frio: [3 * DIA, 10 * DIA, 30 * DIA],
  vou_pensar: [3 * DIA],
  // A data que a pessoa deu vem em texto livre ("semana que vem"). O código
  // não adivinha data: avalia uma vez em 7 dias e a decisão confere o prazo.
  data: [7 * DIA],
  eu_te_chamo: [],
};

export const DECISOES = ["mandar", "nao_mandar", "chamar_equipe", "pausar", "parar"] as const;
export type Decisao = (typeof DECISOES)[number];

/** As abordagens do manual (D4). Nunca a mesma duas vezes seguidas. */
export const ABORDAGENS = [
  "terminar_pendencia",
  "facilitar_decisao",
  "informacao_util",
  "isolar_objecao",
  "oportunidade_de_horario",
  "prova_social",
  "lembrete_leve",
  "despedida",
  "nenhuma",
] as const;
export type Abordagem = (typeof ABORDAGENS)[number];

export function faseDoMomento(minutos: number): Fase {
  if (minutos <= DIA) return "continuidade";
  if (minutos <= 30 * DIA) return "retomada";
  return "reativacao";
}

/**
 * O ritmo da conversa, a partir da ficha.
 *
 * A ordem é a do sinal mais forte: quem disse "eu te chamo" não recebe nada,
 * por mais quente que a conversa estivesse.
 */
export function ritmoDaFicha(f: Ficha): Ritmo {
  if (f.pediu_pausa) return "data";
  if (f.tipo_de_silencio === "PROMISED_CALLBACK") return "eu_te_chamo";
  if (f.tipo_de_silencio === "SAID_WILL_THINK") return "vou_pensar";
  const c = Number(f.nivel_de_compromisso) || 0;
  if (c >= 4 || f.estagio === "agenda" || f.estagio === "pagamento") return "quente";
  if (c >= 2 || f.engajamento === "alto" || f.engajamento === "medio") return "morno";
  return "frio";
}

/**
 * O momento que venceu agora e ainda não foi avaliado.
 *
 * Só o MAIS RECENTE que venceu: se o servidor ficou parado e três momentos
 * passaram, ele avalia uma vez, e não três seguidas. Os anteriores ficam para
 * trás sem avaliação, o que é o certo — a conversa já está mais fria do que
 * eles supunham.
 */
export function momentoQueVenceu(p: {
  ritmo: Ritmo;
  minutosParada: number;
  jaAvaliados: readonly number[];
}): number | null {
  const vencidos = MOMENTOS[p.ritmo].filter((m) => m <= p.minutosParada);
  if (!vencidos.length) return null;
  const ultimo = vencidos[vencidos.length - 1];
  return p.jaAvaliados.includes(ultimo) ? null : ultimo;
}

// ── As travas: o que decide sem IA ──────────────────────────────────────

export interface Situacao {
  ficha: Ficha;
  /** A última mensagem é uma pergunta do cliente que ficou sem resposta. */
  perguntaSemResposta: boolean;
  naoContatar: boolean;
  /** Horário marcado daqui para frente. */
  temAgendamentoFuturo: boolean;
  /** Mensagens mandadas pelo Recovery nas últimas 20 horas, nesta pessoa. */
  enviadasRecentes: number;
  /** Já houve aviso à equipe neste ciclo. */
  equipeJaAvisada: boolean;
}

export type Trava =
  | { decisao: "parar"; motivo: string }
  | { decisao: "chamar_equipe"; motivo: string }
  | { decisao: "nao_mandar"; motivo: string }
  | null;

/**
 * O que é decidido antes de qualquer chamada de IA, com regras fixas.
 *
 * `null` quer dizer "nenhuma trava": a IA lê a conversa e decide.
 */
export function travaDoRecovery(s: Situacao): Trava {
  const f = s.ficha;
  if (s.naoContatar || f.pediu_para_parar?.valor === "sim" || f.engajamento === "parar")
    return { decisao: "parar", motivo: "pediu para não receber mensagens" };
  if (s.temAgendamentoFuturo) return { decisao: "nao_mandar", motivo: "já tem horário marcado" };
  if (f.desfecho?.valor === "desistiu")
    return { decisao: "nao_mandar", motivo: "disse que desistiu" };
  if (f.desfecho?.valor === "resolveu_em_outro_lugar")
    return { decisao: "nao_mandar", motivo: "resolveu em outro lugar" };
  if (f.desfecho?.valor === "agendamento_declarado" || f.desfecho?.valor === "venda_declarada")
    return {
      decisao: "chamar_equipe",
      motivo: "disse que agendou ou fechou — a equipe confirma no sistema",
    };
  // Quem está devendo somos nós: não é caso de follow-up, é de responder.
  // Inclui a última mensagem ser uma pergunta do cliente, sem resposta.
  if (f.pendencia_aberta?.de_quem === "da_empresa" || s.perguntaSemResposta)
    return s.equipeJaAvisada
      ? { decisao: "nao_mandar", motivo: "a equipe já foi avisada de que a resposta é nossa" }
      : { decisao: "chamar_equipe", motivo: "a próxima resposta é da clínica" };
  if (f.pediu_humano?.valor === "sim")
    return s.equipeJaAvisada
      ? { decisao: "nao_mandar", motivo: "pediu uma pessoa; a equipe já sabe" }
      : { decisao: "chamar_equipe", motivo: "pediu para falar com uma pessoa" };
  if (s.enviadasRecentes > 0)
    return { decisao: "nao_mandar", motivo: "já recebeu mensagem nas últimas 20 horas" };
  return null;
}

// ── A fila ──────────────────────────────────────────────────────────────

/** Quanto antes olhar esta pessoa. Maior = antes. */
export function prioridade(f: Ficha, minutosParada: number): number {
  const compromisso = (Number(f.nivel_de_compromisso) || 0) * 20;
  const estagio = f.estagio === "agenda" || f.estagio === "pagamento" ? 15 : 0;
  // Quanto mais tempo parada, menos chance: perde até 30 pontos em 30 dias.
  const esfriou = Math.min(30, minutosParada / DIA);
  return Math.round(compromisso + estagio - esfriou);
}

// ── A decisão da IA ─────────────────────────────────────────────────────

export const FORMATO_DA_DECISAO = {
  type: "object",
  additionalProperties: false,
  required: ["decisao", "motivo", "abordagem", "mensagem"],
  properties: {
    decisao: { type: "string", enum: [...DECISOES] },
    motivo: { type: "string" },
    abordagem: { type: "string", enum: [...ABORDAGENS] },
    mensagem: { type: "string" },
  },
};

export interface DecisaoDoRecovery {
  decisao: Decisao;
  motivo: string;
  abordagem: Abordagem;
  mensagem: string;
}

const NA_FASE: Record<Fase, string> = {
  continuidade:
    "CONTINUIDADE (até 24 h da parada): termine o que ficou em andamento — uma pergunta sem resposta, um dado que falta, uma decisão a facilitar. Nada de 'oi, sumiu?'.",
  retomada:
    "RETOMADA (dia 3 ao 30): a conversa esfriou. Só mande se houver um MOTIVO NOVO e útil para a pessoa (informação, horário, facilidade). Sem motivo novo, não mande.",
  reativacao: "REATIVAÇÃO (depois de 30 dias): só com pertinência clara. Na dúvida, não mande.",
};

export function instrucaoDoRecovery(alma: string): string {
  return [
    "Você é o Recovery da clínica: decide se vale voltar a falar com uma pessoa que parou de responder, e escreve a mensagem quando vale.",
    "",
    "COMO A CLÍNICA FALA (a Alma, use o tom e o que é permitido dizer):",
    alma.trim() || "(sem manual)",
    "",
    "REGRAS:",
    "- 'nao_mandar' é uma resposta certa e frequente. Mande só quando a mensagem ajuda a pessoa a dar o próximo passo.",
    "- Nunca repita a abordagem de uma tentativa anterior nem reescreva a mesma mensagem com outras palavras.",
    "- Nunca cobre resposta, nunca culpe, nunca invente urgência, desconto, vaga ou preço que não esteja no manual.",
    "- Use o que a pessoa contou. Uma mensagem só, curta, no tom do WhatsApp, sem despedida formal.",
    "- 'chamar_equipe' quando o próximo passo depende de alguém da clínica (uma resposta que só a equipe tem, um caso delicado).",
    "- 'pausar' se a pessoa pediu um tempo e o prazo ainda não chegou. 'parar' se ela não quer mais contato.",
    "- 'despedida' só na última tentativa do ciclo.",
    "- Fora de 'mandar', a mensagem fica vazia.",
    "- O motivo é uma frase curta para a equipe ler: por que mandar ou por que não.",
  ].join("\n");
}

export function perguntaDoRecovery(p: {
  fase: Fase;
  ritmo: Ritmo;
  momentoMin: number;
  ultimoMomento: boolean;
  ficha: Ficha;
  conversa: string;
  tentativas: { em: string; abordagem: string; mensagem: string }[];
  agora: string;
}): string {
  return [
    `AGORA: ${p.agora}`,
    `FASE: ${NA_FASE[p.fase]}`,
    `RITMO DA CONVERSA: ${p.ritmo} · avaliação de ${Math.round(p.momentoMin / 60)} h depois da parada${p.ultimoMomento ? " · ÚLTIMA tentativa deste ciclo" : ""}`,
    "",
    "A FICHA (o que a leitura entendeu):",
    JSON.stringify({
      resumo: p.ficha.resumo,
      intencao: p.ficha.intencao?.texto ?? null,
      produto: p.ficha.produto_de_interesse,
      estagio: p.ficha.estagio,
      tipo_de_silencio: p.ficha.tipo_de_silencio,
      pendencia: p.ficha.pendencia_aberta
        ? { de_quem: p.ficha.pendencia_aberta.de_quem, texto: p.ficha.pendencia_aberta.texto }
        : null,
      objecao: p.ficha.objecao_declarada?.texto ?? null,
      pediu_pausa: p.ficha.pediu_pausa?.prazo ?? null,
      compromisso: p.ficha.nivel_de_compromisso,
      fatos: (p.ficha.fatos_novos ?? []).filter((x) => !x.sensivel).map((x) => x.texto),
    }),
    "",
    "TENTATIVAS ANTERIORES NESTE CICLO:",
    p.tentativas.length
      ? p.tentativas.map((t) => `- ${t.em} [${t.abordagem}] ${t.mensagem}`).join("\n")
      : "(nenhuma)",
    "",
    "A CONVERSA (as últimas mensagens):",
    p.conversa,
  ].join("\n");
}

/** A resposta da IA, conferida. Qualquer coisa estranha vira "não mandar". */
export function decisaoConferida(
  bruto: unknown,
  p: { abordagensUsadas: readonly string[]; ultimoMomento: boolean },
): DecisaoDoRecovery {
  const b = (bruto ?? {}) as Record<string, unknown>;
  const decisao = (DECISOES as readonly string[]).includes(String(b.decisao))
    ? (b.decisao as Decisao)
    : "nao_mandar";
  let abordagem = (ABORDAGENS as readonly string[]).includes(String(b.abordagem))
    ? (b.abordagem as Abordagem)
    : "nenhuma";
  const motivo = String(b.motivo ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  const mensagem = String(b.mensagem ?? "")
    .trim()
    .slice(0, 700);

  if (decisao !== "mandar") return { decisao, motivo, abordagem: "nenhuma", mensagem: "" };
  if (!mensagem)
    return {
      decisao: "nao_mandar",
      motivo: "a IA não escreveu mensagem",
      abordagem: "nenhuma",
      mensagem: "",
    };
  if (abordagem === "nenhuma") abordagem = "lembrete_leve";
  if (abordagem === "despedida" && !p.ultimoMomento)
    return {
      decisao: "nao_mandar",
      motivo: "despedida antes da última tentativa",
      abordagem: "nenhuma",
      mensagem: "",
    };
  const ultima = p.abordagensUsadas[p.abordagensUsadas.length - 1];
  if (ultima && ultima === abordagem)
    return {
      decisao: "nao_mandar",
      motivo: `repetiria a abordagem anterior (${abordagem})`,
      abordagem: "nenhuma",
      mensagem: "",
    };
  if (/\b(\d{2}\s?)?9?\d{4}-?\d{4}\b|@\w+\.\w+/.test(mensagem))
    return {
      decisao: "nao_mandar",
      motivo: "mensagem com dado pessoal",
      abordagem: "nenhuma",
      mensagem: "",
    };
  return { decisao, motivo, abordagem, mensagem };
}
