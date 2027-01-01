// Quem vê o quê.
//
// ── Por que este arquivo nasceu ─────────────────────────────────────────
//
// Os níveis já existiam no cadastro — "Recepção", "Dentista", "Financeiro" —
// e as caixinhas de permissão eram gravadas em `clinic_members.permissions`.
// Nenhuma linha do app LIA qualquer uma das duas coisas. Quem não era
// administrador via o mesmo menu de quem era: Financeiro, Agente de IA,
// Configurações, tudo. O único limite real era a unidade, que a RLS aplica.
//
// Ou seja: escolher o nível de alguém não mudava nada, e ninguém tinha como
// saber disso pela tela. Este arquivo é onde o nível passa a significar.
//
// ── Por que o mapa mora em código, e não no banco ───────────────────────
//
// `permissions` é uma lista livre numa coluna jsonb: nada garante que o que
// está lá corresponde a uma área que existe. Uma área renomeada ou removida
// deixaria linhas apontando para o nada, e o erro seria invisível — a pessoa
// simplesmente não veria uma página, sem ninguém entender por quê.
//
// Aqui o conjunto é fechado e o TypeScript cobra: área nova obriga a decidir
// quem a vê, nível novo obriga a listar as áreas dele.
//
// A coluna `permissions` continua no banco e não é mais lida nem escrita —
// ver o COMMENT que a migration de 20/10 deixou nela.

/** Os níveis, como a clínica os definiu em 20/10. */
export type NivelDeAcesso = "admin" | "socia" | "reception" | "dentist" | "finance" | "tenant";

/** Cada módulo do app. É por área que o nível decide, não por rota: o
 *  Financeiro tem quatro páginas e nenhuma delas faz sentido sozinha. */
export type AreaDoApp =
  | "inicio"
  | "agenda"
  | "pacientes"
  | "atendimentos"
  /** Só o chat do WhatsApp da unidade da pessoa. Funil, campanhas, automações
   *  e a conexão são da clínica inteira e ficam em "atendimentos", que também
   *  dá o chat. */
  | "conversas"
  | "financeiro"
  | "agente_ia"
  | "club"
  /** O estoque de materiais: itens, entradas, saídas e o que está acabando. */
  | "estoque"
  | "configuracoes"
  /** O painel de gestão: lucro, margem, crescimento e eficiência. Só do
   *  administrador — nem o nível Financeiro entra, que vê os lançamentos mas
   *  não o resultado do negócio inteiro. */
  | "gestao"
  /** Quem trabalha no consultório (convidar, tirar, mudar o nível) e o plano
   *  pago. Fica só com quem administra: quem entra aqui decide quem vê o quê. */
  | "equipe"
  /** A página do locatário: salas livres e as próprias reservas. É a ÚNICA
   *  área dele — o locatário não tem nada da clínica, nem o Início. */
  | "locacao";

export interface NivelNaTela {
  valor: NivelDeAcesso;
  rotulo: string;
  /** Uma linha, para quem está escolhendo o nível de alguém. */
  resumo: string;
}

/** Na ordem em que aparecem para quem convida. */
export const NIVEIS: readonly NivelNaTela[] = [
  {
    valor: "admin",
    rotulo: "Administrador",
    resumo: "Vê e faz tudo, inclusive convidar gente e mexer nas configurações.",
  },
  {
    valor: "socia",
    rotulo: "Sócia da unidade",
    resumo:
      "Dona de uma unidade: vê a agenda inteira, os pacientes e as conversas do WhatsApp da unidade dela, marca sem precisar de aprovação e aprova os pedidos das parceiras de lá. No financeiro, vê só o que é dela. Não vê as outras unidades.",
  },
  {
    valor: "reception",
    rotulo: "Recepção",
    resumo:
      "Tudo, menos o financeiro e o cadastro de pessoas: agenda, pacientes, atendimentos, assistente, Club e configurações.",
  },
  {
    valor: "dentist",
    rotulo: "Profissional parceira",
    resumo:
      "Vê na agenda só os próprios pacientes (os outros horários aparecem como ocupados) e o prontuário de quem foi agendado com ela. O que ela marca espera a clínica aprovar. Também pode alugar sala.",
  },
  {
    valor: "finance",
    rotulo: "Financeiro",
    resumo: "Só o financeiro: recebimentos, pagamentos e planejamento.",
  },
  {
    valor: "tenant",
    rotulo: "Locatário",
    resumo:
      "Aluga salas por hora. Vê só se cada sala está livre ou ocupada e as próprias reservas — nenhum dado de paciente ou da clínica.",
  },
];

/**
 * O que cada nível enxerga. Decidido com a clínica em 20/10.
 *
 * `inicio` está em todos de propósito: é a tela onde a pessoa cai ao entrar, e
 * um nível sem nenhuma página seria uma conta que abre e não mostra nada.
 */
export const AREAS_DO_NIVEL: Record<NivelDeAcesso, readonly AreaDoApp[]> = {
  admin: [
    "inicio",
    "gestao",
    "agenda",
    "pacientes",
    "atendimentos",
    "financeiro",
    "agente_ia",
    "club",
    "estoque",
    "configuracoes",
    "equipe",
  ],
  // Sócia da unidade (28/12): as donas da NÓS Porto Alegre. A agenda e os
  // pacientes são os da unidade dela inteira (a RLS por unidade recorta), sem
  // a máscara nem a aprovação da parceira. O financeiro é só o DELA (28/12):
  // o banco mostra os lançamentos com o profissional dela e esconde contas e
  // cartões, que são da empresa. Desde 01/01 elas têm as CONVERSAS, só as do
  // número da unidade delas (o banco recorta). Funil, campanhas, automações e
  // assistente continuam fora: são um só para a clínica inteira.
  socia: ["inicio", "agenda", "pacientes", "conversas", "financeiro"],
  // A recepção entra no Club porque é ela que registra indicação e confere
  // saldo no balcão — o programa morre se depender de administrador.
  //
  // Em 03/11 a clínica abriu o resto: a recepção toca o atendimento inteiro
  // (assistente, campanhas, automações, configurações). Ficam de fora só o
  // financeiro e a equipe — quem pode convidar gente pode se dar qualquer nível.
  reception: [
    "inicio",
    "agenda",
    "pacientes",
    "atendimentos",
    "agente_ia",
    "club",
    "estoque",
    "configuracoes",
  ],
  // Profissional parceira (10/12): a agenda e os pacientes que o BANCO deixa
  // ela ver — só os agendados com ela — e a locação de sala.
  dentist: ["inicio", "agenda", "pacientes", "locacao"],
  finance: ["inicio", "financeiro"],
  // Nem o Início: o locatário não é da equipe, só usa as salas.
  tenant: ["locacao"],
};

/** O nível vê esta área? Nível desconhecido não vê nada além do Início —
 *  um papel que o banco tem e o código não conhece é um erro, e errar para o
 *  lado de mostrar demais é o que este arquivo existe para impedir. */
export function podeVerArea(
  nivel: NivelDeAcesso | null | undefined,
  area: AreaDoApp,
  recursos?: RecursosDoConsultorio | null,
  /** Áreas que o administrador concedeu a ESTA pessoa além do nível dela. */
  extras?: readonly string[] | null,
): boolean {
  const areas = AREAS_DO_NIVEL[nivel as NivelDeAcesso];
  if (!areas) return area === "inicio";
  // O que o nível dá, mais o que o administrador concedeu a esta pessoa. Quem
  // tem os Atendimentos inteiros tem o chat.
  const tem = (a: AreaDoApp) => areas.includes(a) || !!extras?.includes(a);
  if (!tem(area) && !(area === "conversas" && tem("atendimentos"))) return false;
  // O nível diz o que a PESSOA vê; o plano diz o que o CONSULTÓRIO tem. Sem
  // recursos informados (carregando, ou quem chama não sabe), vale só o nível.
  if (recursos && area === "agente_ia" && !recursos.ia) return false;
  if (recursos && area === "club" && !recursos.club) return false;
  // Menu que a plataforma escondeu deste consultório: some para toda a equipe,
  // inclusive para quem administra a clínica.
  if ((recursos?.ocultos as readonly string[] | undefined)?.includes(area)) return false;
  return true;
}

/**
 * Os menus que a plataforma pode esconder de um consultório.
 *
 * Três são áreas inteiras; "locacoes" é uma rota só (a tela de Locações é da
 * área da agenda, e a agenda fica).
 */
export const MENUS_OCULTAVEIS = ["financeiro", "estoque", "agente_ia", "locacoes"] as const;
export type MenuOcultavel = (typeof MENUS_OCULTAVEIS)[number];

export const ROTULO_DO_MENU_OCULTAVEL: Record<MenuOcultavel, string> = {
  financeiro: "Financeiro",
  estoque: "Estoque",
  agente_ia: "Agente de IA",
  locacoes: "Locações",
};

/** Só o que é de fato um menu ocultável; o resto é descartado. */
export function menusOcultosValidos(valor: unknown): MenuOcultavel[] {
  if (!Array.isArray(valor)) return [];
  return [...new Set(valor)].filter((m): m is MenuOcultavel =>
    (MENUS_OCULTAVEIS as readonly unknown[]).includes(m),
  );
}

/** A chave do menu ocultável a que esta rota pertence, se pertence a algum. */
export function menuOcultavelDaRota(pathname: string): MenuOcultavel | null {
  const p = String(pathname ?? "").split("?")[0];
  if (p === "/locacoes") return "locacoes";
  const area = areaDaRota(p);
  return area === "financeiro" || area === "estoque" || area === "agente_ia" ? area : null;
}

/**
 * As áreas que o administrador pode conceder a uma pessoa, além do nível dela.
 *
 * "Início" fica de fora (todo nível já tem), e "equipe" também: quem convida
 * gente pode se dar qualquer nível, então conceder essa área a alguém seria
 * conceder tudo. Os acessos extras só ACRESCENTAM; retirar o que o nível dá
 * é trocar o nível.
 */
export const AREAS_CONCEDIVEIS: readonly AreaDoApp[] = [
  "agenda",
  "pacientes",
  "atendimentos",
  "financeiro",
  "agente_ia",
  "club",
  "estoque",
  "configuracoes",
  "gestao",
];

/** Rótulo de cada área, para a tela de acessos da pessoa. */
export const ROTULO_DA_AREA: Record<AreaDoApp, string> = {
  inicio: "Início",
  agenda: "Agenda",
  pacientes: "Pacientes",
  atendimentos: "Atendimentos (WhatsApp e funil)",
  conversas: "Conversas do WhatsApp da unidade",
  financeiro: "Financeiro",
  agente_ia: "Agente de IA",
  club: "NÓS Club",
  estoque: "Estoque",
  configuracoes: "Configurações",
  gestao: "Gestão (resultado da clínica)",
  equipe: "Equipe e plano",
  locacao: "Locação de salas",
};

/** Só o que é de fato uma área concedível; o resto é descartado. */
export function extrasValidos(valor: unknown): AreaDoApp[] {
  if (!Array.isArray(valor)) return [];
  return [...new Set(valor)].filter((a): a is AreaDoApp =>
    (AREAS_CONCEDIVEIS as readonly unknown[]).includes(a),
  );
}

/** O que o plano do consultório liga. Ver `src/lib/plataforma/recursos.ts`. */
export interface RecursosDoConsultorio {
  /** A assistente (Agente de IA): plano "Com IA" dentro do prazo. */
  ia: boolean;
  /** O Club do paciente: só onde a plataforma ligou (a NÓS). */
  club: boolean;
  /** Menus que a plataforma escondeu deste consultório. Vazio para quem
   *  administra a plataforma e entrou na conta: ela vê tudo. */
  ocultos?: readonly MenuOcultavel[];
  /** Só na visita da plataforma: o que está escondido para o cliente. O menu
   *  mostra esses itens à parte, para ficar claro que só ela os vê. */
  soVoce?: readonly MenuOcultavel[];
}

/**
 * De que área é uma rota.
 *
 * Prefixo e não igualdade: `/pacientes/<id>` é pacientes, e
 * `/configuracoes/dias-de-viagem` é configurações. A ordem importa —
 * `/atendimentos/chat` precisa casar antes de qualquer regra mais curta.
 *
 * Rota desconhecida devolve `null`, e `null` quer dizer "não é área de
 * módulo": a tela de login, o convite, a página de conta não aprovada. Elas
 * não passam por nível nenhum.
 */
export function areaDaRota(pathname: string): AreaDoApp | null {
  const p = String(pathname ?? "").split("?")[0];
  if (p === "/" || p === "/inicio") return "inicio";
  // A Inteligência: cada painel é da área do assunto dele. A entrada
  // (`/inteligencia`) é de toda a equipe e leva ao painel que o nível alcança —
  // o locatário, que não tem "inicio", fica de fora.
  if (p === "/inteligencia") return "inicio";
  if (p === "/inteligencia/visao-geral") return "gestao";
  if (p === "/inteligencia/operacao") return "agenda";
  if (p === "/inteligencia/comercial") return "atendimentos";
  if (p === "/inteligencia/financeiro") return "financeiro";
  if (p === "/gestao" || p.startsWith("/gestao/")) return "gestao";
  if (p === "/agenda" || p.startsWith("/agenda/")) return "agenda";
  if (p === "/pacientes" || p.startsWith("/pacientes/")) return "pacientes";
  // A Leitura da conversa mostra fichas de todas as conversas e os ajustes da
  // IA: só o administrador (o servidor também confere).
  if (p === "/atendimentos/leituras") return "gestao";
  // A entrada (`/atendimentos`) leva ao chat, então é de quem tem o chat.
  if (p === "/atendimentos" || p === "/atendimentos/chat") return "conversas";
  if (p.startsWith("/atendimentos/")) return "atendimentos";
  if (p === "/agente-ia" || p.startsWith("/agente-ia/")) return "agente_ia";
  if (p === "/nos-club" || p.startsWith("/nos-club/")) return "club";
  if (p === "/estoque" || p.startsWith("/estoque/")) return "estoque";
  // A página do locatário e, do lado da equipe, as locações pedidas.
  if (p === "/minhas-locacoes") return "locacao";
  if (p === "/locacoes") return "agenda";
  // Aparência é preferência da PESSOA, não da clínica: todo nível escolhe a
  // própria cor, inclusive quem não vê o resto de Configurações.
  if (p === "/configuracoes/aparencia") return "inicio";
  if (p === "/configuracoes/pessoal" || p === "/configuracoes/novos-negocios") {
    return "equipe";
  }
  // Contas bancárias e o grupo que lança no financeiro são do financeiro.
  if (p === "/configuracoes/contas" || p === "/configuracoes/grupo-do-financeiro") {
    return "financeiro";
  }
  if (p === "/configuracoes" || p.startsWith("/configuracoes/")) return "configuracoes";
  if (
    p === "/financeiro" ||
    p === "/recebimentos" ||
    p === "/pagamentos" ||
    p === "/planejamento" ||
    p === "/dre" ||
    p.startsWith("/financeiro/")
  ) {
    return "financeiro";
  }
  return null;
}

/** Esta pessoa pode abrir esta rota? Rota fora dos módulos (login, convite)
 *  passa sempre — quem barra ali é a autenticação, não o nível. */
export function podeAbrir(
  nivel: NivelDeAcesso | null | undefined,
  pathname: string,
  recursos?: RecursosDoConsultorio | null,
  extras?: readonly string[] | null,
): boolean {
  const area = areaDaRota(pathname);
  if (!area) return true;
  if (rotaOculta(pathname, recursos)) return false;
  // A profissional parceira tem a agenda, mas não o que a clínica vê da
  // agenda inteira: as locações dos outros e os painéis da Inteligência.
  if (nivel === "dentist" && (pathname === "/locacoes" || pathname.startsWith("/inteligencia")))
    return false;
  return podeVerArea(nivel, area, recursos, extras);
}

/** A rota está entre os menus que a plataforma escondeu deste consultório? */
export function rotaOculta(pathname: string, recursos?: RecursosDoConsultorio | null): boolean {
  const menu = menuOcultavelDaRota(pathname);
  return !!menu && !!recursos?.ocultos?.includes(menu);
}

/**
 * Para onde mandar quem abriu uma página que não é dele.
 *
 * O Início serve a todos os níveis, então é sempre uma resposta válida — e é
 * melhor que a tela de erro: quem clicou num link antigo quer continuar
 * trabalhando, não ler um aviso.
 */
export const ROTA_INICIAL = "/inicio";
