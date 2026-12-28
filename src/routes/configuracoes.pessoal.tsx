import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  Check,
  Copy,
  Link2,
  MoreHorizontal,
  Stethoscope,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { z } from "zod";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  AREAS_CONCEDIVEIS,
  AREAS_DO_NIVEL,
  NIVEIS,
  ROTULO_DA_AREA,
  type AreaDoApp,
  type NivelDeAcesso,
} from "@/lib/auth/niveis-de-acesso";
import { ESPECIALIDADES } from "@/lib/settings/especialidades";
import { getSettings, saveSetting, type UnitSetting } from "@/lib/settings/settings.functions";
import {
  aprovarPessoa,
  criarConvite,
  criarLinkGeral,
  definirSituacao,
  excluirPessoa,
  listarConvites,
  listarPessoal,
  revogarConvite,
  salvarAcesso,
  vincularFicha,
  type ConviteAberto,
  type PessoaDaClinica,
} from "@/lib/settings/pessoal.functions";

const searchSchema = z.object({});

export const Route = createFileRoute("/configuracoes/pessoal")({
  ssr: false,
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Pessoal · Configurações · NÓS Conecta" },
      { name: "description", content: "Quem trabalha na clínica e o que cada um acessa." },
    ],
  }),
  errorComponent: ({ error }) => (
    <ResponsiveRouteState
      error={error}
      title="Não foi possível carregar as pessoas"
      description="Houve uma falha ao buscar a equipe. Tente novamente em instantes."
      semSidebar
    />
  ),
  notFoundComponent: () => (
    <ResponsiveRouteState title="Página não encontrada" notFound semSidebar />
  ),
  component: PessoalPage,
});

const CHAVE = ["pessoal"];
const CHAVE_CONVITES = ["convites"];
const SEM_PESSOAS: PessoaDaClinica[] = [];
const SEM_CONVITES: ConviteAberto[] = [];

const rotuloDoNivel = (n: NivelDeAcesso | null) =>
  NIVEIS.find((x) => x.valor === n)?.rotulo ?? "Sem acesso";

function PessoalPage() {
  const queryClient = useQueryClient();
  const buscar = useServerFn(listarPessoal);
  const buscarConvites = useServerFn(listarConvites);
  const buscarSettings = useServerFn(getSettings);

  const pessoasQuery = useQuery({ queryKey: CHAVE, queryFn: () => buscar(), retry: false });
  const convitesQuery = useQuery({
    queryKey: CHAVE_CONVITES,
    queryFn: () => buscarConvites(),
    retry: false,
  });
  const settingsQuery = useQuery({ queryKey: ["settings"], queryFn: () => buscarSettings() });

  const pessoas = pessoasQuery.data ?? SEM_PESSOAS;
  const convites = convitesQuery.data ?? SEM_CONVITES;
  const unidades = settingsQuery.data?.units ?? [];

  const [convidando, setConvidando] = useState(false);
  const [criandoLink, setCriandoLink] = useState(false);
  const [editando, setEditando] = useState<PessoaDaClinica | null>(null);
  const [ficha, setFicha] = useState<PessoaDaClinica | null>(null);

  const invalidar = () => {
    queryClient.invalidateQueries({ queryKey: CHAVE });
    queryClient.invalidateQueries({ queryKey: CHAVE_CONVITES });
  };

  const pendentes = pessoas.filter((p) => p.situacao === "pendente");
  const comAcesso = pessoas.filter((p) => p.situacao !== "sem_acesso" && p.situacao !== "pendente");
  const semAcesso = pessoas.filter((p) => p.situacao === "sem_acesso");

  return (
    <>
      <main className="w-full px-4 pb-nav pt-7 sm:px-6 lg:px-10 lg:pb-12 lg:pt-9">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2.5 text-[22px] font-semibold md:text-3xl">
              Pessoal
            </h1>
            <p className="mt-1.5 hidden max-w-prose text-sm text-muted-foreground lg:block">
              Todo mundo que trabalha na clínica em um lugar só: quem entra no sistema, com qual
              nível e em quais unidades, e quem atende pacientes na agenda.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              className="hidden lg:inline-flex"
              onClick={() => setCriandoLink(true)}
            >
              <Link2 className="h-4 w-4" /> Criar link geral
            </Button>
            <Button
              variant="premium"
              className="hidden lg:inline-flex"
              onClick={() => setConvidando(true)}
            >
              <UserPlus className="h-4 w-4" /> Convidar pessoa
            </Button>
            <button
              type="button"
              onClick={() => setCriandoLink(true)}
              aria-label="Criar link geral"
              className="press grid h-10 w-10 place-items-center rounded-full border border-border bg-white lg:hidden"
            >
              <Link2 className="h-[18px] w-[18px]" strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => setConvidando(true)}
              aria-label="Convidar pessoa"
              className="press grid h-10 w-10 place-items-center rounded-full bg-gradient-primary text-white shadow-brand lg:hidden"
            >
              <UserPlus className="h-[18px] w-[18px]" strokeWidth={2} />
            </button>
          </div>
        </header>

        {pessoasQuery.isError ? (
          <TelaDeMigrationPendente erro={(pessoasQuery.error as Error)?.message} />
        ) : pessoasQuery.isPending ? (
          <p className="mt-8 text-sm text-muted-foreground">Carregando…</p>
        ) : (
          <>
            {pendentes.length > 0 ? (
              <section className="mt-7">
                <h2 className="text-2xs font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
                  Aguardando sua aprovação
                </h2>
                <p className="mt-1 max-w-prose text-xs text-muted-foreground">
                  Entraram por um link geral e ainda não veem nada. Confira se conhece a pessoa
                  antes de aprovar.
                </p>
                <div className="mt-2 space-y-2">
                  {pendentes.map((p) => (
                    <CartaoDaPessoa
                      key={p.chave}
                      pessoa={p}
                      unidades={unidades}
                      invalidar={invalidar}
                      onEditarAcesso={() => setEditando(p)}
                      onEditarFicha={() => setFicha(p)}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {convites.length > 0 ? (
              <section className="mt-7">
                <h2 className="text-2xs font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
                  Convites abertos
                </h2>
                <div className="mt-2 space-y-2">
                  {convites.map((c) => (
                    <LinhaDoConvite key={c.id} convite={c} invalidar={invalidar} />
                  ))}
                </div>
              </section>
            ) : null}

            <section className="mt-7">
              <h2 className="text-2xs font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
                Com acesso ao sistema
              </h2>
              <div className="mt-2 space-y-2">
                {comAcesso.map((p) => (
                  <CartaoDaPessoa
                    key={p.chave}
                    pessoa={p}
                    unidades={unidades}
                    invalidar={invalidar}
                    onEditarAcesso={() => setEditando(p)}
                    onEditarFicha={() => setFicha(p)}
                  />
                ))}
                {comAcesso.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Ninguém com acesso ainda.</p>
                ) : null}
              </div>
            </section>

            {semAcesso.length > 0 ? (
              <section className="mt-7">
                <h2 className="text-2xs font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
                  Atendem, mas não usam o sistema
                </h2>
                <p className="mt-1 max-w-prose text-xs text-muted-foreground">
                  Têm ficha na agenda e nenhum login. Para dar acesso a uma destas pessoas, mande um
                  convite — depois é só ligar a ficha dela no cadastro que nascer.
                </p>
                <div className="mt-2 space-y-2">
                  {semAcesso.map((p) => (
                    <CartaoDaPessoa
                      key={p.chave}
                      pessoa={p}
                      unidades={unidades}
                      invalidar={invalidar}
                      onEditarAcesso={() => setEditando(p)}
                      onEditarFicha={() => setFicha(p)}
                    />
                  ))}
                </div>
              </section>
            ) : null}
          </>
        )}
      </main>

      <SheetDeConvite
        aberto={convidando}
        aoFechar={() => setConvidando(false)}
        aoCriar={invalidar}
      />
      <SheetDeLinkGeral
        aberto={criandoLink}
        aoFechar={() => setCriandoLink(false)}
        aoCriar={invalidar}
      />
      <SheetDeAcesso
        pessoa={editando}
        unidades={unidades}
        aoFechar={() => setEditando(null)}
        aoSalvar={invalidar}
      />
      <SheetDaFicha
        pessoa={ficha}
        unidades={unidades}
        aoFechar={() => setFicha(null)}
        aoSalvar={invalidar}
      />
    </>
  );
}

function TelaDeMigrationPendente({ erro }: { erro?: string }) {
  return (
    <div className="mt-8 rounded-2xl border border-dashed border-border px-6 py-10 text-center">
      <Users className="mx-auto h-8 w-8 text-muted-foreground" strokeWidth={1.5} />
      <p className="mt-3 text-sm font-medium">Esta tela ainda não está pronta para uso</p>
      <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-muted-foreground">
        Ela depende de uma atualização do banco que ainda não foi aplicada. No Lovable, mande{" "}
        <span className="font-medium text-foreground">“Apply pending Supabase migrations”</span> e
        recarregue esta página.
      </p>
      <p className="mx-auto mt-3 max-w-md break-words text-2xs text-muted-foreground/70">{erro}</p>
    </div>
  );
}

function CartaoDaPessoa({
  pessoa,
  unidades,
  invalidar,
  onEditarAcesso,
  onEditarFicha,
}: {
  pessoa: PessoaDaClinica;
  unidades: UnitSetting[];
  invalidar: () => void;
  onEditarAcesso: () => void;
  onEditarFicha: () => void;
}) {
  const doSituacao = useServerFn(definirSituacao);
  const doAprovar = useServerFn(aprovarPessoa);
  const doExcluir = useServerFn(excluirPessoa);
  const [confirmando, setConfirmando] = useState(false);
  const pendente = pessoa.situacao === "pendente";

  const aprovar = useMutation({
    mutationFn: () => doAprovar({ data: { memberId: pessoa.memberId! } }),
    onSuccess: () => {
      toast.success("Pessoa aprovada. O acesso já está liberado.");
      invalidar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const situacao = useMutation({
    mutationFn: (desativado: boolean) =>
      doSituacao({ data: { memberId: pessoa.memberId!, desativado } }),
    onSuccess: (_r, desativado) => {
      toast.success(desativado ? "Acesso desativado." : "Acesso reativado.");
      invalidar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const excluir = useMutation({
    mutationFn: () =>
      doExcluir({
        data: { memberId: pessoa.memberId, professionalId: pessoa.professionalId },
      }),
    onSuccess: (r) => {
      // O aviso diz o que de fato aconteceu com a ficha, e não um "pronto"
      // genérico: desativar em vez de apagar é uma decisão do servidor, e
      // quem clicou precisa saber que ela foi tomada.
      toast.success(
        r.fichaMantida
          ? "Acesso excluído. A ficha clínica foi desativada em vez de apagada — ela tem histórico na agenda."
          : "Pessoa excluída do sistema.",
      );
      setConfirmando(false);
      invalidar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const nomesDasUnidades = pessoa.unidadeIds
    .map((id) => unidades.find((u) => u.id === id)?.name?.trim())
    .filter(Boolean)
    .join(" · ");

  return (
    <article className="rounded-2xl border border-border bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{pessoa.nome || "Sem nome"}</h3>
            <Etiqueta tom={pessoa.situacao === "ativo" ? "ok" : "neutro"}>
              {rotuloDoNivel(pessoa.nivel)}
            </Etiqueta>
            {pessoa.situacao === "desativado" ? <Etiqueta tom="alerta">Desativado</Etiqueta> : null}
            {pendente ? <Etiqueta tom="alerta">Aguardando aprovação</Etiqueta> : null}
            {pessoa.professionalId ? (
              <Etiqueta tom="neutro">
                <Stethoscope className="mr-1 inline h-3 w-3" />
                Atende
              </Etiqueta>
            ) : null}
            {/* O sinal que faltava: uma linha "ativa" sem login nenhum é um
                cadastro que nunca virou conta. Foi uma dessas que escondeu a
                dona da clínica sem acesso desde setembro. */}
            {pessoa.memberId && !pessoa.temLogin ? (
              <Etiqueta tom="alerta">Sem login</Etiqueta>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {[pessoa.email, pessoa.telefone].filter(Boolean).join(" · ") || "sem contato"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {nomesDasUnidades || (pessoa.nivel === "admin" ? "Todas as unidades" : "Sem unidade")}
            {pessoa.especialidade ? ` · ${pessoa.especialidade}` : ""}
          </p>
        </div>

        {/* No celular, as ações ficam num menu "⋯": quatro botões por pessoa
            eram mais botão que informação, e a lixeira saía cortada na
            borda. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Ações de ${pessoa.nome}`}
              className="press grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-surface-muted lg:hidden"
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            {pendente ? (
              <DropdownMenuItem disabled={aprovar.isPending} onSelect={() => aprovar.mutate()}>
                Aprovar
              </DropdownMenuItem>
            ) : null}
            {pessoa.memberId ? (
              <DropdownMenuItem onSelect={onEditarAcesso}>Acesso</DropdownMenuItem>
            ) : null}
            {/* Salvar a ficha a ativa na agenda; antes da aprovação, não. */}
            {!pendente ? (
              <DropdownMenuItem onSelect={onEditarFicha}>Ficha clínica</DropdownMenuItem>
            ) : null}
            {pessoa.memberId && pessoa.temLogin && !pendente ? (
              <DropdownMenuItem onSelect={() => situacao.mutate(pessoa.situacao === "ativo")}>
                {pessoa.situacao === "ativo" ? "Desativar" : "Reativar"}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem className="text-danger" onSelect={() => setConfirmando(true)}>
              Excluir
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="hidden shrink-0 flex-wrap gap-1.5 lg:flex">
          {pendente ? (
            <Button
              variant="premium"
              size="sm"
              disabled={aprovar.isPending}
              onClick={() => aprovar.mutate()}
            >
              <Check className="h-3.5 w-3.5" /> Aprovar
            </Button>
          ) : null}
          {pessoa.memberId ? (
            <Button variant="outline" size="sm" onClick={onEditarAcesso}>
              Acesso
            </Button>
          ) : null}
          {!pendente ? (
            <Button variant="outline" size="sm" onClick={onEditarFicha}>
              Ficha clínica
            </Button>
          ) : null}
          {pessoa.memberId && pessoa.temLogin && !pendente ? (
            <Button
              variant="outline"
              size="sm"
              disabled={situacao.isPending}
              onClick={() => situacao.mutate(pessoa.situacao === "ativo")}
            >
              {pessoa.situacao === "ativo" ? (
                <>
                  <Ban className="h-3.5 w-3.5" /> Desativar
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" /> Reativar
                </>
              )}
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            className="text-danger hover:bg-danger-soft hover:text-danger"
            onClick={() => setConfirmando(true)}
          >
            <Trash2 className="h-3.5 w-3.5" /> Excluir
          </Button>
        </div>
      </div>

      <AlertDialog open={confirmando} onOpenChange={setConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {pessoa.nome} do sistema?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-left">
                {pessoa.memberId ? (
                  <p>
                    O acesso é apagado: nível, unidades e a permissão de entrar. Se essa pessoa
                    tiver login, ela continua conseguindo digitar a senha, mas não entra mais na
                    clínica.
                  </p>
                ) : null}
                {pessoa.professionalId ? (
                  <p>
                    A ficha clínica some da agenda. Se houver consulta, lançamento ou prontuário
                    ligado a ela, a ficha é <strong>desativada</strong> em vez de apagada — apagar
                    desligaria esse histórico de quem atendeu, sem erro nenhum e sem volta.
                  </p>
                ) : null}
                <p>Não dá para desfazer.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-danger text-white hover:bg-danger/90"
              disabled={excluir.isPending}
              onClick={(e) => {
                e.preventDefault();
                excluir.mutate();
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}

/**
 * As especialidades, para clicar.
 *
 * Etiquetas e não um seletor: são 24 opções e mais de uma vale ao mesmo tempo,
 * e um `<select multiple>` no celular é a pior forma conhecida de escolher
 * duas coisas de uma lista.
 */
function EscolhaDeEspecialidades({
  escolhidas,
  aoTrocar,
}: {
  escolhidas: string[];
  aoTrocar: (lista: string[]) => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {ESPECIALIDADES.map((e) => {
        const marcada = escolhidas.includes(e);
        return (
          <button
            key={e}
            type="button"
            onClick={() =>
              aoTrocar(marcada ? escolhidas.filter((x) => x !== e) : [...escolhidas, e])
            }
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs transition-colors",
              marcada
                ? "border-transparent bg-foreground text-white"
                : "border-border bg-white text-muted-foreground hover:text-foreground",
            )}
          >
            {e}
          </button>
        );
      })}
    </div>
  );
}

function Etiqueta({
  tom,
  children,
}: {
  tom: "ok" | "alerta" | "neutro";
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-2xs font-medium",
        tom === "ok" && "bg-success-soft text-success",
        tom === "alerta" && "bg-warning-soft text-warning",
        tom === "neutro" && "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function LinhaDoConvite({ convite, invalidar }: { convite: ConviteAberto; invalidar: () => void }) {
  const doRevogar = useServerFn(revogarConvite);
  const revogar = useMutation({
    mutationFn: () => doRevogar({ data: { id: convite.id } }),
    onSuccess: () => {
      toast.success("Convite cancelado.");
      invalidar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-border px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm">
          <Link2 className="mr-1.5 inline h-3.5 w-3.5 text-muted-foreground" />
          {convite.convidadoNome || (convite.geral ? "Link geral" : "Convite")} ·{" "}
          {rotuloDoNivel(convite.nivel)}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Vale até {new Date(convite.expiraEm).toLocaleDateString("pt-BR")}
          {convite.geral
            ? ` · ${convite.usos}${convite.maxUsos ? ` de ${convite.maxUsos}` : ""} ${
                (convite.maxUsos ?? convite.usos) === 1 ? "pessoa entrou" : "pessoas entraram"
              }`
            : ""}
        </p>
      </div>
      <div className="flex gap-1.5">
        <Button variant="outline" size="sm" onClick={() => copiarLink(convite.token)}>
          <Copy className="h-3.5 w-3.5" /> Copiar link
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={revogar.isPending}
          onClick={() => revogar.mutate()}
        >
          Cancelar
        </Button>
      </div>
    </div>
  );
}

function linkDoConvite(token: string): string {
  const base = typeof window === "undefined" ? "" : window.location.origin;
  return `${base}/convite/${token}`;
}

async function copiarLink(token: string) {
  const url = linkDoConvite(token);
  try {
    await navigator.clipboard.writeText(url);
    toast.success("Link copiado. Mande para a pessoa.");
  } catch {
    // Área de transferência bloqueada (acontece em navegador sem HTTPS ou com
    // permissão negada): o link vai na tela para copiar à mão em vez de a
    // ação falhar em silêncio.
    toast.message("Copie o link:", { description: url, duration: 20000 });
  }
}

function AcessosPersonalizados({
  nivel,
  extras,
  aoMudar,
}: {
  nivel: NivelDeAcesso;
  extras: AreaDoApp[];
  aoMudar: (v: AreaDoApp[]) => void;
}) {
  return (
    <div>
      <Label>Acessos personalizados</Label>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        Além do que o nível já dá, libere áreas específicas só para esta pessoa. Só quem é
        administrador vê e muda isto.
      </p>
      <div className="mt-3 space-y-2">
        {AREAS_CONCEDIVEIS.map((area) => {
          const doNivel = (AREAS_DO_NIVEL[nivel] as readonly string[]).includes(area);
          return (
            <label key={area} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="block truncate">{ROTULO_DA_AREA[area]}</span>
                {doNivel && (
                  <span className="block text-2xs text-muted-foreground">já incluído no nível</span>
                )}
              </span>
              <Switch
                checked={doNivel || extras.includes(area)}
                disabled={doNivel}
                onCheckedChange={(v) =>
                  aoMudar(v ? [...new Set([...extras, area])] : extras.filter((x) => x !== area))
                }
              />
            </label>
          );
        })}
      </div>
      {extras.some((a) => a === "financeiro" || a === "gestao") && (
        <p className="mt-2 rounded-xl bg-warning-soft px-3 py-2 text-xs leading-5 text-warning">
          Financeiro e Gestão mostram dinheiro e resultado da clínica. Libere só para quem precisa.
        </p>
      )}
    </div>
  );
}

function SheetDeConvite({
  aberto,
  aoFechar,
  aoCriar,
}: {
  aberto: boolean;
  aoFechar: () => void;
  aoCriar: () => void;
}) {
  const doCriar = useServerFn(criarConvite);
  const [nivel, setNivel] = useState<NivelDeAcesso>("reception");
  const [nome, setNome] = useState("");
  const [extras, setExtras] = useState<AreaDoApp[]>([]);
  const [token, setToken] = useState<string | null>(null);

  const criar = useMutation({
    mutationFn: () => doCriar({ data: { nivel, nome, acessosExtras: extras } }),
    onSuccess: (r) => {
      setToken(r.token);
      aoCriar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const fechar = () => {
    setToken(null);
    setNome("");
    setNivel("reception");
    setExtras([]);
    aoFechar();
  };

  const escolhido = NIVEIS.find((n) => n.valor === nivel);

  return (
    <Sheet open={aberto} onOpenChange={(o) => !o && fechar()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Convidar pessoa</SheetTitle>
          <SheetDescription>
            O nível é escolhido agora, por você. Quem receber o link preenche os próprios dados e já
            entra nesse nível — sem fila de aprovação.
          </SheetDescription>
        </SheetHeader>

        {token ? (
          <div className="mt-6 space-y-3">
            <p className="text-sm">Link pronto. Ele vale por 7 dias e serve para uma pessoa só.</p>
            <p className="break-all rounded-xl bg-muted px-3 py-2 text-xs">
              {linkDoConvite(token)}
            </p>
            <Button variant="premium" className="w-full" onClick={() => copiarLink(token)}>
              <Copy className="h-4 w-4" /> Copiar link
            </Button>
            <Button variant="outline" className="w-full" onClick={fechar}>
              Fechar
            </Button>
          </div>
        ) : (
          <form
            className="mt-6 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              criar.mutate();
            }}
          >
            <div>
              <Label htmlFor="convite-nome">Nome (opcional)</Label>
              <Input
                id="convite-nome"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Para você lembrar de quem é o convite"
                className="mt-1"
              />
            </div>

            <div>
              <Label>Nível de acesso</Label>
              <Select value={nivel} onValueChange={(v) => setNivel(v as NivelDeAcesso)}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NIVEIS.map((n) => (
                    <SelectItem key={n.valor} value={n.valor}>
                      {n.rotulo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {escolhido ? (
                <p className="mt-1.5 text-xs text-muted-foreground">{escolhido.resumo}</p>
              ) : null}
            </div>

            {nivel !== "admin" && (
              <AcessosPersonalizados nivel={nivel} extras={extras} aoMudar={setExtras} />
            )}

            <p className="rounded-xl bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">
              A pessoa escolhe as unidades em que atende na hora de se cadastrar. Você pode mudar
              isso depois, aqui mesmo.
            </p>

            <Button type="submit" variant="premium" className="w-full" disabled={criar.isPending}>
              {criar.isPending ? "Gerando…" : "Gerar link"}
            </Button>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}

// Sócia da unidade também fica de fora: é dona de unidade, entra só por
// convite individual, como o administrador.
const NIVEIS_DO_LINK_GERAL = NIVEIS.filter((n) => n.valor !== "admin" && n.valor !== "socia");

function SheetDeLinkGeral({
  aberto,
  aoFechar,
  aoCriar,
}: {
  aberto: boolean;
  aoFechar: () => void;
  aoCriar: () => void;
}) {
  const doCriar = useServerFn(criarLinkGeral);
  const [nivel, setNivel] = useState<NivelDeAcesso>("dentist");
  const [nome, setNome] = useState("");
  const [maxUsos, setMaxUsos] = useState("10");
  const [dias, setDias] = useState("30");
  const [token, setToken] = useState<string | null>(null);

  const criar = useMutation({
    mutationFn: () =>
      doCriar({ data: { nivel, nome, maxUsos: Number(maxUsos), dias: Number(dias) } }),
    onSuccess: (r) => {
      setToken(r.token);
      aoCriar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const fechar = () => {
    setToken(null);
    setNome("");
    setNivel("dentist");
    setMaxUsos("10");
    setDias("30");
    aoFechar();
  };

  const escolhido = NIVEIS_DO_LINK_GERAL.find((n) => n.valor === nivel);

  return (
    <Sheet open={aberto} onOpenChange={(o) => !o && fechar()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Criar link geral</SheetTitle>
          <SheetDescription>
            Um link só para mandar a várias pessoas. Todas entram com a função que você marcar aqui
            e ficam aguardando a sua aprovação.
          </SheetDescription>
        </SheetHeader>

        {token ? (
          <div className="mt-6 space-y-3">
            <p className="text-sm">
              Link pronto: {escolhido?.rotulo}, até {maxUsos}{" "}
              {Number(maxUsos) === 1 ? "pessoa" : "pessoas"}, por {dias} dias.
            </p>
            <p className="break-all rounded-xl bg-muted px-3 py-2 text-xs">
              {linkDoConvite(token)}
            </p>
            <Button variant="premium" className="w-full" onClick={() => copiarLink(token)}>
              <Copy className="h-4 w-4" /> Copiar link
            </Button>
            <Button variant="outline" className="w-full" onClick={fechar}>
              Fechar
            </Button>
          </div>
        ) : (
          <form
            className="mt-6 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              criar.mutate();
            }}
          >
            <div>
              <Label>Função de quem entrar pelo link</Label>
              <Select value={nivel} onValueChange={(v) => setNivel(v as NivelDeAcesso)}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NIVEIS_DO_LINK_GERAL.map((n) => (
                    <SelectItem key={n.valor} value={n.valor}>
                      {n.rotulo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {escolhido ? (
                <p className="mt-1.5 text-xs text-muted-foreground">{escolhido.resumo}</p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="link-limite">Limite de pessoas</Label>
                <Input
                  id="link-limite"
                  type="number"
                  min={1}
                  max={100}
                  required
                  value={maxUsos}
                  onChange={(e) => setMaxUsos(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label>Validade</Label>
                <Select value={dias} onValueChange={setDias}>
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["7", "15", "30", "90"].map((d) => (
                      <SelectItem key={d} value={d}>
                        {d} dias
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <Label htmlFor="link-nome">Nome do link (opcional)</Label>
              <Input
                id="link-nome"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Ex.: Dentistas Porto Alegre"
                className="mt-1"
              />
              <p className="mt-1 text-xs text-muted-foreground">Só você vê este nome.</p>
            </div>

            <p className="rounded-xl bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">
              Administrador não entra por link geral: para esse nível, use “Convidar pessoa”.
            </p>

            <Button type="submit" variant="premium" className="w-full" disabled={criar.isPending}>
              {criar.isPending ? "Gerando…" : "Gerar link"}
            </Button>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}

function SheetDeAcesso({
  pessoa,
  unidades,
  aoFechar,
  aoSalvar,
}: {
  pessoa: PessoaDaClinica | null;
  unidades: UnitSetting[];
  aoFechar: () => void;
  aoSalvar: () => void;
}) {
  const doSalvar = useServerFn(salvarAcesso);
  const [nivel, setNivel] = useState<NivelDeAcesso>("reception");
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [extras, setExtras] = useState<AreaDoApp[]>([]);
  const [carregado, setCarregado] = useState<string | null>(null);

  // Sincroniza com a pessoa aberta sem efeito: comparar a chave durante a
  // renderização evita o quadro em que o formulário mostra os dados de quem
  // foi aberto antes.
  if (pessoa && carregado !== pessoa.chave) {
    setCarregado(pessoa.chave);
    setNivel((pessoa.nivel ?? "reception") as NivelDeAcesso);
    setMarcadas(pessoa.unidadeIds);
    setExtras(pessoa.acessosExtras ?? []);
  }

  const salvar = useMutation({
    mutationFn: () =>
      doSalvar({
        data: {
          memberId: pessoa!.memberId!,
          nivel,
          unidadeIds: marcadas,
          // O que o nível já dá não precisa ser guardado como extra.
          acessosExtras: extras.filter((a) => !AREAS_DO_NIVEL[nivel].includes(a)),
        },
      }),
    onSuccess: () => {
      toast.success("Acesso atualizado.");
      aoSalvar();
      aoFechar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const escolhido = NIVEIS.find((n) => n.valor === nivel);

  return (
    <Sheet open={!!pessoa} onOpenChange={(o) => !o && aoFechar()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Acesso de {pessoa?.nome}</SheetTitle>
          <SheetDescription>O que esta pessoa vê, e em quais unidades.</SheetDescription>
        </SheetHeader>

        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            salvar.mutate();
          }}
        >
          <div>
            <Label>Nível</Label>
            <Select value={nivel} onValueChange={(v) => setNivel(v as NivelDeAcesso)}>
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {NIVEIS.map((n) => (
                  <SelectItem key={n.valor} value={n.valor}>
                    {n.rotulo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {escolhido ? (
              <p className="mt-1.5 text-xs text-muted-foreground">{escolhido.resumo}</p>
            ) : null}
          </div>

          {nivel === "admin" ? (
            <p className="rounded-xl bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">
              Administrador enxerga todas as unidades.
            </p>
          ) : (
            <div>
              <Label>Unidades em que atende</Label>
              <div className="mt-2 space-y-2">
                {unidades.map((u) => (
                  <label key={u.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">{u.name}</span>
                    <Switch
                      checked={marcadas.includes(u.id)}
                      onCheckedChange={(v) =>
                        setMarcadas((atual) =>
                          v ? [...new Set([...atual, u.id])] : atual.filter((x) => x !== u.id),
                        )
                      }
                    />
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                A primeira marcada vale como unidade padrão dos cadastros que ela criar.
              </p>
            </div>
          )}

          {nivel !== "admin" && (
            <AcessosPersonalizados nivel={nivel} extras={extras} aoMudar={setExtras} />
          )}

          <Button type="submit" variant="premium" className="w-full" disabled={salvar.isPending}>
            {salvar.isPending ? "Salvando…" : "Salvar acesso"}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function SheetDaFicha({
  pessoa,
  unidades,
  aoFechar,
  aoSalvar,
}: {
  pessoa: PessoaDaClinica | null;
  unidades: UnitSetting[];
  aoFechar: () => void;
  aoSalvar: () => void;
}) {
  const doSalvarSetting = useServerFn(saveSetting);
  const doVincular = useServerFn(vincularFicha);
  const [carregado, setCarregado] = useState<string | null>(null);
  const [especialidades, setEspecialidades] = useState<string[]>([]);
  const [registro, setRegistro] = useState("");
  const [comissao, setComissao] = useState("0");
  const [cor, setCor] = useState("#8B5CF6");

  if (pessoa && carregado !== pessoa.chave) {
    setCarregado(pessoa.chave);
    setEspecialidades(pessoa.especialidades);
    setRegistro(pessoa.registro);
    setComissao(String(pessoa.comissaoPct ?? 0));
    setCor(pessoa.cor);
  }

  const unidadePadrao = useMemo(
    () => pessoa?.unidadeIds[0] ?? unidades[0]?.id ?? null,
    [pessoa, unidades],
  );

  const salvar = useMutation({
    mutationFn: async () => {
      // Ficha nova ganha o id aqui para poder ser ligada à pessoa na sequência
      // — `saveSetting` aceita o id de quem chama e só gera um quando não vem.
      const id = pessoa!.professionalId ?? crypto.randomUUID();
      await doSalvarSetting({
        data: {
          section: "professionals",
          item: {
            id,
            name: pessoa!.nome,
            specialties: especialidades,
            registrationNumber: registro,
            phone: pessoa!.telefone ?? "",
            email: pessoa!.email,
            commissionPct: Number(comissao.replace(",", ".")) || 0,
            color: cor,
            active: true,
            unitId: unidadePadrao,
          },
        },
      });
      if (pessoa!.memberId && !pessoa!.professionalId) {
        await doVincular({ data: { memberId: pessoa!.memberId, professionalId: id } });
      }
    },
    onSuccess: () => {
      toast.success("Ficha clínica salva.");
      aoSalvar();
      aoFechar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const nova = pessoa && !pessoa.professionalId;

  return (
    <Sheet open={!!pessoa} onOpenChange={(o) => !o && aoFechar()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Ficha clínica de {pessoa?.nome}</SheetTitle>
          <SheetDescription>
            {nova
              ? "Criar a ficha faz esta pessoa aparecer na agenda, com cor própria."
              : "É esta ficha que a agenda usa para marcar consultas no nome dela."}
          </SheetDescription>
        </SheetHeader>

        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            salvar.mutate();
          }}
        >
          <div>
            <Label>Especialidades</Label>
            <EscolhaDeEspecialidades escolhidas={especialidades} aoTrocar={setEspecialidades} />
          </div>
          <div>
            <Label htmlFor="ficha-registro">Registro (CRO)</Label>
            <Input
              id="ficha-registro"
              value={registro}
              onChange={(e) => setRegistro(e.target.value)}
              className="mt-1"
            />
          </div>
          <div>
            <Label htmlFor="ficha-comissao">Comissão (%)</Label>
            <Input
              id="ficha-comissao"
              value={comissao}
              onChange={(e) => setComissao(e.target.value)}
              inputMode="decimal"
              className="mt-1"
            />
            {/* A comissão fica SÓ aqui, e nunca no convite: é combinação
                comercial da clínica, não dado de quem se cadastra. */}
            <p className="mt-1 text-xs text-muted-foreground">
              Só você define. Não aparece no cadastro que a pessoa preenche.
            </p>
          </div>
          <div>
            <Label htmlFor="ficha-cor">Cor na agenda</Label>
            <Input
              id="ficha-cor"
              type="color"
              value={cor}
              onChange={(e) => setCor(e.target.value)}
              className="mt-1 h-10 w-20 p-1"
            />
          </div>

          <Button type="submit" variant="premium" className="w-full" disabled={salvar.isPending}>
            {salvar.isPending ? "Salvando…" : nova ? "Criar ficha" : "Salvar ficha"}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
