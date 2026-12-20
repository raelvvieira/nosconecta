import { Fragment, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  ChevronDown,
  FileScan,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import { z } from "zod";
import { GrupoDeKpis } from "@/components/finance/GrupoDeKpis";
import { KpiCard } from "@/components/finance/KpiCard";
import { Sidebar } from "@/components/finance/Sidebar";
import { PageHeading } from "@/components/layout/PageHeading";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { FolhaDeNota } from "@/components/estoque/FolhaDeNota";
import {
  FolhaDeAjuste,
  FolhaDeEntrada,
  FolhaDeItem,
  FolhaDeSaida,
} from "@/components/estoque/Folhas";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ROTULO_DA_SITUACAO } from "@/lib/estoque/estoque";
import { getEstoque, type ItemDoEstoque } from "@/lib/estoque/estoque.functions";
import { formatBRL } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

// O estoque. Em cima, o que pede atenção; embaixo, a planilha de tudo que a
// clínica tem guardado, com um termômetro por item. O saldo é guardado em
// peças (a menor unidade) e mostrado em caixas + peças; a previsão de "quanto
// dura" sai do consumo médio dos últimos meses. A conta toda está em
// `src/lib/estoque/estoque.ts`.

const searchSchema = z.object({
  /** Uma unidade da clínica; sem ela, todas somadas (só o administrador). */
  unidade: z.string().uuid().optional(),
  /** Só o que está zerado ou acabando. */
  acabando: z.literal(true).optional(),
  /** Só o que venceu ou vence nos próximos 60 dias. */
  validade: z.literal(true).optional(),
  categoria: z.string().max(60).optional(),
  /** Como a lista vem ordenada; sem isto, separada por categoria. */
  ordem: z.enum(["nivel", "nome", "validade", "menos", "mais", "marca"]).optional(),
  q: z.string().max(60).optional(),
});

export const Route = createFileRoute("/estoque")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Estoque · NÓS Conecta" },
      { name: "description", content: "Itens em estoque, entradas, saídas e o que está acabando." },
    ],
  }),
  validateSearch: searchSchema,
  errorComponent: ({ error }) => (
    <ResponsiveRouteState error={error} title="Não foi possível carregar o estoque" />
  ),
  notFoundComponent: () => <ResponsiveRouteState title="Página não encontrada" notFound />,
  component: EstoquePage,
});

const SEM_CATEGORIA = "Sem categoria";
const TODAS = "__todas__";
const diaBr = (dia: string) => dia.split("-").reverse().join("/");

const POR_CATEGORIA = "__categoria__";
type Ordem = "nivel" | "nome" | "validade" | "menos" | "mais" | "marca";

/** A faixa de nível: quantos dos 4 gomos acendem, e em que cor. */
const FAIXA: Record<ItemDoEstoque["situacao"], { gomos: number; cor: string }> = {
  ok: { gomos: 4, cor: "hsl(142 62% 40%)" },
  medio: { gomos: 3, cor: "hsl(46 96% 48%)" },
  baixo: { gomos: 2, cor: "hsl(26 92% 52%)" },
  critico: { gomos: 1, cor: "hsl(0 74% 52%)" },
  zerado: { gomos: 0, cor: "hsl(0 74% 40%)" },
  sem_dados: { gomos: 0, cor: "hsl(220 9% 70%)" },
};

/** Quanto menor, mais urgente. Quem não tem mínimo nem histórico vai para o fim. */
function urgencia(i: ItemDoEstoque): number {
  if (i.situacao === "zerado") return -1;
  if (i.situacao === "sem_dados") return 1000;
  if (i.diasRestantes != null) return i.diasRestantes / 30;
  return i.minimoUnidades > 0 ? i.saldo / i.minimoUnidades : 1000;
}

const moedaCurta = (n: number) =>
  new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: n < 10 ? 4 : 2,
  }).format(n);

type Folha =
  | { tipo: "nenhuma" }
  | { tipo: "entrada"; itemId: string | null }
  | { tipo: "saida"; itemId: string | null }
  | { tipo: "ajuste"; itemId: string | null }
  | { tipo: "item"; item: ItemDoEstoque | null }
  | { tipo: "nota" };

function EstoquePage() {
  const { unidade, acabando, validade, categoria, ordem, q } = Route.useSearch();
  const navigate = Route.useNavigate();
  const buscar = useServerFn(getEstoque);
  const consulta = useQuery({
    queryKey: ["estoque", unidade ?? "todas"],
    queryFn: () => buscar({ data: { unitId: unidade ?? null } }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  const [folha, setFolha] = useState<Folha>({ tipo: "nenhuma" });
  const fechar = () => setFolha({ tipo: "nenhuma" });

  const painel = consulta.data;
  const mudar = (patch: {
    unidade?: string;
    acabando?: true;
    validade?: true;
    categoria?: string;
    ordem?: Ordem;
    q?: string;
  }) => navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true });

  const visiveis = useMemo(() => {
    const itens = painel?.itens ?? [];
    const termo = (q ?? "").trim().toLowerCase();
    return itens
      .filter(
        (i) =>
          !termo ||
          `${i.nome} ${i.categoria ?? ""} ${i.marcas.join(" ")}`.toLowerCase().includes(termo),
      )
      .filter((i) => !categoria || (i.categoria ?? SEM_CATEGORIA) === categoria)
      .filter((i) => !acabando || i.situacao === "zerado" || i.situacao === "critico")
      .filter((i) => !validade || (i.validade != null && i.validade.situacao !== "ok"))
      .sort((a, b) => {
        const nome = a.nome.localeCompare(b.nome, "pt-BR");
        const dif = (x: number, y: number) => (x === y ? nome : x - y);
        if (ordem === "nome") return nome;
        if (ordem === "menos") return dif(a.saldo, b.saldo);
        if (ordem === "mais") return dif(b.saldo, a.saldo);
        if (ordem === "validade")
          return (a.validade?.dia ?? "9999").localeCompare(b.validade?.dia ?? "9999") || nome;
        if (ordem === "marca")
          return (a.marcas[0] ?? "\uffff").localeCompare(b.marcas[0] ?? "\uffff", "pt-BR") || nome;
        // Padrão e "nível": o que pede atenção sobe.
        return dif(urgencia(a), urgencia(b));
      });
  }, [painel, q, acabando, validade, categoria, ordem]);

  // A lista vem separada por categoria, em ordem alfabética; o que não tem
  // categoria fica por último.
  const grupos = useMemo(() => {
    // Com uma ordem escolhida, a lista vem corrida, sem separar por categoria.
    if (ordem) return [[null, visiveis]] as [string | null, ItemDoEstoque[]][];
    const mapa = new Map<string, ItemDoEstoque[]>();
    for (const i of visiveis) {
      const c = i.categoria ?? SEM_CATEGORIA;
      mapa.set(c, [...(mapa.get(c) ?? []), i]);
    }
    return ([...mapa.entries()] as [string | null, ItemDoEstoque[]][]).sort(([a], [b]) =>
      a === SEM_CATEGORIA
        ? 1
        : b === SEM_CATEGORIA
          ? -1
          : String(a).localeCompare(String(b), "pt-BR"),
    );
  }, [visiveis, ordem]);
  const comValidadeApertada = (painel?.itens ?? []).filter(
    (i) => i.validade != null && i.validade.situacao !== "ok",
  ).length;

  const base = {
    itens: painel?.itens ?? [],
    unidades: painel?.unidades ?? [],
    unidadeAtual: painel?.unidadeAtual ?? null,
    aoFechar: fechar,
  };

  const botaoAdicionar = (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="premium" className="h-9 gap-2 rounded-full">
          <Plus className="h-4 w-4" />
          Adicionar itens
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-2">
        <button
          type="button"
          onClick={() => setFolha({ tipo: "entrada", itemId: null })}
          className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-muted"
        >
          <ArrowDownToLine className="mt-0.5 h-4 w-4 shrink-0 text-success" />
          <span>
            <span className="block text-sm font-medium">Dar entrada em um item</span>
            <span className="block text-xs text-muted-foreground">
              Escolha o item da lista e informe quanto chegou e o preço.
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => setFolha({ tipo: "item", item: null })}
          className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-muted"
        >
          <PackagePlus className="mt-0.5 h-4 w-4 shrink-0 text-violet" />
          <span>
            <span className="block text-sm font-medium">Cadastrar um item novo</span>
            <span className="block text-xs text-muted-foreground">
              Nome, como é comprado e quantas peças vêm em cada caixa.
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => setFolha({ tipo: "nota" })}
          className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-muted"
        >
          <FileScan className="mt-0.5 h-4 w-4 shrink-0 text-pink" />
          <span>
            <span className="block text-sm font-medium">Ler nota, foto ou folha com IA</span>
            <span className="block text-xs text-muted-foreground">
              Envie a foto ou o PDF e a IA traz os itens, quantidades e preços para você conferir.
            </span>
          </span>
        </button>
      </PopoverContent>
    </Popover>
  );

  return (
    <div className="app-bg flex h-dvh overflow-hidden">
      <Sidebar />
      <main className="custom-scroll sem-arrasto-lateral min-w-0 flex-1 overflow-y-auto px-4 py-6 pb-nav md:px-6 md:py-8 lg:px-10 lg:pb-8">
        <PageHeading
          icon={Package}
          title="Estoque"
          subtitle="O que a clínica tem guardado, e o que está para acabar."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {painel?.podeEscolherUnidade && (
                <div
                  className="flex rounded-full border border-border/70 bg-card p-0.5 shadow-1"
                  role="group"
                >
                  {[{ id: "", nome: "Todas" }, ...painel.unidades].map((u) => {
                    const ativa = (unidade ?? "") === u.id;
                    return (
                      <button
                        key={u.id || "todas"}
                        type="button"
                        aria-pressed={ativa}
                        onClick={() =>
                          navigate({
                            search: (prev) => ({ ...prev, unidade: u.id || undefined }),
                            replace: true,
                          })
                        }
                        className={cn(
                          "rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                          ativa
                            ? "bg-foreground text-white"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {u.nome.replace(/^NÓS\s+/i, "")}
                      </button>
                    );
                  })}
                </div>
              )}
              {botaoAdicionar}
            </div>
          }
        />

        {consulta.isLoading || !painel ? (
          <p className="mt-6 text-sm text-muted-foreground">Carregando o estoque…</p>
        ) : (
          <>
            <div className="mt-5">
              <GrupoDeKpis>
                <KpiCard
                  label="Itens no estoque"
                  value={String(painel.resumo.itens)}
                  icon={Boxes}
                  tone="violet"
                  nota={
                    painel.categorias.length ? `${painel.categorias.length} categorias` : undefined
                  }
                  footer={
                    painel.categorias.length ? (
                      <span className="text-muted-foreground">
                        {painel.categorias.length} categorias
                      </span>
                    ) : undefined
                  }
                />
                <KpiCard
                  label="Acabando ou zerados"
                  value={String(painel.resumo.acabando)}
                  icon={AlertTriangle}
                  tone={painel.resumo.acabando > 0 ? "danger" : "success"}
                  corNoValor={painel.resumo.acabando > 0}
                  nota={
                    painel.resumo.zerados ? `${painel.resumo.zerados} zerados` : "nenhum zerado"
                  }
                  footer={
                    <button
                      type="button"
                      className="text-pink hover:underline"
                      onClick={() =>
                        mudar({ acabando: painel.resumo.acabando > 0 ? true : undefined })
                      }
                    >
                      {painel.resumo.acabando > 0 ? "ver só esses" : "tudo em dia"}
                    </button>
                  }
                />
                <KpiCard
                  label="Valor em estoque"
                  value={formatBRL(painel.resumo.valorEmEstoque)}
                  icon={Wallet}
                  tone="violet"
                  nota={
                    painel.resumo.semPreco
                      ? `${painel.resumo.semPreco} sem preço`
                      : "pelo último preço"
                  }
                  footer={
                    <span className="text-muted-foreground">
                      {painel.resumo.semPreco
                        ? `${painel.resumo.semPreco} itens ainda sem preço de compra`
                        : "saldo × último preço pago"}
                    </span>
                  }
                />
                <KpiCard
                  label="Compras no mês"
                  value={formatBRL(painel.comprasDoMes)}
                  icon={ArrowDownToLine}
                  tone="success"
                  nota="entradas com preço"
                  footer={
                    <span className="text-muted-foreground">entradas com preço neste mês</span>
                  }
                />
              </GrupoDeKpis>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1 md:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={q ?? ""}
                  onChange={(e) => mudar({ q: e.target.value || undefined })}
                  placeholder="Buscar item ou categoria"
                  className="h-9 rounded-full pl-9"
                />
              </div>
              <button
                type="button"
                aria-pressed={acabando === true}
                onClick={() => mudar({ acabando: acabando ? undefined : true })}
                className={cn(
                  "h-9 rounded-full border px-3 text-xs font-medium transition-colors",
                  acabando
                    ? "border-danger bg-danger-soft text-danger"
                    : "border-border/70 bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                Só os que estão acabando
              </button>
              {(comValidadeApertada > 0 || validade) && (
                <button
                  type="button"
                  aria-pressed={validade === true}
                  onClick={() => mudar({ validade: validade ? undefined : true })}
                  className={cn(
                    "h-9 rounded-full border px-3 text-xs font-medium transition-colors",
                    validade
                      ? "border-warning bg-warning-soft text-warning"
                      : "border-border/70 bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  Vencidos ou vencendo ({comValidadeApertada})
                </button>
              )}
              {painel.categorias.length > 1 && (
                <Select
                  value={categoria ?? TODAS}
                  onValueChange={(v) => mudar({ categoria: v === TODAS ? undefined : v })}
                >
                  <SelectTrigger className="h-9 w-[230px] rounded-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={TODAS}>Todas as categorias</SelectItem>
                    {painel.categorias.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Select
                value={ordem ?? POR_CATEGORIA}
                onValueChange={(v) =>
                  mudar({ ordem: v === POR_CATEGORIA ? undefined : (v as Ordem) })
                }
              >
                <SelectTrigger className="h-9 w-[230px] rounded-full text-xs" aria-label="Ordenar">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={POR_CATEGORIA}>Separar por categoria</SelectItem>
                  <SelectItem value="nivel">Nível: mais urgente primeiro</SelectItem>
                  <SelectItem value="validade">Validade: mais próxima</SelectItem>
                  <SelectItem value="menos">Quantidade: menor primeiro</SelectItem>
                  <SelectItem value="mais">Quantidade: maior primeiro</SelectItem>
                  <SelectItem value="nome">Nome: A a Z</SelectItem>
                  <SelectItem value="marca">Marca: A a Z</SelectItem>
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                className="ml-auto h-9 gap-2 rounded-full"
                onClick={() => setFolha({ tipo: "ajuste", itemId: null })}
                disabled={!painel.itens.length}
              >
                <SlidersHorizontal className="h-4 w-4" />
                Ajustar contagem
              </Button>
            </div>

            {!painel.itens.length ? (
              <div className="mt-6 rounded-3xl border border-dashed border-border bg-card p-10 text-center shadow-1">
                <Package className="mx-auto h-8 w-8 text-muted-foreground" />
                <p className="mt-3 text-sm font-medium">Nenhum item cadastrado ainda</p>
                <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                  Comece cadastrando o que a clínica usa. Depois é só dar entrada quando chegar uma
                  compra, e o sistema passa a prever quanto tempo cada coisa dura.
                </p>
                <Button
                  variant="premium"
                  className="mt-4 rounded-full"
                  onClick={() => setFolha({ tipo: "item", item: null })}
                >
                  Cadastrar o primeiro item
                </Button>
              </div>
            ) : (
              <div className="mt-4 overflow-hidden rounded-3xl border border-border/70 bg-card shadow-1">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-sm">
                    <thead>
                      <tr className="border-b border-border/70 text-left text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="px-4 py-3 font-medium">Item</th>
                        <th className="px-3 py-3 font-medium">Marca</th>
                        <th className="px-3 py-3 font-medium">Em estoque</th>
                        <th className="px-3 py-3 font-medium">Validade</th>
                        <th className="px-3 py-3 font-medium">Último valor</th>
                        <th className="px-3 py-3 font-medium">Consumo</th>
                        <th className="px-3 py-3 font-medium">Nível</th>
                        <th className="w-10 px-3 py-3" />
                      </tr>
                    </thead>
                    <tbody>
                      {grupos.map(([nomeDoGrupo, itensDoGrupo]) => (
                        <Fragment key={nomeDoGrupo ?? "lista"}>
                          <tr
                            className={cn(
                              "border-b border-border/50 bg-muted/50",
                              nomeDoGrupo == null && "hidden",
                            )}
                          >
                            <th
                              colSpan={8}
                              scope="colgroup"
                              className="px-4 py-2 text-left text-xs font-semibold text-foreground"
                            >
                              {nomeDoGrupo}
                              <span className="ml-2 font-normal text-muted-foreground">
                                {itensDoGrupo.length} {itensDoGrupo.length === 1 ? "item" : "itens"}
                              </span>
                            </th>
                          </tr>
                          {itensDoGrupo.map((i) => (
                            <LinhaDoItem
                              key={i.id}
                              item={i}
                              aoEditar={() => setFolha({ tipo: "item", item: i })}
                              aoEntrar={() => setFolha({ tipo: "entrada", itemId: i.id })}
                              aoSair={() => setFolha({ tipo: "saida", itemId: i.id })}
                              aoAjustar={() => setFolha({ tipo: "ajuste", itemId: i.id })}
                            />
                          ))}
                        </Fragment>
                      ))}
                      {!visiveis.length && (
                        <tr>
                          <td
                            colSpan={8}
                            className="px-4 py-8 text-center text-sm text-muted-foreground"
                          >
                            Nenhum item com esse filtro.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/70 px-4 py-3 text-xs text-muted-foreground">
                  {(["ok", "medio", "baixo", "critico", "zerado", "sem_dados"] as const).map(
                    (sit) => (
                      <span key={sit} className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ background: FAIXA[sit].cor }}
                        />
                        {ROTULO_DA_SITUACAO[sit]}
                      </span>
                    ),
                  )}
                </div>
                <p className="border-t border-border/70 px-4 py-3 text-xs text-muted-foreground">
                  Sem histórico de uso, o nível compara o saldo com o mínimo: até o mínimo é
                  “acabando”, até o dobro é “baixo”. A previsão usa o consumo médio dos últimos 60
                  dias (saídas e perdas) e só aparece com pelo menos uma semana de histórico. A
                  barra enche com 30 dias de folga.
                </p>
              </div>
            )}
          </>
        )}
      </main>

      <FolhaDeEntrada
        {...base}
        aberto={folha.tipo === "entrada"}
        itemInicial={folha.tipo === "entrada" ? folha.itemId : null}
      />
      <FolhaDeSaida
        {...base}
        aberto={folha.tipo === "saida"}
        itemInicial={folha.tipo === "saida" ? folha.itemId : null}
      />
      <FolhaDeAjuste
        {...base}
        aberto={folha.tipo === "ajuste"}
        itemInicial={folha.tipo === "ajuste" ? folha.itemId : null}
      />
      <FolhaDeNota
        aberto={folha.tipo === "nota"}
        aoFechar={fechar}
        itens={painel?.itens ?? []}
        unidades={painel?.unidades ?? []}
        unidadeAtual={painel?.unidadeAtual ?? null}
      />
      <FolhaDeItem
        aberto={folha.tipo === "item"}
        aoFechar={fechar}
        item={folha.tipo === "item" ? folha.item : null}
        categorias={painel?.categorias ?? []}
      />
    </div>
  );
}

function LinhaDoItem({
  item: i,
  aoEditar,
  aoEntrar,
  aoSair,
  aoAjustar,
}: {
  item: ItemDoEstoque;
  aoEditar: () => void;
  aoEntrar: () => void;
  aoSair: () => void;
  aoAjustar: () => void;
}) {
  return (
    <tr className="border-b border-border/50 last:border-0 hover:bg-muted/40">
      <td
        className="px-4 py-3"
        style={
          i.situacao === "critico" || i.situacao === "zerado"
            ? { boxShadow: `inset 4px 0 0 ${FAIXA[i.situacao].cor}` }
            : undefined
        }
      >
        <p className="font-medium">{i.nome}</p>
        {i.observacoes && (
          <p className="max-w-[340px] truncate text-xs text-muted-foreground" title={i.observacoes}>
            {i.observacoes}
          </p>
        )}
      </td>
      <td className="px-3 py-3 text-muted-foreground">
        {i.marcas.length ? (
          <>
            <p className="text-foreground">{i.marcas[0]}</p>
            {i.marcas.length > 1 && (
              <p className="text-xs" title={i.marcas.slice(1).join(", ")}>
                + {i.marcas.slice(1, 3).join(", ")}
                {i.marcas.length > 3 ? "…" : ""}
              </p>
            )}
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="px-3 py-3">
        <p className="font-medium tabular-nums">{i.saldoEmTexto}</p>
        {i.unidadesPorEmbalagem > 1 && (
          <p className="text-xs tabular-nums text-muted-foreground">
            {i.rotuloEmbalagem} com {i.unidadesPorEmbalagem.toLocaleString("pt-BR")}{" "}
            {i.rotuloUnidade}s
          </p>
        )}
      </td>
      <td className="px-3 py-3 tabular-nums">
        {i.validade ? (
          <>
            <span
              className={cn(
                "inline-block rounded-full px-2 py-0.5 text-xs font-semibold",
                i.validade.situacao === "vencido"
                  ? "bg-danger-soft text-danger"
                  : i.validade.situacao === "vence_logo"
                    ? "bg-warning-soft text-warning"
                    : "text-foreground",
                i.validade.situacao === "ok" && "px-0 font-normal",
              )}
            >
              {i.validade.situacao === "vencido" ? "Venceu " : ""}
              {diaBr(i.validade.dia)}
            </span>
            {i.validade.lote && (
              <p className="text-xs text-muted-foreground">lote {i.validade.lote}</p>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td className="px-3 py-3 tabular-nums">
        {i.compra ? (
          <>
            <p>
              {moedaCurta(i.compra.custoUnitario)}
              <span className="text-xs text-muted-foreground"> / {i.rotuloUnidade}</span>
            </p>
            <p className="text-xs text-muted-foreground">
              {i.compra.custoPorEmbalagem != null && i.unidadesPorEmbalagem > 1
                ? `${formatBRL(i.compra.custoPorEmbalagem)} / ${i.rotuloEmbalagem} · `
                : ""}
              {i.compra.variacaoPct != null && i.compra.variacaoPct !== 0 && (
                <span className={i.compra.variacaoPct > 0 ? "text-danger" : "text-success"}>
                  {i.compra.variacaoPct > 0 ? "▲" : "▼"}{" "}
                  {Math.abs(i.compra.variacaoPct).toLocaleString("pt-BR")}%
                </span>
              )}
            </p>
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td className="px-3 py-3 tabular-nums">
        {i.consumoPorDia != null ? (
          <>
            <p>{i.consumoPorDia.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} /dia</p>
            {i.diasRestantes != null && (
              <p className="text-xs text-muted-foreground">
                {i.diasRestantes === 0
                  ? "acabou"
                  : `dura ~${i.diasRestantes} dia${i.diasRestantes === 1 ? "" : "s"}`}
              </p>
            )}
          </>
        ) : (
          <span className="text-xs text-muted-foreground">
            {i.diasObservados < 7 ? "poucos dados" : "sem saídas"}
          </span>
        )}
      </td>
      <td className="px-3 py-3">
        <div
          role="meter"
          aria-label={`Nível de ${i.nome}: ${ROTULO_DA_SITUACAO[i.situacao]}`}
          aria-valuemin={0}
          aria-valuemax={4}
          aria-valuenow={FAIXA[i.situacao].gomos}
          className="flex w-28 gap-1"
        >
          {[1, 2, 3, 4].map((g) => (
            <span
              key={g}
              className="h-3 flex-1 rounded-sm bg-muted"
              style={
                g <= FAIXA[i.situacao].gomos ? { background: FAIXA[i.situacao].cor } : undefined
              }
            />
          ))}
        </div>
        <p className="mt-1 whitespace-nowrap text-xs">
          <span className="font-medium">{ROTULO_DA_SITUACAO[i.situacao]}</span>
          <span className="text-muted-foreground">
            {i.minimoUnidades > 0
              ? ` · mínimo ${i.minimoUnidades.toLocaleString("pt-BR")}`
              : i.situacao === "sem_dados"
                ? " · sem mínimo"
                : ""}
          </span>
        </p>
      </td>
      <td className="px-3 py-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label={`Ações de ${i.nome}`}
            >
              <ChevronDown className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={aoEntrar}>
              <ArrowDownToLine className="mr-2 h-4 w-4" /> Dar entrada
            </DropdownMenuItem>
            <DropdownMenuItem onClick={aoSair}>
              <ArrowUpFromLine className="mr-2 h-4 w-4" /> Dar saída
            </DropdownMenuItem>
            <DropdownMenuItem onClick={aoAjustar}>
              <SlidersHorizontal className="mr-2 h-4 w-4" /> Ajustar contagem
            </DropdownMenuItem>
            <DropdownMenuItem onClick={aoEditar}>
              <Pencil className="mr-2 h-4 w-4" /> Editar item
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
}
