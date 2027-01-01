import { pessoaCasa } from "@/lib/pessoas/busca";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Filter,
  Hourglass,
  CheckCheck,
  Clock3,
  ChevronDown,
  PanelRight,
  Search,
  StickyNote,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { SeletorDeTags } from "@/components/tags/SeletorDeTags";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { agruparPorContato } from "@/lib/atendimentos/agruparConversas";
import { PainelDoContato } from "@/components/atendimentos/chat/PainelDoContato";
import { FiltrosDaConversa } from "@/components/atendimentos/chat/FiltrosDaConversa";
import {
  CONTEXTO_VAZIO,
  FILTROS_VAZIOS,
  ORDENACOES,
  filtrarGrupos,
  itemDoFunil,
  negociacaoDa,
  ordenarGrupos,
  type Filtros,
  type Ordenacao,
} from "@/lib/atendimentos/filtrosDeConversa";
import { listarTags, mapaDeTags, todasAsAtribuicoes } from "@/lib/tags/tags.functions";
import { getContatosComPaciente } from "@/lib/patients/patients.functions";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { ChatComposer } from "@/components/atendimentos/chat/ChatComposer";
import { EstadoDaLuna } from "@/components/atendimentos/chat/EstadoDaLuna";
import { CartaoDoAnuncio } from "@/components/atendimentos/chat/CartaoDoAnuncio";
import type { ComposerHandle } from "@/components/atendimentos/chat/ChatComposer";
import { useArrastoDeSugestao } from "@/components/atendimentos/chat/useArrastoDeSugestao";
import type { PendingAttachment } from "@/components/atendimentos/chat/AttachmentTray";
import { AppointmentDrawer } from "@/components/agenda/AppointmentDrawer";
import { EtapaDaConversa } from "@/components/atendimentos/chat/EtapaDaConversa";
import { useAgendaCatalog } from "@/lib/agenda/useAppointmentForm";
import { useSaveAppointment } from "@/lib/agenda/useSaveAppointment";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { WhatsappStatusBadge } from "@/components/atendimentos/WhatsappStatusBadge";
import {
  getConversations,
  getMessages,
  marcarConversaComoLida,
  sendWhatsappMessage,
  type ConversationRow,
  type MessageRow,
} from "@/lib/atendimentos/atendimentos.functions";
import {
  addPipelineItem,
  getPipelineItems,
  getPipelineStages,
  movePipelineItem,
} from "@/lib/atendimentos/pipeline.functions";
import {
  confirmarGanho,
  getDeals,
  saveDealStatus,
  DEAL_STATUS_LABEL,
  LOSS_REASONS,
  type DealStatus,
} from "@/lib/atendimentos/deals.functions";
import { chaveDaNegociacao } from "@/lib/atendimentos/deal-key";
import { ConfirmarGanho, type DadosGanho } from "@/components/atendimentos/pipeline/ConfirmarGanho";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { haptic } from "@/lib/haptics";
import { useUnitSelection } from "@/lib/settings/unit-context";
import { FotoDoContato } from "@/components/atendimentos/chat/FotoDoContato";
import { SeletorDeOrigem, SeloDeOrigem } from "@/components/atendimentos/chat/OrigemDoLead";
import { AnexoDaMensagem } from "@/components/atendimentos/chat/AnexoDaMensagem";
import { UsarFigurinha } from "@/components/atendimentos/chat/UsarFigurinha";
import {
  ehDoNumero,
  numeroDaConversa,
  numerosDaCaixa,
  unidadeDaConversa,
} from "@/lib/atendimentos/numero-da-conversa";
import { getConexaoPropria } from "@/lib/atendimentos/conexao.functions";
import { useMensagensAoVivo } from "@/lib/atendimentos/useMensagensAoVivo";

/** Onde a preferência de painel aberto/fechado fica guardada. */
const CHAVE_DO_PAINEL = "nos:painel-do-contato";
/** A ordem escolhida é lembrada; o filtro NÃO — ver `FiltrosDaConversa`.
 *
 *  `-v2` desde 21/10: o padrão passou de "sem resposta primeiro" para "mais
 *  recentes", e a chave antiga guardava o padrão velho em quem nunca escolheu
 *  nada — a troca não chegaria a ninguém. */
const CHAVE_DA_ORDEM = "nos:ordem-das-conversas-v2";

/** De qual WhatsApp da clínica a lista mostra as conversas. */
const CHAVE_DO_NUMERO = "nos:numero-das-conversas";

const searchSchema = z.object({
  conversationId: z.string().optional(),
});

export const Route = createFileRoute("/atendimentos/chat")({
  ssr: false,
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Conversas · Atendimentos · NÓS Conecta" },
      { name: "description", content: "Chat com os contatos da clínica via WhatsApp." },
    ],
  }),
  errorComponent: ({ error }) => (
    <ResponsiveRouteState
      error={error}
      title="Não foi possível carregar os atendimentos"
      description="Houve uma falha ao buscar as conversas. Tente novamente em instantes."
      semSidebar
    />
  ),
  notFoundComponent: () => (
    <ResponsiveRouteState title="Página não encontrada" notFound semSidebar />
  ),
  component: ChatPage,
});

function formatTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function ChatPage() {
  const { conversationId } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();

  const fetchConversations = useServerFn(getConversations);
  const fetchMessages = useServerFn(getMessages);
  const marcarLida = useServerFn(marcarConversaComoLida);
  const doSendMessage = useServerFn(sendWhatsappMessage);
  const fetchConexaoPropria = useServerFn(getConexaoPropria);

  // A conexão que atende. Isto já olhou as DUAS — a do CRM e a própria —, e
  // olhar só a do CRM fazia a tela dizer "Conecte em Conexão" no dia em que
  // o WhatsApp estava conectado. Pior que o aviso errado: desligava o refetch
  // da lista, e a conversa nova só aparecia recarregando a página.
  //
  // `numero` é de qual WhatsApp da clínica se está vendo a lista: cada unidade
  // tem o seu (01/01). `null` = o principal; `undefined` = ninguém escolheu.
  const [numeroEscolhido, setNumeroEscolhido] = useState<string | null | undefined>(() => {
    try {
      const guardado = localStorage.getItem(CHAVE_DO_NUMERO);
      return guardado === null ? undefined : guardado || null;
    } catch {
      return undefined;
    }
  });
  const { selectedUnitId, units, isAdmin } = useUnitSelection();

  const propriaQuery = useQuery({
    queryKey: ["conexao-propria"],
    queryFn: () => fetchConexaoPropria(),
    staleTime: 8_000,
    refetchInterval: (query) => (query.state.data?.estado === "connecting" ? 4_000 : 20_000),
  });
  const connected = propriaQuery.data?.estado === "open";

  // O banco avisa quando chega ou sai mensagem, em vez de a tela perguntar.
  // Enquanto o WebSocket estiver de pé, a consulta periódica desacelera — ela
  // vira rede de segurança, não o caminho principal.
  const aoVivo = useMensagensAoVivo(connected);

  // A busca roda sempre — desconectado só volta lista vazia, tratado pelo
  // mesmo estado vazio de "Nenhuma conversa ainda." Conectar não é mais
  // feito por aqui, vive no Dashboard (`/atendimentos`).
  const conversationsQuery = useQuery({
    queryKey: ["atendimentos-conversations"],
    queryFn: () => fetchConversations(),
    staleTime: 5_000,
    refetchInterval: connected ? (aoVivo ? 60_000 : 15_000) : false,
  });
  const todasAsConversas = useMemo(() => conversationsQuery.data ?? [], [conversationsQuery.data]);

  // ── De qual número ─────────────────────────────────────────────────────
  //
  // As conversas de cada WhatsApp ficam separadas. Um link que abre uma
  // conversa (aviso, ficha do paciente) leva a lista para o número dela.
  const numeros = useMemo(() => numerosDaCaixa(todasAsConversas, units), [todasAsConversas, units]);
  const conhecido = (u: string | null | undefined) => numeros.some((n) => n.unidade === u);
  const daUnidadeEscolhida = units.find((u) => u.id === selectedUnitId);
  const preferido = daUnidadeEscolhida?.isDefault ? null : daUnidadeEscolhida?.id;
  const numero = conversationId
    ? numeroDaConversa(conversationId, units)
    : conhecido(numeroEscolhido)
      ? (numeroEscolhido ?? null)
      : conhecido(preferido)
        ? (preferido ?? null)
        : (numeros[0]?.unidade ?? null);
  const trocarNumero = (valor: string | null) => {
    setNumeroEscolhido(valor);
    try {
      localStorage.setItem(CHAVE_DO_NUMERO, valor ?? "");
    } catch {
      /* sem persistir; a sessão atual continua funcionando */
    }
    // A conversa aberta é do outro número: fecha, senão a lista voltaria a ele.
    if (conversationId) navigate({ search: {} });
  };
  const conversations = useMemo(
    () => todasAsConversas.filter((c) => ehDoNumero(c.id, numero)),
    [todasAsConversas, numero],
  );

  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    if (!query.trim()) return conversations;
    return conversations.filter((c) => pessoaCasa(query, { name: c.contactName, phone: c.phone }));
  }, [conversations, query]);

  // Uma linha por pessoa. A busca roda ANTES de agrupar, sobre as conversas
  // cruas: filtrar depois faria uma conversa antiga escapar do filtro só por
  // estar escondida dentro de um grupo.
  const todosOsGrupos = useMemo(() => agruparPorContato(filtered), [filtered]);

  // ── Recortes e ordem ───────────────────────────────────────────────────
  //
  // O filtro NÃO é lembrado, a ordem é. Filtro esquecido ligado esconde
  // conversas: no dia seguinte a caixa parece vazia e alguém deixa de responder
  // um paciente. A ordem muda a sequência, nunca o conjunto.
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_VAZIOS);
  // Mais recentes primeiro, como o WhatsApp. "Sem resposta primeiro" era o
  // padrão e escondia o que a própria clínica acabou de fazer: mandou
  // mensagem, a conversa deixava de esperar resposta e AFUNDAVA na lista, em
  // vez de subir. A clínica pediu em 21/10 que a conversa mais recente —
  // de quem quer que seja a última mensagem — fique no topo. O recorte de
  // quem espera resposta continua no filtro "Sem resposta".
  const [ordem, setOrdem] = useState<Ordenacao>("recentes");
  useEffect(() => {
    try {
      const guardada = localStorage.getItem(CHAVE_DA_ORDEM) as Ordenacao | null;
      // Confere contra a lista: um valor antigo de uma versão anterior faria a
      // lista cair no `default` sem ninguém entender por quê.
      if (guardada && (ORDENACOES as readonly string[]).includes(guardada)) setOrdem(guardada);
    } catch {
      /* preferência não lida: fica no padrão */
    }
  }, []);
  const trocarOrdem = (o: Ordenacao) => {
    setOrdem(o);
    try {
      localStorage.setItem(CHAVE_DA_ORDEM, o);
    } catch {
      /* sem persistir; a sessão atual continua funcionando */
    }
  };

  // Etapa, desfecho, etiqueta e paciente/lead só são buscados quando o recorte
  // que precisa deles está ligado — quem nunca abre o filtro não paga por eles.
  const precisaDoFunil = filtros.etapaIds.length > 0 || filtros.desfechos.length > 0;
  const fetchTags = useServerFn(listarTags);
  const fetchAtribuicoes = useServerFn(todasAsAtribuicoes);
  const fetchContatosComPaciente = useServerFn(getContatosComPaciente);

  const tagsQuery = useQuery({
    queryKey: ["tags"],
    queryFn: () => fetchTags(),
    staleTime: 5 * 60_000,
  });
  const atribuicoesQuery = useQuery({
    queryKey: ["tag-assignments"],
    queryFn: () => fetchAtribuicoes(),
    enabled: filtros.tagIds.length > 0,
    staleTime: 60_000,
  });
  const pacientesQuery = useQuery({
    queryKey: ["contatos-com-paciente"],
    queryFn: () => fetchContatosComPaciente(),
    enabled: filtros.vinculo !== "todos",
    staleTime: 60_000,
  });

  const selected = conversations.find((c) => c.id === conversationId) ?? null;

  const fetchPipelineStages = useServerFn(getPipelineStages);
  const fetchPipelineItems = useServerFn(getPipelineItems);
  const doAddPipelineItem = useServerFn(addPipelineItem);
  const doMovePipelineItem = useServerFn(movePipelineItem);
  const fetchDeals = useServerFn(getDeals);
  const doConfirmarGanho = useServerFn(confirmarGanho);
  const doSaveStatus = useServerFn(saveDealStatus);

  const pipelineStagesQuery = useQuery({
    queryKey: ["pipeline-stages"],
    queryFn: () => fetchPipelineStages(),
    // Sempre: o popover de filtros lista as etapas do funil, e antes isto só
    // rodava com uma conversa aberta — o filtro apareceria sem a seção de
    // etapa até alguém clicar em alguém.
    staleTime: 30_000,
  });
  const pipelineStages = pipelineStagesQuery.data?.stages ?? [];
  // Ter etapa É ter funil. Antes isto vinha do CRM, que precisava de um
  // "pipeline" criado lá antes de qualquer etapa existir.
  const pipelineConfigured = pipelineStages.length > 0;

  const pipelineItemsQuery = useQuery({
    queryKey: ["pipeline-items"],
    queryFn: () => fetchPipelineItems(),
    enabled: (!!selected || precisaDoFunil) && pipelineConfigured,
    staleTime: 8_000,
  });
  // `itemDoFunil` casa pelos dois lados — pelo id da conversa e pelo do contato.
  // A regra era escrita aqui à mão e o filtro da lista precisava dela também;
  // com duas cópias, a lista diria que alguém está numa etapa e o cabeçalho
  // diria outra.
  const currentPipelineItem = selected
    ? itemDoFunil(pipelineItemsQuery.data?.items ?? [], selected)
    : null;
  const currentStage = pipelineStages.find((s) => s.id === currentPipelineItem?.stageId);

  const dealsQuery = useQuery({
    queryKey: ["deals"],
    queryFn: () => fetchDeals(),
    enabled: (!!selected || precisaDoFunil) && pipelineConfigured,
    staleTime: 8_000,
  });
  // A negociação pode estar pendurada no card do funil OU na própria conversa
  // (quando foi marcada sem card). A ordem de `chavesDaNegociacao` decide quem
  // ganha se, por algum motivo, existirem as duas.
  // Mesma função que o filtro da lista usa, pelo mesmo motivo do card acima.
  const currentDeal = selected
    ? negociacaoDa(dealsQuery.data ?? [], pipelineItemsQuery.data?.items ?? [], selected)
    : null;
  const dealStatus: DealStatus = currentDeal?.status ?? "negotiating";
  const contexto = useMemo(
    () => ({
      ...CONTEXTO_VAZIO,
      tagsPorChave: mapaDeTags(atribuicoesQuery.data ?? []),
      itens: pipelineItemsQuery.data?.items ?? [],
      deals: dealsQuery.data ?? [],
      pacientes: new Set(pacientesQuery.data ?? []),
    }),
    [atribuicoesQuery.data, pipelineItemsQuery.data, dealsQuery.data, pacientesQuery.data],
  );

  const grupos = useMemo(
    () => ordenarGrupos(filtrarGrupos(todosOsGrupos, filtros, contexto), ordem),
    [todosOsGrupos, filtros, contexto, ordem],
  );
  // Chave em que um desfecho novo será gravado. Nunca nula aqui: `selected`
  // existe sempre que este cabeçalho está na tela.
  const chaveDoDesfecho = chaveDaNegociacao({
    pipelineItemId: currentPipelineItem?.id,
    conversationId: selected?.id,
  });

  const [confirmandoGanho, setConfirmandoGanho] = useState(false);
  const [askingLoss, setAskingLoss] = useState(false);
  const [lossReason, setLossReason] = useState("");

  const invalidarNegocio = () => {
    queryClient.invalidateQueries({ queryKey: ["deals"] });
    queryClient.invalidateQueries({ queryKey: ["pipeline-items"] });
  };

  const ganhoMutation = useMutation({
    mutationFn: (dados: DadosGanho) =>
      doConfirmarGanho({
        data: {
          itemId: chaveDoDesfecho!,
          contactName: selected?.contactName ?? selected?.phone ?? "",
          crmContactId: selected?.contactId ?? null,
          phone: dados.phone,
          valor: dados.valor,
          realizadoEm: dados.realizadoEm,
          gerarCobranca: dados.gerarCobranca,
          pagamentoRecebido: dados.pagamentoRecebido,
          unitId: dados.unitId ?? selectedUnitId ?? undefined,
        },
      }),
    onSuccess: (r) => {
      haptic("commit");
      setConfirmandoGanho(false);
      if (r.jaConsolidado) {
        toast.warning(
          "Ganho registrado. Esta pessoa já tinha atendimento realizado nesta data, então a conversão não foi enviada outra vez.",
          { duration: 8000 },
        );
      } else {
        toast.success("Atendimento realizado registrado e conversão enviada.");
      }
      invalidarNegocio();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const statusMutation = useMutation({
    mutationFn: (vars: { status: DealStatus; reason?: string }) =>
      doSaveStatus({
        data: {
          itemId: chaveDoDesfecho!,
          status: vars.status,
          lossReason: vars.reason,
          contactName: selected?.contactName ?? undefined,
          crmContactId: selected?.contactId ?? null,
        },
      }),
    onSuccess: (_r, vars) => {
      haptic(vars.status === "lost" ? "warn" : "commit");
      toast.success(`Marcado como ${DEAL_STATUS_LABEL[vars.status]}`);
      setAskingLoss(false);
      setLossReason("");
      invalidarNegocio();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const moveStageMutation = useMutation({
    mutationFn: (stageId: string) =>
      currentPipelineItem
        ? doMovePipelineItem({ data: { itemId: currentPipelineItem.id, newStageId: stageId } })
        : doAddPipelineItem({
            data: {
              stageId,
              // O telefone é a identidade do card: assim ele segue a pessoa em
              // vez de ficar preso à conversa que o criou.
              conversaId: selected!.id,
              telefone: selected!.phone,
              contatoId: selected!.contactId,
              title: selected!.contactName ?? selected!.phone ?? null,
            },
          }),
    onSuccess: () => {
      toast.success("Etapa atualizada");
      queryClient.invalidateQueries({ queryKey: ["pipeline-items"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const messagesQuery = useQuery({
    queryKey: ["atendimentos-messages", conversationId],
    queryFn: () => fetchMessages({ data: { conversationId: conversationId! } }),
    enabled: !!conversationId,
    staleTime: 3_000,
    refetchInterval: conversationId ? (aoVivo ? 20_000 : 5_000) : false,
  });
  const messages = messagesQuery.data ?? [];

  // O id da última mensagem. É a chave da sugestão de fala: com ela, a
  // sugestão é refeita quando a CONVERSA anda, e não a cada busca da thread
  // (que se repete a cada 5–20 s). Sem isso, cada conversa aberta viraria uma
  // chamada ao modelo por minuto.
  const chaveDasMensagens = messages.length ? messages[messages.length - 1].id : null;

  // ── Abrir a conversa é ler a conversa ──────────────────────────────────
  //
  // Como no WhatsApp: a bolinha some quando você abre, e volta quando chega
  // mensagem nova. Até 29/09 ela nunca sumia porque nunca era escrita — o
  // número vinha congelado do CRM antigo.
  //
  // Depende de `chaveDasMensagens`, e não só do id da conversa: com a thread
  // aberta na tela, a mensagem que chega tem de nascer lida. Como a chave é o
  // id da ÚLTIMA mensagem, isto roda quando a conversa anda, e não a cada
  // busca da thread (que se repete a cada 5 a 20 segundos).
  //
  // Falha não vira aviso na tela: o pior caso aceitável é a bolinha continuar
  // acesa. Quem abriu a conversa está lendo a conversa, não a bolinha.
  useEffect(() => {
    if (!conversationId) return;
    let cancelado = false;
    void marcarLida({ data: { conversationId } })
      .then((r) => {
        if (cancelado || !r?.marcadas) return;
        queryClient.invalidateQueries({ queryKey: ["atendimentos-conversations"] });
        // Mandou mensagem: o "há quanto tempo" do Pipeline já mudou.
        queryClient.invalidateQueries({ queryKey: ["funil-leads"] });
        queryClient.invalidateQueries({ queryKey: ["funil-leads-da-conversa"] });
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, [conversationId, chaveDasMensagens, marcarLida, queryClient]);

  // ── O painel do contato ────────────────────────────────────────────────
  //
  // No computador ele está SEMPRE aberto (a coluna lá embaixo), então este
  // estado governa só a gaveta do celular. Lá a escolha fica lembrada: quem
  // usa o painel o usa em toda conversa, e reabrir a cada clique na lista o
  // tornaria mais trabalhoso do que ir até Pacientes — que é justamente o
  // caminho que ele veio encurtar.
  //
  // Lido num `useEffect`, e não no `useState` inicial: `localStorage` não
  // existe no servidor, e ler ali faria a primeira pintura do cliente divergir
  // do HTML que veio pronto. `try/catch` porque navegador com dados de site
  // bloqueados JOGA ao tocar em `localStorage` — e isso não pode derrubar o
  // chat inteiro por causa de uma preferência de layout.
  const [painelAberto, setPainelAberto] = useState(false);

  // `xl` é onde a terceira coluna cabe. Precisa ser estado, e não só classe
  // CSS: a gaveta do celular é um portal com camada escura por cima da tela
  // inteira — escondê-la com `xl:hidden` esconderia o conteúdo e deixaria a
  // camada. Começa em `false` para o servidor e o cliente pintarem igual.
  const [ehTelaLarga, setEhTelaLarga] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const aplicar = () => setEhTelaLarga(mq.matches);
    aplicar();
    mq.addEventListener("change", aplicar);
    return () => mq.removeEventListener("change", aplicar);
  }, []);

  useEffect(() => {
    try {
      setPainelAberto(localStorage.getItem(CHAVE_DO_PAINEL) === "1");
    } catch {
      /* preferência não lida: segue fechado, que é o padrão */
    }
  }, []);
  const alternarPainel = () =>
    setPainelAberto((atual) => {
      const proximo = !atual;
      try {
        localStorage.setItem(CHAVE_DO_PAINEL, proximo ? "1" : "0");
      } catch {
        /* sem persistir; a sessão atual continua funcionando */
      }
      return proximo;
    });

  const [draft, setDraft] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [appointmentOpen, setAppointmentOpen] = useState(false);
  // O dia e a hora escolhidos na miniagenda da conversa, se houver.
  const [presetAgenda, setPresetAgenda] = useState<{ date: string; time?: string | null } | null>(
    null,
  );
  const agendaCatalog = useAgendaCatalog();
  const saveAppointment = useSaveAppointment({ onSaved: () => setAppointmentOpen(false) });
  // ── A mensagem aparece na hora ─────────────────────────────────────────
  //
  // Antes, depois de apertar enviar, a tela esperava três coisas em fila: o
  // servidor mandar para o WhatsApp, a cópia da mensagem voltar pelo webhook
  // e a próxima busca da conversa. Segundos com o texto parado no campo.
  //
  // Agora o campo limpa e a bolha entra na conversa no instante do clique,
  // com um relógio no lugar do ✓✓. Ela fica numa lista à parte (e não no
  // cache da conversa) porque a busca seguinte, se chegar antes da cópia do
  // webhook, apagaria a bolha e ela piscaria. Sai sozinha quando a mensagem
  // de verdade aparece; se o envio falha, sai e o texto volta para o campo.
  type Pendente = MessageRow & { conversationId: string; pendente: true };
  const [pendentes, setPendentes] = useState<Pendente[]>([]);
  type Envio = {
    texto: string;
    privada: boolean;
    anexos: PendingAttachment[];
    tempId: string;
    conversa: string;
  };
  const sendMutation = useMutation({
    mutationFn: (e: Envio) =>
      doSendMessage({
        data: {
          conversationId: e.conversa,
          text: e.texto,
          isPrivate: e.privada,
          attachments: e.anexos.map(({ name, type, data, isRecordedAudio }) => ({
            name,
            type,
            data,
            isRecordedAudio,
          })),
        },
      }),
    onSuccess: (res, e) => {
      if (e.privada) toast.success("Nota interna salva — o contato não recebeu nada.");
      e.anexos.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
      queryClient.invalidateQueries({ queryKey: ["atendimentos-messages", e.conversa] });
      queryClient.invalidateQueries({ queryKey: ["atendimentos-conversations"] });
      if (!res.ok) toast.error("Mensagem não confirmada pelo CRM — verifique a conexão.");
      // Rede de segurança: se a cópia nunca casar (texto alterado no
      // caminho, por exemplo), a bolha provisória não fica para sempre.
      setTimeout(() => setPendentes((l) => l.filter((p) => p.id !== e.tempId)), 60_000);
    },
    onError: (error: Error, e) => {
      setPendentes((l) => l.filter((p) => p.id !== e.tempId));
      // Devolve o que a pessoa escreveu: perder o texto é pior que o erro.
      setDraft((atual) => atual || e.texto);
      setIsPrivate(e.privada);
      setAttachments((atual) => (atual.length ? atual : e.anexos));
      toast.error(error.message);
    },
  });
  const enviar = () => {
    if (!conversationId) return;
    if (!draft.trim() && !attachments.length) return;
    const e: Envio = {
      texto: draft,
      privada: isPrivate,
      anexos: attachments,
      tempId: `pendente-${crypto.randomUUID()}`,
      conversa: conversationId,
    };
    // Tudo no mesmo instante do clique, antes da chamada: um segundo Enter
    // logo em seguida já encontra o campo vazio e não manda de novo.
    // Só com texto: anexo sozinho não tem como casar com a mensagem que
    // volta do WhatsApp, e a bolha provisória ficaria duplicada.
    if (e.texto.trim())
      setPendentes((lista) => [
        ...lista,
        {
          id: e.tempId,
          conversationId: e.conversa,
          fromMe: true,
          body: e.texto.trim(),
          attachments: [],
          status: "sent",
          timestamp: new Date().toISOString(),
          isPrivate: e.privada,
          pendente: true,
        },
      ]);
    setDraft("");
    setIsPrivate(false);
    setAttachments([]);
    sendMutation.mutate(e);
  };

  // A bolha provisória sai quando a de verdade chega: mesma direção, mesmo
  // texto, e gravada depois do clique (com folga para relógios diferentes).
  const pendentesDaConversa = pendentes.filter((p) => {
    if (p.conversationId !== conversationId) return false;
    const desde = new Date(p.timestamp).getTime() - 30_000;
    return !messages.some(
      (m) =>
        m.fromMe &&
        m.isPrivate === p.isPrivate &&
        (m.body ?? "").trim() === (p.body ?? "").trim() &&
        new Date(m.timestamp).getTime() >= desde,
    );
  });
  const mensagensNaTela: (MessageRow & { pendente?: boolean })[] = [
    ...messages,
    ...pendentesDaConversa,
  ];

  const selectConversation = (row: ConversationRow) =>
    navigate({ search: { conversationId: row.id } });

  const scrollRef = useRef<HTMLDivElement>(null);

  // ── As sugestões de fala ────────────────────────────────────────────────
  //
  // O arraste vive AQUI, e não no painel, porque é aqui que estão as duas
  // pontas: o nó da conversa (`scrollRef`) e o composer. O painel só dispara
  // o gesto, na mesma direção em que já manda "Usar esta".
  const composerRef = useRef<ComposerHandle | null>(null);

  const usarSugestao = useCallback((texto: string) => {
    composerRef.current?.inserir(texto);
    composerRef.current?.focar();
  }, []);

  const arraste = useArrastoDeSugestao(usarSugestao);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [mensagensNaTela.length]);

  return (
    // Sem `mx-auto`/`max-w`: em tela larga isso centralizava as duas colunas
    // e deixava um vão vazio grande entre o menu lateral e a lista de
    // conversas. Agora a lista encosta no menu e a conversa ocupa o resto.
    <main className="flex w-full flex-1 flex-col pb-nav lg:h-full lg:flex-row lg:overflow-hidden lg:pb-0">
      {/* Conversation list */}
      <section
        className={cn(
          "flex w-full flex-col border-border lg:w-[340px] lg:shrink-0 lg:border-r",
          conversationId && "hidden lg:flex",
        )}
      >
        <header className="px-4 pb-3 pt-6 sm:px-6 lg:px-5 lg:pt-7">
          <h1 className="flex items-center gap-2.5 text-2xl font-semibold">Conversas</h1>
          <div className="mt-0.5">
            <WhatsappStatusBadge unidade={numero} />
          </div>
          {numeros.length > 1 && (
            <div
              role="tablist"
              aria-label="Número do WhatsApp"
              className="mt-4 flex gap-1 rounded-xl bg-muted p-1"
            >
              {numeros.map((n) => (
                <button
                  key={n.unidade ?? "principal"}
                  type="button"
                  role="tab"
                  aria-selected={n.unidade === numero}
                  onClick={() => n.unidade !== numero && trocarNumero(n.unidade)}
                  className={cn(
                    "press flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium lg:h-9",
                    n.unidade === numero
                      ? "bg-white text-foreground shadow-soft"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="truncate">{n.nome}</span>
                  {n.naoLidas > 0 && (
                    <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-gradient-primary px-1.5 text-3xs font-bold text-white">
                      {n.naoLidas}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          <div className="relative mt-4">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-11 rounded-xl bg-white pl-11 shadow-soft"
              placeholder="Buscar conversa"
            />
          </div>

          <div className="mt-3">
            <FiltrosDaConversa
              filtros={filtros}
              onFiltros={setFiltros}
              ordem={ordem}
              onOrdem={trocarOrdem}
              tags={tagsQuery.data ?? []}
              etapas={pipelineStages}
              quantidade={grupos.length}
              total={todosOsGrupos.length}
            />
          </div>
          {/* O status em si já aparece no indicador acima — aqui só o
              caminho pra resolver, sem repetir o texto. */}
          {!connected && (
            <p className="mt-3 text-xs text-muted-foreground">
              <Link
                to="/atendimentos/conexao"
                className="underline underline-offset-2 hover:text-foreground"
              >
                Conecte pelo Dashboard
              </Link>{" "}
              para ver as conversas aqui.
            </p>
          )}
        </header>

        <div className="flex-1 min-w-0 overflow-y-auto overflow-x-clip px-2 pb-4 lg:px-2">
          {/* Três vazios diferentes, e dizer qual é o certo importa: "nada
              encontrado" numa caixa que tem 200 conversas escondidas por um
              filtro faz a pessoa achar que perdeu as conversas. */}
          {grupos.length === 0 && (
            <div className="grid min-h-40 place-items-center gap-2 px-6 text-center">
              <p className="text-sm text-muted-foreground">
                {conversations.length === 0
                  ? "Nenhuma conversa ainda."
                  : todosOsGrupos.length === 0
                    ? "Nada encontrado."
                    : "Nenhuma conversa neste recorte."}
              </p>
              {todosOsGrupos.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFiltros({ ...FILTROS_VAZIOS, busca: filtros.busca })}
                  className="press rounded-lg px-2 py-1 text-xs font-medium text-primary hover:bg-muted"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          )}
          {grupos.map((g) => {
            const row = g.principal;
            const name = row.contactName ?? row.phone ?? "Contato";
            // A linha fica "acesa" pela conversa aberta, seja ela a principal
            // ou uma das antigas do mesmo número — um link antigo ainda aponta
            // para uma delas, e sem isto a marca de onde a pessoa está sumiria.
            const ativo =
              row.id === conversationId || g.outras.some((o) => o.id === conversationId);
            return (
              <div key={g.chave}>
                <button
                  type="button"
                  onClick={() => selectConversation(row)}
                  className={cn(
                    "press flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left",
                    ativo ? "bg-foreground text-white" : "hover:bg-white active:bg-white",
                  )}
                >
                  <span className="relative shrink-0">
                    <FotoDoContato
                      nome={name}
                      url={row.avatarUrl}
                      className={cn(
                        "h-11 w-11",
                        ativo ? "bg-white/15 text-white" : "bg-coral-soft text-coral",
                      )}
                    />
                    <SeloDeOrigem tipo={row.origem.tipo} manual={row.origem.manual} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">{name}</span>
                      <span
                        className={cn(
                          "shrink-0 text-2xs",
                          ativo ? "text-white/70" : "text-muted-foreground",
                        )}
                      >
                        {formatTime(row.lastMessageAt)}
                      </span>
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "truncate text-xs",
                          ativo ? "text-white/70" : "text-muted-foreground",
                        )}
                      >
                        {row.lastMessagePreview ?? "—"}
                      </span>
                      {/* A soma do grupo, não só da principal: esconder a
                          contagem de uma conversa recolhida esconderia
                          justamente o aviso de que tem gente esperando. */}
                      {g.naoLidas > 0 && (
                        <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-gradient-primary px-1.5 text-3xs font-bold text-white">
                          {g.naoLidas}
                        </span>
                      )}
                    </span>
                  </span>
                </button>

                {/* Não há mais expansor de "mais N conversas".
                    Um número de WhatsApp é UMA conversa — é assim no celular
                    de quem escreveu, e a separação vinha do CRM (encerrar e
                    reabrir criava outra linha). Agora as mensagens de todas
                    elas aparecem juntas na thread, então não há o que expandir
                    nem histórico a perder. */}
              </div>
            );
          })}
        </div>
      </section>

      {/* Thread */}
      {/* No celular, com uma conversa aberta, a seção tem a altura da tela
          menos a ilha de baixo: só as mensagens rolam, e o campo de escrever
          fica fixo logo acima da ilha. Antes a página inteira rolava e o
          campo ia parar no fim de tudo (23/10). */}
      <section
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          !conversationId && "hidden lg:flex",
          conversationId &&
            "max-lg:h-[calc(100dvh-96px-env(safe-area-inset-bottom))] max-lg:flex-none max-lg:overflow-hidden",
        )}
      >
        {!selected ? (
          <div className="hidden flex-1 items-center justify-center lg:flex">
            <p className="text-sm text-muted-foreground">
              Selecione uma conversa para ver as mensagens.
            </p>
          </div>
        ) : (
          <>
            {/* Uma linha. No celular, tag, etapa e desfecho viram ÍCONES: com
                rótulo, espremiam o nome até sumir; em duas linhas, o topo
                ficou grande demais (23/10). O nome é o que fica por extenso. */}
            <header className="flex items-center gap-2 border-b border-border bg-white/70 px-3 py-2.5 sm:px-6 lg:gap-3 lg:px-6 lg:py-3">
              <button
                type="button"
                onClick={() => navigate({ search: { conversationId: undefined } })}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-muted lg:hidden"
                aria-label="Voltar"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              {/* O nome inteiro é o gatilho do painel — é onde a mão vai, e é
                  onde o sistema de referência colocou. O ícone à direita existe
                  para quem procura o controle onde ele costuma estar, e para
                  dar um alvo de toque próprio no celular. */}
              <button
                type="button"
                onClick={ehTelaLarga ? undefined : alternarPainel}
                // Em tela larga o painel já está aberto: o clique não teria
                // efeito visível, mas gravaria a preferência em silêncio — e
                // a pessoa sentiria isso depois, no celular, com a gaveta
                // abrindo sozinha sem ela ter pedido.
                aria-expanded={ehTelaLarga ? undefined : painelAberto}
                aria-label="Ver o perfil do contato"
                className={cn(
                  "press flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-1 pr-2 text-left",
                  !ehTelaLarga && "hover:bg-muted/60",
                )}
              >
                <FotoDoContato
                  nome={selected.contactName ?? selected.phone ?? "Contato"}
                  url={selected.avatarUrl}
                  className="h-10 w-10 shrink-0 bg-coral-soft text-coral"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">
                    {selected.contactName ?? selected.phone ?? "Contato"}
                  </span>
                  {selected.contactName && selected.phone && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {selected.phone}
                    </span>
                  )}
                </span>
              </button>

              {/* `xl:hidden`: em tela larga o painel está sempre aberto, e um
                  botão que não muda nada é pior do que botão nenhum. */}
              <button
                type="button"
                onClick={alternarPainel}
                aria-expanded={painelAberto}
                aria-label={painelAberto ? "Fechar o perfil" : "Abrir o perfil"}
                className={cn(
                  "press grid h-9 w-9 shrink-0 place-items-center rounded-xl transition-colors xl:hidden",
                  painelAberto
                    ? "bg-foreground text-white"
                    : "text-muted-foreground hover:bg-muted",
                )}
              >
                <PanelRight className="h-4 w-4" />
              </button>
              {/* Tags ficam FORA do bloco do funil: elas não dependem de o
                  pipeline estar configurado, e uma clínica que nunca conectou o
                  CRM continua podendo categorizar quem fala com ela. */}
              <div className="flex shrink-0 items-center gap-1.5">
                <SeletorDeTags
                  alvo={{ crmContactId: selected.contactId ?? null }}
                  vazio="Tag"
                  compacto
                  iconeNoCelular
                  className="shrink-0"
                />
                <SeletorDeOrigem conversa={selected} />

                <div className="flex shrink-0 items-center gap-1.5">
                  {/* A etapa do funil de vendas — a mesma do Pipeline. */}
                  <EtapaDaConversa telefone={selected.phone ?? selected.id} />

                  {/* Etapa e desfecho são coisas diferentes: a etapa diz onde a
                      pessoa está, o desfecho diz como terminou. Marcar o
                      desfecho NÃO mexe na etapa nem cria card — sem card, a
                      negociação é gravada com a chave da própria conversa
                      (ver deal-key.ts), e a pessoa simplesmente não aparece no
                      board. */}
                  {chaveDoDesfecho && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          data-desfecho=""
                          aria-label={DEAL_STATUS_LABEL[dealStatus]}
                          className={cn(
                            "flex h-8 shrink-0 items-center gap-1.5 rounded-full border text-xs font-semibold max-lg:w-9 max-lg:justify-center lg:px-3",
                            dealStatus === "won" &&
                              "border-success/30 bg-success-soft text-success",
                            dealStatus === "lost" && "border-danger/30 bg-danger-soft text-danger",
                            dealStatus === "negotiating" && "border-border bg-white",
                          )}
                        >
                          {dealStatus === "won" && <Check className="h-4 w-4 lg:h-3.5 lg:w-3.5" />}
                          {dealStatus === "lost" && <X className="h-4 w-4 lg:h-3.5 lg:w-3.5" />}
                          {dealStatus === "negotiating" && (
                            <Hourglass className="h-4 w-4 lg:hidden" />
                          )}
                          <span className="max-lg:hidden">{DEAL_STATUS_LABEL[dealStatus]}</span>
                          <ChevronDown className="h-3.5 w-3.5 opacity-60 max-lg:hidden" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() => statusMutation.mutate({ status: "negotiating" })}
                        >
                          Em negociação
                        </DropdownMenuItem>
                        {/* Ganho não grava daqui: abre a confirmação, que pede
                            valor e data antes de mandar qualquer conversão. */}
                        <DropdownMenuItem onClick={() => setConfirmandoGanho(true)}>
                          Ganho
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setAskingLoss(true)}>
                          Perdido
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </div>
            </header>

            {/* Sem motivo, "perdido" não ensina nada depois — mesma exigência
                do funil, e o servidor recusa sem ele de qualquer jeito. */}
            {askingLoss && (
              <div className="space-y-2 border-b border-border bg-surface px-4 py-3 sm:px-6 lg:px-8">
                <p className="text-xs font-semibold text-foreground">Motivo da perda</p>
                <div className="flex flex-wrap gap-1.5">
                  {LOSS_REASONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setLossReason(r)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-2xs",
                        lossReason === r
                          ? "border-danger bg-danger-soft text-danger"
                          : "border-border bg-white",
                      )}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <Textarea
                  value={lossReason}
                  onChange={(e) => setLossReason(e.target.value)}
                  placeholder="Ou escreva o motivo"
                  className="min-h-14 bg-white"
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="premium"
                    disabled={!lossReason.trim() || statusMutation.isPending}
                    onClick={() => statusMutation.mutate({ status: "lost", reason: lossReason })}
                  >
                    Marcar como perdido
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setAskingLoss(false)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            )}

            <div
              ref={(el) => {
                scrollRef.current = el;
                arraste.registrarAlvo(el);
              }}
              className="flex-1 min-w-0 overflow-y-auto overflow-x-clip px-4 py-5 sm:px-6 lg:px-8"
            >
              {/* Sem `mx-auto`: centralizada, a coluna flutuava no meio da
                  tela e as mensagens recebidas ficavam longe do nome do
                  contato. Encostada à esquerda, a conversa acompanha o
                  cabeçalho. O limite de largura fica só pra linha não
                  esticar demais e ficar cansativa de ler. */}
              <div className="flex max-w-[760px] flex-col gap-2">
                {mensagensNaTela.map((m) => (
                  <div
                    key={m.id}
                    className={cn("flex", m.fromMe ? "justify-end" : "justify-start")}
                  >
                    <div
                      className={cn(
                        "max-w-[78%] rounded-2xl px-4 py-2.5 text-sm leading-6 shadow-soft",
                        m.isPrivate
                          ? "border border-warning/30 bg-warning-soft text-foreground"
                          : m.fromMe
                            ? "bg-gradient-primary text-white"
                            : "bg-white text-foreground",
                      )}
                    >
                      {m.isPrivate && (
                        <span className="mb-1 flex items-center gap-1 text-3xs font-semibold uppercase tracking-wide text-warning">
                          <StickyNote className="h-3 w-3" />
                          Nota interna
                        </span>
                      )}
                      {/* Anexo ANTES do texto: no WhatsApp a legenda vem
                          embaixo da foto, e é assim que o disparo com imagem
                          legendada chegou para quem recebeu. */}
                      {m.attachments.map((a) => (
                        <AnexoDaMensagem
                          key={a.id}
                          anexo={a}
                          messageId={m.id}
                          claro={m.fromMe && !m.isPrivate}
                        />
                      ))}
                      {m.figurinha && (
                        <UsarFigurinha messageId={m.id} claro={m.fromMe && !m.isPrivate} />
                      )}
                      {m.anuncio && <CartaoDoAnuncio anuncio={m.anuncio} />}
                      {m.transcricao && (
                        <p
                          className={cn(
                            "mt-1.5 max-w-56 text-xs italic leading-snug",
                            m.fromMe && !m.isPrivate ? "text-white/85" : "text-muted-foreground",
                          )}
                        >
                          “{m.transcricao}”
                        </p>
                      )}
                      {m.body && <p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p>}
                      <span
                        className={cn(
                          "mt-1 flex items-center justify-end gap-1 text-3xs",
                          m.fromMe && !m.isPrivate ? "text-white/70" : "text-muted-foreground",
                        )}
                      >
                        {formatTime(m.timestamp)}
                        {m.fromMe &&
                          !m.isPrivate &&
                          (m.pendente ? (
                            <Clock3 className="h-3 w-3" aria-label="Enviando" />
                          ) : (
                            <CheckCheck className="h-3 w-3" />
                          ))}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Em cima do composer, e não dentro do painel do perfil: é o
                instante em que quem atende decide se digita. A faixa só
                aparece quando há algo a fazer — conversa calada por alguém da
                equipe, ou dúvida esperando confirmação. */}
            <EstadoDaLuna conversationId={selected.id} />

            <ChatComposer
              ref={composerRef}
              value={draft}
              onChange={setDraft}
              onSend={enviar}
              // O campo já limpou e a bolha já está na conversa: travar o
              // botão até o servidor responder seria devolver a espera.
              isSending={false}
              isPrivate={isPrivate}
              onPrivateChange={setIsPrivate}
              attachments={attachments}
              onAttachmentsChange={setAttachments}
              conversationId={selected.id}
              contactId={selected.contactId}
              phone={selected.phone}
              contactName={selected.contactName}
              onScheduleAppointment={(preset) => {
                setPresetAgenda(preset ?? null);
                setAppointmentOpen(true);
              }}
            />
          </>
        )}
      </section>

      {/* ── O perfil do contato ─────────────────────────────────────────────
          Terceira coluna a partir de `xl`, e SEMPRE aberta ali: quem atende
          pelo computador usa este painel o tempo todo — é dele que saem a
          ficha, o financeiro e o funil da pessoa —, e ter de abri-lo a cada
          conversa transformava um dado que está sempre em uso num clique
          repetido. Por isso não há botão de fechar nesta coluna: fechá-la só
          devolveria 340px a uma conversa que já tem o resto da tela.

          Abaixo de `xl` não cabe: espremer a conversa para caber o painel
          destruiria justamente o que a pessoa está lendo. Lá ele vira gaveta,
          como as outras do sistema, e aí sim abre e fecha.

          `shrink-0` com largura fixa para a conversa ceder o espaço, e não o
          painel — num painel de 200px os cards de financeiro se empilham. */}
      {selected && (
        <aside className="hidden w-[340px] shrink-0 border-l border-border xl:flex">
          <PainelDoContato
            conversa={selected}
            chaveDoDesfecho={chaveDoDesfecho}
            chaveDasMensagens={chaveDasMensagens}
            onUsarSugestao={usarSugestao}
            onArrastarSugestao={arraste.start}
            className="w-full"
          />
        </aside>
      )}

      {selected && (
        <Drawer open={painelAberto && !ehTelaLarga} onOpenChange={(o) => !o && alternarPainel()}>
          <DrawerContent className="h-[88dvh] xl:hidden">
            {/* Exigido pelo Radix por baixo do vaul: sem título acessível o
                leitor de tela anuncia uma gaveta sem nome. Escondido porque o
                próprio painel já mostra "Perfil" no cabeçalho dele. */}
            <DrawerTitle className="sr-only">Perfil do contato</DrawerTitle>
            <PainelDoContato
              conversa={selected}
              chaveDoDesfecho={chaveDoDesfecho}
              chaveDasMensagens={chaveDasMensagens}
              onUsarSugestao={usarSugestao}
              onArrastarSugestao={arraste.start}
              className="min-h-0 flex-1"
            />
          </DrawerContent>
        </Drawer>
      )}

      {/* ── O fantasma da sugestão ────────────────────────────────────────
          Fora do fluxo e sem estado por quadro: quem escreve a posição é o
          `requestAnimationFrame` do hook, direto no nó. Re-renderizar a tela
          do chat a cada quadro travaria a rolagem da conversa.

          Quem pediu menos movimento não vê o fantasma — o texto ainda entra
          no composer ao soltar. */}
      {arraste.arrastando && !arraste.semAnimacao && (
        <div
          ref={arraste.fantasmaRef}
          aria-hidden
          className="pointer-events-none fixed left-0 top-0 z-50 w-[280px] will-change-transform"
        >
          <p
            className={cn(
              "line-clamp-3 rounded-2xl bg-success-soft p-3.5 text-sm leading-6 shadow-4",
              "ring-1 transition-shadow",
              arraste.sobreAConversa ? "ring-2 ring-success" : "ring-success/15",
            )}
          >
            {arraste.arrastando}
          </p>
        </div>
      )}

      {/* Mesmo formulário e mesma gravação da Agenda — um agendamento feito
          aqui aparece lá igual a qualquer outro. O nome do contato do
          WhatsApp entra como sugestão de paciente; quem agenda confirma ou
          troca pelo cadastro certo. */}
      {selected && (
        <AppointmentDrawer
          open={appointmentOpen}
          defaultDate={presetAgenda?.date}
          defaultTime={presetAgenda?.time ?? null}
          catalog={agendaCatalog}
          origin={`Agendamento a partir da conversa de WhatsApp com ${
            selected.contactName ?? selected.phone ?? "este contato"
          }.`}
          defaultPatient={selected.contactName ? { id: "", name: selected.contactName } : null}
          contact={{
            name: selected.contactName,
            phone: selected.phone,
            crmContactId: selected.contactId,
          }}
          isSaving={saveAppointment.isPending}
          onClose={() => setAppointmentOpen(false)}
          onSave={(data, opcoes) =>
            saveAppointment.mutate({
              data,
              contact: {
                phone: selected.phone,
                crmContactId: selected.contactId,
              },
              nome: opcoes?.nome,
              retornoEm: opcoes?.retornoEm,
              pagamentoRecebido: opcoes?.pagamentoRecebido,
              indicadoPor: opcoes?.indicadoPor,
            })
          }
        />
      )}

      <ConfirmarGanho
        open={confirmandoGanho}
        contactName={selected?.contactName ?? selected?.phone ?? "Contato"}
        phone={selected?.phone ?? null}
        valorSugerido={currentDeal?.value ?? null}
        isPending={ganhoMutation.isPending}
        units={units}
        isAdmin={isAdmin}
        unitIdInicial={selected ? unidadeDaConversa(selected.id, units) : selectedUnitId}
        onOpenChange={(o) => !o && setConfirmandoGanho(false)}
        onConfirm={(dados) => ganhoMutation.mutate(dados)}
      />
    </main>
  );
}
