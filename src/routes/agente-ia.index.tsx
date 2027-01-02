import { useState, type ReactNode } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FlaskConical, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { PageHeading } from "@/components/layout/PageHeading";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  aprenderAgora,
  getAtendimento,
  getEstadoDoAgente,
  salvarConfiguracaoDoAgente,
} from "@/lib/agente-ia/agente.functions";
import { minhaFranquia } from "@/lib/plataforma/plataforma.functions";
import { ChaveDaIa } from "@/components/agente-ia/ChaveDaIa";
import { NomeDaAssistente } from "@/components/agente-ia/NomeDaAssistente";
import { ManualDaLuna } from "@/components/agente-ia/ManualDaLuna";
import { ListaDeOfertas } from "@/components/agente-ia/ofertas/ListaDeOfertas";
import { ComQuemFala } from "@/components/agente-ia/ComQuemFala";
import { LunaNasUnidades } from "@/components/agente-ia/LunaNasUnidades";
import { Ritmo } from "@/components/agente-ia/Ritmo";
import { Testar } from "@/components/agente-ia/Testar";
import { ConsumoDaIa } from "@/components/agente-ia/ConsumoDaIa";
import { ConversasDoMes } from "@/components/agente-ia/ConversasDoMes";
import { souDaPlataforma } from "@/lib/plataforma/plataforma.functions";
import { OQueAprendeu } from "@/components/agente-ia/OQueAprendeu";
import { painelDaLeitura } from "@/lib/atendimentos/leituras.functions";
import { useUnitSelection } from "@/lib/settings/unit-context";
import {
  AjustesDaLeitura,
  Carregando,
  Conferir,
  Destaques,
  Recovery,
  VisaoGeral as PainelDoDono,
} from "@/components/agente-ia/leitura/Central";

const ABAS = [
  { value: "hoje", label: "Hoje", soAdmin: false },
  { value: "alma", label: "Alma", soAdmin: false },
  { value: "recovery", label: "Recovery", soAdmin: true },
  { value: "leitura", label: "Leitura da conversa", soAdmin: true },
  { value: "painel", label: "Painel do dono", soAdmin: true },
  { value: "conta", label: "Conta", soAdmin: false },
] as const;
type Aba = (typeof ABAS)[number]["value"];

/** Os nomes de antes de 15/12 continuam abrindo a aba equivalente. */
const ABA_ANTIGA: Record<string, Aba> = {
  atendimento: "hoje",
  conhecimento: "alma",
  ofertas: "alma",
  modulos: "alma",
  aprendizado: "painel",
  configuracao: "conta",
};

const searchSchema = z.object({
  /** Na URL para o F5 voltar na mesma aba. */
  aba: z
    .enum([
      "hoje",
      "alma",
      "recovery",
      "leitura",
      "painel",
      "conta",
      "atendimento",
      "conhecimento",
      "aprendizado",
      "ofertas",
      "modulos",
      "configuracao",
    ])
    .optional(),
});

export const Route = createFileRoute("/agente-ia/")({
  validateSearch: searchSchema,
  errorComponent: ({ error }) => (
    <ResponsiveRouteState
      error={error}
      title="Não foi possível carregar o agente"
      description="Tente novamente em instantes."
      semSidebar
    />
  ),
  notFoundComponent: () => (
    <ResponsiveRouteState title="Página não encontrada" notFound semSidebar />
  ),
  component: AgentePage,
});

/**
 * A página do Agente de IA, na estrutura nova (15/12).
 *
 *   Hoje            — como ela está indo e quem precisa de atenção agora.
 *   Alma            — quem ela é e o que sabe: nome, manual, procedimentos,
 *                     ofertas, com quem fala e o ritmo das respostas.
 *   Recovery        — o motor único de follow-up, retomada e reativação.
 *   Leitura         — a conferência das fichas e os ajustes da leitura.
 *   Painel do dono  — o que as conversas dizem sobre o negócio.
 *   Conta           — chave, conversas do mês e (plataforma) o custo.
 *
 * Saíram o Recovery Engine antigo, as Lições e o Olho de Deus: o Recovery
 * novo, a Leitura da conversa e o Painel do dono fazem o mesmo trabalho a
 * partir da ficha de cada conversa. Recovery, Leitura e Painel são só para o
 * administrador — o servidor confere de novo em cada chamada.
 */
function AgentePage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { isAdmin } = useUnitSelection();
  const pedida = Route.useSearch().aba;
  const escolhida: Aba = pedida ? (ABA_ANTIGA[pedida] ?? (pedida as Aba)) : "hoje";
  const abas = ABAS.filter((a) => isAdmin || !a.soAdmin);
  const aba: Aba = abas.some((a) => a.value === escolhida) ? escolhida : "hoje";
  // O teste vive num pop-up (31/10).
  const [testando, setTestando] = useState(false);
  const [dias, setDias] = useState(30);
  const irPara = (proxima: Aba) =>
    navigate({ to: "/agente-ia", search: { aba: proxima }, replace: true });

  const buscarEstado = useServerFn(getEstadoDoAgente);
  const buscarAtendimento = useServerFn(getAtendimento);
  const buscarPainel = useServerFn(painelDaLeitura);
  const salvar = useServerFn(salvarConfiguracaoDoAgente);
  const aprender = useServerFn(aprenderAgora);
  // O custo da IA só aparece para quem administra a plataforma (29/10).
  const perguntarPlataforma = useServerFn(souDaPlataforma);
  const { data: daPlataforma = false } = useQuery({
    queryKey: ["sou-da-plataforma"],
    queryFn: () => perguntarPlataforma(),
    staleTime: Infinity,
    retry: false,
  });

  const estadoQuery = useQuery({ queryKey: ["agente-ia"], queryFn: () => buscarEstado() });
  const atendimentoQuery = useQuery({
    queryKey: ["agente-ia-atendimento"],
    queryFn: () => buscarAtendimento(),
  });
  const painel = useQuery({
    queryKey: ["painel-da-leitura", dias],
    queryFn: () => buscarPainel({ data: { dias } }),
    staleTime: 60_000,
    enabled: isAdmin,
  });
  const estado = estadoQuery.data;
  const p = painel.data;

  const invalidar = () => queryClient.invalidateQueries({ queryKey: ["agente-ia"] });

  const ligarDesligar = useMutation({
    mutationFn: (ligado: boolean) => salvar({ data: { ligado } }),
    onSuccess: (_r, ligado) => {
      invalidar();
      toast.success(ligado ? "Agente ativado" : "Agente pausado");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rodarCiclo = useMutation({
    mutationFn: () => aprender(),
    onSuccess: (r) => {
      invalidar();
      if (r.aprendeu) toast.success(`Leu ${r.novas} conversa(s) e atualizou o aprendizado.`);
      else toast.info(r.motivo ?? "Nada novo para aprender.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const config = atendimentoQuery.data;
  const disjuntorAberto =
    config?.circuitoAbertoAte && new Date(config.circuitoAbertoAte) > new Date();

  // As abas do administrador dependem do painel da leitura.
  const doPainel = (filho: (p: NonNullable<typeof painel.data>) => ReactNode) =>
    painel.isLoading ? (
      <Carregando />
    ) : painel.error ? (
      <p className="text-sm text-danger">{(painel.error as Error).message}</p>
    ) : p ? (
      filho(p)
    ) : null;

  return (
    <main className="agente-ia-celular w-full min-w-0 flex-1 overflow-x-hidden px-4 pb-nav pt-7 sm:px-6 lg:px-10 lg:pb-10 lg:pt-9">
      <PageHeading
        className="pr-16 lg:pr-0"
        icon={Sparkles}
        title="Agente de IA"
        actions={
          estado && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                className="h-10 gap-2 rounded-full px-4"
                onClick={() => setTestando(true)}
              >
                <FlaskConical className="h-4 w-4" />
                Testar
              </Button>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-full border border-border/70 bg-card px-3.5 py-2 shadow-1">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    estado.ligado ? "bg-success" : "bg-muted-foreground/40",
                  )}
                />
                <span className="text-sm font-medium">
                  {estado.nome || "Luna"} · {estado.ligado ? "ativa" : "pausada"}
                </span>
                <Switch
                  checked={estado.ligado}
                  disabled={ligarDesligar.isPending}
                  onCheckedChange={(v) => ligarDesligar.mutate(v)}
                  aria-label="Ativar o agente"
                />
              </label>
            </div>
          )
        }
      />

      <Dialog open={testando} onOpenChange={setTestando}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Testar a assistente</DialogTitle>
          </DialogHeader>
          <p className="-mt-2 text-sm text-muted-foreground">
            Escreva como um paciente escreveria. Nada é enviado a ninguém.
          </p>
          <Testar semCartao />
        </DialogContent>
      </Dialog>

      {estadoQuery.isPending ? (
        <div className="mt-10 flex justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="mt-5 grid gap-4 lg:mt-7">
          {disjuntorAberto && (
            <p className="flex items-center gap-2.5 rounded-2xl bg-warning-soft px-4 py-3 text-sm">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
              Pausado automaticamente após falhas seguidas. Volta sozinho em instantes.
            </p>
          )}

          <div
            role="tablist"
            className="flex w-full gap-1 overflow-x-auto rounded-full border border-border/70 bg-card p-1 shadow-1 sm:w-fit"
          >
            {abas.map((a) => (
              <button
                key={a.value}
                type="button"
                role="tab"
                aria-selected={aba === a.value}
                onClick={() => irPara(a.value)}
                className={cn(
                  "shrink-0 rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
                  aba === a.value
                    ? "bg-foreground text-white"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {a.label}
              </button>
            ))}
          </div>

          {aba === "hoje" && (
            <div className="grid gap-4">
              <Resumo recovery={p?.recoveryModo} onRecovery={() => irPara("recovery")} />
              {isAdmin && p && <Destaques p={p} />}
            </div>
          )}

          {aba === "alma" && (
            <div className="grid gap-4">
              <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
                <div className="grid gap-4">
                  {estado && <NomeDaAssistente nome={estado.nome} />}
                  <ComQuemFala />
                  {isAdmin && <LunaNasUnidades />}
                  <Ritmo />
                </div>
                <ManualDaLuna />
              </div>
              <section className="surface-card flex flex-wrap items-center gap-3 p-5 sm:p-6">
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold">Produtos e preços</h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    A assistente lê direto da base de Produtos: todo produto ativo com preço, com as
                    variações e o que estiver escrito em "Para a IA". Para tirar um produto da
                    conversa, desative-o lá.
                  </p>
                </div>
                <Button asChild variant="outline" className="rounded-full">
                  <Link to="/configuracoes" search={{ section: "procedures" }}>
                    Abrir Produtos
                  </Link>
                </Button>
              </section>
              <ListaDeOfertas />
              <OQueAprendeu
                aprender={() => rodarCiclo.mutate()}
                aprendendo={rodarCiclo.isPending}
                aprendidoEm={estado?.aprendidoEm ?? null}
                conversasLidas={Number(estado?.vendas ?? 0) + Number(estado?.conversas ?? 0)}
              />
            </div>
          )}

          {aba === "recovery" &&
            doPainel((p) => <Recovery modo={p.recoveryModo} ligadoDesde={p.recoveryLigadoDesde} />)}

          {aba === "leitura" &&
            doPainel((p) => (
              <div className="grid gap-6">
                <Conferir />
                <AjustesDaLeitura p={p} />
              </div>
            ))}

          {aba === "painel" &&
            doPainel((p) => (
              <PainelDoDono
                p={p}
                dias={dias}
                setDias={setDias}
                irParaConferir={() => irPara("leitura")}
              />
            ))}

          {aba === "conta" && (
            <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
              <ConversasDoMes />
              <ChaveDaIa />
              {daPlataforma && (
                <div className="xl:col-span-2">
                  <ConsumoDaIa />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </main>
  );
}

function Numero({
  rotulo,
  children,
  rodape,
  onClick,
}: {
  rotulo: string;
  children: ReactNode;
  rodape?: ReactNode;
  onClick?: () => void;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "flex min-w-0 flex-col rounded-2xl border border-border/70 bg-card p-4 text-left shadow-1",
        onClick && "press transition-shadow hover:shadow-2",
      )}
    >
      <span className="text-3xs font-medium uppercase tracking-[0.06em] text-muted-foreground">
        {rotulo}
      </span>
      <span className="mt-1.5 min-w-0">{children}</span>
      {rodape && <span className="mt-auto pt-2">{rodape}</span>}
    </Tag>
  );
}

/** Como ela está indo, sem abrir nada. */
function Resumo({
  recovery,
  onRecovery,
}: {
  recovery?: "desligado" | "sombra" | "ligado";
  onRecovery: () => void;
}) {
  const buscarFranquia = useServerFn(minhaFranquia);
  const { data: franquia } = useQuery({
    queryKey: ["minha-franquia"],
    queryFn: () => buscarFranquia(),
    staleTime: 60_000,
  });
  const pct = franquia?.franquia
    ? Math.min(100, Math.round((franquia.usadas / franquia.franquia) * 100))
    : 0;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Numero
        rotulo="Conversas no mês"
        rodape={
          franquia?.franquia ? (
            <span className="block h-1 overflow-hidden rounded-full bg-surface-subtle">
              <span
                className={cn(
                  "block h-full rounded-full",
                  pct >= 100 ? "bg-danger" : pct >= 80 ? "bg-warning" : "bg-coral",
                )}
                style={{ width: `${pct}%` }}
              />
            </span>
          ) : null
        }
      >
        <span className="text-2xl font-semibold tabular-nums tracking-tight">
          {franquia?.usadas ?? "—"}
        </span>
        {franquia?.franquia ? (
          <span className="text-sm text-muted-foreground"> / {franquia.franquia}</span>
        ) : null}
      </Numero>
      {recovery && (
        <Numero rotulo="Recovery" onClick={onRecovery}>
          <span className="text-lg font-semibold tracking-tight">
            {recovery === "ligado" ? "Enviando" : recovery === "sombra" ? "Sombra" : "Desligado"}
          </span>
          <span className="block text-2xs text-muted-foreground">
            {recovery === "ligado"
              ? "Follow-ups saindo"
              : recovery === "sombra"
                ? "Decide sem enviar"
                : "Follow-up antigo"}
          </span>
        </Numero>
      )}
    </div>
  );
}
