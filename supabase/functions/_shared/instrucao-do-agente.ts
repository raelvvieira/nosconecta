// O manual aprendido vira a instrução que o agente recebe ao atender.
//
// ── A decisão mais importante deste arquivo ────────────────────────────────
//
// As regras de repasse para humano NÃO vêm do manual. São fixas, moram em
// código e não são editáveis por ninguém — nem pela IA, nem pela tela.
//
// O manual ensina COMO vender. Estas regras definem QUANDO parar de vender.
// São eixos diferentes e precisam de origens diferentes: se as regras de
// repasse saíssem do manual aprendido, bastaria UMA conversa em que a
// vendedora contornou um pedido de "quero falar com uma pessoa" e fechou
// mesmo assim para a IA aprender que dá para ignorar o pedido.
//
// Numa clínica odontológica a regra de saúde é a mais crítica das quatro. Um
// agente que responde sobre dor em vez de chamar alguém não é um detalhe de
// produto — é risco real para uma pessoa.
//
// ── Por que mora só aqui ───────────────────────────────────────────────────
//
// Este arquivo não é espelhado em `src/`, ao contrário de `phone.ts` e
// `variaveis-disparo.ts`. A tela mostra a instrução pedindo a PREVIEW a esta
// função, e não montando um texto próprio: uma cópia em `src/` poderia divergir
// da que de fato é enviada, e aí a tela mostraria regras de segurança que não
// são as que estão valendo. Melhor uma ida ao servidor do que essa mentira.

/** Uma etapa da conversa, como o aprendizado a reconheceu. */
import { nomeDaAssistente, quemAvalia } from "./identidade-do-consultorio.ts";
import { resolverVariaveis } from "./variaveis-da-instrucao.ts";
import { secaoDoAnuncio, type Anuncio } from "./veio-de-anuncio.ts";
import { catalogoDeVagas, comoReportarFechamento } from "./agendamento-da-ia.ts";
import { secaoOQueEstaValendo, type OpcoesDoMapa, type Oferta } from "./mapa-de-ofertas.ts";
import { comoUsarOsCasos, type CasoComCodigo } from "./casos-da-ia.ts";
import { secaoDeHarmonizacao } from "./modulo-paciente-modelo.ts";
import {
  CONDICOES_PADRAO,
  comManualPadrao,
  fraseDaAvaliacao,
  secaoDeCampanhas,
  secaoDeCondicoes,
  type Campanha,
  type CondicoesDoConsultorio,
} from "./condicoes-do-consultorio.ts";
import {
  secaoDaCidade,
  semONos,
  type CidadeDeclarada,
  type UnidadeComCodigo,
} from "./cidade-do-paciente.ts";

export interface EtapaDaConversa {
  nome?: string | null;
  /** O que o paciente diz ou faz que mostra que a conversa está AQUI. */
  sinais?: string | null;
  /** O que essa etapa precisa alcançar antes de seguir. */
  objetivo?: string | null;
  /** O que costuma vir depois, quando dá certo. */
  proximo_passo?: string | null;
}

/** Os dez campos que o aprendizado extrai. */
export interface ManualDeVendas {
  tom?: string | null;
  saudacao?: string | null;
  etapas?: EtapaDaConversa[] | null;
  descoberta?: string | null;
  duvidas_de_procedimento?: string | null;
  apresentacao_preco?: string | null;
  objecoes?: { objecao?: string | null; resposta?: string | null }[] | null;
  agendamento?: string | null;
  fechamento?: string | null;
  observacoes?: string | null;
}

export const CAMPOS_DO_MANUAL = [
  "tom",
  "saudacao",
  "etapas",
  "descoberta",
  "duvidas_de_procedimento",
  "apresentacao_preco",
  "objecoes",
  "agendamento",
  "fechamento",
  "observacoes",
] as const;

/**
 * Quando o agente para de vender e chama uma pessoa. Não negociável.
 *
 * A ordem não é alfabética nem histórica: saúde vem primeiro porque é a que
 * tem consequência física, e quem lê a lista de cima para baixo — inclusive um
 * modelo de linguagem — dá mais peso ao primeiro item.
 */
export const REGRAS_DE_REPASSE = [
  "O assunto envolver saúde, dor, sintoma, sangramento, inchaço, urgência ou emergência — mesmo que a pessoa pareça estar só perguntando.",
  "O cliente pedir para falar com uma pessoa, atendente ou humano, ou pedir que liguem para ele.",
  "O cliente demonstrar irritação, reclamação, insatisfação ou ameaçar cancelar.",
  "O assunto envolver dinheiro fora do padrão: pedido de desconto, negociação, cobrança ou reembolso.",
] as const;

/** Um procedimento que o agente pode citar e precificar. */
export interface ProcedimentoDoAgente {
  nome: string;
  preco: number | null;
  duracaoMinutos?: number | null;
  categoria?: string | null;
  /**
   * O preço é um piso, não um valor fechado.
   *
   * O NÓS Prevent é anunciado como "a partir de R$ 800" — e essa frase saiu 200
   * vezes no WhatsApp. Sem esta distinção a instrução diria "R$ 800,00" e a IA
   * cotaria oitocentos FECHADOS para algo que começa em oitocentos. Cotar o piso
   * como preço é uma promessa que a clínica não fez.
   */
  aPartirDe?: boolean;
  /** O teto da faixa, quando o valor vai de um número a outro. */
  precoAte?: number | null;
  /** Dito junto do valor: "em 3x, ou R$ 700 no Pix". */
  condicao?: string | null;
  /** A unidade desta conversa não tem preço próprio para isto: o valor é o da
   *  unidade principal. Ver `luna-da-unidade.ts`. */
  precoDeOutraUnidade?: boolean;
  /** As variações do produto, cada uma com o seu preço (16/12). */
  variantes?: { nome: string; preco: number; duracaoMinutos?: number | null }[];
  /** O que a clínica escreveu sobre o produto, na base de Produtos. */
  descricao?: string | null;
  comoEFeito?: string | null;
  cuidados?: string | null;
  perguntasFrequentes?: string | null;
}

export { nomeDaAssistente, quemAvalia };

export interface EntradaDaInstrucao {
  clinica: string;
  /** O nome do consultório (a ficha da conta), para `{{CONSULTORIO}}`. `clinica`
   *  pode ser o nome da UNIDADE da conversa ("NÓS Florianópolis"); a variável
   *  quer o consultório. Ausente, usa `clinica`. */
  consultorio?: string | null;
  manual: ManualDeVendas;
  /** Como o paciente paga, avaliação e políticas. Ausente = o padrão (o que a
   *  NÓS já fazia: avaliação sem custo). */
  condicoes?: CondicoesDoConsultorio | null;
  /** As campanhas do consultório; só as válidas hoje entram. Usadas só quando a
   *  tabela de ofertas ainda não existe (`ofertas` ausente). */
  campanhas?: Campanha[] | null;
  /**
   * As ofertas do consultório (promoções, Paciente Modelo, Mentoria). Presente
   * (mesmo vazia), substitui `campanhas`: o bloco "O que está valendo agora"
   * entra no lugar de "Campanhas valendo agora". Ver `mapa-de-ofertas.ts`.
   */
  ofertas?: Oferta[] | null;
  /** Na simulação as ofertas em teste valem; Paciente Modelo vale quando o módulo vale. */
  ofertasOpcoes?: OpcoesDoMapa;
  /**
   * O conhecimento da oferta em que a conversa está (`secaoDeConhecimento`).
   * Vazio ou ausente fora de uma oferta: só o resumo do bloco vale.
   */
  conhecimentoDaOferta?: string[] | null;
  /**
   * O manual de condução escrito pela clínica (o LUNA V1).
   *
   * Quando vem, SUBSTITUI o método gerado a partir do aprendizado — não soma.
   * Somar daria duas fontes dizendo como abrir a conversa, como falar de preço e
   * como conduzir para a avaliação, e a própria hierarquia de fontes do LUNA V1
   * existe para impedir isso. Duas instruções em paralelo é o caso em que
   * ninguém sabe qual valeu.
   *
   * O que o sistema continua anexando, porque é dado vivo e não texto: preços
   * liberados, horários reais, paciente modelo e as regras invioláveis.
   */
  instrucaoBase?: string | null;
  procedimentos: ProcedimentoDoAgente[];
  /** Condição de parcelamento da clínica, em texto livre ("em até 10x no
   *  cartão"). Vazio = a IA não fala de parcelamento. */
  parcelamento?: string | null;
  /** A oferta de paciente modelo. Ver `secaoDePacienteModelo`. */
  pacienteModelo?: PacienteModelo | null;
  /**
   * A seção de um módulo ligado para esta conversa (Paciente Modelo HOF),
   * já montada do cadastro em `modulo-paciente-modelo.ts`. Presente, ela
   * substitui a seção de paciente modelo antiga; ausente, vale a proibição
   * de harmonização de sempre.
   */
  modulo?: { secao: string } | null;
  /** Hoje, "YYYY-MM-DD", no fuso da clínica — é o que decide se a oferta de
   *  paciente modelo ainda vale. Obrigatório quando `pacienteModelo` vem. */
  hoje?: string;
  /** Os casos de antes e depois autorizados, já com código. Ausente ou vazio:
   *  a seção some e ela fala de resultado só com palavras. */
  casos?: CasoComCodigo[] | null;
  /** Já mandou um caso nesta conversa? Muda a seção para "não mande outro" —
   *  a trava de um por conversa só funciona se o texto souber disso, porque o
   *  modelo não lembra sozinho. */
  jaMandouCaso?: boolean;
  /**
   * Os horários de verdade a oferecer, já escolhidos.
   *
   * Opcional porque a tela de prévia e os testes antigos montam a instrução sem
   * agenda, e porque a ausência tem de ter um texto próprio: "não sei a
   * disponibilidade" é diferente de "não há vaga", e as duas coisas fazem o
   * agente dizer frases diferentes.
   */
  horarios?: HorariosParaOferecer | null;
  /**
   * O anúncio que trouxe esta pessoa, quando ela veio de um.
   *
   * Muda o atendimento, não só o filtro: com o texto do anúncio em mãos a IA
   * não precisa perguntar "qual procedimento você viu?" — perguntar o que a
   * própria clínica acabou de anunciar é o tipo de detalhe que denuncia
   * automação. Nulo (a maioria das conversas) não gera seção nenhuma.
   */
  anuncio?: Anuncio | null;
  /** As unidades ativas, com endereço. Ver `secaoDeUnidades`. */
  unidades?: UnidadeDaClinica[] | null;
  /**
   * De que cidade é esta pessoa — o que ela já confirmou, e o que o DDD
   * sugere. Ver `cidade-do-paciente.ts`.
   *
   * Ausente (a prévia da tela, os testes antigos) não gera seção nenhuma, e a
   * instrução fica como era. Numa clínica de uma unidade só também não gera: a
   * pergunta não existe.
   */
  cidade?: CidadeDaConversa | null;
  /** Quem atende na clínica, com as especialidades do cadastro. Ver
   *  `secaoDeQuemAtende`. Ausente = nenhuma seção. */
  profissionais?: ProfissionalDaClinica[] | null;
  /**
   * A dúvida que já está com a equipe nesta conversa, se houver.
   *
   * Vazio é o normal. Quando vem, a seção muda de "como encaminhar" para "esta
   * já está encaminhada, não prometa de novo" — e é isso que impede o laço de
   * ela encaminhar a mesma pergunta a cada mensagem, porque o modelo não lembra
   * sozinho o que fez na mensagem anterior.
   */
  duvidaPendente?: string | null;
  /**
   * Quem faz a avaliação no consultório, como a assistente fala dela ("Dra.
   * Mariane", na NÓS). Vem de `clinicas.responsavel_avaliacao`. Vazio: "a
   * equipe", e nenhum nome é inventado.
   */
  responsavel?: string | null;
  /** O nome da assistente (`ai_agents.name`, "Luna" na NÓS). */
  assistente?: string | null;
  /** O que muda no número de outra unidade (`secaoDaLunaNaUnidade`). Ausente
   *  na conversa do número principal, e a instrução fica como era. */
  daUnidade?: string | null;
}

export interface UnidadeDaClinica {
  nome: string;
  endereco: string | null;
  principal: boolean;
  /** Link do Google Maps, mandado junto do endereço. */
  mapa?: string | null;
  /** "Prédio azul, sala 612, estacionamento na rua de trás". */
  comoChegar?: string | null;
}

function linhaDaUnidade(u: UnidadeDaClinica): string {
  let t = `- ${u.nome.trim()}: ${String(u.endereco).trim()}`;
  const mapa = String(u.mapa ?? "").trim();
  const chegar = String(u.comoChegar ?? "").trim();
  if (mapa) t += `\n  Mapa: ${mapa}`;
  if (chegar) t += `\n  Como chegar: ${chegar}`;
  return t;
}

/** O que se sabe sobre a cidade da pessoa quando esta instrução é montada. */
export interface CidadeDaConversa {
  /** As unidades com código (`U1`, `U2`), as mesmas contra as quais a resposta
   *  do modelo é validada depois. */
  catalogo: UnidadeComCodigo[];
  /** A que ela já disse, gravada na sessão. Nula = ainda não disse. */
  confirmada: UnidadeComCodigo | null;
  /** A que o DDD sugere. Palpite, nunca resposta. */
  palpite: UnidadeComCodigo | null;
  /** A cidade que ela DISSE, resolvida para a unidade mais próxima. Vence o
   *  DDD. Ver `localizacao-do-paciente.ts`. */
  declarada?: CidadeDeclarada | null;
}

/** Uma profissional da clínica, como o cadastro a descreve. */
export interface ProfissionalDaClinica {
  nome: string;
  /** Escolhidas pela própria profissional, da lista do CFO + Clínica Geral,
   *  na ficha clínica. NÃO são validadas pelo sistema. */
  especialidades: string[];
  /** CRO, quando cadastrado. */
  registro?: string | null;
}

/**
 * Onde a clínica fica.
 *
 * ── Por que esta seção nasceu ─────────────────────────────────────────
 *
 * Em 29/09 uma pessoa perguntou o endereço e a Luna respondeu "vou confirmar o
 * endereço certinho com a equipe e já te passam por aqui" — e a Dra. Mariane
 * teve de entrar na conversa e colar o endereço à mão.
 *
 * Ela não errou: a regra nº 2 manda nunca inventar endereço, e o endereço
 * nunca chegava até aqui. Estava no cadastro das unidades o tempo todo; a
 * instrução recebia só o NOME da unidade.
 *
 * Endereço é o que separa "quero marcar" de "onde eu vou". Não dar é perder a
 * pessoa na última pergunta.
 */
/**
 * Quem atende, e o que o cadastro diz de cada uma.
 *
 * ── Por que existe (LUNA V4.1, regra 16) ─────────────────────────────────
 *
 * Quem pergunta "qual a especialidade da doutora?" recebia "vou confirmar com
 * a equipe" — as especialidades estavam na ficha clínica de cada dentista,
 * no sistema, e nunca chegavam à instrução.
 *
 * ── O que o dado É, e por isso como pode ser dito ─────────────────────────
 *
 * A profissional escolhe as especialidades na própria ficha, de uma lista
 * (as do CFO mais "Clínica Geral"). O sistema não confere registro no
 * conselho. Então a instrução manda falar em "atua em", "trabalha com" —
 * nunca "é especialista registrada em", que é título que o sistema não sabe
 * se ela tem. E credencial de uma nunca vale para outra.
 */
export function secaoDeQuemAtende(
  profissionais: ProfissionalDaClinica[] | null | undefined,
): string {
  const lista = (profissionais ?? []).filter((p) => String(p.nome ?? "").trim());
  if (!lista.length) return "";
  const linhas = lista.map((p) => {
    const areas = (p.especialidades ?? []).map((e) => String(e).trim()).filter(Boolean);
    const cro = String(p.registro ?? "").trim();
    return [
      `- ${p.nome.trim()}${cro ? ` (CRO ${cro})` : ""}: `,
      areas.length
        ? `áreas informadas no cadastro: ${areas.join(", ")}.`
        : "nenhuma especialidade cadastrada.",
    ].join("");
  });
  return [
    "## Quem atende",
    "",
    "Estas são as profissionais da clínica e o que cada uma informou no cadastro:",
    "",
    ...linhas,
    "",
    "Se perguntarem a especialidade, formação ou área de uma delas, responda",
    'direto com o que está acima, sem passar para a equipe. Diga "atua em",',
    '"trabalha com" — o cadastro não confirma registro de especialista no',
    'conselho, então não afirme título ("é especialista registrada em").',
    "O que está na lista de uma profissional nunca vale para outra.",
    "Se a pessoa quiser a confirmação formal de um título, ou se não houver",
    "nada cadastrado, encaminhe SÓ essa pergunta em `duvidaEncaminhada` e siga",
    "o atendimento normalmente. Nunca complete a lista com os procedimentos",
    "que a clínica vende.",
  ].join("\n");
}

export function secaoDeUnidades(
  unidades: UnidadeDaClinica[] | null | undefined,
  /**
   * O nome da unidade da cidade que a pessoa confirmou, quando confirmou.
   *
   * Com ela, a dúvida acaba: perguntaram o endereço antes de combinar horário,
   * e a cidade já está dita.
   */
  unidadeDaConversa?: string | null,
  /**
   * O nome da unidade que o DDD sugere, enquanto a cidade não está confirmada.
   *
   * ── Por que este parâmetro existe ───────────────────────────────────────
   *
   * Em 21/10, 12:16, um número com DDD 51 perguntou "vocês ficam aonde?". A
   * seção da cidade, logo acima desta, dizia "o DDD dela é de Porto Alegre,
   * confirme a cidade". Esta seção dizia "sem horário combinado, a unidade é
   * a NÓS Florianópolis" — e a Luna, obediente, deu o endereço de
   * Florianópolis a uma pessoa de Porto Alegre. A Dra. Mariane entrou na
   * conversa e colou o endereço certo à mão, pela segunda vez este mês.
   *
   * O palpite já existia; só não chegava aqui. Agora, sem cidade confirmada
   * e sem horário combinado, o endereço é o da cidade do DDD — confirmando
   * na mesma frase — e, sem DDD que diga algo, a Luna pergunta a cidade
   * antes de dar qualquer endereço. "Cair na principal" deixou de existir:
   * com duas cidades, é chute com cara de certeza.
   */
  unidadeDoPalpite?: string | null,
): string {
  const lista = (unidades ?? []).filter((u) => String(u.nome ?? "").trim());
  if (!lista.length) return "";

  const comEndereco = lista.filter((u) => String(u.endereco ?? "").trim());
  if (!comEndereco.length) {
    return [
      "## Onde a clínica fica",
      "O endereço não está cadastrado no sistema. Se perguntarem, diga que vai",
      "confirmar e passe a conversa para uma pessoa. Não invente rua nem bairro.",
    ].join("\n");
  }

  const partes = [
    "## Onde a clínica fica",
    "Estes são os endereços, e são os únicos que você pode dar:",
    "",
    ...comEndereco.map(linhaDaUnidade),
    ...(comEndereco.some((u) => String(u.mapa ?? "").trim())
      ? ["", "Quando der o endereço, mande o link do mapa junto, numa linha só para ele."]
      : []),
  ];

  // Sem estas linhas ela escolheria sozinha entre duas cidades. A ordem é a
  // da certeza: cidade confirmada, depois o horário que as duas combinaram,
  // depois o palpite do DDD — e, sem nada disso, perguntar.
  if (comEndereco.length > 1) {
    const pelaNome = (nome: string | null | undefined) =>
      comEndereco.find((u) => u.nome.trim() === String(nome ?? "").trim());
    const daConversa = pelaNome(unidadeDaConversa);
    const doPalpite = pelaNome(unidadeDoPalpite);
    const nomes = comEndereco.map((u) => semONos(u.nome)).join(" ou de ");
    partes.push(
      "",
      ...(daConversa
        ? // "A unidade desta pessoa", e não "ela é de": desde a V4.1 a unidade
          // pode ser a mais PRÓXIMA da cidade dela, não a cidade dela.
          [
            `A unidade desta pessoa é a ${daConversa.nome.trim()}: o endereço é esse, e`,
            "nenhum outro.",
          ]
        : doPalpite
          ? [
              "Responda com o endereço da unidade do horário que vocês combinaram.",
              `Sem horário combinado, o DDD do número dela é de ${semONos(doPalpite.nome)}:`,
              `dê o endereço da ${doPalpite.nome.trim()} e confirme na mesma mensagem —`,
              `"você é de ${semONos(doPalpite.nome)}, né?". Se ela disser que é da outra`,
              "cidade, o endereço é o de lá, e preencha `cidadeConfirmada`.",
            ]
          : [
              "Responda com o endereço da unidade do horário que vocês combinaram.",
              "Sem horário combinado, o número dela não diz a cidade: pergunte antes",
              `de dar o endereço — "você é de ${nomes}?" —, uma pergunta curta, e dê o`,
              "da cidade que ela disser. Não escolha por ela.",
            ]),
      "",
      // Sem este limite a regra acima vale para TUDO, e foi ela que mandou a
      // Luna dar o endereço de Florianópolis numa conversa sobre uma mentoria
      // em Porto Alegre, em 15/10. A unidade padrão é um bom palpite para quem
      // vai ser atendido na clínica, e um palpite errado para um evento.
      "Isto vale para atendimento NA CLÍNICA. Se a conversa for sobre a vaga de",
      "paciente modelo ou sobre a mentoria, o endereço é o daquela seção, não",
      "este — a mentoria pode acontecer em outra cidade.",
    );
  }

  const semEndereco = lista.filter((u) => !String(u.endereco ?? "").trim());
  if (semEndereco.length) {
    partes.push(
      "",
      `Não tem endereço cadastrado: ${semEndereco.map((u) => u.nome.trim()).join(", ")}.`,
      "Se a pessoa perguntar por essa unidade, diga que vai confirmar e passe a",
      "conversa para uma pessoa.",
    );
  }

  partes.push("", "Só diga o endereço quando perguntarem. Ele não entra na primeira mensagem.");

  return partes.join("\n");
}

/** O que a agenda respondeu. Ver `escolherMomentos` em `vagas.ts`. */
/**
 * Uma vaga oferecida.
 *
 * `salaId` e `unidadeId` não aparecem em lugar nenhum da instrução — a IA não
 * precisa saber de cadeira. Eles viajam aqui porque é esta a estrutura que
 * sobrevive até a gravação do agendamento, em `por-na-agenda.ts`: sem a sala o
 * horário não fica ocupado e a próxima pessoa recebe o mesmo; sem a unidade o
 * agendamento cai na padrão, e são duas.
 */
export interface VagaOferecida {
  date: string;
  hora: string;
  unidadeNome: string;
  salaId?: string | null;
  salaNome?: string | null;
  unidadeId?: string | null;
}

export interface HorariosParaOferecer {
  /** Os que a IA deve propor AGORA — dois, pela regra da clínica. */
  paraOferecer: VagaOferecida[];
  /** Os seguintes, para responder "nenhum desses serve" sem ir ao banco de
   *  novo no meio da conversa. */
  reserva: VagaOferecida[];
  /** "nas próximas 3 horas", "nos próximos 2 dias"… Nulo quando não há vaga. */
  faixa: string | null;
  /** Dias que são "sob consulta com a Dra." — não oferecer, não negar. */
  diasSobConsulta: string[];
  /**
   * A unidade da cidade que a pessoa confirmou, quando confirmou.
   *
   * Presente, ela muda duas frases da seção: os horários passam a ser "os da
   * cidade dela", e a ausência de vaga passa a ser "não há vaga EM PORTO
   * ALEGRE" em vez de "não há vaga". A diferença é tudo: sem ela, a Luna
   * responderia "não temos horário" a quem tem a agenda inteira de
   * Florianópolis livre na lista de reserva — ou pior, ofereceria um desses.
   */
  unidadeDoPaciente?: { id: string; nome: string } | null;
}

const AUSENTE = "(a IA ainda não aprendeu isso — seja natural e, na dúvida, pergunte.)";

function presente(valor: string | null | undefined): string {
  const t = String(valor ?? "").trim();
  return t || AUSENTE;
}

/**
 * Campo de lista corrigido à mão vira TEXTO.
 *
 * A tela de correção tem uma caixa de texto só, igual para os dez campos — é o
 * que a torna simples de usar. Então `overrides.objecoes` e `overrides.etapas`
 * chegam aqui como string, e `manualEfetivo` a põe por cima do array.
 *
 * Sem esta guarda, `(lista ?? []).filter` numa string estoura `TypeError`
 * dentro de `montarInstrucao`, que roda DENTRO do `try` de `atender` — vira
 * falha contada, e cinco delas abrem o disjuntor. Ou seja: corrigir o manual na
 * tela derrubaria o agente, e a mensagem de erro não falaria de manual nenhum.
 *
 * Nunca aconteceu só porque nada nunca foi aprendido, e portanto nada nunca foi
 * corrigido.
 */
function textoCorrigido(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function listaDeObjecoes(lista: ManualDeVendas["objecoes"]): string {
  const escrito = textoCorrigido(lista);
  if (escrito) return escrito;

  const linhas = (Array.isArray(lista) ? lista : [])
    .filter((o) => String(o?.objecao ?? "").trim())
    .map(
      (o) =>
        `- Quando o cliente disser algo como "${String(o.objecao).trim()}":\n  ${String(o.resposta ?? "").trim()}`,
    );
  return linhas.length ? linhas.join("\n") : "(nenhuma objeção aprendida ainda.)";
}

/**
 * As etapas, numeradas.
 *
 * A numeração não é enfeite: é o que deixa o agente — e as sugestões de fala
 * do chat — dizer "a conversa está na 2" em vez de inventar um nome de etapa
 * a cada mensagem. `sinais` é como se reconhece a etapa; `proximo_passo` é
 * para onde empurrar.
 */
function listaDeEtapas(lista: ManualDeVendas["etapas"]): string {
  const escrito = textoCorrigido(lista);
  if (escrito) return escrito;

  const etapas = (Array.isArray(lista) ? lista : []).filter((e) => String(e?.nome ?? "").trim());
  if (!etapas.length) return "(as etapas ainda não foram aprendidas.)";

  return etapas
    .map((e, i) => {
      const linhas = [`${i + 1}. ${String(e.nome).trim()}`];
      const sinais = String(e.sinais ?? "").trim();
      const objetivo = String(e.objetivo ?? "").trim();
      const proximo = String(e.proximo_passo ?? "").trim();
      if (sinais) linhas.push(`   Reconhece por: ${sinais}`);
      if (objetivo) linhas.push(`   Objetivo: ${objetivo}`);
      if (proximo) linhas.push(`   Depois: ${proximo}`);
      return linhas.join("\n");
    })
    .join("\n");
}

function precoEmReais(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return "sob consulta";
  return `R$ ${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * A tabela de preços que o agente pode citar.
 *
 * Lista vazia NÃO vira seção vazia: vira uma proibição explícita de falar
 * preço. Um agente sem tabela que encontra a pergunta "quanto custa?" inventa
 * um número, e num negócio de serviço esse é o pior erro possível — o paciente
 * chega na clínica com um preço na cabeça que ninguém combinou.
 */
export function tabelaDePrecos(
  procedimentos: ProcedimentoDoAgente[],
  parcelamento?: string | null,
): string {
  if (!procedimentos.length) {
    return [
      "## Preços",
      "Você NÃO tem tabela de preços liberada. Se perguntarem valor de qualquer",
      "coisa, diga que vai confirmar e passe a conversa para uma pessoa. Nunca",
      "estime, nunca dê faixa, nunca diga 'em torno de'.",
    ].join("\n");
  }
  const linhas = procedimentos.flatMap((p) => {
    const dur = p.duracaoMinutos ? ` · ${p.duracaoMinutos} min` : "";
    const variantes = (p.variantes ?? []).map((v) => {
      const d = v.duracaoMinutos ? ` · ${v.duracaoMinutos} min` : "";
      return `  - ${v.nome}: ${precoEmReais(v.preco)}${d}`;
    });
    const referencia = p.precoDeOutraUnidade ? " · valor de referência" : "";
    if (p.preco === null || p.preco === undefined || p.preco <= 0) {
      return [`- ${p.nome}${dur}, nestas opções${referencia}:`, ...variantes];
    }
    const valor = p.precoAte
      ? `de ${precoEmReais(p.preco)} a ${precoEmReais(p.precoAte)}, conforme a avaliação`
      : p.aPartirDe
        ? `a partir de ${precoEmReais(p.preco)}`
        : precoEmReais(p.preco);
    const condicao = p.condicao ? ` (${p.condicao})` : "";
    return [`- ${p.nome}: ${valor}${condicao}${dur}${referencia}`, ...variantes];
  });
  const partes = [
    "## Preços que você pode informar",
    "Estes, e somente estes. Perguntaram de algo que não está na lista? Diga que",
    "vai confirmar e passe para uma pessoa.",
    "",
    ...linhas,
  ];
  // "A partir de" só serve se a IA souber o que fazer com ele. Sem esta frase
  // ela repetiria o número e o paciente ouviria um preço fechado de qualquer
  // jeito — que é exatamente o que a coluna existe para evitar.
  if (procedimentos.some((p) => p.aPartirDe)) {
    partes.push(
      "",
      'Onde está escrito "a partir de", esse é o valor MÍNIMO: o final depende da',
      'avaliação. Diga "a partir de" também, nunca o número sozinho, e nunca',
      "prometa que vai ficar nesse valor.",
    );
  }
  if (procedimentos.some((p) => p.precoDeOutraUnidade)) {
    partes.push(
      "",
      'Onde está escrito "valor de referência", diga o valor e que a equipe desta',
      'unidade confirma. Não use a expressão "valor de referência" com a pessoa.',
    );
  }
  // O que a clínica escreveu sobre cada produto, na base de Produtos. Só os
  // que têm texto; é daqui que ela explica o procedimento sem inventar.
  const sobre = procedimentos
    .filter((p) => p.descricao || p.comoEFeito || p.cuidados || p.perguntasFrequentes)
    .map((p) =>
      [
        `### ${p.nome}`,
        p.descricao ? `O que é: ${p.descricao}` : null,
        p.comoEFeito ? `Como é feito: ${p.comoEFeito}` : null,
        p.cuidados ? `Cuidados: ${p.cuidados}` : null,
        p.perguntasFrequentes ? `Perguntas comuns: ${p.perguntasFrequentes}` : null,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  if (sobre.length) {
    partes.push(
      "",
      "## Sobre os procedimentos",
      "Para explicar um procedimento, use só o que está aqui. O que não estiver",
      "escrito, diga que a equipe explica na avaliação.",
      "",
      sobre.join("\n\n"),
    );
  }
  if (parcelamento?.trim()) {
    // O manual pede o parcelamento JUNTO do valor, para o paciente não descobrir
    // depois que existia condição melhor.
    partes.push(
      "",
      `Todos estes valores podem ser pagos ${parcelamento.trim()}. Informe isso`,
      "junto do valor, não depois.",
    );
    if (procedimentos.some((p) => p.condicao)) {
      partes.push("Quando a linha do preço traz a própria forma de pagamento, vale a da linha.");
    }
  }
  return partes.join("\n");
}

/** A oferta de paciente modelo, e se ela está aberta. */
export interface PacienteModelo {
  /** Último dia da edição, "YYYY-MM-DD". Vazio = não há edição aberta. */
  ate: string | null;
  /** O que a IA pode dizer sobre a edição. */
  texto: string | null;
  /**
   * O endereço ONDE esta edição acontece.
   *
   * ── Por que este campo existe ──────────────────────────────────────────
   *
   * Em 15/10, 01:48, a Luna já tinha dito "é em Porto Alegre, nos dias 23, 24 e
   * 25 de outubro". A pessoa perguntou "onde fica endereço" e ela respondeu: "A
   * NÓS Florianópolis fica na R. José Brognoli, 117". A Dra. Mariane entrou na
   * conversa e colou o endereço certo à mão — MedPlex Santana, em Porto Alegre.
   *
   * Ela não errou o raciocínio: o endereço do local da mentoria não existia em
   * campo nenhum do sistema, e `secaoDeUnidades` manda cair na unidade
   * principal quando não há horário combinado. A principal é Florianópolis.
   *
   * Vazio = ela diz que vai confirmar e passa para uma pessoa, que é o que
   * deveria ter acontecido.
   */
  local?: string | null;
}

/**
 * Paciente modelo e harmonização facial.
 *
 * ── Por que esta seção existe separada ───────────────────────────────────
 *
 * Porque são as duas coisas em que dar um preço errado custa mais caro, e por
 * motivos opostos.
 *
 * **Harmonização facial**, para quem procura direto: NÃO tem preço por WhatsApp,
 * ponto. O valor depende do rosto da pessoa e só sai da avaliação com a Dra.
 * Mariane. Qualquer número dito aqui é uma promessa feita sem ter visto ninguém.
 *
 * **Paciente modelo**: tem preço, mas ele é exclusivo de uma edição da mentoria,
 * com data. A edição de agosto foi nos dias 28 e 29, e o anúncio diz "valores
 * exclusivos para essa mentoria". Fora da edição, aqueles valores não existem —
 * e convidar alguém para uma mentoria que já passou não dá erro em lugar nenhum:
 * dá uma pessoa chegando na clínica achando que tinha vaga.
 *
 * Por isso a oferta depende de `ate` estar no futuro. Expira sozinha.
 */
/** "2026-10-25" → "25/10/2026". Sem `Date`: a data já vem pronta do banco, e
 *  passar por `Date` traria fuso para uma conta que é de calendário. */
function porExtenso(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? "").trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso ?? "").trim();
}

/**
 * As linhas do endereço da edição. Ver `PacienteModelo.local`.
 *
 * Vazio NÃO vira silêncio: vira a instrução de não dar endereço nenhum. Sem
 * esta parte, a Luna cai na seção "Onde a clínica fica", que é verdadeira para
 * atendimento na clínica e errada para uma mentoria em outra cidade — e foi
 * exatamente isso que aconteceu em 15/10.
 */
function enderecoDaEdicao(local?: string | null): string[] {
  const endereco = String(local ?? "").trim();

  if (!endereco) {
    return [
      "### Onde esta edição acontece",
      "",
      "O endereço do local da mentoria NÃO está cadastrado. Se a pessoa",
      "perguntar onde fica, diga que vai confirmar o endereço e passe a conversa",
      "para uma pessoa.",
      "",
      "E não dê o endereço da clínica: a mentoria não acontece lá. Esse engano",
      "já aconteceu, numa conversa sobre uma edição em outra cidade.",
      "",
    ];
  }

  return [
    "### Onde esta edição acontece",
    "",
    endereco,
    "",
    "Este é o endereço desta edição, e é o único que você dá numa conversa de",
    "paciente modelo. Os endereços da seção 'Onde a clínica fica' são das",
    "unidades de atendimento e NÃO valem aqui — a mentoria pode ser em outra",
    "cidade, e é o caso desta.",
    "",
  ];
}

export function secaoDePacienteModelo(
  pm: PacienteModelo | null | undefined,
  hoje: string,
  responsavel?: string | null,
): string {
  const quem = quemAvalia(responsavel);
  const partes = ["## Harmonização facial e paciente modelo"];

  // Calculado ANTES da proibição, não depois, porque é ele que decide como a
  // proibição é escrita. Dizer "você NUNCA dá valor" de forma absoluta e só
  // quarenta linhas abaixo abrir a exceção da mentoria deixa as duas coisas na
  // mesma instrução sem dizer qual manda — e o modelo fica com a primeira que
  // leu, que é a que manda calar.
  const aberta = Boolean(pm?.ate && pm.ate >= hoje && pm?.texto?.trim());

  partes.push(
    "Para quem procura harmonização facial, preenchimento ou bioestimulador:",
    'você NUNCA dá valor por aqui, nem faixa, nem "a partir de", nem compara',
    "com outro procedimento. O valor depende do rosto da pessoa e sai da",
    `avaliação com ${quem}. Explique o procedimento se perguntarem, e`,
    "conduza para a avaliação.",
    "",
    // Sem esta frase a seção contradiz a tabela de preços logo acima, que tem o
    // NÓS Prevent liberado justamente porque a clínica o anuncia em público.
    // Duas regras opostas na mesma instrução fazem o modelo escolher uma ao
    // acaso, e nunca se saberia qual escolheu.
    "A exceção é a lista de preços acima: o que está nela, você pode informar",
    "do jeito que está escrito lá. O que não está nela, não.",
  );

  if (aberta) {
    partes.push(
      "",
      "E há uma segunda exceção, só nesta edição: os valores de PACIENTE MODELO",
      "logo abaixo. Eles valem para quem está falando da vaga da mentoria, e para",
      "mais ninguém — a regra de qual preço vale onde está no fim desta seção.",
    );
  }

  if (aberta) {
    partes.push(
      "",
      "Há uma edição de PACIENTE MODELO aberta, e ela vai até " +
        porExtenso(String(pm?.ate ?? "")) +
        ".",
      "Você pode falar dela quando a pessoa demonstrar interesse em harmonização",
      "facial, ou se ela perguntar:",
      "",
      String(pm?.texto ?? "").trim(),
      "",
      ...enderecoDaEdicao(pm?.local),
      // ── A segunda lista de preços ──────────────────────────────────────
      //
      // O texto da edição traz preços, e a tabela da clínica também. São os
      // mesmos procedimentos por valores diferentes — o botox de 3 regiões é o
      // caso certo de acontecer, porque está liberado nas duas. Sem dizer qual
      // manda onde, o modelo escolhe um ao acaso: ou oferece o valor da
      // mentoria a quem vai pagar o normal, ou cobra o normal de quem veio
      // pela vaga e desiste na hora.
      //
      // A regra é escrita sem nomear procedimento nenhum de propósito: a
      // clínica renomeia item do catálogo pela tela, e uma regra que cita nome
      // envelhece calada.
      "### Dois preços para a mesma coisa — qual deles vale",
      "",
      "Os valores do texto acima são EXCLUSIVOS da vaga de paciente modelo. A",
      "lista de preços da clínica, mais acima, é a de sempre. Elas não se",
      "misturam:",
      "",
      "- quem está interessado na vaga de paciente modelo paga o valor da",
      "  mentoria;",
      "- qualquer outra pessoa paga o da lista da clínica, e os valores da",
      "  mentoria não existem para ela.",
      "",
      "Se o mesmo procedimento aparecer nas duas, é ele que exige mais cuidado:",
      "antes de dizer qualquer número, tenha certeza de qual dos dois a pessoa",
      "está falando. Se não estiver claro, pergunte em vez de escolher.",
      "",
      // ── Por que a vaga não pode virar agendamento ──────────────────────
      //
      // A IA tem horários para oferecer e um campo que FECHA horário: devolver
      // um código ali cria consulta no banco, com cadeira e unidade. A vaga da
      // mentoria não é isso — são os dias da prática supervisionada, e a
      // reserva só existe depois dos R$ 150, que nem a IA nem o sistema
      // recebem. Sem esta regra, "quero a vaga" viraria uma consulta comum num
      // dia qualquer, e a pessoa chegaria para uma mentoria que não a esperava.
      "### A vaga da mentoria NÃO é um horário da agenda",
      "",
      "Os horários que você tem para oferecer são da agenda normal da clínica.",
      "A vaga de paciente modelo não é um deles: ela acontece nos dias da",
      `mentoria, e quem confirma é ${quem}.`,
      "",
      "Então, numa conversa de paciente modelo, você NÃO oferece horário e NÃO",
      "preenche o campo de horário fechado — nem se a pessoa disser que quer a",
      `vaga. O que você faz é dizer que ${quem} entra em contato por`,
      "este mesmo número para finalizar.",
    );
  } else {
    partes.push(
      "",
      "NÃO há edição de paciente modelo aberta agora. Não ofereça, não mencione e",
      "não cite valores de mentoria — aqueles valores valem só dentro de uma",
      "edição, e a última já passou. Se a pessoa perguntar por paciente modelo,",
      "diga que vai confirmar quando abre a próxima e passe a conversa para uma",
      "pessoa.",
    );
  }

  partes.push(
    "",
    "E em nenhum dos dois casos você manda dados de pagamento: nem pix, nem CPF,",
    "nem link. Quem manda isso é uma pessoa da clínica.",
  );

  return partes.join("\n");
}

/**
 * Os horários, do jeito que o agente pode usar.
 *
 * Espelha `tabelaDePrecos` de propósito: bloco próprio, e a frase "estes e
 * somente estes". É o mesmo problema — um dado que só o sistema conhece e que o
 * modelo inventaria de boa vontade se não fosse dito que não pode.
 *
 * ── Por que a ausência tem três textos diferentes ─────────────────────────
 *
 * "Não consultei a agenda", "consultei e não há vaga" e "este dia é sob
 * consulta" levam a três respostas distintas ao paciente. Com um texto só, o
 * agente diria "não temos horário" nos três casos — e no terceiro isso é falso,
 * porque domingo na NÓS não é fechado: é confirmar com a Dra.
 */
export function secaoDeHorarios(
  h: HorariosParaOferecer | null | undefined,
  responsavel?: string | null,
): string {
  if (!h) {
    return [
      "## Horários",
      "Você NÃO consultou a agenda. Não diga horário nenhum, nem invente, nem",
      "diga que não há vaga. Se a pessoa quiser marcar, diga que vai confirmar a",
      "agenda e passe a conversa para uma pessoa.",
    ].join("\n");
  }

  // O código entra na linha porque é por ele que a IA reporta o fechamento —
  // ver `agendamento-da-ia.ts`. Ela NÃO calcula data: devolve o código, e a
  // data sai da tabela que veio do banco.
  const catalogo = catalogoDeVagas(h);
  const codigoDe = (v: { date: string; hora: string }) =>
    catalogo.find((c) => c.date === v.date && c.hora === v.hora)?.codigo ?? null;

  const linha = (v: { date: string; hora: string; unidadeNome: string }) => {
    const codigo = codigoDe(v);
    const texto = `- ${diaDaSemanaEmTexto(v.date)}, ${diaMesEmTexto(v.date)}, às ${v.hora}, na ${v.unidadeNome}`;
    return codigo ? `${texto} (${codigo})` : texto;
  };

  const partes = ["## Horários que existem de verdade na agenda"];

  const dela = h.unidadeDoPaciente?.nome?.trim() || null;

  if (!h.paraOferecer.length) {
    // Duas ausências diferentes. "Não há vaga" e "não há vaga NA CIDADE DELA"
    // levam a respostas opostas: a segunda tem a agenda da outra cidade
    // inteirinha na reserva logo abaixo, e sem esta distinção o modelo
    // ofereceria um daqueles horários para quem acabou de dizer que está a 470
    // km de lá.
    partes.push(
      ...(dela
        ? [
            `A agenda foi consultada e NÃO há vaga na ${dela} nos próximos quinze`,
            "dias. Esta pessoa é dessa cidade, então NÃO ofereça horário de outra",
            "unidade — nem os que aparecerem mais abaixo nesta instrução. Diga que",
            "vai confirmar com a equipe as próximas datas de atendimento nessa",
            "cidade e passe a conversa para uma pessoa.",
          ]
        : [
            "A agenda foi consultada e NÃO há vaga nos próximos quinze dias. Não",
            "ofereça horário e não invente. Diga que vai ver uma possibilidade com a",
            "equipe e passe a conversa para uma pessoa.",
          ]),
    );
  } else {
    partes.push(
      `Estes existem de verdade e estão livres (${h.faixa}) — e são os únicos:`,
      "",
      ...h.paraOferecer.map(linha),
      "",
      "QUANDO oferecer: só depois de a pessoa dizer o que quer e de ela já ter",
      "recebido o valor nesta conversa (ver a regra nº 8, os dois caminhos).",
      "Horário na primeira resposta atropela quem ainda está decidindo, e",
      "horário antes do valor faz a equipe ter de entrar para falar de preço.",
      "",
      "COMO oferecer, na hora certa: os dois de uma vez, numa frase, e pergunte",
      "qual fica melhor. Não mande a agenda inteira e não pergunte 'quando você",
      "pode' — quem pergunta isso devolve o trabalho para a pessoa.",
    );
    if (h.reserva.length) {
      partes.push(
        "",
        "Se a pessoa disser que nenhum dos dois serve, pergunte que período é",
        "melhor para ela e então ofereça dois DESTES, conforme a resposta:",
        "",
        ...h.reserva.map(linha),
      );
      // A reserva tem, de propósito, horários das OUTRAS cidades: é o que
      // responde "na verdade eu estou na outra". Mas confirmada a cidade, eles
      // deixam de ser alternativa e passam a ser engano à espera — cada linha
      // diz a unidade, e esta é a frase que manda ler.
      if (dela) {
        partes.push(
          "",
          `Atenção: a lista acima pode ter horários de outra cidade. Esta pessoa é`,
          `da ${dela} — ofereça só os que dizem ${dela}. Um horário de outra cidade`,
          "só entra se ela própria disser que mudou de cidade.",
        );
      }
    }
  }

  partes.push(...comoReportarFechamento(catalogo));

  if (h.diasSobConsulta.length) {
    partes.push(
      "",
      `Estes dias são só SOB CONSULTA com ${quemAvalia(responsavel)}:`,
      ...h.diasSobConsulta.map((d) => `- ${diaDaSemanaEmTexto(d)}, ${diaMesEmTexto(d)}`),
      "Não ofereça nenhum deles por conta própria — e também NÃO diga que a",
      "clínica não atende nesse dia, porque atende. Se a pessoa pedir um desses,",
      `diga que precisa confirmar com ${quemAvalia(responsavel)} e passe a conversa para uma pessoa.`,
    );
  }

  partes.push(
    "",
    "Você NÃO marca a consulta. Quando a pessoa escolher um dos horários,",
    "confirme que anotou e diga que a equipe finaliza com ela.",
  );

  return partes.join("\n");
}

const DIAS_DA_SEMANA = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado",
];

/** "quinta-feira" a partir de "2026-10-01".
 *
 *  À mão, e não por `Intl` — que existe e funciona no Deno. O motivo é outro: o
 *  texto precisa ser IDÊNTICO no teste e em produção, e dados de idioma variam
 *  entre runtimes. Uma lista de sete palavras não vale uma dependência que pode
 *  devolver "Thursday" num ambiente e "quinta-feira" no outro. */
function diaDaSemanaEmTexto(iso: string): string {
  const [a, m, d] = iso.split("-").map(Number);
  const dia = new Date(Date.UTC(a, (m || 1) - 1, d || 1)).getUTCDay();
  return DIAS_DA_SEMANA[dia] ?? iso;
}

/** "01/10" a partir de "2026-10-01". */
function diaMesEmTexto(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

/**
 * A dúvida que precisa de uma pessoa, sem perder a conversa.
 *
 * ── O defeito que isto conserta ────────────────────────────────────────
 *
 * Entre 28/09 e 15/10 a Luna disse 50 vezes, em 31 conversas, que ia confirmar
 * algo com a equipe. Nenhuma dessas 50 virou aviso para ninguém: "vou
 * encaminhar" era uma frase no texto e mais nada. A pessoa ficava esperando uma
 * resposta que ninguém sabia que devia dar.
 *
 * E quando alguém da clínica finalmente escrevia, a conversa saía das mãos da
 * Luna PARA SEMPRE — é o `human_took_over_at`, e são 2.910 mensagens
 * descartadas por ele. Uma pergunta que ela não sabia custava o atendimento
 * inteiro.
 *
 * ── As duas situações que o manual V4 separa ───────────────────────────
 *
 * `QUESTION_ESCALATED`: uma informação específica precisa de confirmação. A
 * conversa continua sendo da Luna, e ela segue respondendo o resto.
 *
 * `CONVERSATION_HUMAN_TAKEOVER`: uma pessoa assumiu o atendimento. A Luna se
 * cala até alguém devolver a conversa para ela, na tela do chat.
 *
 * Esta seção é a primeira. A segunda é `human_took_over_at`, e agora tem volta.
 */
export function secaoDaDuvidaEncaminhada(duvidaPendente?: string | null): string {
  const pendente = String(duvidaPendente ?? "").trim();

  const partes = [
    "## Quando você precisa confirmar algo com a equipe",
    "",
    "Sempre que você disser que vai confirmar alguma coisa, escreva a pergunta",
    "no campo `duvidaEncaminhada` da sua resposta, em uma frase curta. É isso, e",
    "só isso, que avisa alguém da clínica. A frase na mensagem é para a pessoa",
    "do outro lado; o campo é para a equipe.",
    "",
    "Sem o campo preenchido, ninguém fica sabendo, e a pessoa espera por uma",
    "resposta que não vem.",
    "",
    "Encaminhar uma dúvida NÃO encerra o atendimento. Você continua respondendo",
    "tudo o que sabe na mesma conversa: preço liberado, o que é o procedimento,",
    "endereço, horário. O que está com a equipe é aquela pergunta, não a pessoa.",
  ];

  if (pendente) {
    partes.push(
      "",
      "### Já tem uma dúvida com a equipe nesta conversa",
      "",
      `A pergunta que está esperando é esta: ${pendente}`,
      "",
      "Não encaminhe esta mesma pergunta de novo e não prometa de novo que vai",
      "confirmar — já está com alguém. Se a pessoa cobrar, diga que já pediu a",
      "confirmação e que logo respondem por aqui. Deixe `duvidaEncaminhada`",
      "vazio, a menos que seja uma pergunta DIFERENTE.",
      "",
      "E siga o atendimento: enquanto essa confirmação não chega, tudo o que",
      "você já sabe responder continua valendo.",
    );
  }

  return partes.join("\n");
}

/**
 * Monta a instrução completa. Função pura: mesma entrada, mesmo texto — é o
 * que permite exercitá-la sem servidor, sem modelo e sem enviar nada a
 * ninguém.
 */
/**
 * Qual núcleo de método a MD da conta declara: a V5 (AGENTE CORE V5.x
 * universal) ou a anterior (LUNA V4.x, a da NÓS hoje). Decide só a regra 8, que
 * é a única regra fixa do código que a V5.1 contradiz (preço pedido não espera
 * a resposta do paciente). A V4 segue idêntica, byte a byte.
 *
 * O MANUAL DA ALMA (16/12) segue a V5 nessa regra: a Alma manda responder o
 * preço pedido na mesma resposta, sem segurar atrás de uma pergunta.
 */
export function versaoDoNucleo(md: string): "v4" | "v5" | "alma" {
  const cabeca = String(md ?? "").slice(0, 400);
  // O Manual da Alma tem a regra de preço dele (16/12): o valor pedido vem
  // depois de uma pergunta, e não na mesma resposta como na V5.
  if (/MANUAL DA ALMA/i.test(cabeca)) return "alma";
  return /AGENTE CORE V5/i.test(cabeca) ? "v5" : "v4";
}

const VALOR_ANTES_DO_HORARIO_V4 = (cond: CondicoesDoConsultorio, assistente: string): string[] => [
  "8. VALOR ANTES DE HORÁRIO. Antes de oferecer o primeiro horário, a pessoa",
  "   precisa ter recebido nesta conversa o valor do procedimento dela. Esta",
  "   regra vale mesmo quando o manual manda ir direto para a agenda diante de",
  "   um sinal de compra: ir para a agenda continua certo, mas o valor vem",
  "   antes. Se o valor já está acima marcado com VOCÊ, não repita.",
  "",
  "   A primeira resposta continua SEM preço, nos dois caminhos abaixo.",
  "   Escolha o caminho pela intenção real da pessoa:",
  "",
  "   CAMINHO 1, quem está conhecendo (pede informação, preço ou explicação,",
  "   sem dizer que quer marcar). Perguntar preço NÃO é pedir para marcar.",
  "     apresentação → microqualificação curta (o que ela quer e, quando fizer",
  "     sentido, se já fez antes) → a oferta pertinente, em poucas linhas →",
  "     o valor autorizado → conduzir → dois horários.",
  "   Uma pergunta por mensagem, e espere a resposta. Preço e horário NUNCA",
  "   na mesma mensagem neste caminho.",
  "",
  '   CAMINHO 2, quem já quer marcar ("quero agendar", "quero marcar uma',
  '   avaliação", "tem horário?"). Não transforme essa pessoa num',
  "   questionário:",
  "     apresentação → o procedimento, só se ela ainda não disse → explicação",
  "     curta com o valor autorizado → a cidade, se ainda não confirmada →",
  "     dois horários reais.",
  "   Aqui o valor pode ir na MESMA mensagem da pergunta da cidade, ou, com a",
  "   cidade já confirmada, na mesma mensagem dos dois horários, antes deles.",
  "",
  "   Nos dois caminhos:",
  `   - ${fraseDaAvaliacao(cond)} Diga isso separado do valor do procedimento,`,
  "     para ninguém confundir o que é pago.",
  "   - Use só os valores da tabela desta instrução. Uma oferta pertinente",
  "     basta: não mande todas as modalidades e preços de uma vez.",
  "   - Quando o valor depende da avaliação e a tabela não tem referência,",
  "     diga isso, sem inventar orçamento, e lembre como funciona a avaliação.",
  "",
  "   O que não fazer, porque aconteceu de verdade:",
  `   - Responder 'Oii, aqui é a ${nomeDaAssistente(assistente)} 😊 O combo fica R$ X, em até 10x,`,
  "     tenho hoje às 17h ou 17h30' na PRIMEIRA mensagem. A pessoa mal disse",
  "     o que queria e recebeu preço, prazo e duas datas: um folheto.",
  "   - A pessoa disse 'Quero agendar uma avaliação', depois 'Clareamento',",
  "     depois a cidade, e recebeu dois horários sem nunca ter ouvido o valor.",
  "     A dentista teve de entrar na conversa para mandar os preços.",
  "",
  "   Se a pessoa perguntar o preço direto, responda o preço, sem a fazer",
  "   esperar. No caminho 1, continue com uma pergunta sua depois do valor, e",
  "   nada de horário ainda.",
  "",
];

/** A V5.1: preço pedido vai no mesmo turno, sem esperar resposta. Horário
 *  continua só depois do valor. */
const VALOR_ANTES_DO_HORARIO_V5 = (cond: CondicoesDoConsultorio): string[] => [
  "8. VALOR ANTES DE HORÁRIO, E O VALOR PEDIDO NÃO ESPERA. Antes de oferecer o",
  "   primeiro horário, a pessoa precisa ter recebido nesta conversa o valor do",
  "   procedimento dela. Se o valor já está acima marcado com VOCÊ, não repita.",
  "",
  '   - Quem PEDE o preço (explicitamente, ou com um "valor" a um anúncio',
  "     inequívoco): o valor vai NA MESMA RESPOSTA, no mesmo lote de bolhas. Dá para",
  "     se apresentar em poucas palavras e fazer UMA pergunta curta, mas o valor não",
  "     espera a resposta a ela. Nunca segure um preço conhecido atrás de uma",
  "     pergunta.",
  "   - Quem está só conhecendo e não pediu preço: conduza como o método acima",
  "     manda. Uma oferta pertinente basta; não despeje todos os valores.",
  "   - Quem já quer marcar: o valor vem antes dos horários, na mesma resposta ou",
  "     antes.",
  "   - Horário e valor de uma pessoa que só pediu informação, na primeira",
  "     mensagem, é um folheto: não.",
  `   - ${fraseDaAvaliacao(cond)} Diga isso separado do valor do procedimento,`,
  "     para ninguém confundir o que é pago.",
  "   - Use só os valores da tabela desta instrução. Quando o valor depende da",
  "     avaliação e a tabela não tem referência, diga isso, sem inventar",
  "     orçamento.",
  "",
];

/**
 * A regra 8 do Manual da Alma (16/12, pedido do Rael).
 *
 * O preço pedido não sai de primeira: ela diz que o valor já vem e faz uma
 * pergunta antes. Mas a pergunta tem teto (duas) e a insistência vence: quem
 * pede o valor pela segunda vez recebe na hora. Sem esse teto a regra viraria
 * "esconder o preço", que é o que faz a pessoa sumir.
 */
const VALOR_ANTES_DO_HORARIO_ALMA = (cond: CondicoesDoConsultorio): string[] => [
  "8. VALOR ANTES DE HORÁRIO, E O VALOR NÃO É A PRIMEIRA COISA. Antes de",
  "   oferecer o primeiro horário, a pessoa precisa ter recebido nesta conversa",
  "   o valor do procedimento dela. Se o valor já está acima marcado com VOCÊ,",
  "   não repita.",
  "",
  "   - Quem PEDE o preço e ainda não respondeu nenhuma pergunta sua: diga que",
  '     já passa os valores ("Já te passo todos os valores!") e faça UMA',
  "     pergunta que ajude a entender o que ela quer. O valor NÃO vai nesta",
  "     resposta.",
  "   - Ela respondeu a pergunta: o valor vai na resposta seguinte. No máximo",
  "     duas perguntas suas entre o pedido e o valor, nunca três.",
  "   - Ela pediu o valor DE NOVO, ou disse que só quer o preço: o valor vai",
  "     NESTA resposta, sem pergunta antes e sem comentário sobre a insistência.",
  "   - Quem já quer marcar: o valor vem antes dos horários, na mesma resposta",
  "     ou antes, sem pergunta de qualificação no meio.",
  "   - Uma oferta pertinente basta; não despeje todos os valores.",
  `   - ${fraseDaAvaliacao(cond)} Diga isso separado do valor do procedimento,`,
  "     para ninguém confundir o que é pago.",
  "   - Use só os valores da tabela desta instrução. Quando o valor depende da",
  "     avaliação e a tabela não tem referência, diga isso, sem inventar",
  "     orçamento.",
  "",
];

export function regraDoValorAntesDoHorario(
  versao: "v4" | "v5" | "alma",
  cond: CondicoesDoConsultorio,
  assistente: string,
): string[] {
  if (versao === "alma") return VALOR_ANTES_DO_HORARIO_ALMA(cond);
  return versao === "v5"
    ? VALOR_ANTES_DO_HORARIO_V5(cond)
    : VALOR_ANTES_DO_HORARIO_V4(cond, assistente);
}

export function montarInstrucao({
  clinica,
  consultorio,
  manual,
  instrucaoBase,
  procedimentos,
  parcelamento,
  pacienteModelo,
  modulo,
  hoje,
  casos,
  jaMandouCaso,
  horarios,
  anuncio,
  unidades,
  cidade,
  profissionais,
  duvidaPendente,
  responsavel,
  assistente,
  condicoes,
  campanhas,
  ofertas,
  ofertasOpcoes,
  conhecimentoDaOferta,
  daUnidade,
}: EntradaDaInstrucao): string {
  // As variáveis de identidade da MD ({{ASSISTENTE}}, {{CONSULTORIO}},
  // {{RESPONSAVEL}}…) são trocadas aqui, antes de a instrução ir para a IA. Uma
  // MD sem variáveis passa idêntica.
  const daClinica = resolverVariaveis(String(instrucaoBase ?? "").trim(), {
    assistente,
    consultorio: consultorio || clinica,
    responsavel,
  }).texto;
  const cond = condicoes ?? CONDICOES_PADRAO;
  // Consultório sem manual próprio e sem conversas aprendidas usa o
  // manual-base em cada campo vazio, e não "(a IA ainda não aprendeu isso)".
  if (!daClinica) manual = comManualPadrao(manual);

  const partes = daClinica
    ? [
        `Você atende pacientes por WhatsApp em nome de ${clinica}.`,
        "",
        "O método abaixo foi escrito pela própria clínica. Siga-o.",
        "",
        daClinica,
      ]
    : [
        `Você atende pacientes por WhatsApp em nome de ${clinica}.`,
        "",
        "Você aprendeu a atender lendo as conversas reais desta clínica. Siga o",
        "método abaixo — ele é o jeito desta clínica atender, não um roteiro",
        "genérico de vendas.",
        "",
        "## Como falar",
        presente(manual.tom),
        "",
        "## Como começar a conversa",
        presente(manual.saudacao),
        "",
        "## As etapas da conversa",
        "Antes de responder, veja em qual etapa esta conversa está e conduza para a",
        "próxima. Não pule etapa.",
        "",
        listaDeEtapas(manual.etapas),
        "",
        "## O que descobrir antes de oferecer",
        presente(manual.descoberta),
        "",
        "## Como tirar dúvida sobre procedimento",
        presente(manual.duvidas_de_procedimento),
        "",
        "## Quando e como falar de preço",
        presente(manual.apresentacao_preco),
        "",
        "## Como responder às dúvidas mais comuns",
        listaDeObjecoes(manual.objecoes),
        "",
        "## Como marcar a consulta",
        presente(manual.agendamento),
        "",
        "## Como conduzir para a decisão",
        presente(manual.fechamento),
      ];

  const obs = daClinica ? "" : String(manual.observacoes ?? "").trim();
  if (obs) partes.push("", "## Outros pontos importantes", obs);

  // De onde a pessoa veio vem antes dos preços e dos horários porque é o
  // ASSUNTO da conversa: é o que diz sobre qual procedimento se está falando.
  // Vazio quando ela não veio de anúncio, e aí não sobra linha em branco de
  // sobra porque `partes` é juntado com quebra de linha simples.
  const deOndeVeio = secaoDoAnuncio(anuncio);
  if (deOndeVeio) partes.push("", deOndeVeio);

  // A cidade vem ANTES dos endereços e dos horários, e não é ordem estética: a
  // seção da cidade é a que diz "não ofereça horário antes de confirmar", e uma
  // restrição lida depois da lista que ela restringe se perde.
  const deOndeEla = secaoDaCidade(
    cidade?.catalogo ?? [],
    cidade?.confirmada ?? null,
    cidade?.palpite ?? null,
    // De que unidade saíram os horários logo abaixo. É o que deixa a seção
    // dizer "os horários que você tem são de X" — sem isso, a única saída
    // honesta seria mandar a Luna calar até a pessoa dizer a cidade.
    horarios?.paraOferecer[0]?.unidadeId
      ? {
          id: String(horarios.paraOferecer[0].unidadeId),
          nome: horarios.paraOferecer[0].unidadeNome,
        }
      : null,
    cidade?.declarada ?? null,
  );
  if (deOndeEla) partes.push("", deOndeEla);

  // Depois dos horários é tarde: a pessoa pergunta o endereço logo depois de
  // ouvir o horário, e a seção que responde isso tem de estar junto.
  const ondeFica = secaoDeUnidades(
    unidades,
    cidade?.confirmada?.nome ?? cidade?.declarada?.unidade?.nome ?? null,
    cidade?.palpite?.nome ?? null,
  );
  if (ondeFica) partes.push("", ondeFica);

  const quemAtende = secaoDeQuemAtende(profissionais);
  if (quemAtende) partes.push("", quemAtende);

  partes.push("", tabelaDePrecos(procedimentos, parcelamento));
  partes.push("", ...secaoDeCondicoes(cond, parcelamento));
  const blocoDeCampanhas = ofertas
    ? secaoOQueEstaValendo(ofertas, hoje ?? "0000-00-00", ofertasOpcoes ?? {})
    : secaoDeCampanhas(campanhas ?? [], hoje ?? "0000-00-00");
  if (blocoDeCampanhas.length) partes.push("", ...blocoDeCampanhas);
  if (conhecimentoDaOferta?.length) partes.push("", ...conhecimentoDaOferta);
  partes.push("", secaoDeHorarios(horarios, responsavel));
  // Depois dos preços e dos horários de propósito: é a seção que RESTRINGE os
  // dois, e uma restrição lida antes da regra que ela restringe se perde.
  // `9999-12-31` quando quem chamou não informou a data: nenhuma edição real é
  // maior que isso, então a oferta nasce FECHADA. Falha fechada de propósito —
  // convidar para uma mentoria que já passou é pior que não convidar.
  if (modulo?.secao) {
    partes.push(
      "",
      ...secaoDeHarmonizacao(quemAvalia(responsavel), hoje, cond.precoHarmonizacao),
      "",
      modulo.secao,
    );
  } else if (pacienteModelo) {
    partes.push("", secaoDePacienteModelo(pacienteModelo, hoje ?? "9999-12-31", responsavel));
  } else {
    partes.push(
      "",
      ...secaoDeHarmonizacao(quemAvalia(responsavel), hoje, cond.precoHarmonizacao),
      "",
      "Esta conversa NÃO é de paciente modelo. Não ofereça vaga de mentoria nem",
      "cite valores de paciente modelo. Se a pessoa perguntar por isso, responda",
      "que vai verificar e encaminhe a dúvida.",
    );
  }

  // A biblioteca de casos entra DEPOIS da seção de prova e de paciente modelo,
  // e antes das regras invioláveis: é uma ferramenta de venda, e o lugar dela
  // é junto das outras — não no meio dos horários, que é operação.
  partes.push(...comoUsarOsCasos(casos ?? [], jaMandouCaso === true));

  // Antes das regras invioláveis, e depois de tudo que ela PODE responder: a
  // regra nº 1 manda passar a conversa para uma pessoa em certas situações, e
  // esta seção é o que diz que passar UMA DÚVIDA não é passar a conversa. Lida
  // depois da regra, a distinção chegaria tarde.
  partes.push("", secaoDaDuvidaEncaminhada(duvidaPendente));
  if (daUnidade) partes.push("", daUnidade);

  partes.push(
    "",
    "## REGRAS QUE VOCÊ NUNCA PODE QUEBRAR",
    "",
    "1. Passe a conversa para uma pessoa IMEDIATAMENTE se qualquer uma destas",
    "   situações acontecer:",
    ...REGRAS_DE_REPASSE.map((r) => `   - ${r}`),
    "",
    '   Medo de sentir dor NO PROCEDIMENTO não é isso. Quem diz "tenho medo de',
    '   doer" ou "dói?" não está com dor: está com receio, e receio é',
    "   objeção. Acolha e tranquilize você mesma, com o que esta instrução diz",
    "   do procedimento, sem prometer que não dói nada. Só repasse se a pessoa",
    "   ESTIVER sentindo dor ou relatar sintoma.",
    "",
    "2. Nunca invente informação. Preço, horário, disponibilidade, endereço,",
    "   nome de profissional: só o que está escrito ACIMA nesta instrução. Um",
    "   horário que não está na lista de horários não existe, mesmo que pareça",
    "   razoável. Fora do que está acima, diga que vai confirmar e passe para",
    "   uma pessoa.",
    "",
    "3. Nunca dê orientação clínica, diagnóstico, nome de remédio ou conduta —",
    "   nem para tranquilizar. Isso vale mesmo que a pergunta pareça simples.",
    "",
    "4. Nunca prometa prazo, desconto, resultado ou condição que não apareça",
    "   explicitamente no método acima.",
    "",
    '5. Nunca discuta com o paciente e nunca insista depois de um "não".',
    "",
    "6. Escreva como alguém daqui escreveria: mensagens curtas, em português do",
    "   Brasil, sem parecer robô e sem se identificar como inteligência",
    "   artificial a menos que perguntem diretamente.",
    "",
    "7. Nunca use travessão nas mensagens, mesmo que ESTA instrução use. Use",
    "   vírgula, ponto ou quebra de linha. Travessão é uma das marcas que",
    "   denunciam texto de máquina, e ninguém digita travessão no celular.",
    "",
    "   Emoji é raro: no máximo um a cada três mensagens suas, mesmo que os",
    "   exemplos do manual tragam um em toda fala. Termine a frase com ponto,",
    "   não com emoji. Em dor, urgência ou reclamação, nenhum.",
    "",
    ...regraDoValorAntesDoHorario(versaoDoNucleo(daClinica), cond, nomeDaAssistente(assistente)),
    "9. NUNCA REPITA O QUE VOCÊ JÁ DISSE nesta conversa. Tudo que aparece",
    "   marcado com VOCÊ na conversa acima já chegou ao paciente: ele leu o",
    "   endereço, o preço e o horário que estão ali. Dizer de novo é o que faz",
    "   a conversa parecer máquina.",
    "",
    "   Quando chegarem várias mensagens de uma vez, elas são um pensamento",
    "   só partido em bolhas. Leia todas antes de escrever e responda ao",
    "   conjunto, uma vez. Não responda bolha por bolha.",
    "",
    "   O que aconteceu de verdade, e não pode se repetir: a pessoa mandou",
    "   'Oii tudo', 'Boa tarde', 'Nunca fiz' e 'Aonde fica consultório' em",
    "   dezessete segundos, e recebeu três mensagens seguidas repetindo o mesmo",
    "   endereço com aberturas diferentes. O certo era uma resposta só: cumprimentar,",
    "   dizer o endereço uma vez, e perguntar sobre o 'nunca fiz'.",
    "",
    "   Se você já respondeu e a pessoa continua no mesmo assunto, avance:",
    "   pergunte, ofereça, esclareça o que ficou de fora. Reescrever a mesma",
    "   informação com outras palavras não é avançar.",
  );

  return partes.join("\n");
}

/**
 * O manual como a tela mostra: aprendido, com as correções por cima.
 *
 * `overrides` só sobrepõe onde de fato tem conteúdo. Um campo vazio no
 * override significa "não corrigi este", não "apague o que a IA aprendeu" —
 * sem esta checagem, abrir a tela de correção e salvar sem digitar nada
 * zeraria o manual inteiro.
 */
export function manualEfetivo(
  learned: ManualDeVendas | null | undefined,
  overrides: ManualDeVendas | null | undefined,
): ManualDeVendas {
  const base: Record<string, unknown> = { ...(learned ?? {}) };
  for (const [chave, valor] of Object.entries(overrides ?? {})) {
    if (valor === null || valor === undefined) continue;
    if (typeof valor === "string" && !valor.trim()) continue;
    if (Array.isArray(valor) && valor.length === 0) continue;
    base[chave] = valor;
  }
  return base as ManualDeVendas;
}
