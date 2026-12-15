import {
  areaDaRota,
  podeVerArea,
  rotaOculta,
  type NivelDeAcesso,
  type RecursosDoConsultorio,
} from "@/lib/auth/niveis-de-acesso";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Bot,
  CalendarDays,
  DoorOpen,
  Gift,
  Home,
  Lock,
  Package,
  Megaphone,
  MessageCircle,
  Percent,
  Plug,
  ScanText,
  Settings,
  Sigma,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  Workflow,
  type LucideIcon,
  Gauge,
} from "lucide-react";

// Onde cada destino do app é declarado UMA vez.
//
// Antes, o menu lateral, a barra do celular e a gaveta "Mais" declaravam a
// mesma coisa cada um por conta própria — e divergiram: a Agenda aparecia com
// `Calendar` na lista de módulos e `CalendarDays` no submenu, então o ícone
// trocava de desenho só de entrar no módulo. Com um mapa só isso deixa de ser
// possível: não há dois lugares para discordar.

/** Rotas de verdade que o menu alcança. União única em vez de uma por lista —
 *  é o que permite um componente de item só, tipado, para as três superfícies. */
export type RotaDoMenu =
  | "/inicio"
  | "/inteligencia"
  | "/inteligencia/visao-geral"
  | "/inteligencia/operacao"
  | "/inteligencia/comercial"
  | "/inteligencia/financeiro"
  | "/atendimentos/conexao"
  | "/agenda"
  | "/locacoes"
  | "/minhas-locacoes"
  | "/pacientes"
  | "/atendimentos"
  | "/agente-ia"
  | "/nos-club"
  | "/estoque"
  | "/configuracoes"
  | "/financeiro"
  | "/recebimentos"
  | "/pagamentos"
  | "/planejamento"
  | "/dre"
  | "/atendimentos/chat"
  | "/atendimentos/pipeline"
  | "/atendimentos/campanhas"
  | "/atendimentos/automacoes"
  | "/atendimentos/leituras";

export interface Destino {
  label: string;
  icon: LucideIcon;
  to: RotaDoMenu;
  placeholder?: false;
}

/** Item de menu para rota que ainda NÃO existe (hoje só Comissões). Fica
 *  visível e apagado, como sinal de "vem aí", e nunca vira link.
 *
 *  O tipo é separado de propósito: `to` aqui é `string`, fora da união de rotas
 *  reais, então o roteador recusa em tempo de compilação qualquer tentativa de
 *  navegar para ele. Foi exatamente isso que o TypeScript apontou ao unificar
 *  os menus — o item existia no menu e a rota não existia em lugar nenhum. */
export interface DestinoFuturo {
  label: string;
  icon: LucideIcon;
  to: string;
  placeholder: true;
}

export type ItemDoMenu = Destino | DestinoFuturo;

export const MODULOS: Destino[] = [
  { label: "Início", icon: Home, to: "/inicio" },
  { label: "Inteligência", icon: Gauge, to: "/inteligencia" },
  { label: "Agenda", icon: CalendarDays, to: "/agenda" },
  { label: "Locações", icon: DoorOpen, to: "/locacoes" },
  // A profissional parceira pede sala por aqui (a equipe usa "Locações").
  { label: "Alugar sala", icon: DoorOpen, to: "/minhas-locacoes" },
  { label: "Pacientes", icon: Users, to: "/pacientes" },
  { label: "Atendimentos", icon: MessageCircle, to: "/atendimentos" },
  { label: "Agente de IA", icon: Sparkles, to: "/agente-ia" },
  { label: "NÓS Club", icon: Gift, to: "/nos-club" },
  { label: "Estoque", icon: Package, to: "/estoque" },
  { label: "Financeiro", icon: Wallet, to: "/financeiro" },
  { label: "Configurações", icon: Settings, to: "/configuracoes" },
];

export const ITENS_FINANCEIRO: ItemDoMenu[] = [
  { label: "Recebimentos", icon: ArrowDownCircle, to: "/recebimentos" },
  { label: "Pagamentos", icon: ArrowUpCircle, to: "/pagamentos" },
  { label: "Planejamento", icon: TrendingUp, to: "/planejamento" },
  { label: "DRE", icon: Sigma, to: "/dre" },
  { label: "Comissões", icon: Percent, to: "/comissoes", placeholder: true },
];

/** O Agente de IA é UMA página.
 *
 *  Já foi quatro — Agente, Aprendizado, Atendimento e Procedimentos. Parecia
 *  organizado e escondia coisa: a chave da IA ficava em "Atendimento", dentro
 *  do modo Inteligência, então quem estava em modo frase fixa não tinha onde
 *  cadastrá-la. Achar uma configuração exigia adivinhar a aba.
 *
 *  Sem submenu, o módulo não entra em `SUBMENUS` — e a regra que já existe ali
 *  cuida do resto: módulo de página única mantém a lista de módulos na tela e
 *  só move o destaque. */

export const ITENS_ATENDIMENTOS: Destino[] = [
  { label: "Chat", icon: MessageCircle, to: "/atendimentos/chat" },
  { label: "Pipeline", icon: Workflow, to: "/atendimentos/pipeline" },
  { label: "Campanhas", icon: Megaphone, to: "/atendimentos/campanhas" },
  { label: "Automação", icon: Bot, to: "/atendimentos/automacoes" },
  { label: "Conexão", icon: Plug, to: "/atendimentos/conexao" },
  // A conferência da Leitura da conversa (só o administrador abre).
  { label: "Leituras", icon: ScanText, to: "/atendimentos/leituras" },
];

/** Os quatro painéis da Inteligência. Cada um é da área do assunto dele, então
 *  o filtro por nível mostra só os que a pessoa alcança. */
export const ITENS_INTELIGENCIA: Destino[] = [
  { label: "Visão geral", icon: Gauge, to: "/inteligencia/visao-geral" },
  { label: "Operação", icon: CalendarDays, to: "/inteligencia/operacao" },
  { label: "Comercial", icon: MessageCircle, to: "/inteligencia/comercial" },
  { label: "Financeiro", icon: Wallet, to: "/inteligencia/financeiro" },
];

/** Submenu SÓ para módulo com mais de uma página.
 *
 *  A Agenda tinha um submenu de um item — entrar nela trocava a lista de
 *  módulos por "‹ Módulos" + "AGENDA" + um link para a própria Agenda. Isso
 *  empurrava o rótulo da seção uma linha para baixo e não entregava navegação
 *  nenhuma em troca. Módulo de página única agora mantém a lista de módulos na
 *  tela e só move o destaque. */
export const SUBMENUS: Record<string, { titulo: string; itens: ItemDoMenu[] }> = {
  financeiro: { titulo: "Financeiro", itens: ITENS_FINANCEIRO },
  atendimentos: { titulo: "Atendimentos", itens: ITENS_ATENDIMENTOS },
  inteligencia: { titulo: "Inteligência", itens: ITENS_INTELIGENCIA },
};

/** Grupos da gaveta "Mais" do celular. Deriva das mesmas listas acima, então
 *  não tem como um item existir aqui com outro ícone — ou nem existir. */
export const GRUPOS_DO_MAIS: { label: string; itens: ItemDoMenu[] }[] = [
  {
    label: "Módulos",
    itens: MODULOS.filter(
      (m) =>
        m.to !== "/atendimentos" &&
        m.to !== "/financeiro" &&
        m.to !== "/agente-ia" &&
        m.to !== "/inteligencia",
    ),
  },
  { label: "Inteligência", itens: ITENS_INTELIGENCIA },
  { label: "Atendimentos", itens: ITENS_ATENDIMENTOS },
  { label: "Financeiro", itens: ITENS_FINANCEIRO.filter((i) => i.placeholder !== true) },
];

/**
 * Só os destinos que o nível da pessoa alcança.
 *
 * Mora aqui, junto das listas, pelo mesmo motivo que elas moram juntas: o menu
 * lateral, a barra do celular e a gaveta "Mais" têm de esconder exatamente os
 * mesmos itens. Três filtros escritos à mão divergiriam — e divergir aqui quer
 * dizer um caminho esquecido para o Financeiro na barra do celular.
 *
 * O item "em breve" (sem rota de verdade) segue a área da rota que ele promete.
 */
export function doNivel<T extends ItemDoMenu>(
  itens: readonly T[],
  nivel: NivelDeAcesso | null | undefined,
  recursos?: RecursosDoConsultorio | null,
  extras?: readonly string[] | null,
): T[] {
  return itens.filter((i) => {
    const area = areaDaRota(i.to);
    // Destino fora das áreas conhecidas não é escondido por nível — quem o
    // criou decide, e esconder calado seria pior que mostrar.
    if (rotaOculta(i.to, recursos)) return false;
    return area === null || podeVerArea(nivel, area, recursos, extras);
  });
}

/** Ações da barra inferior na Agenda — a FORMA, sem os handlers.
 *
 *  A página registrava rótulo, ícone e ação juntos, em tempo de execução. Só
 *  que a barra é desenhada durante o carregamento, quando a página ainda não
 *  montou: a lista chegava vazia e sobrava só o "+", encostado na borda. Como
 *  esse par nunca muda, a forma mora aqui e a página registra apenas o que de
 *  fato é dela — o que acontece ao tocar. */
export const ACOES_DA_AGENDA: {
  id: "compromisso" | "calendario";
  label: string;
  icon: LucideIcon;
}[] = [
  { id: "compromisso", label: "Compromisso", icon: Lock },
  { id: "calendario", label: "Calendário", icon: CalendarDays },
];

/** Só os itens navegáveis de uma lista — descarta os placeholders e, de
 *  quebra, estreita o tipo para `Destino`, que é o que o <Link> aceita. */
export const navegaveis = (itens: ItemDoMenu[]): Destino[] =>
  itens.filter((i): i is Destino => i.placeholder !== true);
