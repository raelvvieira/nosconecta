// O Recovery: um motor só para follow-up, retomada e reativação.
//
// ── A ideia ─────────────────────────────────────────────────────────────
//
// Não existem dois motores. "Follow-up" e "recovery" são o MESMO Recovery
// olhando a mesma conversa parada em momentos diferentes:
//
//   Continuidade  primeiras 24 h   terminar o que ficou em andamento
//   Retomada      dia 2 ao dia 30  a conversa esfriou; trazer um motivo novo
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
export type Ritmo =
  | "quente"
  | "morno"
  | "frio"
  | "vou_pensar"
  | "combinado"
  | "data"
  | "eu_te_chamo";

export type Fase = "continuidade" | "retomada" | "reativacao";

const HORA = 60;
const DIA = 24 * HORA;

/** Minutos depois da parada em que o Recovery AVALIA (não envia). */
export const MOMENTOS: Record<Ritmo, number[]> = {
  quente: [30, 3 * HORA, 1 * DIA, 2 * DIA, 4 * DIA, 7 * DIA, 14 * DIA],
  // 40 min: quem recebeu o valor e sumiu ainda está com o assunto na cabeça.
  morno: [40, 3 * HORA, 1 * DIA, 2 * DIA, 4 * DIA, 7 * DIA, 14 * DIA, 30 * DIA],
  frio: [1 * DIA, 3 * DIA, 7 * DIA, 14 * DIA, 30 * DIA],
  vou_pensar: [3 * DIA, 7 * DIA],
  // A pessoa deu um prazo e a leitura virou data: o momento é o próprio dia
  // combinado, calculado por conversa em `momentosDe`. Aqui fica vazio.
  combinado: [],
  // Pediu um tempo, mas sem data clara ("agora não", "mais pra frente"):
  // cerca de uma semana, como diz a Alma.
  data: [7 * DIA, 14 * DIA],
  // "Eu te chamo" sem prazo: a pessoa costuma esquecer. Volta em 4 dias, uma
  // vez só, com uma mensagem leve.
  eu_te_chamo: [4 * DIA, 10 * DIA],
};

/** O dia combinado, às 9h de Brasília (12h UTC). */
function minutoDoRetorno(retornoEm: string, paradaEm: string | Date): number | null {
  const alvo = Date.parse(`${retornoEm}T12:00:00Z`);
  const parada = new Date(paradaEm).getTime();
  if (!Number.isFinite(alvo) || !Number.isFinite(parada)) return null;
  // Nunca antes de uma hora depois da parada, mesmo com data no passado.
  return Math.max(HORA, Math.round((alvo - parada) / 60_000));
}

/** A data de retorno da ficha, se houver uma válida. */
export function retornoDaFicha(f: Ficha): string | null {
  const v = String(f.pediu_pausa?.retorno_em ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

/**
 * Os momentos de avaliação desta conversa. Para o ritmo `combinado` é o dia
 * que a pessoa deu; para os outros, a tabela fixa.
 */
export function momentosDe(
  ritmo: Ritmo,
  p: { ficha: Ficha; paradaEm: string | Date },
): readonly number[] {
  if (ritmo !== "combinado") return MOMENTOS[ritmo];
  const retorno = retornoDaFicha(p.ficha);
  const min = retorno ? minutoDoRetorno(retorno, p.paradaEm) : null;
  return min === null ? MOMENTOS.data : [min];
}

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
  "pergunta_simples",
  "retomar_o_objetivo",
  "duvida_comum",
  "opcao_mais_simples",
  "perguntar_disponibilidade",
  "oferecer_a_equipe",
  "novidade",
  "chamar_atencao",
  "quebra_de_padrao",
  "lembrar_combinado",
  "saber_como_esta",
  "como_e_a_experiencia",
  "momento_oportuno",
  "corrigir_atendimento",
  "resolveu_em_outro_lugar",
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
 * A ordem é a do sinal mais forte. Um prazo combinado vence tudo: a pessoa
 * disse quando, e é nesse dia que se volta. Depois, prazo dito sem data clara
 * (cerca de uma semana), e "eu te chamo" sem prazo (4 dias).
 */
export function ritmoDaFicha(f: Ficha): Ritmo {
  if (retornoDaFicha(f)) return "combinado";
  const prazo = String(f.pediu_pausa?.prazo ?? "")
    .trim()
    .toLowerCase();
  const semPrazo = !prazo || prazo === "sem prazo";
  if (f.pediu_pausa && !semPrazo) return "data";
  if (f.tipo_de_silencio === "PROMISED_CALLBACK") return "eu_te_chamo";
  if (f.pediu_pausa) return "data";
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
  /** Os momentos desta conversa (`momentosDe`); sem eles, a tabela fixa. */
  momentos?: readonly number[];
}): number | null {
  const vencidos = (p.momentos ?? MOMENTOS[p.ritmo]).filter((m) => m <= p.minutosParada);
  if (!vencidos.length) return null;
  const ultimo = vencidos[vencidos.length - 1];
  return p.jaAvaliados.includes(ultimo) ? null : ultimo;
}

// ── A cadência ──────────────────────────────────────────────────────────
//
// Quem decide SE e QUANDO mandar é a IA, lendo a conversa. Aqui ficam só os
// limites que ela não pode passar, para a inteligência nunca virar insistência.
// O relógio conta do último recado que não é do próprio Recovery: mandar uma
// mensagem não recomeça o ciclo, senão ele nunca acabaria.

/** Quantas mensagens o Recovery pode mandar num mesmo silêncio. */
export const MAXIMO_POR_SILENCIO: Record<Ritmo, number> = {
  quente: 5,
  morno: 4,
  frio: 3,
  vou_pensar: 2,
  combinado: 1,
  data: 2,
  eu_te_chamo: 2,
};

/** Menor intervalo entre duas mensagens dele, em minutos. */
export const INTERVALO_MINIMO: Record<Fase, number> = {
  continuidade: 2 * HORA,
  // Um dia entre mensagens: o toque do dia seguinte precisa caber, e o total
  // por silêncio já impede que isso vire uma mensagem por dia para sempre.
  retomada: 20 * HORA,
  reativacao: 7 * DIA,
};

/** Mensagens dele para a mesma pessoa em 24 horas. */
export const MAXIMO_POR_DIA = 2;

export interface Cadencia {
  ritmo: Ritmo;
  fase: Fase;
  /** Mensagens que ele já mandou neste silêncio. */
  enviadasNoSilencio: number;
  /** Mensagens dele para esta pessoa nas últimas 24 horas. */
  enviadasEm24h: number;
  /** Minutos desde a última mensagem dele; `null` se nunca mandou. */
  minutosDesdeAUltima: number | null;
}

/** O motivo de não haver folga para mais uma mensagem, ou `null` se há. */
export function semFolgaNaCadencia(c: Cadencia): string | null {
  const maximo = MAXIMO_POR_SILENCIO[c.ritmo];
  if (c.enviadasNoSilencio >= maximo)
    return `já mandou ${c.enviadasNoSilencio} ${c.enviadasNoSilencio === 1 ? "mensagem" : "mensagens"} neste silêncio, o limite deste ritmo`;
  if (c.enviadasEm24h >= MAXIMO_POR_DIA) return "já mandou duas mensagens nas últimas 24 horas";
  if (c.minutosDesdeAUltima !== null && c.minutosDesdeAUltima < INTERVALO_MINIMO[c.fase])
    return "ainda é cedo depois da última mensagem dele";
  return null;
}

/** Até quando a IA pode pedir para olhar de novo: de 1 hora a 7 dias. */
export function olharDeNovoConferido(horas: unknown): number | null {
  const h = Number(horas);
  if (!Number.isFinite(h) || h <= 0) return null;
  return Math.round(Math.min(7 * 24, Math.max(1, h)) * HORA);
}

// ── As travas: o que decide sem IA ──────────────────────────────────────

export interface Situacao {
  ficha: Ficha;
  /** A última mensagem é uma pergunta do cliente que ficou sem resposta. */
  perguntaSemResposta: boolean;
  naoContatar: boolean;
  /** Horário marcado daqui para frente. */
  temAgendamentoFuturo: boolean;
  /** O que o Recovery já mandou neste silêncio, para a cadência. */
  cadencia: Cadencia;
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
  const folga = semFolgaNaCadencia(s.cadencia);
  if (folga) return { decisao: "nao_mandar", motivo: folga };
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
  required: ["decisao", "motivo", "abordagem", "bolhas", "olhar_de_novo_em_horas"],
  properties: {
    decisao: { type: "string", enum: [...DECISOES] },
    motivo: { type: "string" },
    abordagem: { type: "string", enum: [...ABORDAGENS] },
    bolhas: { type: "array", items: { type: "string" } },
    olhar_de_novo_em_horas: { type: "number" },
  },
};

export interface DecisaoDoRecovery {
  decisao: Decisao;
  motivo: string;
  abordagem: Abordagem;
  mensagem: string;
  /** Minutos até a IA querer olhar de novo, fora da tabela; `null` = tabela. */
  olharDeNovoMin: number | null;
}

const NA_FASE: Record<Fase, string> = {
  continuidade:
    "CONTINUIDADE (até 24 h da parada): termine o que ficou em andamento — uma pergunta sem resposta, um dado que falta, uma decisão a facilitar. Nada de 'oi, sumiu?'.",
  retomada:
    "RETOMADA (dia 2 ao 30): a conversa esfriou. Volte com um ÂNGULO NOVO: um jeito de voltar que você ainda não usou e que combine com o que a pessoa contou já é motivo para mandar. Só não mande se não sobrou nada diferente a dizer, ou se seria repetir.",
  reativacao: "REATIVAÇÃO (depois de 30 dias): só com pertinência clara. Na dúvida, não mande.",
};

/** A avaliação do dia seguinte (de 20 h até antes de 2 dias) numa conversa quente ou morna. */
export function ehDiaSeguinte(ritmo: Ritmo, momentoMin: number): boolean {
  return (
    (ritmo === "quente" || ritmo === "morno") && momentoMin >= 20 * HORA && momentoMin < 2 * DIA
  );
}

/**
 * Cada jeito de voltar: o que é, e como soa na voz da Alma.
 *
 * O exemplo mostra o tom, não é texto pronto: a IA adapta ao que a pessoa
 * contou. A barra separa as bolhas.
 */
export const SOBRE_A_ABORDAGEM: Record<
  Exclude<Abordagem, "nenhuma">,
  { oQueE: string; exemplo: string }
> = {
  terminar_pendencia: {
    oQueE: "retomar exatamente o que ficou em aberto (um horário oferecido, um dado que falta)",
    exemplo:
      "Oii, boa tarde! / Consegui segurar aqueles dois horários pra você, quinta às 9h ou sexta às 14h. Algum fica bom?",
  },
  facilitar_decisao: {
    oQueE: "tirar um peso da decisão, mostrando que o próximo passo é simples",
    exemplo: "Pra facilitar: é só me dizer o dia que fica melhor que eu cuido do resto, tá?",
  },
  informacao_util: {
    oQueE: "trazer um fato do manual que ajuda a decidir e que a pessoa ainda não ouviu",
    exemplo:
      "Lembrei de você: muita gente pergunta se o clareamento dá sensibilidade. Dá um pouquinho nos primeiros dias e passa, viu?",
  },
  isolar_objecao: {
    oQueE: "perguntar com leveza o que travou (valor, receio, tempo) para poder ajudar",
    exemplo:
      "Me conta, ficou alguma dúvida que eu possa te ajudar? Às vezes é o valor, às vezes é o receio do procedimento, é super normal.",
  },
  oportunidade_de_horario: {
    oQueE: "oferecer um ou dois horários concretos, só os que existem de verdade",
    exemplo: "Oii! / Tenho quinta às 10h ou sexta às 15h, algum fica bom pra você?",
  },
  prova_social: {
    oQueE: "contar, sem inventar, como costuma ser para quem faz esse procedimento",
    exemplo: "O que mais escuto de quem faz é que fica natural, ninguém percebe que fez.",
  },
  lembrete_leve: {
    oQueE: "um toque curto e simpático, ligado ao assunto, sem cobrança",
    exemplo: "Oii! / Conseguiu pensar com calma sobre o clareamento? 😊",
  },
  pergunta_simples: {
    oQueE: "uma pergunta que se responde com uma palavra",
    exemplo: "Pra você costuma ser melhor de manhã ou à tarde?",
  },
  retomar_o_objetivo: {
    oQueE: "lembrar o motivo que a própria pessoa contou para querer o procedimento",
    exemplo:
      "Oii, bom dia! / Lembrei que você queria fazer antes do casamento em janeiro. Ainda dá tempo de se organizar com calma, viu?",
  },
  duvida_comum: {
    oQueE:
      "responder a dúvida que costuma segurar quem está neste ponto, só com o que está no manual",
    exemplo:
      "Muita gente fica na dúvida se dói. A Dra. vai no seu ritmo e define com você a necessidade de anestésico.",
  },
  opcao_mais_simples: {
    oQueE: "apresentar uma porta de entrada menor que exista no manual",
    exemplo:
      "Se preferir, dá pra começar só pela avaliação sem compromisso. A Dra. te explica tudo e você decide com calma.",
  },
  perguntar_disponibilidade: {
    oQueE: "em vez de oferecer horário, perguntar qual dia ou turno costuma ser melhor",
    exemplo: "Qual dia da semana costuma ser mais tranquilo pra você?",
  },
  oferecer_a_equipe: {
    oQueE: "oferecer que a Dra. explique pessoalmente, se a pessoa preferir",
    exemplo: "Se preferir, posso pedir pra Dra. te explicar isso pessoalmente. Quer?",
  },
  novidade: {
    oQueE: "avisar de uma condição ou novidade que esteja ATIVA no manual; se não houver, não use",
    exemplo: "Oii! / É a última semana dessa condição do combo, quis te avisar antes de acabar.",
  },
  chamar_atencao: {
    oQueE: "chamar de leve, curtíssimo, pelo nome se souber; bom para quem ainda nem respondeu",
    exemplo: "Oii, Ana! / Tudo bem por aí?",
  },
  quebra_de_padrao: {
    oQueE: "algo leve e simpático que não pareça cobrança nem venda",
    exemplo:
      "Passando só pra te desejar uma ótima semana ✨ / Quando quiser continuar, tô por aqui.",
  },
  lembrar_combinado: {
    oQueE: "lembrar com leveza um combinado que a própria pessoa fez, sem culpa",
    exemplo: "Oii! / Como combinamos, passando pra saber se agora fica bom pra você.",
  },
  saber_como_esta: {
    oQueE:
      "saber como a situação evoluiu, sem pedir compra; só quando já houve conversa de verdade",
    exemplo: "Oi, Ana! / Passando pra saber como você está. Aquele incômodo melhorou?",
  },
  como_e_a_experiencia: {
    oQueE: "contar como é ser atendida, quando não conhecer a experiência parece ser o obstáculo",
    exemplo:
      "A avaliação é bem tranquila: a Dra. olha, te mostra as opções e você decide na hora, sem compromisso.",
  },
  momento_oportuno: {
    oQueE: "ligar a retomada a um momento real que a pessoa citou; nunca a uma data artificial",
    exemplo:
      "Oii! / Você tinha comentado que em janeiro ficaria mais tranquilo pra você. Quer que eu já veja um horário?",
  },
  corrigir_atendimento: {
    oQueE: "reconhecer e corrigir um atendimento que deixou dúvida ou promessa sem retorno",
    exemplo:
      "Oii! Vi que ficou faltando te responder sobre o parcelamento, desculpa a demora. / Dá pra fazer em até 12x no cartão.",
  },
  resolveu_em_outro_lugar: {
    oQueE: "perguntar, sem cobrança, se ela já resolveu de outro jeito; só em contato mais antigo",
    exemplo:
      "Oi, Ana! / Passando pra saber se você conseguiu resolver aquilo do dente. Se ainda precisar, tô por aqui.",
  },
  despedida: {
    oQueE: "encerrar com carinho e deixar a porta aberta; só na última tentativa",
    exemplo: "Não vou mais te incomodar por aqui. Quando quiser, é só chamar 🤍",
  },
};

export function instrucaoDoRecovery(alma: string): string {
  return [
    "Você é o Recovery da clínica: decide se vale voltar a falar com uma pessoa que parou de responder, e escreve a mensagem quando vale.",
    "",
    "COMO A CLÍNICA FALA (a Alma, use o tom e o que é permitido dizer):",
    alma.trim() || "(sem manual)",
    "",
    "REGRAS:",
    "- O objetivo é recuperar a conversa: enquanto houver limite e um ângulo novo, vale tentar. 'nao_mandar' é a resposta certa quando a mensagem não ajudaria a pessoa a dar o próximo passo, quando seria repetir, ou quando o momento é ruim para ela.",
    "- Nunca repita a abordagem de uma tentativa anterior nem reescreva a mesma mensagem com outras palavras.",
    "- Nunca culpe nem cobre de forma seca. Um lembrete leve, ligado ao assunto da conversa, é permitido ('ainda tem interesse?', 'conseguiu pensar com calma?').",
    "- Nunca invente desconto, vaga ou preço que não esteja no manual. Urgência só quando for verdade (uma condição ativa que termina mesmo): aí ela ajuda a pessoa a decidir.",
    "- Use o que a pessoa contou. Curta, no tom do WhatsApp, sem despedida formal.",
    "- 'chamar_equipe' quando o próximo passo depende de alguém da clínica (uma resposta que só a equipe tem, um caso delicado).",
    "- 'pausar' se a pessoa pediu um tempo e o prazo ainda não chegou. 'parar' se ela não quer mais contato.",
    '- Se há retorno_combinado, hoje é o dia que a pessoa deu: não pause. Retome lembrando o combinado, leve e sem cobrança ("Oii! Como combinamos, passando pra saber se agora fica bom pra você").',
    "- 'despedida' só na última tentativa do ciclo.",
    "",
    "JEITOS DE VOLTAR (o campo abordagem; varie, e escolha o que combina com onde a conversa parou):",
    ...Object.entries(SOBRE_A_ABORDAGEM).map(
      ([k, v]) => `- ${k}: ${v.oQueE}. Soa assim: "${v.exemplo}"`,
    ),
    "Os exemplos mostram o TOM da Alma, não são texto pronto: nunca copie igual. Escreva com o nome, o procedimento e o que ESTA pessoa contou. A barra ( / ) nos exemplos separa as bolhas.",
    "",
    "COMO ESCREVER:",
    "- Continue a conversa: não recomece e não se apresente de novo.",
    "- Acompanhe o tom da pessoa: se ela escreveu curto e informal, você também.",
    "- Escreva em BOLHAS, como alguém digitando no celular: de 1 a 3, cada uma com uma ideia só e 1 ou 2 frases. Nunca tudo num bloco.",
    "- Na primeira mensagem do dia para a pessoa, o cumprimento vem sozinho na primeira bolha ('Oii, bom dia!', 'Oi, Ana, boa tarde!', conforme a hora em AGORA), e o assunto vem na seguinte. Se vocês já se falaram hoje, não cumprimente de novo.",
    "- Pergunta, quando houver, fica sozinha na última bolha. Uma pergunta só.",
    "- Texto puro, sem negrito, lista ou travessão. Emoji raro, só 🤍 ✨ 💛 😊, no máximo um na mensagem inteira.",
    "- As marcas de conversa da Alma ('Oii', 'viu?', 'tá?') valem aqui, com a mesma dosagem: no máximo uma.",
    "- Proibido: 'você sumiu', 'não recebi resposta', 'só passando para…', e dizer que é mensagem automática.",
    "- Não repita o que a clínica já disse acima na conversa.",
    "",
    "CADÊNCIA (você decide o ritmo, dentro dos limites que o sistema já garante):",
    "- Pense como uma boa atendente: quem estava quase marcando merece um retorno no mesmo dia; quem esfriou merece espaço.",
    "- Segunda mensagem no mesmo dia só quando há algo concreto a terminar (um horário oferecido, um dado que falta) e a anterior ficou sem resposta. Nunca duas cobranças seguidas.",
    "- DIA SEGUINTE: em conversa quente ou morna, a avaliação do dia seguinte é a mais importante. O padrão é MANDAR uma mensagem leve, ligada ao que ficou em aberto. Só não mande se a pessoa pediu um tempo, disse quando voltaria, ou se você já mandou duas vezes sem resposta.",
    "- Olhe os horários em que a pessoa costuma escrever. Se agora é um horário ruim para ela, prefira 'nao_mandar' e peça para olhar de novo num horário melhor.",
    "- Se a pessoa disse quando estaria livre ('depois do trabalho', 'à noite', 'amanhã cedo'), respeite: não mande agora e peça para olhar de novo nesse momento.",
    "- olhar_de_novo_em_horas: em quantas horas vale olhar esta conversa de novo, quando você tem um motivo para escolher o momento (de 1 a 168). Use 0 para seguir o ritmo normal. O sistema só olha entre 8h e 21h.",
    "- Fora de 'mandar', bolhas fica vazio.",
    "- O motivo é uma frase curta para a equipe ler: por que mandar ou por que não.",
  ].join("\n");
}

/** O cuidado que cada jeito de a conversa parar pede, além da abordagem. */
const CUIDADO_DO_SILENCIO: Record<string, string> = {
  INITIAL_NO_RESPONSE:
    "A pessoa ainda não respondeu nada. Não finja intimidade nem cite queixa que ela não disse.",
  ACTIVE_CONVERSATION_DROP:
    "Vocês estavam conversando. Continue de onde parou, como quem lembra da conversa.",
  PRICE_SILENCE: "Ela já recebeu o preço. Não repita o valor nem o parcelamento.",
  SCHEDULE_IGNORED:
    "Ela já recebeu horários e não escolheu. Só ofereça horário de novo se a abordagem for oportunidade_de_horario ou terminar_pendencia.",
  SAID_WILL_THINK: "Ela pediu tempo para pensar. Respeite: nada de pressa nem de pressão.",
  PROMISED_CALLBACK: "Ela disse que chamaria. Retome leve, lembrando o combinado, sem cobrança.",
  AWAITING_DATA:
    "Ela já escolheu e falta só um dado para concluir. Peça só o que falta, sem recomeçar a venda.",
  AWAITING_RESERVATION:
    "Ela demonstrou interesse na reserva. Facilite concluir essa etapa, sem pressionar pagamento.",
};

export function perguntaDoRecovery(p: {
  fase: Fase;
  ritmo: Ritmo;
  momentoMin: number;
  ultimoMomento: boolean;
  ficha: Ficha;
  conversa: string;
  tentativas: { em: string; abordagem: string; mensagem: string }[];
  /** Quantas já foram, quantas ainda cabem, e quando a pessoa costuma escrever. */
  cadencia: string;
  agora: string;
}): string {
  return [
    `AGORA: ${p.agora}`,
    `FASE: ${NA_FASE[p.fase]}`,
    `RITMO DA CONVERSA: ${p.ritmo} · avaliação de ${Math.round(p.momentoMin / 60)} h depois da parada${ehDiaSeguinte(p.ritmo, p.momentoMin) ? " · é a avaliação do DIA SEGUINTE" : ""}${p.ultimoMomento ? " · ÚLTIMA tentativa deste ciclo" : ""}`,
    CUIDADO_DO_SILENCIO[String(p.ficha.tipo_de_silencio ?? "")]
      ? `CUIDADO: ${CUIDADO_DO_SILENCIO[String(p.ficha.tipo_de_silencio)]}`
      : "",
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
      retorno_combinado: p.ficha.pediu_pausa?.retorno_em ?? null,
      compromisso: p.ficha.nivel_de_compromisso,
      fatos: (p.ficha.fatos_novos ?? []).filter((x) => !x.sensivel).map((x) => x.texto),
    }),
    "",
    "CADÊNCIA ATÉ AGORA:",
    p.cadencia,
    "",
    "SUAS ÚLTIMAS MENSAGENS PARA ESTA PESSOA:",
    p.tentativas.length
      ? p.tentativas.map((t) => `- ${t.em} [${t.abordagem}] ${t.mensagem}`).join("\n")
      : "(nenhuma)",
    "",
    "A CONVERSA (as últimas mensagens):",
    p.conversa,
  ].join("\n");
}

/**
 * Alguém da equipe escreveu nesta conversa.
 *
 * O Recovery só envia onde quem atende é a IA. Onde a equipe falou, ele segue
 * avaliando (para a equipe ver o que ele faria), mas não manda: já aconteceu
 * de ele repetir a pergunta que a equipe tinha feito e de reabrir uma conversa
 * que a equipe tinha encerrado.
 *
 * Mensagem da clínica sem texto (foto de caso, figurinha) não conta: pode ser
 * da IA. Texto que não bate com nada que a IA escreveu é da equipe, e na
 * dúvida vale "a equipe falou", que é o lado seguro.
 */
export function equipeFalou(
  mensagens: { from_me: boolean; body?: string | null }[],
  textosDaIa: Set<string>,
): boolean {
  return mensagens.some((m) => {
    if (!m.from_me) return false;
    const t = String(m.body ?? "").trim();
    return !!t && !textosDaIa.has(t);
  });
}

/** No máximo três bolhas por retomada. */
export const MAXIMO_DE_BOLHAS = 3;

/** As bolhas de uma mensagem guardada. */
export function bolhasDaMensagem(mensagem: string | null | undefined): string[] {
  return String(mensagem ?? "")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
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
  // As bolhas viram uma mensagem só, separadas por linha em branco: é assim
  // que ela fica guardada, e `bolhasDaMensagem` devolve as bolhas na hora de
  // enviar. Aceita também o campo antigo, de uma mensagem só.
  const brutas = Array.isArray(b.bolhas) ? b.bolhas : [b.mensagem];
  const mensagem = brutas
    .map((x) =>
      String(x ?? "")
        .replace(/\s*\n\s*/g, " ")
        .trim()
        .slice(0, 350),
    )
    .filter(Boolean)
    .slice(0, MAXIMO_DE_BOLHAS)
    .join("\n\n");
  const olharDeNovoMin =
    decisao === "mandar" || decisao === "nao_mandar"
      ? olharDeNovoConferido(b.olhar_de_novo_em_horas)
      : null;

  if (decisao !== "mandar")
    return { decisao, motivo, abordagem: "nenhuma", mensagem: "", olharDeNovoMin };
  if (!mensagem)
    return {
      decisao: "nao_mandar",
      motivo: "a IA não escreveu mensagem",
      abordagem: "nenhuma",
      mensagem: "",
      olharDeNovoMin,
    };
  if (abordagem === "nenhuma") abordagem = "lembrete_leve";
  if (abordagem === "despedida" && !p.ultimoMomento)
    return {
      decisao: "nao_mandar",
      motivo: "despedida antes da última tentativa",
      abordagem: "nenhuma",
      mensagem: "",
      olharDeNovoMin,
    };
  const ultima = p.abordagensUsadas[p.abordagensUsadas.length - 1];
  if (ultima && ultima === abordagem)
    return {
      decisao: "nao_mandar",
      motivo: `repetiria a abordagem anterior (${abordagem})`,
      abordagem: "nenhuma",
      mensagem: "",
      olharDeNovoMin,
    };
  if (/\b(\d{2}\s?)?9?\d{4}-?\d{4}\b|@\w+\.\w+/.test(mensagem))
    return {
      decisao: "nao_mandar",
      motivo: "mensagem com dado pessoal",
      abordagem: "nenhuma",
      mensagem: "",
      olharDeNovoMin,
    };
  return { decisao, motivo, abordagem, mensagem, olharDeNovoMin };
}
