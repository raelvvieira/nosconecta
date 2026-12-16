// A chamada ao modelo que responde o paciente — hoje a API da OpenAI.
//
// Separada do resto para que `atendimento.ts` não dependa do provedor: quem
// orquestra não precisa saber qual IA responde, e a simulação roda o caminho
// inteiro trocando só esta peça. Foi essa separação que fez a troca de
// provedor caber em três pontos de chamada.
//
// ── Por que `fetch` e não o SDK ─────────────────────────────────────────
//
// O SDK exigiria fixar uma versão de pacote npm dentro do Deno, e a versão
// certa é exatamente o tipo de coisa que envelhece sem avisar. A API de
// `chat/completions` é estável há anos e cabe em vinte linhas de `fetch` — e
// aqui isso vale mais que açúcar de sintaxe.
//
// ── Por que o modelo NÃO tem padrão chutado ─────────────────────────────
//
// O nome do modelo vem da coluna `ai_agents.model`, escolhido numa lista que a
// tela busca na conta da própria clínica. Não há valor de reserva de
// propósito: um padrão chutado erra calado — a chamada falha com "model not
// found" no meio de um atendimento, e quem vê é o paciente esperando. Sem
// modelo escolhido, o erro é explícito e acontece na tela de configuração,
// onde alguém pode agir.
//
// A exceção é a chave da PLATAFORMA (o consultório sem chave própria, com a IA
// incluída no plano): aí o modelo também é da plataforma, e vem do segredo
// `OPENAI_MODELO_PADRAO`, que quem administra a plataforma escolhe na conta
// dela. Continua não sendo chute: sem o segredo, o erro é o mesmo.

import { usoDaResposta, type UsoDoModelo } from "./consumo-da-ia.ts";

const ENDERECO = "https://api.openai.com/v1/chat/completions";

/**
 * A chave que vai ser usada.
 *
 * A da clínica, gravada na tela do agente, tem precedência. O segredo do
 * ambiente fica como reserva, para quem preferir guardar a chave fora do banco.
 */
export function chaveEmUso(chaveDaClinica?: string | null): string | null {
  return chaveDaClinica?.trim() || Deno.env.get("OPENAI_API_KEY") || null;
}

export function temChave(chaveDaClinica?: string | null): boolean {
  return !!chaveEmUso(chaveDaClinica);
}

/** O formato de resposta como os módulos de prompt o descrevem. */
export interface FormatoPedido {
  type: "json_schema";
  schema: Record<string, unknown>;
}

/**
 * Palavras de JSON Schema que o modo estrito da OpenAI RECUSA.
 *
 * Isto não é zelo: `FORMATO_DAS_SUGESTOES` pede `maxItems: 3` e
 * `FORMATO_DO_MANUAL` pede `minItems: 0`. Mandados como estão, a API devolve
 * 400 e nenhuma das duas telas funciona — o aprendizado e os cards de sugestão
 * morreriam juntos, com um erro que não diz qual palavra ofendeu.
 *
 * O limite de tamanho da lista continua valendo, só não pelo esquema: quem
 * consome corta em `QUANTAS_SUGESTOES`.
 */
const PALAVRAS_RECUSADAS = [
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "pattern",
  "format",
  "default",
  "minimum",
  "maximum",
];

/**
 * Traduz o esquema para o que a OpenAI aceita em modo estrito.
 *
 * Duas coisas acontecem aqui, e as duas são exigência da API:
 *
 *   **As palavras recusadas saem**, recursivamente — ver acima.
 *
 *   **`required` passa a listar TODAS as propriedades.** No modo estrito não
 *   existe campo opcional: a API recusa um objeto cujo `required` não cubra o
 *   `properties` inteiro. Em vez de confiar que quem escreveu o esquema
 *   lembrou disso, esta função completa a lista — assim acrescentar um campo
 *   novo ao manual amanhã não derruba o aprendizado.
 *
 * Pura de propósito: é o que permite conferir a tradução no teste, sem rede.
 */
export function paraModoEstrito(no: unknown): unknown {
  if (Array.isArray(no)) return no.map(paraModoEstrito);
  if (!no || typeof no !== "object") return no;

  const entrada = no as Record<string, unknown>;
  const saida: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(entrada)) {
    if (PALAVRAS_RECUSADAS.includes(chave)) continue;
    saida[chave] = paraModoEstrito(valor);
  }

  if (saida.type === "object" && saida.properties && typeof saida.properties === "object") {
    saida.required = Object.keys(saida.properties as Record<string, unknown>);
    // O modo estrito também exige a recusa explícita de campos extras.
    saida.additionalProperties = false;
  }
  return saida;
}

/** O `response_format` da OpenAI a partir do formato pedido. */
export function formatoDeResposta(formato: FormatoPedido, nome: string) {
  return {
    type: "json_schema" as const,
    json_schema: {
      name: nome,
      strict: true,
      schema: paraModoEstrito(formato.schema) as Record<string, unknown>,
    },
  };
}

/**
 * Este erro é o do teto de tokens ter mudado de nome?
 *
 * Os modelos mais novos recusam `max_tokens` e exigem
 * `max_completion_tokens`; os mais antigos fazem o contrário. Como o modelo é
 * escolhido pela clínica numa lista, os dois casos existem de verdade — e a
 * diferença é um 400 com uma frase, não uma capacidade diferente.
 *
 * Então a primeira tentativa vai no nome novo e, só se a API reclamar DESTE
 * parâmetro, a segunda vai no antigo. Nunca às cegas: repetir toda chamada
 * falha dobraria o custo de um erro de verdade.
 */
export function ehErroDeTetoDeTokens(mensagem: string): boolean {
  const m = String(mensagem ?? "").toLowerCase();
  return (
    (m.includes("max_completion_tokens") || m.includes("max_tokens")) &&
    (m.includes("unsupported") ||
      m.includes("not supported") ||
      m.includes("use ") ||
      m.includes("instead"))
  );
}

/** O texto de uma resposta da OpenAI, ou "" quando ela recusou. */
export function textoDaResposta(json: unknown): string {
  const escolha = (json as { choices?: { message?: { content?: unknown; refusal?: unknown } }[] })
    ?.choices?.[0]?.message;
  // Recusa NUNCA vira mensagem para o paciente. Cair calado é melhor do que
  // mandar um texto de recusa para quem perguntou sobre limpeza.
  if (escolha?.refusal) return "";
  return typeof escolha?.content === "string" ? escolha.content.trim() : "";
}

export interface PedidoAoModelo {
  chave?: string | null;
  /** `ai_agents.model`. Sem ele a função recusa, em vez de chutar. */
  modelo?: string | null;
  /**
   * Vai como `system`: é o que carrega o manual e as regras invioláveis.
   *
   * Opcional porque duas das três chamadas não têm instrução separada — o
   * aprendizado e as sugestões mandam um prompt único, que já se explica. Criar
   * um `system` de enfeite para elas só daria mais um texto para divergir do
   * prompt de verdade.
   */
  instrucao?: string;
  /** Vai como `user`. */
  pergunta: string;
  /**
   * Deixar o modelo buscar na internet antes de responder.
   *
   * ── O que isto depende, e que não dá para prometer daqui ───────────────
   *
   * `web_search_options` é aceito por uma PARTE dos modelos da OpenAI, e quais
   * dependem da conta da clínica — a mesma razão pela qual a lista de modelos
   * não está escrita no código (ver `listarModelosDaIa`). Num modelo que não
   * suporta, a API recusa a chamada inteira com 400.
   *
   * Por isso quem usa isto trata a recusa como resultado possível, e não como
   * erro: hoje só o Olho de Deus liga, numa chamada SEPARADA da que escreve o
   * relatório. Se a busca falhar, o relatório sai completo sem a seção de fora,
   * com o motivo registrado. O contrário — a semana inteira perdida porque uma
   * busca não rolou — seria o pior desenho possível.
   */
  buscarNaWeb?: boolean;
  /**
   * Uma imagem junto da pergunta, quando há o que olhar.
   *
   * Existe por causa do comprovante fotografado no grupo do financeiro: ler o
   * papel é a única forma de o valor entrar sem alguém digitar. Fica AQUI, e
   * não num cliente separado, pelo mesmo motivo que o arquivo inteiro existe —
   * duas portas para a mesma IA divergem em silêncio, e a segunda nasceria sem
   * o reteste de teto de tokens e sem a medição de consumo.
   *
   * O modelo precisa enxergar imagem. Quando não enxerga, a OpenAI recusa a
   * chamada com mensagem clara, e quem chamou mostra essa mensagem — melhor do
   * que um silêncio que parece a foto não ter chegado.
   */
  imagem?: { base64: string; mimetype: string } | null;
  maxTokens: number;
  formato?: FormatoPedido;
  /** Nome do esquema, exigido pela OpenAI. Só quando há `formato`. */
  nomeDoFormato?: string;
  /**
   * Chamado com o que a chamada gastou, quando ela dá certo.
   *
   * É um aviso, e não um retorno, por um motivo: este arquivo existe para o
   * resto do sistema não precisar saber qual IA responde, e gravar no banco
   * aqui dentro o amarraria ao Supabase. Quem chama já tem o dono e a sessão
   * em mãos e passa `anotarConsumo` — ver `_shared/consumo-da-ia.ts`.
   *
   * Opcional porque a simulação da tela também passa por aqui, e uma prévia
   * que ninguém enviou não devia entrar na conta do mês.
   */
  anotarUso?: (uso: UsoDoModelo) => void;
}

/**
 * Uma chamada ao modelo. Devolve o texto, ou "" se ele recusou.
 *
 * Lança com mensagem legível em tudo que é configuração — sem chave, sem
 * modelo, modelo inexistente —, porque esses erros são consertáveis por uma
 * pessoa numa tela, e engoli-los transformaria "a IA não respondeu" no
 * mistério que o registro de mensagens existe para acabar.
 */
export async function chamarModelo(p: PedidoAoModelo): Promise<string> {
  const chave = chaveEmUso(p.chave);
  if (!chave) {
    throw new Error("A chave da IA não está configurada. Informe-a em Agente de IA → Chave da IA.");
  }
  const modelo =
    p.modelo?.trim() ||
    (p.chave?.trim() ? "" : (Deno.env.get("OPENAI_MODELO_PADRAO")?.trim() ?? ""));
  if (!modelo) {
    throw new Error(
      "Nenhum modelo escolhido. Escolha um em Agente de IA → Chave da IA — a lista vem da sua conta OpenAI.",
    );
  }

  // Com imagem, o conteúdo do `user` deixa de ser texto e vira uma lista de
  // pedaços — é o formato que a OpenAI exige para visão. Sem imagem continua
  // string pura, que é o que as outras três chamadas sempre mandaram.
  const conteudo = p.imagem?.base64
    ? [
        { type: "text", text: p.pergunta },
        {
          type: "image_url",
          image_url: {
            url: `data:${p.imagem.mimetype || "image/jpeg"};base64,${p.imagem.base64}`,
          },
        },
      ]
    : p.pergunta;

  const base: Record<string, unknown> = {
    model: modelo,
    messages: [
      ...(p.instrucao?.trim() ? [{ role: "system", content: p.instrucao }] : []),
      { role: "user", content: conteudo },
    ],
    ...(p.formato
      ? { response_format: formatoDeResposta(p.formato, p.nomeDoFormato ?? "resposta") }
      : {}),
    // Objeto vazio = "busque como achar melhor". Só vai quando pedido: mandar
    // sempre encareceria e atrasaria toda resposta de paciente por uma busca
    // que ninguém pediu.
    ...(p.buscarNaWeb ? { web_search_options: {} } : {}),
  };

  // `temperature` não é enviado de propósito: parte dos modelos recusa
  // qualquer valor diferente do padrão, e o padrão é o que se quer aqui.
  let json = await postar(chave, { ...base, max_completion_tokens: p.maxTokens });
  if (json.erro && ehErroDeTetoDeTokens(json.erro)) {
    json = await postar(chave, { ...base, max_tokens: p.maxTokens });
  }
  if (json.erro) throw new Error(`A OpenAI recusou a chamada: ${json.erro}`);

  // Depois do erro e antes do texto: chamada recusada não gasta token, e uma
  // resposta cujo texto não dá para ler gastou do mesmo jeito — a medição não
  // pode depender de o conteúdo ter vindo no formato esperado.
  if (p.anotarUso) {
    const uso = usoDaResposta(json.corpo, modelo);
    if (uso) p.anotarUso(uso);
  }

  return textoDaResposta(json.corpo);
}

async function postar(
  chave: string,
  corpo: Record<string, unknown>,
): Promise<{ corpo?: unknown; erro?: string }> {
  const res = await fetch(ENDERECO, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${chave}` },
    body: JSON.stringify(corpo),
    // Um atendimento preso esperando o modelo é alguém esperando no WhatsApp.
    signal: AbortSignal.timeout(120_000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (json as { error?: { message?: string } })?.error?.message ?? `HTTP ${res.status}`;
    return { erro: msg };
  }
  return { corpo: json };
}

/**
 * Teto de saída da resposta ao paciente.
 *
 * É folga, não tamanho de texto: nos modelos que raciocinam, o raciocínio
 * conta neste teto. Com 2000, cerca de 4% das chamadas gastavam tudo pensando
 * e voltavam sem texto nenhum, e a pessoa ficava sem resposta no WhatsApp. O
 * tamanho da fala é controlado pelo manual e pela segmentação, não por aqui.
 */
const MAX_TOKENS_DA_RESPOSTA = 6000;

/**
 * O pedido que vai ao modelo: a conversa, o que está sem resposta, e o que não
 * fazer com isso.
 *
 * Separado de `responderPaciente` porque é a parte que decide o comportamento
 * e a única que dá para conferir sem chamar modelo nenhum. O teste exerce esta
 * função; a de baixo só leva o resultado até a API.
 */
export function pedidoDeResposta(historico: string, mensagens: string[]): string {
  const bloco = (mensagens ?? []).map((m) => String(m ?? "").trim()).filter(Boolean);

  // ── Por que o bloco, e não a última bolha ───────────────────────────────
  //
  // No WhatsApp a pessoa pensa em voz alta: "Oii tudo", "Boa tarde", "Nunca
  // fiz", "Aonde fica consultório". São quatro eventos e um pensamento só.
  // Pedir "responda à mensagem que acabou de chegar" fazia o modelo escolher
  // uma delas e tratar as outras como pano de fundo — e como o pano de fundo
  // continha a pergunta do endereço, toda execução respondia o endereço de
  // novo. Em 29/09 saíram três respostas quase idênticas por causa disto.
  //
  // Uma bolha só continua caindo aqui: uma lista de um item é o caso comum, e
  // não precisa de outro caminho no código.
  const pedido =
    bloco.length > 1
      ? [
          "O paciente mandou estas mensagens seguidas, e nenhuma foi respondida ainda:",
          ...bloco.map((m) => `- ${m}`),
          "",
          `Leia as ${bloco.length} juntas: são um pensamento só, partido em várias`,
          "bolhas. Escreva UMA resposta para o conjunto, na ordem que fizer sentido",
          "para a pessoa. Não responda uma por uma.",
        ].join("\n")
      : `Mensagem que acabou de chegar do paciente:\n${bloco[0] ?? ""}`;

  return [
    historico ? `Conversa até agora:\n${historico}` : "Esta é a primeira mensagem da conversa.",
    "",
    pedido,
    "",
    // A conversa acima vem rotulada com VOCÊ, e é dela que sai esta conta: o
    // que está marcado VOCÊ já chegou ao paciente e não precisa chegar de novo.
    "Não repita informação que você já deu nesta conversa. Se o endereço, o",
    "preço ou o horário já estão acima marcados com VOCÊ, a pessoa já leu:",
    "siga de onde parou em vez de recomeçar.",
    "",
    "Responda como a clínica responderia, no campo bolhas: a mensagem dividida",
    "em bolhas de WhatsApp pelo sentido, sem aspas e sem explicar o que você",
    "está fazendo.",
  ].join("\n");
}

/**
 * Responde o que o paciente mandou e ainda não foi respondido.
 *
 * A instrução vai em `system` — é ela que carrega o manual e as regras que não
 * podem ser quebradas. O histórico vai como conteúdo do usuário, não como
 * turnos alternados de verdade: remontar turnos a partir do espelho daria
 * margem a inverter quem disse o quê. Rótulo explícito ("VOCÊ" / "PACIENTE") é
 * mais difícil de errar.
 */
/** O que a IA devolve: a fala, e o código do horário quando ela fechou um. */
export interface RespostaAoPaciente {
  /** As bolhas juntas, separadas por linha em branco. É o que o resto do
   *  sistema compara e registra (repetição, histórico). */
  texto: string;
  /**
   * A resposta já dividida em bolhas de WhatsApp, na ordem (V4.2, seção E12).
   * Quem divide é a Luna, pelo sentido; o código só confere — ver
   * `prepararBolhas`.
   */
  bolhas: string[];
  /** `H1`, `R2`… ou vazio. Validado em `agendamento-da-ia.ts`, não aqui. */
  horarioFechado: string;
  /** `C1`, `C2`… ou vazio. Validado em `casos-da-ia.ts`, não aqui — e aqui é
   *  só uma string, de propósito: este arquivo não sabe o que é um caso, e
   *  quem transforma código em arquivo é quem tem o catálogo da conversa. */
  casoEnviado: string;
  /**
   * A dúvida que ela acabou de encaminhar para a equipe, com as palavras dela.
   * Vazia quando não encaminhou nada, que é o normal.
   *
   * Texto livre, e não um código como os dois acima, porque aqui nada é
   * EXECUTADO: a string é registrada e mostrada a uma pessoa. Código validado
   * contra catálogo existe onde a resposta do modelo vira arquivo enviado ou
   * consulta criada; uma pergunta que vai para a tela da recepção não vira
   * nada sozinha.
   */
  duvidaEncaminhada: string;
  /**
   * A cidade que a pessoa acabou de dizer que é: `U1`, `U2`… ou vazio.
   *
   * Código, e não o nome da cidade, pelo mesmo motivo do horário e do caso:
   * daqui sai em qual UNIDADE a consulta vai ser marcada, e casar "poa" ou
   * "porto alegre " com o cadastro é a diferença entre a pessoa ser atendida e
   * a pessoa viajar. Validado em `cidade-do-paciente.ts`, não aqui.
   */
  cidadeConfirmada: string;
  /**
   * Em que situação a conversa fica se a pessoa parar de responder AGORA, com
   * os nomes da Parte D do manual (PRICE_SILENCE, SAID_WILL_THINK…).
   *
   * Quem entende "vou pensar" e "me chama quinta" é ela; quem decide QUANDO
   * voltar é o Recovery Engine (`recuperacao.ts`), que confere este rótulo e
   * cai numa trilha segura quando ele vem torto.
   */
  estadoDaConversa: string;
  /** A pergunta que ela deixou para a pessoa responder, em poucas palavras. */
  perguntaAberta: string;
  /** AAAA-MM-DD quando a pessoa pediu para ser chamada num dia. Vazio no resto. */
  retornoCombinado: string;
  /**
   * A reserva de paciente modelo que ela acabou de fechar: o código do dia
   * de prática (`P1`, `P2`…), o da oferta (`O1`…, ou vazio) e o nome completo.
   * Validados em `modulo-paciente-modelo.ts`, não aqui. Vazios no resto.
   */
  reservaHorario: string;
  reservaOferta: string;
  reservaNome: string;
  /** "sim" quando a pessoa aceitou entrar na lista de interesse da próxima edição. */
  entrarNaLista: string;
  /** "sim" quando a pessoa disse que pagou ou mandou comprovante. Não confirma nada. */
  pagamentoInformado: string;
  /** MODEL_PATIENT, MENTORING_STUDENT, REGULAR_CLINIC ou UNKNOWN. */
  intencao: string;
  /**
   * A oferta de que a conversa está tratando, pelo código do bloco "O que está
   * valendo agora" (F1, F2…). Vazio = não mudou; NENHUMA = a conversa deixou de
   * ser sobre uma oferta. Validado em `mapa-de-ofertas.ts`, não aqui.
   */
  ofertaEmFoco: string;
}

/**
 * O formato da resposta.
 *
 * ── Por que JSON e não um marcador no texto ───────────────────────────────
 *
 * A alternativa era pedir `[AGENDAR: H2]` no fim da fala e recortar com regex.
 * Mais simples de escrever e pior de viver com: o marcador vaza para o
 * WhatsApp no dia em que o recorte falhar, e quem recebe é a paciente. Num
 * campo separado ele não tem como vazar — a fala e o código nunca moram na
 * mesma string.
 *
 * `horarioFechado` é string sempre presente, e vazia quando não houve
 * fechamento, em vez de opcional: o modo estrito da OpenAI exige todo campo no
 * `required`, e "presente e vazio" é mais difícil de errar que "às vezes
 * existe".
 */
const FORMATO_DA_RESPOSTA: FormatoPedido = {
  type: "json_schema",
  schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "bolhas",
      "horarioFechado",
      "casoEnviado",
      "duvidaEncaminhada",
      "cidadeConfirmada",
      "estadoDaConversa",
      "perguntaAberta",
      "retornoCombinado",
      "reservaHorario",
      "reservaOferta",
      "reservaNome",
      "entrarNaLista",
      "pagamentoInformado",
      "intencao",
      "ofertaEmFoco",
    ],
    properties: {
      bolhas: {
        type: "array",
        items: { type: "string" },
        description:
          "A resposta ao paciente dividida em bolhas de WhatsApp, na ordem em que saem. Normalmente uma a três; quatro só quando fizer sentido; uma só quando a resposta é simples. Divida pelo sentido (apresentação numa, pergunta na outra). Nunca parta preço, parcela, data, horário, endereço ou orientação clínica entre bolhas. Sem marcadores como 'Bolha 1'.",
      },
      horarioFechado: {
        type: "string",
        description:
          "O código do horário que a pessoa acabou de aceitar (H1, H2, R1…), exatamente como está na lista. Vazio quando ela não aceitou nenhum.",
      },
      casoEnviado: {
        type: "string",
        description:
          "O código do caso de antes e depois a mandar junto desta mensagem (C1, C2…), exatamente como está na lista. Mande um por conversa, por iniciativa sua, assim que souber o que a pessoa procura e houver caso sobre o assunto. Vazio quando já mandou, quando nenhum caso tem a ver ou na primeira resposta.",
      },
      duvidaEncaminhada: {
        type: "string",
        description:
          "A pergunta específica que você acabou de dizer que vai confirmar com a equipe, em uma frase curta. Vazio quando você respondeu tudo sozinha, que é o normal.",
      },
      cidadeConfirmada: {
        type: "string",
        description:
          "O código da unidade da cidade que a pessoa acabou de dizer que é (U1, U2…), exatamente como está na lista. Vazio quando ela não disse a cidade nesta mensagem.",
      },
      estadoDaConversa: {
        type: "string",
        enum: [
          "INITIAL_NO_RESPONSE",
          "ACTIVE_CONVERSATION_DROP",
          "PRICE_SILENCE",
          "SCHEDULE_IGNORED",
          "SAID_WILL_THINK",
          "PROMISED_CALLBACK",
          "AWAITING_DATA",
          "AWAITING_RESERVATION",
          "STOP",
        ],
        description:
          "Se a pessoa parar de responder depois desta sua mensagem, em que situação a conversa fica (Parte D do manual): PRICE_SILENCE se você acabou de dar o preço; SCHEDULE_IGNORED se ofereceu horários; SAID_WILL_THINK se ela disse que vai pensar; PROMISED_CALLBACK se ela pediu para ser chamada num dia; AWAITING_DATA se ela escolheu o horário e falta um dado; AWAITING_RESERVATION se falta concluir a reserva de paciente modelo; STOP se ela recusou contato; ACTIVE_CONVERSATION_DROP no resto.",
      },
      perguntaAberta: {
        type: "string",
        description:
          "A pergunta principal que você deixou para a pessoa responder nesta mensagem, em poucas palavras. Vazio se não deixou nenhuma.",
      },
      retornoCombinado: {
        type: "string",
        description:
          "A data AAAA-MM-DD em que a pessoa pediu para ser chamada, quando ela pediu. Vazio no resto, que é o normal.",
      },
      reservaHorario: {
        type: "string",
        description:
          "Só em conversa de paciente modelo: o código do horário de atendimento que a pessoa acabou de escolher (H1, H2…), exatamente como está na lista. Vazio no resto, que é o normal.",
      },
      reservaOferta: {
        type: "string",
        description:
          "Junto de reservaHorario: o código do procedimento escolhido (O1, O2…), exatamente como está na lista. Vazio se ela ainda não escolheu ou quando não há reserva.",
      },
      reservaNome: {
        type: "string",
        description:
          "Junto de reservaHorario: o nome completo que a pessoa informou para a reserva, se já informou. Vazio no resto.",
      },
      entrarNaLista: {
        type: "string",
        description:
          '"sim" quando a pessoa acabou de aceitar entrar na lista de interesse da próxima edição de paciente modelo. Vazio no resto, que é o normal.',
      },
      pagamentoInformado: {
        type: "string",
        description:
          '"sim" quando a pessoa acabou de dizer que pagou o sinal ou mandou comprovante. Isso não confirma nada. Vazio no resto, que é o normal.',
      },
      ofertaEmFoco: {
        type: "string",
        description:
          'O código (F1, F2…) da oferta do bloco "O que está valendo agora" de que a conversa está tratando agora, exatamente como está na lista. Vazio quando não mudou ou quando não há oferta na lista. "NENHUMA" quando a conversa deixou de ser sobre uma oferta (por exemplo, voltou a um procedimento comum).',
      },
      intencao: {
        type: "string",
        enum: ["MODEL_PATIENT", "MENTORING_STUDENT", "REGULAR_CLINIC", "UNKNOWN"],
        description:
          "O que a pessoa quer, pelo que ELA disse: MODEL_PATIENT (ser atendida como paciente modelo), MENTORING_STUDENT (profissional que quer fazer o curso), REGULAR_CLINIC (atendimento normal na clínica) ou UNKNOWN quando não dá para saber.",
      },
    },
  },
};

export async function responderPaciente(
  instrucao: string,
  historico: string,
  mensagens: string[],
  chaveDaClinica?: string | null,
  modelo?: string | null,
  anotarUso?: (uso: UsoDoModelo) => void,
): Promise<RespostaAoPaciente> {
  const pedir = (maxTokens: number) =>
    chamarModelo({
      chave: chaveDaClinica,
      modelo,
      instrucao,
      pergunta: pedidoDeResposta(historico, mensagens),
      maxTokens,
      formato: FORMATO_DA_RESPOSTA,
      nomeDoFormato: "resposta_ao_paciente",
      anotarUso,
    });
  let bruto = await pedir(MAX_TOKENS_DA_RESPOSTA);
  // Voltou sem texto: tenta mais uma vez, com o dobro de folga, antes de
  // deixar a pessoa sem resposta.
  if (!bruto.trim()) {
    console.error("[agente] resposta vazia do modelo; tentando de novo");
    bruto = await pedir(MAX_TOKENS_DA_RESPOSTA * 2);
  }
  return lerRespostaAoPaciente(bruto);
}

/**
 * O JSON do modelo virando resposta.
 *
 * Tolerante de propósito, e sempre com um texto: se o modelo devolver algo que
 * não é o JSON pedido, o que ele devolveu É a fala. A paciente esperando no
 * WhatsApp não pode ficar sem resposta porque um campo veio com outro nome —
 * perder o agendamento automático é ruim, perder a resposta é pior.
 */
export function lerRespostaAoPaciente(bruto: string): RespostaAoPaciente {
  const cru = String(bruto ?? "").trim();
  const vazia = {
    texto: "",
    bolhas: [] as string[],
    horarioFechado: "",
    casoEnviado: "",
    duvidaEncaminhada: "",
    cidadeConfirmada: "",
    estadoDaConversa: "",
    perguntaAberta: "",
    retornoCombinado: "",
    reservaHorario: "",
    reservaOferta: "",
    reservaNome: "",
    entrarNaLista: "",
    pagamentoInformado: "",
    intencao: "",
    ofertaEmFoco: "",
  };
  if (!cru) return vazia;
  try {
    const obj = JSON.parse(cru) as {
      bolhas?: unknown;
      resposta?: unknown;
      horarioFechado?: unknown;
      casoEnviado?: unknown;
      duvidaEncaminhada?: unknown;
      cidadeConfirmada?: unknown;
      estadoDaConversa?: unknown;
      perguntaAberta?: unknown;
      retornoCombinado?: unknown;
      reservaHorario?: unknown;
      reservaOferta?: unknown;
      reservaNome?: unknown;
      entrarNaLista?: unknown;
      pagamentoInformado?: unknown;
      intencao?: unknown;
      ofertaEmFoco?: unknown;
    };
    if (!obj || typeof obj !== "object") return { ...vazia, texto: cru, bolhas: [cru] };
    // `resposta` (um texto só) era o formato até a V4.2; continua aceito para
    // que uma resposta no formato antigo não se perca.
    const bolhas = Array.isArray(obj.bolhas)
      ? obj.bolhas.map((b) => (typeof b === "string" ? b.trim() : "")).filter(Boolean)
      : typeof obj.resposta === "string" && obj.resposta.trim()
        ? [obj.resposta.trim()]
        : [];
    const texto = bolhas.join("\n\n");
    const codigo = typeof obj.horarioFechado === "string" ? obj.horarioFechado.trim() : "";
    const caso = typeof obj.casoEnviado === "string" ? obj.casoEnviado.trim() : "";
    // Teto curto: é uma frase para uma pessoa ler na tela, não um relatório. Um
    // modelo que resolvesse despejar a conversa inteira aqui encheria a coluna
    // e o aviso no celular de quem atende.
    const duvida =
      typeof obj.duvidaEncaminhada === "string" ? obj.duvidaEncaminhada.trim().slice(0, 300) : "";
    // JSON válido sem fala não é a resposta: é outro objeto, e não vai para o
    // paciente (ver o fim desta função) — nem com caso nenhum: num objeto que
    // não entendemos, mandar foto é o pior palpite.
    const cidade = typeof obj.cidadeConfirmada === "string" ? obj.cidadeConfirmada.trim() : "";
    const curto = (v: unknown, teto: number) =>
      typeof v === "string" ? v.trim().slice(0, teto) : "";
    return texto
      ? {
          texto,
          bolhas,
          horarioFechado: codigo,
          casoEnviado: caso,
          duvidaEncaminhada: duvida,
          cidadeConfirmada: cidade,
          estadoDaConversa: curto(obj.estadoDaConversa, 40),
          perguntaAberta: curto(obj.perguntaAberta, 200),
          retornoCombinado: curto(obj.retornoCombinado, 10),
          reservaHorario: curto(obj.reservaHorario, 4),
          reservaOferta: curto(obj.reservaOferta, 4),
          reservaNome: curto(obj.reservaNome, 120),
          entrarNaLista: curto(obj.entrarNaLista, 4).toLowerCase(),
          pagamentoInformado: curto(obj.pagamentoInformado, 4).toLowerCase(),
          intencao: curto(obj.intencao, 20).toUpperCase(),
          ofertaEmFoco: curto(obj.ofertaEmFoco, 10).toUpperCase(),
        }
      : // JSON sem fala nenhuma: mandar o próprio JSON seria pior que calar
        // (V4.2, E12: "não passar JSON bruto ao paciente"). Vazio vira "resposta
        // vazia" no atendimento, fica registrado, e a equipe vê.
        vazia;
  } catch {
    return { ...vazia, texto: cru, bolhas: [cru] };
  }
}
