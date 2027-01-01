import { menuOcultavelDaRota, podeVerArea } from "@/lib/auth/niveis-de-acesso";
import { AvisoDaConexao } from "@/components/atendimentos/AvisoDaConexao";
import { AvisoDePedidoDeHorario } from "@/components/layout/AvisoDePedidoDeHorario";
import { FaixaDeVisita } from "@/components/plataforma/FaixaDeVisita";
import {
  Building2,
  Home,
  Users,
  LogOut,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  MoreHorizontal,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { souDaPlataforma } from "@/lib/plataforma/plataforma.functions";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMobileFab } from "@/components/finance/mobile-fab-context";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { UnitSwitcher } from "@/components/settings/UnitSwitcher";
import { useUnitSelection } from "@/lib/settings/unit-context";
import { supabase } from "@/integrations/supabase/client";
import { CabecalhoDeSecao } from "@/components/layout/CabecalhoDeSecao";
import { ItemDeMenu } from "@/components/layout/ItemDeMenu";
import { BotaoDaIlha, LinkDaIlha } from "@/components/layout/ItemDaIlha";
import { PilulaDaIlha } from "@/components/layout/PilulaDaIlha";
import { IlhaDoMais } from "@/components/layout/IlhaDoMais";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  ACOES_DA_AGENDA,
  ITENS_ATENDIMENTOS,
  ITENS_FINANCEIRO,
  MODULOS,
  SUBMENUS,
  doNivel,
  navegaveis,
  type ItemDoMenu,
} from "@/components/layout/destinos";

// As listas de destino (módulos, itens do financeiro, itens de atendimentos e
// os grupos da gaveta "Mais") moravam aqui, cada uma declarada por conta
// própria. Agora vêm de `destinos.ts` — ver o comentário de lá sobre o ícone da
// Agenda, que era o sintoma visível dessa duplicação.

const FINANCE_PATHS = new Set(ITENS_FINANCEIRO.map((i) => i.to));
const isPatientsPath = (pathname: string) =>
  pathname === "/pacientes" || pathname.startsWith("/pacientes/");
const isSettingsPath = (pathname: string) => pathname.startsWith("/configuracoes");
const isAtendimentosPath = (pathname: string) =>
  pathname === "/atendimentos" || pathname.startsWith("/atendimentos/");
/** Quantos destinos a ilha do celular mostra antes do botão "Mais".
 *
 *  É um TETO, não uma contagem: as listas de destino podem crescer à vontade
 *  que a barra continua com cinco colunas. Foi por falta desse teto que ela
 *  chegou a seis, com os rótulos colados. */
const MAX_DESTINOS_DA_ILHA = 4;

const STORAGE_KEY = "sidebar-collapsed";

export function Sidebar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // Dois estados, uma largura.
  //
  // `fixado` é a escolha por clique, que persiste; `espiando` é a abertura por
  // hover, que retrai sozinha. São separados de propósito — só o que muda é a
  // persistência —, e a largura sai de qualquer um dos dois estar ativo.
  const [fixado, setFixado] = useState(false);
  const [espiando, setEspiando] = useState(false);
  const aberto = fixado || espiando;
  // O foco volta para o botão que abriu, e não some no começo da página.
  const recolherRef = useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const fabCtx = useMobileFab();
  const fab = fabCtx?.fab ?? null;
  const handlers = fabCtx?.handlers ?? {};
  const { isAdmin, nivel, acessosExtras, recursos, units } = useUnitSelection();

  // O menu passa a mostrar só o que o nível alcança. Até 20/10 todo mundo via
  // tudo — a recepção abria o faturamento da clínica pelo menu lateral. Ver
  // `niveis-de-acesso.ts`.
  const soVoce = (rota: string) => {
    const menu = menuOcultavelDaRota(rota);
    return !!menu && !!recursos?.soVoce?.includes(menu);
  };
  const modulos = useMemo(
    () => doNivel(MODULOS, nivel, recursos, acessosExtras),
    [nivel, recursos, acessosExtras],
  );
  // O painel de todos os consultórios: só para quem administra a plataforma.
  const perguntarPlataforma = useServerFn(souDaPlataforma);
  const { data: daPlataforma = false } = useQuery({
    queryKey: ["sou-da-plataforma"],
    queryFn: () => perguntarPlataforma(),
    staleTime: Infinity,
    retry: false,
  });

  const collapsed = !aberto;

  const inFinance = useMemo(() => FINANCE_PATHS.has(pathname), [pathname]);
  const inAgenda = useMemo(() => pathname === "/agenda", [pathname]);
  const inPatients = useMemo(() => isPatientsPath(pathname), [pathname]);
  const inSettings = useMemo(() => isSettingsPath(pathname), [pathname]);
  const inAtendimentos = useMemo(() => isAtendimentosPath(pathname), [pathname]);
  const inInteligencia = pathname === "/inteligencia" || pathname.startsWith("/inteligencia/");

  // Qual seção o menu mostra é DERIVADO da rota, não guardado em estado e
  // sincronizado por efeito. O efeito rodava depois da pintura, então trocar de
  // página desenhava um quadro com a seção anterior antes de se corrigir — é
  // parte do "abre errado e depois arruma".
  //
  // Só existe submenu para módulo com mais de uma página. A Agenda tinha um
  // submenu de UM item: entrar nela trocava a lista de módulos por "‹ Módulos"
  // + "AGENDA" + um link para a própria Agenda. Era isso que empurrava o rótulo
  // uma linha para baixo, sem entregar navegação nenhuma em troca.
  const secaoDaRota = inFinance
    ? "financeiro"
    : inAtendimentos
      ? "atendimentos"
      : inInteligencia
        ? "inteligencia"
        : null;

  // O "‹ Módulos" é um desvio momentâneo: vale enquanto a pessoa não sai da
  // seção. Guardar a rota em que o desvio foi pedido (e não um booleano) é o
  // que faz ele expirar sozinho ao navegar, sem nenhum efeito para limpá-lo.
  const [rotaDoDesvio, setRotaDoDesvio] = useState<string | null>(null);
  const setVoltouAosModulos = (v: boolean) => setRotaDoDesvio(v ? pathname : null);
  const submenuDaRota = rotaDoDesvio === pathname || !secaoDaRota ? null : SUBMENUS[secaoDaRota];
  const itensDoSubmenu = submenuDaRota
    ? doNivel(submenuDaRota.itens, nivel, recursos, acessosExtras)
    : [];
  // A sócia só tem o Chat em Atendimentos: um submenu de um item não diz nada.
  const submenu =
    submenuDaRota && itensDoSubmenu.length > 1 ? { ...submenuDaRota, itens: itensDoSubmenu } : null;
  const atendimentosInteiro = podeVerArea(nivel, "atendimentos", recursos, acessosExtras);

  // Duas leituras de "ativo", porque a pergunta é diferente em cada lista.
  //
  // Na lista de MÓDULOS, "Financeiro" está ativo em qualquer tela financeira —
  // é o módulo inteiro que está aceso. Já DENTRO do módulo, "Visão Geral" só
  // acende na Visão Geral, senão o submenu inteiro apareceria aceso de uma vez.
  const moduloAtivo = (destino: ItemDoMenu) => {
    if (destino.to === "/pacientes") return inPatients;
    if (destino.to === "/configuracoes") return inSettings;
    if (destino.to === "/atendimentos") return inAtendimentos;
    if (destino.to === "/financeiro") return inFinance;
    if (destino.to === "/inteligencia") return inInteligencia;
    return pathname === destino.to;
  };
  const itemAtivo = (destino: ItemDoMenu) =>
    destino.to === "/atendimentos" || destino.to === "/financeiro"
      ? pathname === destino.to
      : pathname === destino.to || pathname.startsWith(`${destino.to}/`);

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored !== null) setFixado(stored === "false");
    setMounted(true);
  }, []);

  useEffect(() => {
    // Guarda o estado FIXADO, não o visível: senão passar o mouse por cima
    // faria o app "lembrar" de um menu aberto que ninguém pediu para abrir.
    if (mounted) localStorage.setItem(STORAGE_KEY, String(!fixado));
  }, [fixado, mounted]);

  // Logged-in user info
  const [userName, setUserName] = useState<string>("Conta");
  const [userInitial, setUserInitial] = useState<string>("N");
  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      const meta = (data.user?.user_metadata ?? {}) as { full_name?: string };
      const name = meta.full_name || data.user?.email?.split("@")[0] || "Conta";
      setUserName(name);
      setUserInitial(name.charAt(0).toLocaleUpperCase("pt-BR"));
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      const meta = (session?.user?.user_metadata ?? {}) as { full_name?: string };
      const name = meta.full_name || session?.user?.email?.split("@")[0] || "Conta";
      setUserName(name);
      setUserInitial(name.charAt(0).toLocaleUpperCase("pt-BR"));
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Era "Administrador" cravado para todo mundo, inclusive para quem não é.
  const papel = isAdmin ? "Administrador" : "Equipe";

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    toast.success("Sessão encerrada.");
    navigate({ to: "/auth", replace: true });
  };

  // As ações da conta: ícones com o nome na dica. A unidade só para quem
  // administra mais de uma; Consultórios só para quem é da plataforma.
  const acaoDaConta =
    "press grid h-9 w-9 place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
  const comDica = (rotulo: string, gatilho: React.ReactNode) => (
    <Tooltip>
      <TooltipTrigger asChild>{gatilho}</TooltipTrigger>
      <TooltipContent side="top" className="font-medium">
        {rotulo}
      </TooltipContent>
    </Tooltip>
  );
  const cartaoDaConta = (
    <div className="rounded-2xl border border-border/60 bg-surface-subtle/70 p-3">
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border bg-surface-muted text-xs font-semibold">
          {userInitial}
        </span>
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-sm font-medium text-foreground">{userName}</span>
          <span className="truncate text-2xs text-muted-foreground">{papel}</span>
        </span>
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2">
        {isAdmin && units.length > 1 && <UnitSwitcher collapsed icone />}
        {daPlataforma &&
          comDica(
            "Consultórios",
            <Link
              to="/plataforma"
              className={cn(
                acaoDaConta,
                pathname.startsWith("/plataforma") && "bg-surface-muted text-foreground",
              )}
              aria-label="Consultórios"
            >
              <Building2 className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </Link>,
          )}
        {/* Aparência para todo nível: quem não administra não vê
            Configurações, e a cor é dela também. */}
        {comDica(
          "Aparência",
          <Link to="/configuracoes/aparencia" className={acaoDaConta} aria-label="Aparência">
            <Palette className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </Link>,
        )}
        {comDica(
          "Sair",
          <button type="button" onClick={handleSignOut} className={acaoDaConta} aria-label="Sair">
            <LogOut className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>,
        )}
      </div>
    </div>
  );

  return (
    <TooltipProvider delayDuration={150}>
      <AvisoDaConexao />
      {nivel !== "dentist" && <AvisoDePedidoDeHorario />}
      <FaixaDeVisita />
      {/* Espaçador no fluxo.
          A ilha em si é `fixed`, mas alguma coisa precisa reservar o lugar
          dela — senão o conteúdo passa por baixo do vidro. Reservar aqui, e
          não com padding em cada tela, é o que permite as 25 rotas ficarem
          como estão: elas continuam sendo `flex` com a navegação de primeiro
          filho, e nem sabem que a navegação passou a flutuar.

          A largura é ilha + respiro da borda + ar até o conteúdo, e transiciona
          junto com a ilha, no mesmo tempo e na mesma curva, para as duas se
          moverem como uma coisa só. */}
      <div
        aria-hidden="true"
        className="hidden lg:block shrink-0 transition-[width] duration-[320ms] ease-spring"
        style={{
          width: collapsed
            ? "calc(var(--nav-gutter) + var(--nav-collapsed) + var(--nav-gap))"
            : "calc(var(--nav-gutter) + var(--nav-expanded) + var(--nav-gap))",
        }}
      />
      <aside
        id="menu-principal"
        aria-label="Navegação principal"
        onKeyDown={(e) => {
          // Escape recolhe quando o foco está dentro da navegação — o mesmo
          // gesto de fechar de qualquer painel. Limpa OS DOIS estados: zerar
          // só o fixado faria o Escape parecer inerte, com o menu seguindo
          // aberto pelo hover.
          if (e.key === "Escape" && aberto) {
            setFixado(false);
            setEspiando(false);
            recolherRef.current?.focus();
          }
        }}
        onPointerEnter={(e) => {
          // Exclui o toque, em vez de exigir mouse: `pointerType === "mouse"`
          // falha fechado em qualquer ambiente que não reporte o tipo, e caneta
          // também paira de verdade. No toque, `pointerenter` chega junto com o
          // toque no destino — sem esta guarda o menu pisca aberto a cada toque.
          if (e.pointerType !== "touch") setEspiando(true);
        }}
        // Sem guarda nenhuma na saída: um `enter` sem o `leave` correspondente
        // deixaria a ilha aberta para sempre.
        onPointerLeave={() => setEspiando(false)}
        // Foco entrando na ilha revela os rótulos do mesmo jeito que o hover —
        // rótulo que só o mouse alcança é rótulo que parte das pessoas nunca lê.
        onFocus={() => setEspiando(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEspiando(false);
        }}
        className={cn(
          "nav-island hidden lg:flex flex-col gap-6 py-5 glass-island",
          // `top` e `bottom` pareados, nunca `height: 100vh`: no celular a
          // altura da janela muda quando a barra de endereço some, e `100vh`
          // transborda a tela.
          "fixed left-[var(--nav-gutter)] top-[var(--nav-gutter)] bottom-[var(--nav-gutter)] z-40",
          "rounded-3xl transition-[width] duration-[320ms] ease-spring",
          collapsed ? "items-center px-2" : "items-stretch px-3",
        )}
        style={{ width: collapsed ? "var(--nav-collapsed)" : "var(--nav-expanded)" }}
      >
        {/* Marca + alternar.
            A marca fica ancorada na mesma posição x nos dois estados — é o que
            evita a sensação de que a ilha inteira pulou ao expandir. */}
        <div
          className={cn(
            "flex items-center",
            collapsed ? "flex-col gap-2" : "relative justify-center",
          )}
        >
          {/* O logo no lugar do "N" num quadrado. Recolhido, só o NŌS: o
              "Conecta" a 44px de largura vira um risco. Aberto, o logo
              inteiro, que já diz o nome — o texto ao lado saiu. */}
          {/* Aberto, o logo fica no centro da ilha e o botão de recolher sai do
              fluxo, preso à direita — senão o botão empurraria o logo para a
              esquerda. */}
          <div className={cn("flex items-center", collapsed && "flex-col")}>
            {collapsed ? (
              <span
                className="marca-nos-simbolo w-11 shrink-0 text-foreground"
                role="img"
                aria-label="NÓS Conecta"
              />
            ) : (
              <span
                className="marca-nos w-[104px] shrink-0 text-foreground"
                role="img"
                aria-label="NÓS Conecta"
              />
            )}
          </div>
          {/* Rótulo e ícone seguem o FIXADO, não o estado visível: seguindo o
              visível, mudariam sozinhos enquanto o mouse passa por cima, e o
              botão diria "recolher" sem que ninguém tenha aberto nada. */}
          <button
            ref={recolherRef}
            type="button"
            onClick={() => setFixado((v) => !v)}
            aria-expanded={aberto}
            aria-controls="menu-principal"
            className={cn(
              "h-9 w-9 grid place-items-center rounded-md text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              !collapsed && "absolute right-0 top-1/2 -translate-y-1/2",
            )}
            aria-label={fixado ? "Recolher menu" : "Manter menu aberto"}
          >
            {fixado ? (
              <PanelLeftClose className="h-[16px] w-[16px]" strokeWidth={1.75} />
            ) : (
              <PanelLeftOpen className="h-[16px] w-[16px]" strokeWidth={1.75} />
            )}
          </button>
        </div>

        {/* Nav */}
        <nav
          className={cn(
            // `min-h-0` + rolagem própria: sem os dois, uma lista longa empurra
            // o rodapé (unidade, conta, sair) para fora da ilha em vez de rolar.
            "flex-1 flex flex-col gap-1.5 min-h-0 overflow-y-auto scrollbar-none",
            collapsed ? "items-center" : "items-stretch",
          )}
        >
          {/* Uma vista, um cabeçalho, uma lista.
              Antes havia quatro blocos escritos à mão aqui, com o botão
              "voltar" repetido palavra por palavra em três deles — e foi assim
              que o ícone da Agenda acabou sendo `Calendar` na lista de módulos
              e `CalendarDays` dentro do módulo. */}
          <CabecalhoDeSecao
            titulo={submenu ? submenu.titulo : "Módulos"}
            collapsed={collapsed}
            onVoltar={submenu ? () => setVoltouAosModulos(true) : undefined}
          />

          {(submenu ? submenu.itens : modulos.filter((m) => !soVoce(m.to))).map((destino) => (
            <div key={destino.to}>
              <ItemDeMenu
                destino={destino}
                ativo={submenu ? itemAtivo(destino) : moduloAtivo(destino)}
                collapsed={collapsed}
              />
            </div>
          ))}

          {/* A plataforma dentro da conta de um cliente: os módulos que estão
              escondidos para ele ficam à parte, para não haver dúvida de que
              só ela os vê. */}
          {!submenu && modulos.some((m) => soVoce(m.to)) && (
            <>
              <div
                className={cn(
                  "mt-3 border-t border-border/60 pt-3",
                  !collapsed &&
                    "px-3 text-3xs font-semibold uppercase tracking-[0.06em] text-muted-foreground",
                )}
                title="Escondidos para este consultório. Só você vê."
              >
                {!collapsed && "Outros · só você vê"}
              </div>
              {modulos
                .filter((m) => soVoce(m.to))
                .map((destino) => (
                  <div key={destino.to}>
                    <ItemDeMenu
                      destino={destino}
                      ativo={moduloAtivo(destino)}
                      collapsed={collapsed}
                    />
                  </div>
                ))}
            </>
          )}
        </nav>

        {/* ── O cartão da conta ────────────────────────────────────────────
            Uma peça só no pé do menu, no lugar de quatro linhas soltas
            (pedido de 30/10): quem está logado em cima, e as ações da conta
            numa fileira de ícones embaixo. Com o menu recolhido, só o avatar,
            que abre o mesmo cartão. */}
        <div className={cn("mt-auto", collapsed && "flex justify-center")}>
          {collapsed ? (
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="press grid h-10 w-10 place-items-center rounded-full border border-border bg-surface-muted text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  aria-label={`${userName} · ${papel}`}
                >
                  {userInitial}
                </button>
              </PopoverTrigger>
              <PopoverContent side="right" align="end" className="w-64 rounded-2xl p-0">
                {cartaoDaConta}
              </PopoverContent>
            </Popover>
          ) : (
            cartaoDaConta
          )}
        </div>
      </aside>

      {/* Ilha inferior do celular.
          Uma peça só. Antes havia três blocos escritos à mão aqui — o do
          financeiro, o da agenda e o de início/pacientes/configurações — e eles
          tinham divergido em tudo que dá para perceber usando: transição,
          estado ativo e, principalmente, a largura de cada item. */}
      <nav
        aria-label="Navegação"
        className="nav-island-mobile lg:hidden fixed z-50 flex items-center justify-center material-bar"
        style={{
          left: 16,
          right: 16,
          // O marginBottom com env() abaixo era inerte até o viewport-fit=cover
          // entrar; agora ele vale de verdade. Em aparelho com barra de gestos
          // o inset já afasta o suficiente, então o respiro fixo cai de 14 para
          // 8 e a ilha não descola demais da borda.
          // Presa pelo TOPO, numa altura que não muda (30/12). Presa pelo pé,
          // ela acompanhava a barra do Safari: a página rolava, a barra
          // encolhia, e a ilha subia e descia embaixo do dedo. `100svh` é a
          // altura da tela com a barra aberta — a menor —, então a ilha fica
          // parada no mesmo lugar o tempo todo. Onde `svh` não existe, vale o
          // `bottom` de sempre (o `top` inválido é ignorado).
          bottom: 8,
          top: "calc(100svh - 68px - 8px - env(safe-area-inset-bottom))",
          height: 68,
          borderRadius: "var(--radius-island)",
          // O fundo vem do utilitário `material-bar` (vidro fosco, com volta
          // para superfície sólida quando o sistema pede menos transparência).
          boxShadow: "var(--shadow-3)",
          border: "1px solid var(--border)",
          paddingLeft: 6,
          paddingRight: 6,
          // 2px não era separação nenhuma entre um rótulo e o seguinte.
          gap: 6,
          marginBottom: "env(safe-area-inset-bottom)",
        }}
      >
        {/* Primeiro filho da <nav> de propósito: ela é `fixed`, então serve de
            referência para o posicionamento absoluto da pílula, e vir antes
            dos itens a deixa por baixo deles. */}
        <PilulaDaIlha
          chave={pathname}
          variante={
            inAgenda
              ? "agenda"
              : inFinance
                ? "financeiro"
                : inAtendimentos
                  ? "atendimentos"
                  : "modulos"
          }
        />
        {(() => {
          const fabAtivo = !!fab;
          const botaoFab = (
            <button
              type="button"
              onClick={() => fab?.onClick()}
              disabled={!fabAtivo}
              aria-label={fab?.label ?? "Adicionar"}
              // O deslocamento saiu do style inline e virou classe: inline
              // vence classe, e sem isso o `:active` não conseguiria compor a
              // escala com o translate.
              // `shadow-elev` (um degrau acima) para o botão ler como flutuando sobre a
              // barra; no toque ele desce para `shadow-1` junto com a escala.
              className="press-fab bg-gradient-primary shadow-elev"
              style={{
                width: 56,
                height: 56,
                borderRadius: 9999,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "white",
                flexShrink: 0,
                border: "4px solid white",
                opacity: fabAtivo ? 1 : 0.4,
              }}
            >
              <Plus style={{ width: 26, height: 26 }} strokeWidth={2.5} />
            </button>
          );

          // Agenda: duas ações da própria tela, com o "+" no meio.
          //
          // A FORMA vem de `destinos.ts`, não da página. Antes a página
          // registrava rótulo, ícone e ação juntos ao montar — e a ilha também
          // é desenhada durante o carregamento da rota, quando a página ainda
          // não montou. A lista chegava vazia e sobrava só o "+", encostado na
          // borda esquerda pelo `justify-between`. Era a tela errada que
          // aparecia antes da certa.
          if (inAgenda) {
            const [esquerda, direita] = [ACOES_DA_AGENDA[0], ACOES_DA_AGENDA[1]];
            // "Início" na ponta, como nas outras telas: sem o botão de casa no
            // canto, a agenda tinha ficado sem caminho de volta (23/10).
            return (
              <>
                <LinkDaIlha to="/inicio" label="Início" icon={Home} ativo={false} />
                <BotaoDaIlha
                  label={esquerda.label}
                  icon={esquerda.icon}
                  onClick={handlers[esquerda.id]}
                />
                {botaoFab}
                <BotaoDaIlha
                  label={direita.label}
                  icon={direita.icon}
                  onClick={handlers[direita.id]}
                />
                <LinkDaIlha to="/pacientes" label="Pacientes" icon={Users} ativo={false} />
              </>
            );
          }

          // Dentro de um módulo com submenu, a barra mostra o submenu — espelha
          // o que a ilha do desktop faz. Fora dele, mostra os módulos.
          if (inFinance) {
            const itens = ITENS_FINANCEIRO.filter((i) => !i.placeholder);
            return (
              <>
                {itens.slice(0, 2).map((d) => (
                  <LinkDaIlha
                    key={d.to}
                    to={d.to}
                    label={d.label}
                    icon={d.icon}
                    ativo={itemAtivo(d)}
                  />
                ))}
                {botaoFab}
                {itens.slice(2).map((d) => (
                  <LinkDaIlha
                    key={d.to}
                    to={d.to}
                    label={d.label}
                    icon={d.icon}
                    ativo={itemAtivo(d)}
                  />
                ))}
              </>
            );
          }

          // Quatro destinos + "Mais" = cinco colunas, o teto do iPhone.
          //
          // Eram seis: em 360px cada coluna ficava com 51px e o único respiro
          // entre "Campanhas" e "Automação" era o gap de 2px da barra — os
          // rótulos encostavam um no outro. Quem sai continua na gaveta
          // "Mais", que já lista as duas listas inteiras (GRUPOS_DO_MAIS).
          const itens = doNivel(
            inAtendimentos && atendimentosInteiro
              ? ITENS_ATENDIMENTOS
              : atendimentosInteiro || !podeVerArea(nivel, "conversas", recursos, acessosExtras)
                ? MODULOS.filter((m) => m.to !== "/configuracoes" && m.to !== "/atendimentos")
                : // Quem só tem o chat: ele fica na barra, e não escondido no "Mais".
                  [
                    ...MODULOS.filter((m) => ["/inicio", "/agenda", "/pacientes"].includes(m.to)),
                    ITENS_ATENDIMENTOS[0],
                  ],
            nivel,
            recursos,
            acessosExtras,
          ).slice(0, MAX_DESTINOS_DA_ILHA);
          return (
            <>
              {itens.map((d) => (
                <LinkDaIlha
                  key={d.to}
                  to={d.to}
                  label={d.label}
                  icon={d.icon}
                  ativo={inAtendimentos ? itemAtivo(d) : moduloAtivo(d)}
                />
              ))}
              {/* O gatilho fica DENTRO da barra: é dele que a ilha nasce, e
                  é ele que o Radix mede para ancorá-la. */}
              <Popover open={moreOpen} onOpenChange={setMoreOpen}>
                <PopoverTrigger asChild>
                  {/* Sem `ativo`: "ativo" aqui quer dizer "é esta a tela em que você
                      está", e é o que a pílula persegue. Pintar o "Mais" de coral
                      com a ilha aberta tiraria o realce da tela de verdade e
                      diria uma coisa que não é. A ilha logo acima já é o retorno
                      de que o menu abriu. */}
                  <BotaoDaIlha label="Mais" icon={MoreHorizontal} habilitado />
                </PopoverTrigger>
                <IlhaDoMais pathname={pathname} aoNavegar={() => setMoreOpen(false)} />
              </Popover>
            </>
          );
        })()}
      </nav>

      {/* Mobile top-right home button.
          Escondido em Atendimentos: ele é `fixed` e caía em cima do
          cabeçalho da conversa, colidindo com o seletor de etapa do
          pipeline. Não se perde navegação — a barra inferior já mostra
          "Início" nessas telas. */}
      <Link
        to="/inicio"
        className={cn(
          // Desligado na varredura de 23/10: a barra de baixo já tem "Início", e
          // o botão era um segundo caminho para o mesmo lugar ocupando o canto
          // de todas as telas. Fica no código para voltar se alguma tela sem
          // barra precisar dele.
          "hidden",
        )}
        style={{
          // Em standalone com notch, um top fixo colide com a status bar.
          top: "calc(env(safe-area-inset-top) + 20px)",
          right: 16,
          width: 52,
          height: 52,
          borderRadius: "var(--radius-card)",
          background: "var(--card)",
          border: "1px solid var(--border)",
          boxShadow: "var(--shadow-2)",
        }}
        aria-label="Home"
      >
        <Home className="h-[21px] w-[21px] text-foreground" strokeWidth={1.75} />
      </Link>
    </TooltipProvider>
  );
}
