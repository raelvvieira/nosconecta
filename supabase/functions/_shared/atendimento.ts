// O atendimento: da mensagem que chega até a resposta que sai.
//
// ── Por que mora em _shared/ ───────────────────────────────────────────────
//
// Dois caminhos entram aqui: o webhook da conexão própria, que recebe cada
// mensagem que o paciente manda, e a SIMULAÇÃO da tela, que manda uma mensagem
// de mentira. Os dois passam por esta mesma função — se a simulação tivesse
// código próprio, ela provaria o código da simulação, não o do atendimento. O
// que muda entre eles é o `enviar` (um manda pelo WhatsApp, o outro coleta
// numa lista) e o `historico`.
//
// ── O que este arquivo NÃO decide ──────────────────────────────────────────
//
// As regras de repasse para humano (`instrucao-do-agente.ts`) e os filtros
// (`filtros-do-agente.ts`) moram em outros arquivos, de propósito. Aqui é a
// orquestração; lá é a decisão. Misturar as três coisas foi o que produziu, na
// referência, um arquivo em que ninguém achava mais o filtro que importava.
import { marcaDaConversa, unidadeDaConversa } from "./conversa-por-numero.ts";
import { unidadesDaClinica } from "./evolution-api.ts";
import { memoriaDaPessoa } from "./memoria.ts";
import { catalogoDaLuna } from "./catalogo-de-produtos.ts";
import {
  catalogoDaUnidade,
  equipeFalouHaPouco,
  lunaDaUnidade,
  type LunaDaUnidade,
  precosDaUnidade,
  secaoDaLunaNaUnidade,
} from "./luna-da-unidade.ts";
import {
  campanhaDoBanco,
  condicoesDoBanco,
  type Campanha,
  type CondicoesDoConsultorio,
} from "./condicoes-do-consultorio.ts";
import { aConversaAindaEDaIa } from "./conversa-nova.ts";
import { decidirSeResponde, registrarFalha, registrarSucesso } from "./filtros-do-agente.ts";
import { esperaDeDigitacao, normalizarRitmo, prepararBolhas } from "./humanizacao.ts";
import { manualEfetivo, montarInstrucao } from "./instrucao-do-agente.ts";
import { agoraNaClinica, horariosParaOferecer } from "./agenda-da-clinica.ts";
import { semTravessao } from "./sem-travessao.ts";
import { emojiNaMedida } from "./emoji-na-medida.ts";
import { cumprimentoNaHora } from "./cumprimento-na-hora.ts";
import { cancelarRecuperacao, iniciarRecuperacao } from "./recuperacao-no-banco.ts";
import { pediuParaParar } from "./recuperacao.ts";
import { CORRECAO_VALOR_ANTES_DO_HORARIO, horarioAntesDoValor } from "./valor-antes-do-horario.ts";
import { aClinicaJaFalou, ehEcoDaPropriaIa, oQueEuMandei } from "./historico-da-clinica.ts";
import { blocoSemResposta, jaDisseIssoAgora } from "./nao-repetir.ts";
import {
  anuncioDoEvento,
  anuncioGuardado,
  jaProcurouAnuncio,
  type Anuncio,
} from "./veio-de-anuncio.ts";
import { catalogoDeVagas, vagaFechada, type VagaComCodigo } from "./agendamento-da-ia.ts";
import { casoEscolhido, catalogoDeCasos, type CasoComCodigo } from "./casos-da-ia.ts";
import {
  catalogoDeUnidades,
  CORRECAO_FECHOU_SEM_CIDADE,
  fechaSemCidade,
  unidadeEscolhida,
  unidadePeloDdd,
  ufDoTelefone,
  type CidadeDeclarada,
  type UnidadeComCodigo,
} from "./cidade-do-paciente.ts";
import { cidadeDita, municipioDaUnidade, unidadeMaisProxima } from "./localizacao-do-paciente.ts";
import type { ProfissionalDaClinica } from "./instrucao-do-agente.ts";
import type { HorariosParaOferecer } from "./instrucao-do-agente.ts";
import type { RespostaAoPaciente } from "./modelo-de-atendimento.ts";
import { podeAtender } from "./plano-no-banco.ts";
import { identidadeDoConsultorio, quemAvalia } from "./identidade-do-consultorio.ts";
import { ehPublico, publicoDoContato, type Publico } from "./publico.ts";
import {
  catalogoDeOfertas,
  conhecimentoDoBanco,
  focoEscolhido,
  ofertaDoBanco,
  ofertaEmFocoDoContato,
  secaoDeConhecimento,
  type Conhecimento,
  type Oferta,
  type OfertaComCodigo,
} from "./mapa-de-ofertas.ts";
import {
  carregarModuloPacienteModelo,
  moduloValeAqui,
  responsavelDoCadastro,
} from "./modulo-no-banco.ts";
import {
  catalogoDaEdicao,
  edicaoVigente,
  reservaPedida,
  secaoDoModuloPacienteModelo,
  type CatalogoDaEdicao,
  type ReservaPedida,
} from "./modulo-paciente-modelo.ts";
import { telefoneDoContato } from "./por-na-agenda.ts";

export interface MensagemDeEntrada {
  conversationId: string;
  contactId?: string | null;
  contactName?: string | null;
  conteudo: string | null;
  daClinica: boolean;
  privada: boolean;
  /** Veio de um grupo do WhatsApp. O agente nunca responde em grupo — ver
   *  `filtros-do-agente.ts`. Opcional para quem não tem como saber (a
   *  simulação da tela), e aí vale `false`. */
  ehGrupo?: boolean;
  /**
   * A pessoa já tem ficha de paciente.
   *
   * Opcional, e o padrão é `false` — o lado PERMISSIVO. Isso é seguro só
   * porque o único chamador autorizado a omitir é a simulação da tela, que
   * não envia nada a ninguém. O webhook passa os dois sempre, explicitamente:
   * omitir ali soltaria a IA em cima de paciente sem que nada acusasse.
   */
  ehPaciente?: boolean;
  /** A conversa nasceu dentro da janela de contato novo. Mesma regra de
   *  omissão do campo acima. */
  conversaNova?: boolean;
  /**
   * Dias que a pessoa ficou calada ANTES desta mensagem.
   *
   * Serve a uma pergunta diferente de `conversaNova`, e a confusão entre as
   * duas é o que calava a Luna no meio de um fechamento: a janela de contato
   * novo decide se ela pode ENTRAR, e o silêncio decide se ela pode CONTINUAR
   * numa conversa que já é dela. Ver `aConversaAindaEDaIa`.
   *
   * `null` ou omitido quando não se sabe — e aí só a regra de entrar vale, que
   * é o lado conservador.
   */
  silencioEmDias?: number | null;
  /**
   * A pessoa chegou clicando num anúncio.
   *
   * FATO, separado do anúncio em si logo abaixo, e de propósito: a simulação da
   * tela finge ser o contato do anúncio (é justamente quem a IA atende) sem ter
   * um anúncio de verdade para mostrar. Juntar os dois obrigaria a simulação a
   * inventar um texto de anúncio, e aí a prévia exercitaria uma instrução que a
   * produção nunca vai montar.
   */
  veioDeAnuncio?: boolean;
  /**
   * QUAL anúncio, quando se sabe. Vai para a instrução, não para o filtro.
   *
   * O webhook lê isto da primeira mensagem da pessoa e `atender` guarda na
   * sessão: o WhatsApp só marca a primeira. Reler o marcador a cada mensagem
   * faria a IA decidir "não veio de anúncio" na segunda e abandonar a conversa
   * depois de uma frase.
   */
  anuncio?: Anuncio | null;
  /**
   * Quando a mensagem foi enviada, como o WhatsApp informou.
   *
   * Serve para a espera que agrupa as bolhas: depois de esperar, pergunta-se se
   * chegou mensagem MAIS NOVA que esta. Sem a hora da própria mensagem não há
   * como comparar, e a conversa em que a pessoa manda "oi" e a pergunta em
   * seguida vira duas respostas — foi o que aconteceu em 28/09.
   */
  recebidaEm?: string | null;
  /**
   * O id que o WhatsApp deu a esta mensagem.
   *
   * É por ele que se sabe se uma mensagem `from_me` é a própria resposta da IA
   * voltando ou alguém da equipe digitando — comparação exata, contra o id que
   * a IA guardou quando enviou. Ver `ehEcoDaPropriaIa`.
   */
  messageId?: string | null;
  /**
   * Ninguém da clínica falou nesta conversa ainda.
   *
   * Opcional e permissivo por omissão, como os dois acima. As mensagens da
   * própria IA NÃO contam como histórico — quem resolve isso é `atender`, com o
   * `last_outbound_at` da sessão, porque o espelho não sabe quem escreveu.
   */
  semHistorico?: boolean;
  /**
   * O número de WhatsApp da pessoa, como o jid informou ("5551999887766").
   *
   * Serve a uma coisa só: o DDD, que sugere de que cidade ela é quando a
   * clínica atende em mais de uma. Palpite, nunca resposta — ver
   * `cidade-do-paciente.ts`.
   *
   * Ausente na prévia da tela, e aí não há palpite e a Luna pergunta a cidade
   * sem viés, que é o comportamento certo para uma conversa inventada.
   */
  telefone?: string | null;
}

/**
 * Manda um pedaço da resposta. `esperaMs` é o tempo de digitação antes dele.
 *
 * Devolve o id que o WhatsApp deu à mensagem, quando há. É esse id que permite
 * reconhecer a própria mensagem quando ela volta pelo webhook, em vez de
 * comparar o texto e errar quando a recepção repete uma frase da IA.
 */
export type Enviar = (
  pedaco: string,
  esperaMs: number,
  /**
   * O caso de antes e depois que vai JUNTO deste pedaço, como legenda.
   *
   * Só chega preenchido no ÚLTIMO pedaço, e só no webhook: a prévia da tela
   * recebe o mesmo `Enviar` sem saber baixar imagem, e por isso testar a Luna
   * nunca manda foto de paciente para ninguém. Mesma separação de
   * `registrarAgendamento`.
   */
  caso?: CasoComCodigo | null,
) => Promise<string | null | void>;

export interface Dependencias {
  supabase: any;
  ownerId: string;
  /** As últimas mensagens da conversa, para o modelo ter contexto. */
  historico: (
    conversationId: string,
  ) => Promise<{ deQuem: "clinica" | "paciente"; texto: string }[]>;
  /** Chama o modelo. Separado para a simulação poder rodar sem chave. */
  responderComIa: (
    instrucao: string,
    historico: string,
    mensagens: string[],
  ) => Promise<RespostaAoPaciente>;
  /**
   * Põe na agenda o horário que a IA fechou.
   *
   * Opcional, e é a diferença entre atender de verdade e simular: a prévia da
   * tela passa `responderComIa` e NÃO passa isto, então ela mostra o que a Luna
   * diria sem marcar ninguém. Ausente, o fechamento é só registrado no log.
   */
  registrarAgendamento?: (vaga: VagaComCodigo, sessaoId: string) => Promise<void>;
  /**
   * Avisa a clínica de que a Luna encaminhou uma dúvida.
   *
   * Opcional pela MESMA razão de `registrarAgendamento`: a prévia da tela não
   * passa isto, e por isso testar a Luna não faz o celular de ninguém vibrar.
   * Ausente, a dúvida é só registrada na sessão e no log.
   *
   * Nunca levanta — quem fornece engole a falha. Um push que não sai não pode
   * impedir a resposta que já foi para a paciente de ser contabilizada.
   */
  avisarDuvida?: (pergunta: string) => Promise<void>;
  enviar: Enviar;
  agora?: Date;
  /**
   * Rodar mesmo com o agente desligado. **Só a simulação da tela passa isto.**
   *
   * ── Por que existe ────────────────────────────────────────────────────
   *
   * A simulação existe para responder "o que ela diria?" sem deixar que ela
   * diga a um paciente. Mas `decidirSeResponde` checa o interruptor primeiro,
   * então com o agente desligado a tela de teste devolvia "agente desligado" e
   * mais nada — e a única maneira de ver uma resposta era LIGAR o agente em
   * cima das conversas reais.
   *
   * Isto é o oposto do que a tela promete. Ela virava um botão que só
   * funcionava depois de você ter corrido o risco que ela existe para evitar.
   *
   * ── Por que não é o filtro que muda ───────────────────────────────────
   *
   * `decidirSeResponde` continua pura e continua dizendo a verdade: agente
   * desligado não responde. O que muda é o estado que ESTE chamador informa, e
   * só quando quem chamou é a simulação — que não tem `enviar` para o
   * WhatsApp, e por isso não tem como escapar para ninguém.
   *
   * Os outros filtros continuam todos valendo, inclusive o disjuntor: se o
   * modelo estiver falhando, a simulação precisa mostrar isso e não esconder.
   */
  ignorarInterruptor?: boolean;
  /**
   * O público que a tela Testar está simulando (paciente modelo, por
   * exemplo). Só a simulação passa isto; nada é gravado na sessão.
   */
  publicoDaSimulacao?: Publico;
  /** Na tela Testar: a unidade do número simulado. Ausente = o principal. */
  unidadeDaSimulacao?: string | null;
  /** Na tela Testar: a oferta em foco escolhida ("" = nenhuma). Não grava. */
  ofertaEmFocoDaSimulacao?: string | null;
  /**
   * O manual a usar no lugar do gravado. **Só o banco de testes passa isto**,
   * para rodar um rascunho antes de salvar. Nada é gravado.
   */
  manualDaSimulacao?: string | null;
  /**
   * Pular a espera que agrupa as bolhas. **Só a simulação da tela passa isto.**
   *
   * A espera existe para o WhatsApp, onde a pessoa manda três mensagens
   * seguidas. Na tela de teste ela só faria o botão ficar quinze segundos sem
   * resposta, e quem testa concluiria que a IA quebrou.
   */
  ignorarEspera?: boolean;
  /**
   * Não barrar resposta parecida com o que já saiu. **Só a simulação da tela
   * passa isto.**
   *
   * Quem testa a mesma frase duas vezes seguidas na prévia receberia "resposta
   * repetida" na segunda — que é o comportamento CERTO no WhatsApp e um defeito
   * aparente na tela de teste.
   */
  ignorarRepeticao?: boolean;
}

export interface ResultadoDoAtendimento {
  respondeu: boolean;
  motivo?: string;
  /** O que ela encaminhou para a equipe nesta resposta. */
  duvida?: string;
  pedacos: string[];
}

/** O relógio que vale, respeitando `deps.agora` — é o que permite fixar o tempo
 *  no teste e na simulação em vez de depender da hora em que se roda. */
function agoraDoAtendimento(deps: Dependencias): Date {
  return deps.agora ?? new Date();
}

/** Quantas mensagens da conversa vão como contexto. Suficiente para o modelo
 *  saber do que se está falando, curto o bastante para não virar custo. */
const JANELA_DE_CONTEXTO = 20;

export async function atender(
  deps: Dependencias,
  entrada: MensagemDeEntrada,
): Promise<ResultadoDoAtendimento> {
  const { supabase, ownerId } = deps;
  const agora = deps.agora ?? new Date();

  const { data: agente } = await supabase
    .from("ai_agents")
    .select("*")
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (!agente) return { respondeu: false, motivo: "agente não existe", pedacos: [] };

  const sessao = await garantirSessao(supabase, ownerId, agente.id, entrada);

  // ── A pessoa falou: a retomada programada morre aqui ────────────────────
  //
  // Na hora, e não na próxima rodada do Recovery Engine. Qualquer mensagem
  // dela conta, mesmo uma que a Luna não vá responder: a sequência existe para
  // quem PAROU de responder, e ela não parou. Uma sequência nova só nasce na
  // próxima resposta da Luna, contada a partir dela.
  //
  // A simulação da tela não mexe em sequência de ninguém.
  if (!entrada.daClinica && !entrada.privada && deps.ignorarInterruptor !== true) {
    await cancelarRecuperacao(
      supabase,
      sessao.id,
      "a pessoa respondeu",
      pediuParaParar(entrada.conteudo) ? { nao_contatar_em: agora.toISOString() } : {},
    );
  }

  // ── Por qual número esta conversa chegou ────────────────────────────────
  //
  // Só consulta as unidades quando a conversa tem marca: a do número principal
  // não paga consulta nenhuma e segue exatamente como sempre. Na simulação, a
  // unidade é a que a tela escolheu.
  const unidadesDoDono = marcaDaConversa(entrada.conversationId)
    ? await unidadesDaClinica(supabase, ownerId)
    : null;
  const unidadeDoNumero =
    deps.ignorarInterruptor === true
      ? (deps.unidadeDaSimulacao ?? null)
      : unidadesDoDono
        ? unidadeDaConversa(entrada.conversationId, unidadesDoDono.todas, unidadesDoDono.principal)
        : null;
  const daUnidade = unidadeDoNumero
    ? await lunaDaUnidade(supabase, ownerId, unidadeDoNumero)
    : null;
  if (deps.ignorarInterruptor === true && unidadeDoNumero && !daUnidade) {
    return { respondeu: false, motivo: "esta unidade ainda não foi configurada", pedacos: [] };
  }

  const soDeAnuncio = daUnidade ? daUnidade.soDeAnuncio : agente.so_de_anuncio !== false;
  // No número de outra unidade ela atende também quem já conversou: o que a
  // cala é a equipe ter falado há pouco, e não o histórico inteiro.
  const soSemHistorico = daUnidade ? true : agente.so_sem_historico !== false;

  // ── De qual anúncio esta pessoa veio ────────────────────────────────────
  //
  // O WhatsApp marca SÓ a primeira mensagem de quem clicou. Por isso o anúncio
  // é propriedade da conversa: chega na primeira mensagem, fica guardado na
  // sessão, e as próximas mensagens da mesma pessoa continuam sabendo de onde
  // ela veio. Sem isto a IA responderia a primeira mensagem e decidiria, na
  // segunda, que essa pessoa não veio de anúncio.
  const anuncioDaSessao = anuncioGuardado(sessao.anuncio);
  let anuncio: Anuncio | null = entrada.anuncio ?? anuncioDaSessao;

  // ── E quando o marcador chegou antes de o agente saber lê-lo ────────────
  //
  // Aconteceu de verdade em 28/09: a conversa de um anúncio entrou às 00:03:54
  // e o deploy que ensinou o webhook a ler `ctwaClid` terminou um minuto
  // depois. O marcador ficou gravado no espelho, mas não na sessão — e a partir
  // daí TODA mensagem daquela pessoa era barrada com "não veio de anúncio",
  // para sempre, porque o WhatsApp só marca a primeira.
  //
  // O mesmo vale para qualquer conversa de anúncio aberta antes desta função
  // existir. Então, quando a sessão não sabe, procura-se no espelho — onde o
  // payload cru está gravado — e o resultado fica guardado. Objeto vazio quer
  // dizer "procurei e não era de anúncio": é o que impede a busca de repetir a
  // cada mensagem.
  if (!anuncio && !jaProcurouAnuncio(sessao.anuncio)) {
    anuncio = await anuncioNoEspelho(supabase, ownerId, entrada.conversationId);
    await supabase
      .from("ai_agent_sessions")
      .update({ anuncio: anuncio ?? {}, updated_at: agora.toISOString() })
      .eq("id", sessao.id);
  } else if (entrada.anuncio && !anuncioDaSessao) {
    await supabase
      .from("ai_agent_sessions")
      .update({ anuncio: entrada.anuncio, updated_at: agora.toISOString() })
      .eq("id", sessao.id);
  }

  // ── De qual funil esta conversa é ───────────────────────────────────────
  //
  // Decidido uma vez pelo anúncio e pelo que a pessoa escreveu, e gravado na
  // sessão: é o que liga o módulo de paciente modelo na instrução e o que o
  // Pipeline lê. Uma conversa de atendimento que passa a falar de paciente
  // modelo sobe de público; o contrário nunca acontece sozinho.
  // As ofertas do consultório: ajudam a reconhecer o que a pessoa quer (o
  // "como reconhecer" de cada uma) e entram na instrução mais abaixo.
  const ofertasDoConsultorio = await carregarOfertas(supabase, ownerId);
  const publicoLido = publicoDoContato({
    anuncioTitulo: anuncio?.titulo ?? null,
    anuncioCopy: anuncio?.copy ?? null,
    mensagens: [String(entrada.conteudo ?? "")],
    termos: termosDasOfertas(ofertasDoConsultorio),
  });
  let publico: Publico = ehPublico(sessao.publico) ? sessao.publico : "atendimento";
  if (deps.publicoDaSimulacao) {
    publico = deps.publicoDaSimulacao;
  } else if (
    !ehPublico(sessao.publico) ||
    (publico === "atendimento" && publicoLido !== "atendimento")
  ) {
    publico = publicoLido;
    const { error: erroPublico } = await supabase
      .from("ai_agent_sessions")
      .update({ publico, updated_at: agora.toISOString() })
      .eq("id", sessao.id);
    // Coluna ainda não existe (migration pendente): segue sem gravar.
    if (erroPublico)
      console.warn("[atendimento] não deu para gravar o público:", erroPublico.message);
  }

  // ── "A clínica já falou aqui?" ──────────────────────────────────────────
  //
  // O espelho não sabe QUEM escreveu: a resposta da própria IA entra com
  // `from_me = true` igual à da recepção. Então a pergunta se responde em duas
  // partes — se a IA já falou nesta sessão (`last_outbound_at`), a conversa é
  // dela e o `from_me` que existe é o dela.
  //
  // Sem esta segunda parte o critério inverteria na segunda mensagem da pessoa
  // e a IA abandonaria a conversa depois de uma frase, que é o defeito que
  // `conversa-nova.ts` já descreve por escrito.
  let semHistorico = entrada.semHistorico !== false;
  if (entrada.semHistorico === undefined && soSemHistorico) {
    semHistorico =
      !!sessao.last_outbound_at ||
      !(await aClinicaJaFalou(
        supabase,
        ownerId,
        entrada.conversationId,
        daUnidade ? new Date(agora.getTime() - daUnidade.horasDaEquipe * 3_600_000) : null,
      ));
  }
  // Na unidade, "a equipe assumiu" tem prazo: quem foi atendido meses atrás e
  // volta a escrever é atendido de novo.
  const humanoAssumiuEm = !daUnidade
    ? (sessao.human_took_over_at ?? null)
    : equipeFalouHaPouco(sessao, daUnidade.horasDaEquipe, agora)
      ? (sessao.human_took_over_at ?? sessao.equipe_falou_em)
      : null;

  // ── É a minha própria resposta voltando? ────────────────────────────────
  //
  // Só se pergunta quando a mensagem saiu da clínica — para toda mensagem de
  // paciente a resposta é não, e uma consulta por mensagem recebida seria
  // gasto puro.
  let ecoDaPropriaIa = entrada.daClinica
    ? ehEcoDaPropriaIa(
        entrada.conteudo,
        await oQueEuMandei(supabase, sessao.id, agora),
        entrada.messageId ?? null,
      )
    : false;
  // A figurinha do Recovery Engine volta pelo webhook SEM texto, e mensagem
  // sem texto nunca é eco pela regra acima. Sem isto, a figurinha da Luna
  // contaria como "a equipe assumiu" e calaria a conversa. A linha da
  // figurinha é gravada antes do envio, então ela já está aqui quando o eco
  // chega.
  if (entrada.daClinica && !ecoDaPropriaIa && !String(entrada.conteudo ?? "").trim()) {
    const { data: figurinha } = await supabase
      .from("ai_agent_messages")
      .select("id")
      .eq("session_id", sessao.id)
      .eq("direction", "saida")
      .like("content", "[figurinha %")
      .gte("created_at", new Date(agora.getTime() - 3 * 60_000).toISOString())
      .limit(1);
    ecoDaPropriaIa = (figurinha ?? []).length > 0;
  }

  const decisao = decidirSeResponde(
    {
      // Ver `ignorarInterruptor` em `Dependencias`: só a simulação da tela
      // passa `true`, e ela não envia nada a ninguém.
      ligado: deps.ignorarInterruptor === true || !!agente.enabled,
      circuitoAbertoAte: agente.circuit_open_until ?? null,
      // `!== false` e não `!!`: a coluna nasceu depois das linhas que já
      // existiam, e uma linha antiga traz `undefined`. Com `!!` o filtro
      // nasceria DESLIGADO justamente na clínica que já tinha agente — o
      // contrário do que a migration promete com `DEFAULT true`.
      soParaNaoPaciente: daUnidade
        ? daUnidade.soParaNaoPaciente
        : agente.so_para_nao_paciente !== false,
      soParaConversaNova: daUnidade
        ? daUnidade.soParaConversaNova
        : agente.so_para_conversa_nova !== false,
      soDeAnuncio,
      soSemHistorico,
    },
    { humanoAssumiuEm },
    {
      conteudo: entrada.conteudo,
      // A simulação da tela não é de número nenhum. Na conversa de verdade, o
      // número de uma unidade só tem Luna quando ela foi ligada lá.
      numeroSemLuna:
        deps.ignorarInterruptor !== true &&
        // Ligada lá, mas sem a configuração da unidade: calada também. Ela
        // responderia com os preços da principal.
        (lunaParadaNesteNumero(entrada.conversationId, agente.luna_nas_unidades, unidadesDoDono) ||
          (unidadeDoNumero !== null &&
            unidadeDoNumero !== unidadesDoDono?.principal &&
            !daUnidade)),
      daClinica: entrada.daClinica,
      privada: entrada.privada,
      ehGrupo: !!entrada.ehGrupo,
      ehPaciente: !!entrada.ehPaciente,
      // Entrar, OU continuar. A primeira parte é a regra de sempre: a conversa
      // nasceu dentro da janela. A segunda é a que faltava: a conversa já é da
      // Luna (`last_outbound_at`) e a pessoa não ficou calada mais que a
      // janela. Sem ela, um fechamento que leva mais de `novo_ate_dias` morre
      // de velhice com a pessoa respondendo do outro lado.
      conversaNova:
        entrada.conversaNova !== false ||
        aConversaAindaEDaIa(
          {
            iaJaFalou: !!sessao.last_outbound_at,
            silencioEmDias: entrada.silencioEmDias ?? null,
          },
          Number(agente.novo_ate_dias ?? 7),
        ),
      // O fato explícito quando quem chamou sabe, OU o anúncio guardado na
      // sessão. As duas leituras concordam no webhook, que calcula o fato do
      // mesmo anúncio; a segunda é o que sustenta a conversa a partir da
      // segunda mensagem, quando o marcador não vem mais.
      //
      // E a Luna já ter falado aqui: o filtro decide quem ENTRA, não quem
      // continua. Quem chegou pelo site não tem anúncio guardado, e sem isto
      // a segunda mensagem dela ficaria sem resposta no meio da conversa.
      veioDeAnuncio:
        entrada.veioDeAnuncio !== false || anuncio !== null || !!sessao.last_outbound_at,
      semHistorico,
      ecoDaPropriaIa,
      enviadaEm: entrada.recebidaEm ?? null,
    },
    agora,
  );

  // ── A espera que agrupa as bolhas ───────────────────────────────────────
  //
  // No WhatsApp a pessoa manda "oi", depois "tudo bem?", depois a pergunta. São
  // três eventos, e sem espera são três respostas. Em 28/09 a Sabrina mandou
  // "Olá" às 18:31:59 e "Qual valor?" quatro segundos depois, e recebeu DUAS
  // respostas quase iguais, com três segundos entre elas.
  //
  // O campo "esperar antes de responder" já existia na tela, valia 5 segundos,
  // e nada no código o lia: era gravado, normalizado e ignorado.
  //
  // Como funciona: espera, e então pergunta se chegou mensagem MAIS NOVA que
  // esta na mesma conversa. Se chegou, esta desiste — a mais nova está fazendo
  // a mesma espera e vai responder com a conversa inteira na mão. Sobra
  // exatamente uma resposta, a da última bolha, e é ela que tem o contexto
  // completo.
  let motivoDaEspera: string | null = null;
  if (decisao.responde && !deps.ignorarEspera) {
    const segundos = Math.max(0, Number(agente.debounce_seconds ?? 0));
    if (segundos > 0) {
      await new Promise((r) => setTimeout(r, segundos * 1000));
      // O teto é o instante da CONFERÊNCIA, não o da chegada. Passar `agora`
      // aqui foi o defeito de 29/09: a espera dura 15 segundos, então tudo que
      // chega DURANTE ela tem `sent_at` maior que a chegada — e ficava fora da
      // busca. Justamente o que a espera existe para pegar. Em 48 horas o
      // motivo abaixo apareceu uma vez só, e uma pessoa recebeu três respostas
      // seguidas para a mesma pergunta.
      if (await chegouMensagemMaisNova(supabase, ownerId, entrada, new Date())) {
        motivoDaEspera = "mensagem mais nova chegou";
      }
    }
  }

  // ── O plano do consultório ──────────────────────────────────────────────
  //
  // Depois da espera, para não gastar uma conversa do saldo extra com uma
  // mensagem que vai desistir. Consultório
  // suspenso ou franquia do mês esgotada: a conversa fica com a equipe. A
  // simulação da tela não conta conversa nenhuma.
  let motivoDoPlano: string | null = null;
  if (decisao.responde && !motivoDaEspera && deps.ignorarInterruptor !== true) {
    const plano = await podeAtender(supabase, ownerId, sessao.id, agora);
    if (!plano.ok) motivoDoPlano = plano.motivo;
  }

  const responde = decisao.responde && !motivoDaEspera && !motivoDoPlano;
  const motivo = motivoDaEspera ?? motivoDoPlano ?? (decisao.responde ? null : decisao.motivo);

  // A mensagem entra no registro com o motivo de não ter sido respondida. É
  // isso que transforma "a IA não respondeu" de mistério em linha lida.
  await registrar(supabase, ownerId, sessao.id, {
    direction: responde ? "entrada" : "ignorada",
    content: entrada.conteudo,
    skipped_reason: motivo,
  });

  if (motivoDaEspera) return { respondeu: false, motivo: motivoDaEspera, pedacos: [] };
  if (motivoDoPlano) return { respondeu: false, motivo: motivoDoPlano, pedacos: [] };

  if (!decisao.responde) {
    // Mensagem da própria clínica que NÃO é da IA = uma pessoa assumiu. É o
    // `human_takeover`: daqui em diante a IA se cala nesta conversa até alguém
    // devolvê-la na tela.
    if (decisao.motivo === "mensagem da própria clínica" && !sessao.human_took_over_at) {
      await supabase
        .from("ai_agent_sessions")
        .update({ human_took_over_at: agora.toISOString(), updated_at: agora.toISOString() })
        .eq("id", sessao.id);
      // A conversa é da equipe agora: nenhuma retomada automática por cima.
      await cancelarRecuperacao(supabase, sessao.id, "a equipe assumiu a conversa");
    }
    // A cada fala da equipe (inclusive a escrita direto no celular): é o que
    // para o reaviso da dúvida encaminhada. Falhar aqui não derruba nada.
    if (decisao.motivo === "mensagem da própria clínica") {
      await supabase
        .from("ai_agent_sessions")
        .update({ equipe_falou_em: agora.toISOString() })
        .eq("id", sessao.id);
    }
    return { respondeu: false, motivo: decisao.motivo, pedacos: [] };
  }

  await supabase
    .from("ai_agent_sessions")
    .update({
      last_inbound_at: agora.toISOString(),
      updated_at: agora.toISOString(),
      // O prazo da equipe passou e a conversa volta a ser da Luna. Sem limpar a
      // marca, a conferência feita antes de cada envio a calaria de novo.
      ...(daUnidade && sessao.human_took_over_at ? { human_took_over_at: null } : {}),
    })
    .eq("id", sessao.id);

  let texto: string;
  // As bolhas que a Luna planejou. No modo frase fixa é uma só, o texto.
  let bolhas: string[] = [];
  // A vaga que a IA fechou nesta resposta, se fechou alguma. Fica guardada e só
  // é registrada DEPOIS do envio — ver o comentário no fim desta função.
  let vagaFechadaAqui: VagaComCodigo | null = null;
  // O caso de antes e depois que ela escolheu mandar, já validado contra o
  // catálogo desta conversa. `null` é o normal: prova visual é exceção.
  let caso: CasoComCodigo | null = null;
  // A dúvida que ela encaminhou NESTA resposta. Registrada depois do envio, pelo
  // mesmo motivo do agendamento: a mensagem para a paciente vem primeiro.
  let duvidaNova = "";
  // A que já estava esperando. Lida da sessão porque é ela que muda a instrução
  // — sem isso a Luna encaminharia a mesma pergunta a cada mensagem.
  // Na simulação não: todas dividem a mesma sessão, e a dúvida de um teste
  // ficaria valendo para os seguintes.
  const duvidaPendente =
    deps.ignorarInterruptor === true ? null : String(sessao.duvida_pendente ?? "").trim() || null;
  // A cidade que ela já confirmou nesta conversa. Lida da sessão porque é ela
  // que decide QUAIS horários entram na instrução — precisa estar em mãos antes
  // de montar a instrução, não depois da resposta.
  //
  // Na simulação da tela a cidade NÃO vem da sessão nem é gravada nela: todas
  // as simulações de um consultório dividem a mesma sessão, e a cidade dita
  // num teste ficava valendo para todos os seguintes. Em 16/12 isso escondeu
  // que a assistente fechava horário sem perguntar a cidade: o sistema dizia
  // a ela que a cidade já estava confirmada.
  const ehSimulacao = deps.ignorarInterruptor === true;
  const unidadeDaSessao = ehSimulacao ? null : String(sessao.unidade_id ?? "").trim() || null;
  // A que ela confirmou NESTA mensagem, se confirmou. Gravada depois do envio,
  // pelo mesmo motivo do agendamento e da dúvida.
  let cidadeNova: UnidadeComCodigo | null = null;
  // Em que situação a conversa fica se a pessoa parar aqui. Vem da resposta da
  // Luna; quem decide quando voltar é o Recovery Engine.
  let recuperacao = { rotulo: "", perguntaAberta: "", retornoCombinado: "" };
  // A reserva de paciente modelo que ela fechou nesta resposta, já validada
  // contra o catálogo desta instrução. Gravada depois do envio, como a vaga.
  let reservaAqui: ReservaPedida | null = null;
  let edicaoDaReserva: string | null = null;
  let entrouNaLista = false;
  let pagamentoInformado = false;
  let intencaoDita: Publico | null = null;
  let focoDito: { id: string | null; limpar: boolean } | null = null;
  try {
    if (agente.mode === "ia") {
      const r = await responderComModelo(
        deps,
        agente,
        entrada,
        anuncio,
        sessao.id,
        duvidaPendente,
        daUnidade ? daUnidade.unidadeId : unidadeDaSessao,
        publico,
        daUnidade,
      );
      texto = r.texto;
      bolhas = r.bolhas;
      vagaFechadaAqui = r.vaga;
      caso = r.caso;
      duvidaNova = r.duvida;
      cidadeNova = r.cidade;
      recuperacao = r.recuperacao;
      reservaAqui = r.reserva;
      edicaoDaReserva = r.edicaoId;
      entrouNaLista = r.entrarNaLista;
      pagamentoInformado = r.pagamentoInformado;
      intencaoDita = r.intencao;
      focoDito = r.foco;
    } else {
      texto = String(agente.echo_message ?? "").trim();
      bolhas = [texto];
    }
    if (!texto) return { respondeu: false, motivo: "resposta vazia", pedacos: [] };
  } catch (e) {
    const novo = registrarFalha(
      { falhas: Number(agente.failure_count ?? 0), abertoAte: agente.circuit_open_until ?? null },
      agora,
    );
    // Teste que falha não pausa o atendimento de verdade.
    if (!ehSimulacao) {
      await supabase
        .from("ai_agents")
        .update({ failure_count: novo.falhas, circuit_open_until: novo.abertoAte })
        .eq("id", agente.id);
    }
    await registrar(supabase, ownerId, sessao.id, {
      direction: "ignorada",
      content: null,
      skipped_reason: `falha ao gerar resposta: ${String(e).slice(0, 300)}`,
    });
    throw e;
  }

  // ── Isto eu já mandei agora há pouco? ──────────────────────────────────
  //
  // A espera agrupa as bolhas e faz sobrar uma resposta só. Mas ela é uma
  // corrida, e corrida empata: duas mensagens gravadas no MESMO segundo não
  // são "mais nova" uma que a outra, e as duas respondem. Em 29/09 três
  // execuções correram juntas e mandaram o mesmo endereço três vezes, com
  // sete segundos entre elas.
  //
  // Esta leitura acontece DEPOIS do modelo, de propósito: é o último instante
  // antes do envio, e é quando as respostas das irmãs já estão gravadas. A
  // janela é curta (5 minutos) porque a pessoa pode perguntar a mesma coisa de
  // novo mais tarde, e aí a resposta igual é a resposta certa.
  const jaDitas = deps.ignorarRepeticao ? [] : await oQueEuMandei(supabase, sessao.id, agora, 5);
  const repetida = jaDisseIssoAgora(
    texto,
    jaDitas.map((m) => m.texto),
  );
  if (repetida) {
    await registrar(supabase, ownerId, sessao.id, {
      direction: "ignorada",
      content: texto,
      skipped_reason: `resposta repetida (já mandei: ${repetida.slice(0, 120)})`,
    });
    return { respondeu: false, motivo: "resposta repetida", pedacos: [] };
  }

  const ritmo = normalizarRitmo({
    debounceSegundos: agente.debounce_seconds,
    segmentar: agente.segment_enabled,
    limite: agente.segment_limit,
    minimo: agente.segment_min_size,
    msPorCaractere: Number(agente.delay_per_character ?? 0),
  });

  // O travessão sai ANTES de segmentar. Depois seria pior: o corte olharia um
  // comprimento que ainda vai mudar, e um pedaço poderia começar com a vírgula
  // que o filtro acabou de criar.
  //
  // Vale para os dois modos, não só o de IA: a frase fixa também é escrita por
  // uma pessoa, e uma pessoa que colou texto de algum lugar pode ter trazido
  // travessão junto.
  //
  // O emoji também sai na medida aqui, olhando as últimas respostas desta
  // conversa: um sorriso a cada três mensagens, no máximo (`emoji-na-medida.ts`).
  const anteriores = await oQueEuMandei(supabase, sessao.id, agora, 30 * 24 * 60);
  // Bolha por bolha, porque o emoji olha o que já saiu: a segunda bolha conta
  // a primeira como "anterior", e o sorriso não aparece duas vezes no mesmo
  // turno.
  const jaSaiu = anteriores.map((m) => m.texto);
  const pedacos = prepararBolhas(
    bolhas.map((b) => {
      const pronta = emojiNaMedida(cumprimentoNaHora(semTravessao(b), agora), jaSaiu);
      jaSaiu.push(pronta);
      return pronta;
    }),
    ritmo,
  );
  const enviados: string[] = [];
  for (const [indice, pedaco] of pedacos.entries()) {
    // A imagem vai no ÚLTIMO pedaço, como legenda dele.
    //
    // No primeiro ela chegaria antes do contexto — a pessoa veria a foto e só
    // depois leria por que a Luna a mandou. E numa mensagem só, porque é assim
    // que uma pessoa manda: escreve e anexa, não anexa e some.
    const casoDestePedaco = indice === pedacos.length - 1 ? caso : null;
    // ── Alguém assumiu enquanto eu escrevia? ────────────────────────────
    //
    // A decisão de responder já passou faz tempo: houve a espera, a chamada do
    // modelo e o tempo de digitação de cada pedaço. Em 29/09 foram 7 segundos
    // entre a Dra. Mariane digitar e a IA mandar a resposta que já estava
    // pronta — e ela seguiu por mais cinco minutos.
    //
    // Uma leitura por pedaço, numa tabela de 50 linhas. É barata e é a
    // diferença entre calar no meio e a dentista ter de escrever "desculpa
    // nossa ia" para o paciente.
    // ── A pessoa escreveu no meio do lote? (V4.2, T62) ───────────────────
    //
    // As bolhas são um turno só. Se ela mandou mensagem depois que a Luna
    // começou, o resto deste lote responderia a uma conversa que já mudou: a
    // execução da mensagem nova responde com tudo na mão, e esta para aqui.
    if (
      indice > 0 &&
      !deps.ignorarEspera &&
      (await chegouMensagemMaisNova(supabase, ownerId, entrada, new Date()))
    ) {
      await registrar(supabase, ownerId, sessao.id, {
        direction: "ignorada",
        content: pedaco,
        skipped_reason: "a pessoa escreveu no meio das bolhas",
      });
      break;
    }

    if (await humanoAssumiuAgora(supabase, sessao.id)) {
      await registrar(supabase, ownerId, sessao.id, {
        direction: "ignorada",
        content: pedaco,
        skipped_reason: "humano assumiu enquanto eu escrevia",
      });
      return {
        respondeu: enviados.length > 0,
        motivo: "humano assumiu a conversa",
        pedacos: enviados,
      };
    }

    const idEnviado = await deps.enviar(pedaco, esperaDeDigitacao(pedaco, ritmo), casoDestePedaco);
    enviados.push(pedaco);
    await registrar(supabase, ownerId, sessao.id, {
      direction: "saida",
      content: pedaco,
      wa_message_id: typeof idEnviado === "string" ? idEnviado : null,
      // O caso fica gravado NA mensagem que o levou. É daqui que sai a trava
      // de um por conversa, e é daqui que vai sair a medição de se prova
      // visual converte.
      caso_id: casoDestePedaco?.id ?? null,
    });
  }

  const zerado = registrarSucesso();
  await supabase
    .from("ai_agents")
    .update({ failure_count: zerado.falhas, circuit_open_until: zerado.abertoAte })
    .eq("id", agente.id);
  await supabase
    .from("ai_agent_sessions")
    .update({ last_outbound_at: agora.toISOString(), updated_at: agora.toISOString() })
    .eq("id", sessao.id);

  // ── A dúvida encaminhada, DEPOIS do envio ───────────────────────────────
  //
  // A ordem é a mesma do agendamento, e pela mesma razão: se gravar a dúvida
  // falhasse antes do envio, a paciente ficaria sem a resposta por causa de uma
  // linha de registro.
  //
  // Só a PRIMEIRA fica guardada. Já havendo uma esperando, a instrução já disse
  // para ela não encaminhar de novo; se encaminhou mesmo assim, sobrescrever
  // apagaria a pergunta que alguém ainda não respondeu.
  //
  // No número de outra unidade o pedido de horário sai pela dúvida. Se já havia
  // uma esperando, ele entra JUNTO: perdê-lo seria perder a consulta.
  const juntar = !!daUnidade && !!duvidaPendente && !duvidaPendente.includes(duvidaNova);
  const duvidaDita = duvidaNova || undefined;
  if (duvidaNova && !ehSimulacao && (!duvidaPendente || juntar)) {
    if (juntar) duvidaNova = `${duvidaPendente}\n${duvidaNova}`;
    const { error } = await supabase
      .from("ai_agent_sessions")
      .update({
        duvida_pendente: duvidaNova,
        duvida_pendente_em: agora.toISOString(),
        // Dúvida nova, contagem nova de reavisos.
        duvida_reavisos: 0,
        duvida_reaviso_em: null,
        updated_at: agora.toISOString(),
      })
      .eq("id", sessao.id);

    if (error) {
      // Coluna pendente de migration, ou banco instável. A resposta já saiu;
      // o que se perde é o aviso, e isso vai para o log em vez de estourar.
      console.warn("[atendimento] dúvida não ficou registrada:", error.message);
    } else {
      await registrar(supabase, ownerId, sessao.id, {
        direction: "ignorada",
        content: null,
        skipped_reason: `dúvida encaminhada: ${duvidaNova.slice(0, 240)}`,
      });
      // O aviso é o ponto da coisa: antes disto, "vou confirmar com a equipe"
      // não chegava a ninguém. Nunca derruba nada — ver `avisarDuvida`.
      if (deps.avisarDuvida) {
        try {
          await deps.avisarDuvida(duvidaNova);
        } catch (e) {
          console.warn(
            "[atendimento] aviso da dúvida não saiu:",
            e instanceof Error ? e.message : e,
          );
        }
      }
    }
  }

  // ── A cidade confirmada, DEPOIS do envio ────────────────────────────────
  //
  // Mesma ordem da dúvida: a mensagem para a paciente vem primeiro, e uma falha
  // de banco não pode deixá-la sem resposta.
  //
  // Sobrescreve quando muda, ao contrário da dúvida: a pessoa que diz "ah, na
  // verdade eu estou em Porto Alegre agora" está CORRIGINDO, e manter a
  // primeira cidade faria todos os horários seguintes saírem da errada.
  if (cidadeNova && cidadeNova.id !== unidadeDaSessao && !ehSimulacao) {
    const { error } = await supabase
      .from("ai_agent_sessions")
      .update({
        unidade_id: cidadeNova.id,
        unidade_em: agora.toISOString(),
        updated_at: agora.toISOString(),
      })
      .eq("id", sessao.id);
    if (error) {
      // Coluna pendente de migration, ou banco instável. A resposta já saiu; o
      // que se perde é a memória da cidade, e a Luna pergunta de novo na
      // mensagem seguinte — chato, e muito melhor que estourar.
      console.warn("[atendimento] cidade não ficou registrada:", error.message);
    } else {
      await registrar(supabase, ownerId, sessao.id, {
        direction: "ignorada",
        content: null,
        skipped_reason: `cidade confirmada: ${cidadeNova.nome}`,
      });
    }
  }

  // ── O agendamento, DEPOIS do envio ──────────────────────────────────────
  //
  // A ordem não é gosto. Se a criação viesse antes e falhasse, a paciente
  // ficaria sem a resposta que ela está esperando no WhatsApp por causa de um
  // erro de banco. Depois, o pior caso é o que já existia antes desta função:
  // conversa respondida, agendamento não registrado, motivo no log.
  //
  // `registrarAgendamento` ausente é o caso da prévia da tela: ela mostra o que
  // a Luna diria, e marcar alguém a partir de um teste seria o pior defeito
  // possível desta feature.
  if (vagaFechadaAqui && deps.registrarAgendamento) {
    try {
      await deps.registrarAgendamento(vagaFechadaAqui, sessao.id);
    } catch (e) {
      await registrar(supabase, ownerId, sessao.id, {
        direction: "ignorada",
        content: null,
        skipped_reason: `fechou ${vagaFechadaAqui.codigo} e falhou ao agendar: ${String(e).slice(0, 240)}`,
      });
    }
  } else if (vagaFechadaAqui) {
    await registrar(supabase, ownerId, sessao.id, {
      direction: "ignorada",
      content: null,
      skipped_reason: `fechou ${vagaFechadaAqui.codigo} (${vagaFechadaAqui.date} ${vagaFechadaAqui.hora}) sem registrar: simulação`,
    });
  }

  // ── A reserva de paciente modelo, DEPOIS do envio ───────────────────────
  //
  // Mesma ordem e mesmo motivo do agendamento: a mensagem para a pessoa vem
  // primeiro. Nasce como "sinal pendente": quem confirma o Pix é a equipe,
  // na tela de Reservas. A simulação da tela não grava nada.
  // A intenção que a pessoa deixou explícita vence o anúncio (MD, 4.1):
  // quem chegou pelo anúncio de paciente modelo e disse que é profissional
  // querendo o curso passa para o funil de mentoria, e vice-versa.
  // A oferta de que a conversa trata agora, indicada pela assistente: vale
  // para a mensagem seguinte. Coluna ausente (migration pendente) só avisa.
  if (focoDito && deps.ignorarInterruptor !== true) {
    const { error } = await supabase
      .from("ai_agent_sessions")
      .update({ oferta_em_foco: focoDito.limpar ? null : focoDito.id })
      .eq("id", sessao.id);
    if (error) console.warn("[atendimento] não deu para gravar a oferta em foco:", error.message);
  }

  if (intencaoDita && intencaoDita !== publico && deps.ignorarInterruptor !== true) {
    const { error } = await supabase
      .from("ai_agent_sessions")
      .update({ publico: intencaoDita, updated_at: agora.toISOString() })
      .eq("id", sessao.id);
    if (error) console.warn("[atendimento] não deu para trocar o público:", error.message);
  }

  if ((reservaAqui || entrouNaLista || pagamentoInformado) && deps.ignorarInterruptor !== true) {
    try {
      await registrarReservaOuInteresse(supabase, ownerId, sessao, entrada, {
        reserva: reservaAqui,
        edicaoId: edicaoDaReserva,
        lista: entrouNaLista,
        pagamentoInformado,
        anuncioId: anuncio?.anuncioId ?? null,
        agora,
        avisar: deps.avisarDuvida,
      });
    } catch (e) {
      await registrar(supabase, ownerId, sessao.id, {
        direction: "ignorada",
        content: null,
        skipped_reason: `reserva de paciente modelo falhou: ${String(e).slice(0, 240)}`,
      });
    }
  }

  // ── A sequência de recuperação, por último ──────────────────────────────
  //
  // Nasce da resposta que acabou de sair: é ela que pode ficar sem resposta.
  // Não nasce quando a Luna fechou um horário (a conversa virou consulta), no
  // modo de frase fixa (não há quem escreva a retomada), nem na simulação.
  if (pagamentoInformado && deps.ignorarInterruptor !== true) {
    // Pagamento em análise não recebe follow-up: quem responde é a equipe.
    await cancelarRecuperacao(supabase, sessao.id, "pagamento informado, em análise");
  } else if (
    agente.mode === "ia" &&
    !vagaFechadaAqui &&
    // A retomada escreve com o manual e os preços da principal.
    !daUnidade &&
    deps.ignorarInterruptor !== true
  ) {
    await iniciarRecuperacao(supabase, {
      agente,
      ownerId,
      sessionId: sessao.id,
      origem: agoraDoAtendimento(deps),
      primeiraRespostaDaLuna: !sessao.last_outbound_at,
      rotulo: recuperacao.rotulo,
      perguntaAberta: recuperacao.perguntaAberta,
      retornoCombinado: recuperacao.retornoCombinado,
      ultimaMensagemDaPessoa: entrada.conteudo,
    });
  } else if (vagaFechadaAqui && deps.ignorarInterruptor !== true) {
    await cancelarRecuperacao(supabase, sessao.id, "já agendou");
  }

  return { respondeu: true, pedacos: enviados, duvida: duvidaDita };
}

/**
 * A instrução completa da Luna: manual, procedimentos escolhidos, unidades com
 * endereço, tabela de preços, horários e as regras invioláveis.
 *
 * ── Por que isto é exportado ────────────────────────────────────────────
 *
 * Porque o follow-up (`agente-followup`) precisa da MESMA instrução. Quando eu
 * escrevi aquela função, copiei estas consultas para lá e errei duas: leu
 * `ai_agent_playbooks`, que não existe, e pegou TODOS os procedimentos ativos
 * em vez dos escolhidos em `ai_agent_procedures`.
 *
 * O segundo erro é o grave, e é invisível: a Luna do follow-up citaria preço de
 * procedimento que a clínica tirou da lista de propósito. Uma mensagem com
 * preço errado, mandada sozinha, de madrugada do ponto de vista de quem
 * escreveu o código — e ninguém descobre até um paciente cobrar.
 *
 * Duas montagens da mesma instrução divergem sempre. Esta é a única.
 */
/**
 * A instrução e a tabela de horários que ela carrega.
 *
 * Os horários saem junto porque é contra eles que o código devolvido pela IA é
 * validado. Reconsultar a agenda depois da resposta daria outra tabela — meia
 * hora passou, e a vaga que ela ofereceu pode já não estar na lista.
 */
export interface InstrucaoMontada {
  texto: string;
  /** Os dias e ofertas da edição de paciente modelo com código (`P1`, `O1`),
   *  para validar a reserva que o modelo devolver. Vazio fora do módulo. */
  catalogoDaEdicao: CatalogoDaEdicao;
  /** A edição aberta que montou o catálogo. */
  edicaoId: string | null;
  horarios: HorariosParaOferecer | null;
  /** Os casos com código, para validar o que o modelo devolver. Sai junto do
   *  texto, e não é reconsultado depois, pelo mesmo motivo dos horários: a
   *  lista precisa ser a MESMA que montou a instrução. */
  casos: CasoComCodigo[];
  /** As unidades com código (`U1`, `U2`), pelo mesmo motivo: é contra esta
   *  lista que o código da cidade é validado, e remontá-la depois poderia
   *  numerar diferente. */
  unidades: UnidadeComCodigo[];
  /** As ofertas abertas com código (`F1`, `F2`), para validar o `ofertaEmFoco`
   *  que o modelo devolver contra a MESMA lista que montou a instrução. */
  ofertas: OfertaComCodigo[];
}

/** A unidade como a instrução a usa: com id, nome, endereço e a marca de
 *  principal. O `id` é o que liga o catálogo de códigos à agenda e à cidade
 *  dita pela pessoa, e o endereço é o que diz de onde ela fica. */
interface UnidadeDaClinica {
  id: string;
  nome: string;
  endereco: string | null;
  principal: boolean;
  mapa: string | null;
  comoChegar: string | null;
}

export async function instrucaoDaLuna(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  ownerId: string,
  // deno-lint-ignore no-explicit-any
  agente: any,
  anuncio: Anuncio | null,
  agora: Date,
  /** A conversa, para saber se um caso já saiu nela. Ausente na prévia da
   *  tela, que mostra o que ela diria numa conversa do zero. */
  sessaoId?: string | null,
  /** A dúvida que já está com a equipe nesta conversa. Ver
   *  `secaoDaDuvidaEncaminhada`. */
  duvidaPendente?: string | null,
  /** A unidade da cidade que a pessoa já confirmou nesta conversa, lida da
   *  sessão. Nula enquanto ela não disse de onde é. */
  unidadeConfirmadaId?: string | null,
  /** O número dela, só para o palpite do DDD. Ausente na prévia da tela. */
  telefone?: string | null,
  /** O que a PESSOA escreveu na conversa, da mais antiga para a mais nova —
   *  é daqui que sai a cidade que ela disse. Ver `localizacao-do-paciente.ts`. */
  falasDoPaciente?: readonly string[] | null,
  /** O público da sessão: liga a seção do módulo de paciente modelo. */
  publico?: Publico | null,
  /** É a tela Testar: o módulo "só no teste" vale aqui. */
  simulacao?: boolean,
  /** Na simulação: a oferta em foco escolhida na tela (id), ou "" para nenhuma. */
  ofertaEmFocoDaSimulacao?: string | null,
  /** No banco de testes: o rascunho do manual, no lugar do gravado. */
  manualDaSimulacao?: string | null,
  /** A conversa é do número de outra unidade. Ver `luna-da-unidade.ts`. */
  daUnidade?: LunaDaUnidade | null,
): Promise<InstrucaoMontada> {
  const { data: playbook } = await supabase
    .from("ai_sales_playbooks")
    .select("learned, overrides")
    .eq("owner_id", ownerId)
    .maybeSingle();

  // A base de Produtos inteira (16/12): todo produto ativo com preço, com as
  // variações e o que a clínica escreveu sobre ele. Desativar o produto é o
  // jeito de tirar da conversa. Ver `catalogo-de-produtos.ts`.
  const catalogoDaClinica = await catalogoDaLuna(supabase, ownerId);
  const procedimentos = daUnidade
    ? catalogoDaUnidade(
        catalogoDaClinica,
        await precosDaUnidade(supabase, ownerId, daUnidade.unidadeId),
      )
    : catalogoDaClinica;

  // As unidades ATIVAS com endereço, e não só o nome da principal: é daqui que
  // sai a resposta para "onde vocês ficam?", que a Luna não sabia dar.
  //
  // O `id` entra na leitura desde 19/10: é dele que sai o catálogo de códigos
  // (`U1`, `U2`) com que a Luna diz de que cidade a pessoa é, e é por ele que a
  // agenda sabe quais horários pode oferecer.
  const { data: todasAsUnidades } = await supabase
    .from("clinic_units")
    .select("*")
    .eq("owner_id", ownerId)
    .eq("active", true)
    .order("is_default", { ascending: false });
  // No número de uma unidade só existe ela: um endereço, nenhuma pergunta de
  // cidade.
  const unidades = daUnidade
    ? // deno-lint-ignore no-explicit-any
      (todasAsUnidades ?? []).filter((u: any) => String(u.id) === daUnidade.unidadeId)
    : todasAsUnidades;
  // deno-lint-ignore no-explicit-any
  const listaDeUnidades: UnidadeDaClinica[] = (unidades ?? []).map((u: any) => ({
    id: String(u.id ?? ""),
    nome: String(u.name ?? "").trim(),
    endereco: u.address ?? null,
    principal: u.is_default === true,
    // `select("*")`: antes da migration as colunas não existem e chegam vazias,
    // sem derrubar a leitura.
    mapa: u.maps_url ?? null,
    comoChegar: u.como_chegar ?? null,
  }));
  const unidade = listaDeUnidades[0] ?? null;

  // ── De que cidade é esta pessoa ─────────────────────────────────────────
  //
  // O catálogo é montado aqui e DEVOLVIDO junto da instrução, como os horários
  // e os casos: é contra ele que o código que o modelo responde vai ser
  // validado. Montar outro depois daria outra numeração se uma unidade tivesse
  // sido desativada no meio da conversa, e `U2` passaria a ser outra cidade.
  const catalogoDasUnidades = catalogoDeUnidades(listaDeUnidades);
  const confirmada =
    catalogoDasUnidades.find((u) => u.id === String(unidadeConfirmadaId ?? "")) ?? null;
  // A cidade que ela DISSE vence o DDD (LUNA V4.1, regra 15). O código acha
  // o município e a unidade mais próxima; a instrução já chega com o fato.
  let declarada: CidadeDeclarada | null = null;
  try {
    const ufsDaClinica = new Set(
      listaDeUnidades
        .map((u) => municipioDaUnidade(u.nome, u.endereco)?.uf)
        .filter((uf): uf is string => !!uf),
    );
    const dita = cidadeDita(falasDoPaciente ?? [], ufDoTelefone(telefone), ufsDaClinica);
    if (dita?.municipio) {
      const perto = unidadeMaisProxima(dita.municipio, listaDeUnidades);
      declarada = {
        cidade: dita.municipio.nome,
        uf: dita.municipio.uf,
        unidade: perto
          ? (catalogoDasUnidades.find((u) => u.id === perto.unidade.id) ?? null)
          : null,
      };
    } else if (dita?.ambiguo.length) {
      declarada = {
        cidade: "",
        uf: "",
        unidade: null,
        ambiguo: dita.ambiguo.map((m) => `${m.nome}/${m.uf}`),
      };
    }
    if (declarada) {
      console.log(
        `[luna] cidade dita: ${declarada.cidade || "ambígua"}${declarada.uf ? `/${declarada.uf}` : ""} → ${declarada.unidade?.nome ?? "sem unidade"}`,
      );
    }
  } catch (e) {
    // Falhar aqui não pode calar a Luna: fica o comportamento de antes.
    console.warn("[luna] não deu para resolver a cidade dita:", e);
  }

  const palpite = confirmada
    ? null
    : declarada?.unidade
      ? declarada.unidade
      : unidadePeloDdd(
          telefone,
          catalogoDasUnidades,
          Object.fromEntries(listaDeUnidades.map((u) => [u.id, u.endereco])),
        );

  // Os horários de verdade, ao lado das outras leituras de contexto. É o que
  // torna a regra dos dois horários possível — antes disto o agente não tinha
  // como saber que horário existe, e a regra fixa mandava calar sobre agenda.
  //
  // Devolve `null` quando a agenda não pôde ser lida, e `null` na instrução
  // significa "não consultei", nunca "não há vaga". A diferença importa: um
  // banco instável não pode virar "estamos sem horário" para quem quer marcar.
  //
  // Com a cidade confirmada, a agenda devolve só os horários DELA — e devolve
  // lista vazia quando não há vaga lá, que é a resposta certa para quem está
  // numa cidade sem viagem marcada. Com o palpite do DDD, ela tenta a unidade
  // sugerida e cede se não houver vaga: um palpite não pode calar a conversa.
  // Ver `escolherMomentos`.
  const cidadeDaAgenda = confirmada
    ? { id: confirmada.id, nome: confirmada.nome, confirmada: true }
    : palpite
      ? // A cidade dita vale como confirmada para a agenda: horário de outra
        // cidade para quem disse onde mora é exatamente o erro a evitar.
        { id: palpite.id, nome: palpite.nome, confirmada: !!declarada?.unidade }
      : null;
  // Na outra unidade ela não marca: `null` é "não consultei a agenda".
  const horarios = daUnidade
    ? null
    : await horariosParaOferecer(supabase, ownerId, agora, cidadeDaAgenda);

  // ── A biblioteca de casos ───────────────────────────────────────────────
  //
  // Só os ATIVOS. Desligar um caso na tela precisa tirá-lo da conversa
  // seguinte, não só escondê-lo da grade — é o único jeito de retirar de
  // circulação uma foto que a paciente pediu para não usar mais.
  //
  // Falha de leitura devolve lista vazia, nunca derruba a resposta: sem caso a
  // Luna fala de resultado com palavras, que é o que ela fazia até ontem.
  // deno-lint-ignore no-explicit-any
  let casosDaClinica: any[] = [];
  // Numa conversa de paciente modelo, só os casos marcados para isso (MD,
  // 9.2: caso particular não vira prova de mentoria). Nas outras, todos: o
  // caso marcado como paciente modelo também serve para o atendimento normal
  // (decisão da clínica, 01/11). Antes da coluna existir, todos.
  const usosDosCasos =
    publico === "paciente_modelo" ? ["paciente_modelo"] : ["geral", "paciente_modelo"];
  // `oferta_id` liga o caso a uma oferta (migration das ofertas, parte 2). As
  // consultas caem uma de cada vez para o que existir: sem a coluna da oferta,
  // sem a do uso, como antes.
  try {
    const COLUNAS = [
      "id, titulo, media_path, quando_usar, oferta_id",
      "id, titulo, media_path, quando_usar",
    ];
    for (const cols of COLUNAS) {
      // deno-lint-ignore no-explicit-any
      let r: any = await supabase
        .from("ai_agent_casos")
        .select(cols)
        .eq("owner_id", ownerId)
        .eq("ativo", true)
        .in("uso", usosDosCasos)
        .order("created_at", { ascending: false });
      if (r.error && /uso/.test(String(r.error.message ?? ""))) {
        r = await supabase
          .from("ai_agent_casos")
          .select(cols)
          .eq("owner_id", ownerId)
          .eq("ativo", true)
          .order("created_at", { ascending: false });
      }
      if (!r.error) {
        casosDaClinica = r.data ?? [];
        break;
      }
    }
  } catch (e) {
    console.warn("[atendimento] não deu para ler a biblioteca de casos:", e);
  }

  // Os horários saem junto com o texto, e não só dentro dele: é por eles que se
  // valida o código que a IA devolve. Reconsultar a agenda depois da resposta
  // daria uma tabela diferente — meia hora passou, e a vaga que ela ofereceu
  // pode não estar mais na lista.
  const identidade = await identidadeDoConsultorio(supabase, ownerId);
  const { condicoes, campanhas } = await condicoesECampanhas(supabase, ownerId);
  // As ofertas são da unidade principal. Lista vazia (e não `null`) também
  // desliga as campanhas antigas.
  const ofertasDoConsultorio = daUnidade ? [] : await carregarOfertas(supabase, ownerId);

  // ── O módulo Paciente Modelo HOF ────────────────────────────────────────
  //
  // Só entra quando a conversa é desse público e o módulo está ligado. A
  // seção é montada do cadastro a cada resposta (edição aberta, dias com
  // vaga, ofertas, sinal); os três campos antigos do agente não são mais
  // lidos.
  const hoje = agoraNaClinica(agora).date;
  let modulo: { secao: string } | null = null;
  let catalogo: CatalogoDaEdicao = { horarios: [], ofertas: [] };
  let edicaoId: string | null = null;
  if (publico === "paciente_modelo" && !daUnidade) {
    const mod = await carregarModuloPacienteModelo(supabase, ownerId, String(agente.id), agora);
    if (moduloValeAqui(mod.estado, simulacao === true)) {
      const vigente = edicaoVigente(mod.edicoes, hoje);
      catalogo = catalogoDaEdicao(vigente.aberta, hoje);
      edicaoId = vigente.aberta?.id ?? null;
      modulo = {
        secao: secaoDoModuloPacienteModelo({
          vigente,
          config: mod.config,
          manual: mod.manual,
          hoje,
          quem: quemAvalia(identidade.responsavel),
          catalogo,
          responsavel: await responsavelDoCadastro(supabase, ownerId, identidade.responsavel),
        }),
      };
    }
  }

  // ── A oferta em foco e o conhecimento dela ──────────────────────────────
  //
  // O foco vem, nesta ordem, da tela Testar, da sessão (o que a assistente
  // indicou antes) ou, no primeiro turno, de uma pista pelo "como reconhecer".
  // Só vale se a oferta ainda está aberta. O conhecimento completo entra só com
  // foco; sem ele, vai apenas o resumo do bloco.
  const opcoesDoMapa = { simulacao: simulacao === true, moduloPacienteModeloVale: modulo !== null };
  const catalogoDeFocos: OfertaComCodigo[] = ofertasDoConsultorio
    ? catalogoDeOfertas(ofertasDoConsultorio, hoje, opcoesDoMapa)
    : [];
  const focoGravado =
    ofertaEmFocoDaSimulacao !== undefined
      ? ofertaEmFocoDaSimulacao || null
      : sessaoId
        ? await lerOfertaEmFoco(supabase, sessaoId)
        : null;
  let focoId: string | null =
    focoGravado && catalogoDeFocos.some((c) => c.oferta.id === focoGravado) ? focoGravado : null;
  if (!focoId && ofertaEmFocoDaSimulacao === undefined) {
    focoId = ofertaEmFocoDoContato({
      catalogo: catalogoDeFocos,
      mensagens: falasDoPaciente ?? [],
      anuncio: [anuncio?.titulo, anuncio?.copy, anuncio?.saudacao].filter(Boolean).join(" "),
    });
  }
  const ofertaEmFoco = catalogoDeFocos.find((c) => c.oferta.id === focoId)?.oferta ?? null;
  const conhecimentoDaOferta = ofertaEmFoco
    ? secaoDeConhecimento(
        ofertaEmFoco,
        await carregarConhecimento(supabase, ownerId, ofertaEmFoco.id),
      )
    : [];

  const casos = catalogoDeCasos(
    casosDaClinica
      // Um caso ligado a uma oferta só entra quando a conversa está nela; sem
      // oferta, vale para todas.
      // deno-lint-ignore no-explicit-any
      .filter((c: any) => !c.oferta_id || c.oferta_id === focoId)
      // deno-lint-ignore no-explicit-any
      .map((c: any) => ({
        id: String(c.id),
        titulo: String(c.titulo ?? ""),
        mediaPath: String(c.media_path ?? ""),
        quandoUsar: c.quando_usar ?? null,
      })),
  );

  const profissionais = await profissionaisDaClinica(supabase, ownerId, daUnidade?.dentistas);
  const texto = montarInstrucao({
    anuncio,
    horarios,
    daUnidade: daUnidade
      ? secaoDaLunaNaUnidade(
          unidade?.nome || "unidade",
          profissionais.map((p) => p.nome),
        )
      : null,
    clinica: unidade?.nome || identidade.nome,
    consultorio: identidade.nome,
    // Lá quem avalia é a dentista que a pessoa escolher, e não a da principal.
    responsavel: daUnidade ? null : identidade.responsavel,
    assistente: agente.name ?? null,
    unidades: listaDeUnidades,
    manual: manualEfetivo(playbook?.learned, playbook?.overrides),
    procedimentos,
    cidade: {
      catalogo: catalogoDasUnidades,
      confirmada,
      palpite: declarada?.unidade ? null : palpite,
      declarada,
    },
    profissionais,
    instrucaoBase: manualDaSimulacao?.trim() ? manualDaSimulacao : (agente.instrucao_base ?? null),
    parcelamento: agente.parcelamento ?? null,
    condicoes,
    campanhas,
    // Presente (mesmo vazio), o bloco "O que está valendo agora" substitui as
    // campanhas; `null` = a tabela ainda não existe e vale o que já havia.
    ofertas: ofertasDoConsultorio,
    ofertasOpcoes: opcoesDoMapa,
    conhecimentoDaOferta,
    modulo,
    hoje,
    casos,
    // Um caso por conversa. A marca fica no espelho das mensagens: se alguma
    // saída desta sessão já levou imagem, não vai outra.
    //
    // Só pergunta ao banco se há caso para mandar. Sem biblioteca — que é o
    // estado de hoje, e vai ser por um tempo — a resposta não mudaria nada e
    // seria uma consulta a mais em cada mensagem de paciente.
    jaMandouCaso:
      casos.length > 0 && sessaoId ? await jaMandouCasoNestaConversa(supabase, sessaoId) : false,
    duvidaPendente: duvidaPendente ?? null,
  });

  // A Memória do cliente (estrutura nova): o que a Leitura já sabe dela.
  const memoria = telefone ? await memoriaDaPessoa(supabase, ownerId, telefone) : "";

  return {
    texto: memoria ? `${texto}\n\n${memoria}` : texto,
    horarios,
    casos,
    unidades: catalogoDasUnidades,
    catalogoDaEdicao: catalogo,
    edicaoId,
    ofertas: catalogoDeFocos,
  };
}

/** A oferta em foco gravada na sessão. Coluna ausente (migration pendente) = nenhuma. */
async function lerOfertaEmFoco(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  sessaoId: string,
): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from("ai_agent_sessions")
      .select("oferta_em_foco")
      .eq("id", sessaoId)
      .maybeSingle();
    if (error) return null;
    return data?.oferta_em_foco ? String(data.oferta_em_foco) : null;
  } catch {
    return null;
  }
}

/** Os blocos de conhecimento ativos de uma oferta. Falha ou tabela ausente = nenhum. */
async function carregarConhecimento(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  ownerId: string,
  ofertaId: string,
): Promise<Conhecimento[]> {
  try {
    const { data, error } = await supabase
      .from("oferta_conhecimento")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("oferta_id", ofertaId)
      .eq("ativo", true)
      .order("ordem", { ascending: true });
    if (error) return [];
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => conhecimentoDoBanco(r));
  } catch (e) {
    console.warn("[atendimento] conhecimento da oferta não lido:", e);
    return [];
  }
}

/**
 * As profissionais ativas e o que a ficha clínica diz de cada uma.
 *
 * Lido a cada mensagem, sem cache: mudar a especialidade na ficha vale na
 * resposta seguinte (LUNA V4.1, fase 3). Falha de leitura devolve lista
 * vazia — a seção some e a Luna encaminha a pergunta, em vez de calar.
 */
async function profissionaisDaClinica(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  ownerId: string,
  /** Só estas. Ausente = todas as ativas. */
  ids?: string[] | null,
): Promise<ProfissionalDaClinica[]> {
  try {
    let consulta = supabase
      .from("professionals")
      .select("name, specialties, specialty, registration_number")
      .eq("owner_id", ownerId)
      .eq("active", true);
    if (ids) consulta = consulta.in("id", ids);
    const { data, error } = await consulta.order("name");
    if (error) throw error;
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((p: any) => ({
      nome: String(p.name ?? ""),
      especialidades: [
        ...(Array.isArray(p.specialties) ? p.specialties : []),
        ...(p.specialty && !(p.specialties ?? []).includes(p.specialty) ? [p.specialty] : []),
      ].map(String),
      registro: p.registration_number ?? null,
    }));
  } catch (e) {
    console.warn("[luna] não deu para ler as profissionais:", e);
    return [];
  }
}

/**
 * Um caso já saiu nesta conversa?
 *
 * Falha de leitura devolve `true` — e isto é de propósito. Errando para "já
 * mandou", a Luna deixa de mandar uma foto que poderia; errando para o outro
 * lado, manda a segunda. Entre perder uma prova e insistir com a imagem de
 * uma paciente, o lado seguro é não mandar.
 */
/**
 * Como o paciente paga, avaliação, políticas e campanhas do consultório.
 * `select("*")` e erro engolido: antes da migration as colunas e a tabela não
 * existem, e a resposta segue com o padrão (o que a NÓS já fazia).
 */
async function condicoesECampanhas(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  ownerId: string,
): Promise<{ condicoes: CondicoesDoConsultorio; campanhas: Campanha[] }> {
  let condicoes = condicoesDoBanco(null);
  let campanhas: Campanha[] = [];
  try {
    const { data } = await supabase
      .from("clinicas")
      .select("*")
      .eq("owner_id", ownerId)
      .maybeSingle();
    condicoes = condicoesDoBanco(data);
  } catch (e) {
    console.warn("[atendimento] condições do consultório não lidas:", e);
  }
  try {
    const { data, error } = await supabase
      .from("campanhas")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("ativo", true);
    // deno-lint-ignore no-explicit-any
    if (!error) campanhas = (data ?? []).map((r: any) => campanhaDoBanco(r));
  } catch (e) {
    console.warn("[atendimento] campanhas não lidas:", e);
  }
  return { condicoes, campanhas };
}

/**
 * As ofertas do consultório. `null` quando a tabela ainda não existe
 * (migration pendente): quem chama segue com as campanhas, como antes. Tabela
 * existente e vazia é uma resposta verdadeira (nenhuma oferta), não um erro.
 */
async function carregarOfertas(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  ownerId: string,
): Promise<Oferta[] | null> {
  try {
    const { data, error } = await supabase.from("ofertas").select("*").eq("owner_id", ownerId);
    if (error) return null;
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ofertaDoBanco(r));
  } catch (e) {
    console.warn("[atendimento] ofertas não lidas:", e);
    return null;
  }
}

/** O "como reconhecer" das ofertas de edição, em termos soltos por público. */
function termosDasOfertas(lista: Oferta[] | null): {
  paciente_modelo?: string[];
  mentoria?: string[];
} {
  const termos: { paciente_modelo?: string[]; mentoria?: string[] } = {};
  for (const o of lista ?? []) {
    if (o.tipo !== "edicao" || !o.modulo || !o.comoReconhecer) continue;
    if (o.estado === "rascunho" || o.estado === "encerrada") continue;
    termos[o.modulo] = [
      ...(termos[o.modulo] ?? []),
      ...o.comoReconhecer
        .split(/[,;\n]/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 4),
    ];
  }
  return termos;
}

async function jaMandouCasoNestaConversa(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  sessaoId: string,
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("ai_agent_messages")
      .select("id")
      .eq("session_id", sessaoId)
      .not("caso_id", "is", null)
      .limit(1);
    // A coluna só existe depois da migration. Enquanto ela não rodar, o erro
    // significa "nenhum caso foi mandado ainda", não "pare de mandar".
    if (error) return false;
    return (data ?? []).length > 0;
  } catch {
    return true;
  }
}

async function responderComModelo(
  deps: Dependencias,
  // deno-lint-ignore no-explicit-any
  agente: any,
  entrada: MensagemDeEntrada,
  anuncio: Anuncio | null,
  sessaoId: string,
  duvidaPendente: string | null,
  /** A unidade da cidade já confirmada nesta conversa, lida da sessão. */
  unidadeConfirmadaId: string | null,
  publico: Publico,
  daUnidade?: LunaDaUnidade | null,
): Promise<{
  texto: string;
  /** A reserva de paciente modelo validada contra o catálogo. `null` é o normal. */
  reserva: ReservaPedida | null;
  edicaoId: string | null;
  entrarNaLista: boolean;
  pagamentoInformado: boolean;
  /** O público que a intenção explícita da pessoa indica, ou `null`. */
  intencao: Publico | null;
  /** A resposta já em bolhas, como a Luna planejou (V4.2). */
  bolhas: string[];
  vaga: VagaComCodigo | null;
  caso: CasoComCodigo | null;
  /** A dúvida que ela encaminhou nesta resposta. Vazio é o normal. */
  duvida: string;
  /** A cidade que ela disse nesta mensagem, já validada contra o catálogo.
   *  `null` é o normal: a cidade se diz uma vez por conversa. */
  cidade: UnidadeComCodigo | null;
  /** O rótulo do Recovery Engine. Conferido em `trilhaDaSequencia`. */
  recuperacao: { rotulo: string; perguntaAberta: string; retornoCombinado: string };
  /** A oferta em foco que ela indicou, validada contra o bloco. `null` = não mudou. */
  foco: { id: string | null; limpar: boolean } | null;
}> {
  const { supabase, ownerId } = deps;
  // O histórico vem ANTES da instrução desde a V4.1: é das falas da pessoa
  // que sai a cidade que ela disse ("sou de Criciúma").
  const anteriores = await deps.historico(entrada.conversationId);
  const falasDoPaciente = [
    ...anteriores.filter((m) => m.deQuem === "paciente").map((m) => m.texto),
    String(entrada.conteudo ?? ""),
  ];
  const instrucao = await instrucaoDaLuna(
    supabase,
    ownerId,
    agente,
    anuncio,
    agoraDoAtendimento(deps),
    sessaoId,
    duvidaPendente,
    unidadeConfirmadaId,
    entrada.telefone ?? null,
    falasDoPaciente,
    publico,
    deps.ignorarInterruptor === true,
    deps.ofertaEmFocoDaSimulacao,
    deps.ignorarInterruptor === true ? deps.manualDaSimulacao : null,
    daUnidade,
  );

  // ── O conjunto, e não a última bolha ────────────────────────────────────
  //
  // O espelho já tem esta mensagem gravada, então o rabo de falas do paciente
  // no fim do histórico É o que está sem resposta — sem consulta nova e sem
  // coluna nova. Ver `blocoSemResposta`.
  //
  // `entrada.conteudo` entra como reserva para o caso de o espelho não ter
  // alcançado a mensagem ainda: melhor responder só a última bolha do que
  // chamar o modelo sem dizer a que responder.
  const { anteriores: contexto, semResposta } = blocoSemResposta(
    anteriores.slice(-JANELA_DE_CONTEXTO),
  );
  const bloco = semResposta.length ? semResposta : [String(entrada.conteudo ?? "")];

  const historico = contexto
    .map((m) => `${m.deQuem === "clinica" ? "VOCÊ" : "PACIENTE"}: ${m.texto}`)
    .join("\n");

  let resposta = await deps.responderComIa(instrucao.texto, historico, bloco);

  // ── Valor antes de horário ──────────────────────────────────────────────
  //
  // A instrução já diz a ordem (regra nº 8). Esta é a rede: resposta com
  // horário para quem ainda não recebeu valor nenhum nesta conversa volta uma
  // vez para a Luna reescrever. Se a segunda sair igual, vai assim mesmo: a
  // pessoa esperando no WhatsApp não fica sem resposta por causa disto.
  //
  // Não vale quando ela está FECHANDO um horário que a pessoa escolheu: aí a
  // escolha já foi feita, e o modo é transacional (manual, A1.14).
  const daClinica = anteriores.filter((m) => m.deQuem === "clinica").map((m) => m.texto);
  if (!resposta.horarioFechado && horarioAntesDoValor(resposta.texto, daClinica)) {
    const corrigida = await deps.responderComIa(
      instrucao.texto + "\n" + CORRECAO_VALOR_ANTES_DO_HORARIO,
      historico,
      bloco,
    );
    if (corrigida.texto) resposta = corrigida;
    if (horarioAntesDoValor(resposta.texto, daClinica)) {
      console.warn("[atendimento] horário antes do valor mesmo depois da correção");
    }
  }

  // ── Não fecha horário sem cidade ────────────────────────────────────────
  //
  // Mesma rede, para a agenda certa: fechar sem a pessoa ter dito a cidade
  // volta uma vez para reescrever como confirmação. Ver `fechaSemCidade`. Se a
  // segunda sair igual, vai assim mesmo, pela mesma razão da rede de cima.
  const fechouSemCidade = (r: typeof resposta) =>
    fechaSemCidade({
      fechando: !!vagaFechada({ codigo: r.horarioFechado }, catalogoDeVagas(instrucao.horarios)),
      quantasUnidades: instrucao.unidades.length,
      confirmadaAntes: !!unidadeConfirmadaId,
      cidadeNaResposta: !!unidadeEscolhida({ codigo: r.cidadeConfirmada }, instrucao.unidades),
    });
  if (fechouSemCidade(resposta)) {
    const corrigida = await deps.responderComIa(
      instrucao.texto + "\n" + CORRECAO_FECHOU_SEM_CIDADE,
      historico,
      bloco,
    );
    if (corrigida.texto) resposta = corrigida;
    if (fechouSemCidade(resposta)) {
      console.warn("[atendimento] fechou horário sem cidade mesmo depois da correção");
    }
  }

  // O código vira vaga AQUI, contra a tabela que montou a instrução. É a
  // fronteira: daqui para baixo o que existe é uma data que veio do banco, não
  // uma data que o modelo escreveu. Código desconhecido devolve `null` e nada
  // é criado — ver `agendamento-da-ia.ts`.
  const vaga = vagaFechada(
    { codigo: resposta.horarioFechado },
    catalogoDeVagas(instrucao.horarios),
  );
  // Mesma fronteira, para o arquivo: o código vira caso AQUI, contra a lista
  // que montou esta instrução. Código fora dela não manda imagem nenhuma.
  const caso = casoEscolhido({ codigo: resposta.casoEnviado }, instrucao.casos);
  // E a mesma fronteira para a cidade: o código vira unidade AQUI, contra o
  // catálogo desta instrução. Daqui sai em que cidade a consulta será marcada e
  // qual endereço a confirmação vai mandar — um código inventado não confirma
  // nada, e a Luna pergunta de novo na mensagem seguinte.
  const cidade = unidadeEscolhida({ codigo: resposta.cidadeConfirmada }, instrucao.unidades);
  // E a mesma fronteira para a reserva: o código vira dia de prática AQUI,
  // contra o catálogo desta instrução. Dia inventado ou lotado não reserva.
  const reserva = reservaPedida(
    {
      horario: resposta.reservaHorario,
      oferta: resposta.reservaOferta,
      nome: resposta.reservaNome,
    },
    instrucao.catalogoDaEdicao,
  );
  const INTENCAO: Record<string, Publico> = {
    MODEL_PATIENT: "paciente_modelo",
    MENTORING_STUDENT: "mentoria",
    REGULAR_CLINIC: "atendimento",
  };
  return {
    texto: resposta.texto,
    reserva,
    edicaoId: instrucao.edicaoId,
    entrarNaLista: resposta.entrarNaLista === "sim",
    pagamentoInformado: resposta.pagamentoInformado === "sim",
    intencao: INTENCAO[resposta.intencao] ?? null,
    foco: focoEscolhido(resposta.ofertaEmFoco, instrucao.ofertas),
    bolhas: resposta.bolhas?.length ? resposta.bolhas : [resposta.texto],
    vaga,
    caso,
    duvida: resposta.duvidaEncaminhada,
    cidade,
    recuperacao: {
      rotulo: resposta.estadoDaConversa ?? "",
      perguntaAberta: resposta.perguntaAberta ?? "",
      retornoCombinado: resposta.retornoCombinado ?? "",
    },
  };
}

/**
 * Alguém da clínica assumiu esta conversa neste exato momento?
 *
 * Erro de leitura devolve `false` — a IA continua. Calar por causa de uma falha
 * de rede deixaria o paciente sem resposta sem que ninguém soubesse; falar
 * quando alguém já assumiu é constrangedor, mas visível, e a mensagem seguinte
 * já encontra a marca.
 */
async function humanoAssumiuAgora(supabase: any, sessionId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("ai_agent_sessions")
    .select("human_took_over_at")
    .eq("id", sessionId)
    .maybeSingle();
  if (error) {
    console.warn("[atendimento] não deu para reler a sessão:", error.message);
    return false;
  }
  return !!data?.human_took_over_at;
}

/**
 * Chegou mensagem mais nova desta pessoa enquanto a espera corria?
 *
 * Compara pela hora da PRÓPRIA mensagem (`recebidaEm`), e não pelo relógio de
 * quem processa: os dois eventos podem ser processados fora de ordem, e o que
 * decide quem responde tem de ser a ordem em que a pessoa escreveu.
 *
 * Sem `recebidaEm` — o caso da simulação da tela — a resposta é "não chegou".
 * Devolver `true` ali calaria a prévia sem explicação.
 */
async function chegouMensagemMaisNova(
  supabase: any,
  ownerId: string,
  entrada: MensagemDeEntrada,
  agora: Date,
): Promise<boolean> {
  const minha = entrada.recebidaEm ?? null;
  if (!minha) return false;

  // ── O empate ────────────────────────────────────────────────────────────
  //
  // `sent_at` do WhatsApp tem resolução de SEGUNDO. Duas bolhas mandadas no
  // mesmo segundo não são mais novas uma que a outra, nenhuma desiste, e as
  // duas respondem — a mesma repetição que a espera existe para evitar.
  //
  // O desempate é o id da mensagem, que é único e comparável. Não é a ordem em
  // que a pessoa escreveu, é uma ordem ARBITRÁRIA — e é o que basta: o que
  // importa é que exatamente uma das duas se ache a última, não qual delas.
  //
  // Os valores vão entre aspas porque a vírgula é o separador de condições no
  // PostgREST: um id que trouxesse vírgula partiria o filtro em dois e a busca
  // passaria a perguntar outra coisa, em silêncio.
  const meuId = String(entrada.messageId ?? "");
  const desempate = meuId
    ? `and(sent_at.eq."${minha}",crm_message_id.gt."${meuId.replace(/"/g, "")}")`
    : null;

  let busca = supabase
    .from("wa_messages")
    .select("crm_message_id")
    .eq("owner_id", ownerId)
    .eq("crm_conversation_id", entrada.conversationId)
    .eq("from_me", false)
    // Mensagem com data no futuro (relógio torto na origem) calaria a IA para
    // sempre nesta conversa: toda mensagem seguinte pareceria mais velha que
    // ela. O teto é o instante da CONFERÊNCIA, depois da espera.
    .lte("sent_at", agora.toISOString());

  busca = desempate ? busca.or(`sent_at.gt."${minha}",${desempate}`) : busca.gt("sent_at", minha);

  const { data, error } = await busca.limit(1);

  // Erro de leitura NÃO pode virar "chegou mais nova": isso engoliria a
  // resposta em silêncio. Sem saber, responde-se — no pior caso a pessoa
  // recebe duas respostas, que é o defeito antigo e não um novo.
  if (error) {
    console.warn(`[atendimento] espera não conferida em ${entrada.conversationId}:`, error.message);
    return false;
  }
  return (data ?? []).length > 0;
}

/**
 * Procura o marcador de anúncio nas primeiras mensagens da conversa, no espelho.
 *
 * Só as PRIMEIRAS, e só as recebidas: o WhatsApp anexa `ctwaClid` à mensagem de
 * quem clicou, e nunca ao que a clínica manda. Três bastam com folga, e o limite
 * importa porque `payload` guarda o evento inteiro, miniatura do anúncio
 * inclusa.
 *
 * Quem decide o que é anúncio continua sendo `anuncioDoEvento` — a mesma função
 * que o webhook usa. Duas leituras do mesmo marcador divergiriam no dia em que
 * a Evolution mudasse de formato.
 */
async function anuncioNoEspelho(
  supabase: any,
  ownerId: string,
  conversationId: string,
): Promise<Anuncio | null> {
  const { data, error } = await supabase
    .from("wa_messages")
    .select("payload")
    .eq("owner_id", ownerId)
    .eq("crm_conversation_id", conversationId)
    .eq("from_me", false)
    .order("sent_at", { ascending: true })
    .limit(3);

  // Erro de leitura devolve `null`, e `null` aqui vira "não veio de anúncio",
  // que CALA a IA. É o lado seguro: falar com quem não veio de anúncio é o que
  // esta versão inteira existe para impedir.
  if (error) {
    console.warn(`[atendimento] anúncio de ${conversationId}:`, error.message);
    return null;
  }

  for (const linha of data ?? []) {
    const achado = anuncioDoEvento((linha as { payload?: unknown }).payload);
    if (achado) return achado;
  }
  return null;
}

/**
 * Grava a reserva de paciente modelo (sinal pendente) ou a entrada na lista
 * de interesse. Uma pessoa tem uma reserva viva por edição: fechar de novo
 * atualiza o dia e a oferta, em vez de duplicar.
 */
async function registrarReservaOuInteresse(
  supabase: any,
  ownerId: string,
  sessao: any,
  entrada: MensagemDeEntrada,
  x: {
    reserva: ReservaPedida | null;
    edicaoId: string | null;
    lista: boolean;
    pagamentoInformado: boolean;
    anuncioId: string | null;
    agora: Date;
    avisar?: (texto: string) => Promise<void>;
  },
) {
  const fone = telefoneDoContato(String(entrada.contactId ?? sessao.contact_id ?? ""));
  if (!fone) return;
  const quando = x.agora.toISOString();

  if (x.reserva && x.edicaoId) {
    const mod = await carregarModuloPacienteModelo(
      supabase,
      ownerId,
      String(sessao.agent_id),
      x.agora,
    );
    const { data: viva } = await supabase
      .from("mentoria_reservas")
      .select("id, status")
      .eq("owner_id", ownerId)
      .eq("edicao_id", x.edicaoId)
      .eq("fone", fone)
      .in("status", [
        "interesse",
        "dia_escolhido",
        "sinal_pendente",
        "pagamento_em_analise",
        "confirmada",
      ])
      .limit(1)
      .maybeSingle();
    const campos = {
      pratica_id: x.reserva.pratica.id,
      hora: x.reserva.hora || null,
      oferta_id: x.reserva.oferta?.id ?? null,
      nome_completo: x.reserva.nome || sessao.contact_name || null,
      updated_at: quando,
    };
    if (viva?.id) {
      // Confirmada ou em análise não volta para pendente por uma frase da Luna.
      const status =
        viva.status === "confirmada" || viva.status === "pagamento_em_analise"
          ? viva.status
          : "sinal_pendente";
      const { error } = await supabase
        .from("mentoria_reservas")
        .update({ ...campos, status })
        .eq("id", viva.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase.from("mentoria_reservas").insert({
        owner_id: ownerId,
        edicao_id: x.edicaoId,
        fone,
        crm_contact_id: sessao.contact_id ?? null,
        conversation_id: sessao.conversation_id ?? null,
        status: "sinal_pendente",
        sinal_valor: mod.config.sinal.valor,
        criado_por: "luna",
        anuncio_id: x.anuncioId,
        ...campos,
      });
      if (error) throw new Error(error.message);
    }
  }

  // "Já paguei" / comprovante: a reserva vai para análise e a equipe é
  // avisada. NUNCA confirma sozinho (MD, 12.5).
  if (x.pagamentoInformado) {
    const { data: viva } = await supabase
      .from("mentoria_reservas")
      .select("id, nome_completo")
      .eq("owner_id", ownerId)
      .eq("fone", fone)
      .in("status", ["dia_escolhido", "sinal_pendente"])
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (viva?.id) {
      const { error } = await supabase
        .from("mentoria_reservas")
        .update({
          status: "pagamento_em_analise",
          pagamento_informado_em: quando,
          updated_at: quando,
        })
        .eq("id", viva.id);
      if (error) throw new Error(error.message);
    }
    await x.avisar?.(
      `Pagamento do sinal informado${viva?.nome_completo ? ` por ${viva.nome_completo}` : ""}. Confira e confirme em Agente de IA → Módulos → Reservas.`,
    );
  }

  if (x.lista) {
    const { error } = await supabase.from("mentoria_interesses").upsert(
      {
        owner_id: ownerId,
        fone,
        crm_contact_id: sessao.contact_id ?? null,
        edicao_id: x.edicaoId,
      },
      { onConflict: "owner_id,fone" },
    );
    if (error) throw new Error(error.message);
  }
}

/** A conversa veio pelo número de uma unidade em que a Luna não está ligada.
 *  Marca que não bate com unidade nenhuma também para: na dúvida, calada. */
function lunaParadaNesteNumero(
  conversationId: string,
  ligadaEm: unknown,
  unidades: { principal: string | null; todas: string[] } | null,
): boolean {
  if (!unidades) return false;
  const unidade = unidadeDaConversa(conversationId, unidades.todas, unidades.principal);
  if (!unidade) return true;
  return !(Array.isArray(ligadaEm) ? ligadaEm.map(String) : []).includes(unidade);
}

async function garantirSessao(
  supabase: any,
  ownerId: string,
  agentId: string,
  entrada: MensagemDeEntrada,
) {
  const { data } = await supabase
    .from("ai_agent_sessions")
    .select("*")
    .eq("agent_id", agentId)
    .eq("conversation_id", entrada.conversationId)
    .maybeSingle();
  if (data) return data;

  // A conversa que chegou pelo número de uma unidade já começa com a cidade
  // dela (28/12): quem escreveu para Porto Alegre não precisa ouvir "de qual
  // cidade você é?". A do número principal segue como sempre — a Luna
  // pergunta, porque por ele chegam as duas cidades.
  let cidade: Record<string, string> = {};
  if (marcaDaConversa(entrada.conversationId)) {
    const { principal, todas } = await unidadesDaClinica(supabase, ownerId);
    const unidade = unidadeDaConversa(entrada.conversationId, todas, principal);
    if (unidade) cidade = { unidade_id: unidade, unidade_em: new Date().toISOString() };
  }

  const { data: nova, error } = await supabase
    .from("ai_agent_sessions")
    .insert({
      owner_id: ownerId,
      agent_id: agentId,
      conversation_id: entrada.conversationId,
      contact_id: entrada.contactId ?? null,
      contact_name: entrada.contactName ?? null,
      ...cidade,
    })
    .select("*")
    .single();
  // 23505 = duas mensagens da mesma conversa chegaram juntas e as duas tentaram
  // criar a sessão. Ler de novo resolve; estourar aqui perderia a mensagem.
  if (error) {
    if (error.code === "23505") {
      const { data: existente } = await supabase
        .from("ai_agent_sessions")
        .select("*")
        .eq("agent_id", agentId)
        .eq("conversation_id", entrada.conversationId)
        .single();
      return existente;
    }
    throw new Error(error.message);
  }
  return nova;
}

async function registrar(
  supabase: any,
  ownerId: string,
  sessionId: string,
  linha: {
    direction: string;
    content: string | null;
    skipped_reason?: string | null;
    wa_message_id?: string | null;
    /** O caso de antes e depois que foi junto. Coluna nova: ver abaixo por que
     *  o insert tolera que ela ainda não exista. */
    caso_id?: string | null;
  },
) {
  // A auditoria falhar não pode impedir a resposta de sair: o paciente esperando
  // importa mais que a linha de log.
  const { error } = await supabase
    .from("ai_agent_messages")
    .insert({ owner_id: ownerId, session_id: sessionId, ...linha });
  if (!error) return;

  // ── A coluna que pode não existir ainda ────────────────────────────────
  //
  // Migration e deploy são dois passos manuais no Lovable, sem ordem garantida
  // entre eles. Se a função subir antes da migration, `caso_id` derruba TODO
  // insert de auditoria — inclusive o das conversas que nunca viram um caso.
  //
  // Então tenta de novo sem ela. A mensagem já saiu para a paciente; perder a
  // linha de log inteira por causa de uma coluna pendente é o pior dos dois.
  if (linha.caso_id !== undefined) {
    const { caso_id: _pendente, ...semCaso } = linha;
    const { error: erroSemCaso } = await supabase
      .from("ai_agent_messages")
      .insert({ owner_id: ownerId, session_id: sessionId, ...semCaso });
    if (!erroSemCaso) {
      console.warn("[atendimento] coluna caso_id ausente, migration pendente");
      return;
    }
  }
  console.error("[atendimento] auditoria falhou:", error);
}
