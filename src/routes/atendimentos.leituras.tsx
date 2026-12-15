/* eslint-disable @typescript-eslint/no-explicit-any -- a ficha é jsonb livre lido do banco */
import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  Clock,
  Hand,
  Loader2,
  OctagonX,
  PauseCircle,
  Plus,
  Send,
  ThumbsDown,
  ThumbsUp,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeading } from "@/components/layout/PageHeading";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { Segmentado } from "@/components/ui/segmentado";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  conferirFicha,
  conferirRecovery,
  conversaDaFicha,
  listarFichas,
  listarRecovery,
  painelDaLeitura,
  salvarAjustesDaLeitura,
  type AvaliacaoDoRecovery,
  type FichaNaLista,
  type PainelDaLeitura,
} from "@/lib/atendimentos/leituras.functions";
import {
  ABORDAGEM_DO_RECOVERY,
  CONFIANCA,
  DECISAO_DO_RECOVERY,
  depoisDaParada,
  DESFECHO,
  FASE_DO_RECOVERY,
  RITMO_DO_RECOVERY,
  ENGAJAMENTO,
  ESTAGIO,
  FALHA,
  SENTIMENTO,
  SILENCIO,
  rotulo,
} from "@/lib/atendimentos/rotulosDaLeitura";
import { cn } from "@/lib/utils";

// A central da Leitura da conversa (15/12): o que a IA está vendo nas
// conversas, a conferência humana das fichas e os ajustes da clínica.
export const Route = createFileRoute("/atendimentos/leituras")({
  ssr: false,
  head: () => ({ meta: [{ title: "Leituras · Atendimentos · NÓS Conecta" }] }),
  errorComponent: ({ error }) => (
    <ResponsiveRouteState error={error} title="Não foi possível carregar as leituras" semSidebar />
  ),
  notFoundComponent: () => (
    <ResponsiveRouteState title="Página não encontrada" notFound semSidebar />
  ),
  component: LeiturasPage,
});

type Aba = "geral" | "conferir" | "recovery" | "ajustes";
const META_DE_CONFERENCIA = 30;

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

function LeiturasPage() {
  const [aba, setAba] = useState<Aba>("geral");
  const [dias, setDias] = useState(30);
  const buscar = useServerFn(painelDaLeitura);
  const painel = useQuery({
    queryKey: ["painel-da-leitura", dias],
    queryFn: () => buscar({ data: { dias } }),
    staleTime: 60_000,
  });
  const p = painel.data;

  return (
    <main className="flex flex-1 flex-col pb-nav lg:pb-8">
      <PageHeading
        className="px-4 pb-2 pt-6 sm:px-6 lg:px-10 lg:pt-7"
        kicker="Inteligência"
        title="Leitura da conversa"
        subtitle={
          p
            ? p.ligada
              ? `Ligada · ${p.pessoas} pessoas lidas nos últimos ${dias} dias`
              : "Desligada — nenhuma conversa está sendo lida"
            : undefined
        }
      />
      <div className="px-4 pb-5 sm:px-6 lg:px-10">
        <div className="max-w-xl">
          <Segmentado
            rotulo="Seção"
            valor={aba}
            aoMudar={setAba}
            opcoes={[
              { id: "geral", rotulo: "Visão geral" },
              { id: "conferir", rotulo: "Conferir" },
              { id: "recovery", rotulo: "Recovery" },
              { id: "ajustes", rotulo: "Ajustes" },
            ]}
          />
        </div>
      </div>

      {painel.isLoading ? (
        <Carregando />
      ) : painel.error ? (
        <p className="px-4 text-sm text-danger sm:px-6 lg:px-10">
          {(painel.error as Error).message}
        </p>
      ) : !p ? null : aba === "geral" ? (
        <VisaoGeral p={p} dias={dias} setDias={setDias} irParaConferir={() => setAba("conferir")} />
      ) : aba === "conferir" ? (
        <Conferir />
      ) : aba === "recovery" ? (
        <Recovery modo={p.recoveryModo} />
      ) : (
        <Ajustes p={p} />
      )}
    </main>
  );
}

function Carregando() {
  return (
    <div className="flex justify-center py-16">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
  );
}

// ── Visão geral ────────────────────────────────────────────────────────────

function VisaoGeral({
  p,
  dias,
  setDias,
  irParaConferir,
}: {
  p: PainelDaLeitura;
  dias: number;
  setDias: (d: number) => void;
  irParaConferir: () => void;
}) {
  const conferidas = p.conferidas.certas + p.conferidas.erradas;
  const acerto = conferidas ? Math.round((p.conferidas.certas / conferidas) * 100) : null;

  const periodo = (
    <div className="flex items-center justify-end gap-1.5">
      {[7, 30, 90].map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => setDias(d)}
          className={cn(
            "press rounded-full px-3 py-1 text-xs font-medium transition-colors",
            dias === d
              ? "bg-foreground text-white"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {d} dias
        </button>
      ))}
    </div>
  );

  if (!p.fichas)
    return (
      <div className="grid gap-5">
        <div className="px-4 sm:px-6 lg:px-10">{periodo}</div>
        <Vazio
          titulo="Nenhuma conversa lida neste período"
          texto={
            p.ligada
              ? "A leitura roda a cada 10 minutos, em conversas paradas há meia hora. As fichas aparecem aqui."
              : "Ligue a leitura em Ajustes para começar."
          }
        />
      </div>
    );

  return (
    <div className="grid gap-5 px-4 sm:px-6 lg:px-10">
      {periodo}

      {/* ── O que pede alguém agora ─────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Destaque
          icone={OctagonX}
          tom="text-danger"
          numero={p.pediuParar}
          rotulo="Pediram para parar"
          nota="Ninguém deve mandar mensagem"
        />
        <Destaque
          icone={Hand}
          tom="text-warning"
          numero={p.pediuHumano}
          rotulo="Querem falar com alguém"
          nota="Pediram uma pessoa"
        />
        <Destaque
          icone={Clock}
          tom="text-coral"
          numero={p.pendenciasDaClinica}
          rotulo="Esperando a clínica"
          nota="A próxima resposta é nossa"
        />
        <Destaque
          icone={PauseCircle}
          tom="text-muted-foreground"
          numero={p.pausas}
          rotulo="Pediram um tempo"
          nota="Respeitar o prazo"
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Painel titulo="Por que as pessoas somem">
          <Barras itens={p.silencios.map((x) => ({ rotulo: rotulo(SILENCIO, x.chave), n: x.n }))} />
        </Painel>
        <Painel titulo="Onde o atendimento falhou">
          <Barras
            itens={p.falhas.map((x) => ({ rotulo: rotulo(FALHA, x.chave), n: x.n }))}
            tom="bg-danger/70"
            vazio="Nenhuma falha encontrada"
          />
        </Painel>
        <Painel titulo="Em que pé estão">
          <Barras itens={p.estagios.map((x) => ({ rotulo: rotulo(ESTAGIO, x.chave), n: x.n }))} />
        </Painel>
        <Painel titulo="Como terminaram">
          <Barras itens={p.desfechos.map((x) => ({ rotulo: rotulo(DESFECHO, x.chave), n: x.n }))} />
        </Painel>
        <Painel titulo="Pediram e não temos">
          {p.naoTemos.length ? (
            <ul className="divide-y divide-border/70">
              {p.naoTemos.map((x) => (
                <li key={x.texto} className="flex items-baseline gap-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 first-letter:uppercase">{x.texto}</span>
                  <span className="tabular-nums text-muted-foreground">{x.n}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-2 text-sm text-muted-foreground">Ninguém pediu algo fora da lista.</p>
          )}
        </Painel>
        {p.perguntas.length > 0 && (
          <Painel titulo="Suas perguntas">
            <ul className="grid gap-4">
              {p.perguntas.map((q) => {
                const total = q.sim + q.nao;
                return (
                  <li key={q.id}>
                    <p className="text-sm">{q.texto}</p>
                    <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-muted">
                      {total > 0 && (
                        <span
                          className="bg-gradient-primary"
                          style={{ width: `${(q.sim / total) * 100}%` }}
                        />
                      )}
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {q.sim} sim · {q.nao} não
                    </p>
                  </li>
                );
              })}
            </ul>
          </Painel>
        )}
      </div>

      {/* ── A saúde da própria leitura ──────────────────────────────────── */}
      <Painel titulo="A leitura está acertando?">
        <div className="grid gap-5 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-semibold tabular-nums tracking-tight">
                {conferidas}
              </span>
              <span className="text-sm text-muted-foreground">
                de {META_DE_CONFERENCIA} fichas conferidas
                {acerto !== null && ` · ${acerto}% certas`}
              </span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-gradient-primary transition-[width] duration-500"
                style={{ width: `${Math.min(100, (conferidas / META_DE_CONFERENCIA) * 100)}%` }}
              />
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Com {META_DE_CONFERENCIA} fichas conferidas, a leitura pode começar a agir sozinha —
              parar mensagens, avisar a equipe. {p.marcadas} de {p.fichas} leituras tiveram algo
              descartado pela checagem automática · ~{p.tokensPorLeitura.toLocaleString("pt-BR")}{" "}
              tokens por leitura.
            </p>
          </div>
          <Button variant="premium" onClick={irParaConferir}>
            Conferir fichas
          </Button>
        </div>
      </Painel>
    </div>
  );
}

function Destaque({
  icone: Icone,
  tom,
  numero,
  rotulo: r,
  nota,
}: {
  icone: typeof Hand;
  tom: string;
  numero: number;
  rotulo: string;
  nota: string;
}) {
  return (
    <div className="surface-card p-5">
      <Icone className={cn("h-5 w-5", tom)} strokeWidth={1.75} />
      <p className="mt-4 text-3xl font-semibold tabular-nums tracking-tight">{numero}</p>
      <p className="mt-1 text-sm font-medium">{r}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{nota}</p>
    </div>
  );
}

function Painel({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="surface-card p-5 sm:p-6">
      <h2 className="mb-4 text-sm font-semibold">{titulo}</h2>
      {children}
    </section>
  );
}

function Barras({
  itens,
  tom = "bg-foreground/80",
  vazio = "Nada por aqui ainda",
}: {
  itens: { rotulo: string; n: number }[];
  tom?: string;
  vazio?: string;
}) {
  if (!itens.length) return <p className="py-2 text-sm text-muted-foreground">{vazio}</p>;
  const max = Math.max(...itens.map((i) => i.n));
  return (
    <ul className="grid gap-3">
      {itens.slice(0, 7).map((i) => (
        <li key={i.rotulo} className="grid grid-cols-[minmax(0,11rem)_1fr_2rem] items-center gap-3">
          <span className="truncate text-sm">{i.rotulo}</span>
          <span className="h-2 overflow-hidden rounded-full bg-muted">
            <span
              className={cn("block h-full rounded-full", tom)}
              style={{ width: `${(i.n / max) * 100}%` }}
            />
          </span>
          <span className="text-right text-sm tabular-nums text-muted-foreground">{i.n}</span>
        </li>
      ))}
    </ul>
  );
}

function Vazio({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="mx-4 grid place-items-center rounded-3xl border border-dashed border-border px-6 py-20 text-center sm:mx-6 lg:mx-10">
      <p className="text-base font-semibold">{titulo}</p>
      <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">{texto}</p>
    </div>
  );
}

// ── Conferir ───────────────────────────────────────────────────────────────

function Conferir() {
  const buscar = useServerFn(listarFichas);
  const fichas = useQuery({
    queryKey: ["conversa-fichas"],
    queryFn: () => buscar(),
    staleTime: 60_000,
  });
  const [aberta, setAberta] = useState<string | null>(null);
  const [soFaltando, setSoFaltando] = useState(true);
  const todas = fichas.data ?? [];
  const lista = soFaltando ? todas.filter((f) => !f.conferencia || f.id === aberta) : todas;
  const atual = todas.find((f) => f.id === aberta) ?? lista[0] ?? null;

  if (fichas.isLoading) return <Carregando />;
  if (!todas.length)
    return (
      <Vazio
        titulo="Nenhuma ficha para conferir"
        texto="As fichas aparecem aqui assim que a leitura ler as primeiras conversas."
      />
    );

  // Depois de marcar, a próxima que falta — o ritmo de quem confere 30 seguidas.
  const proxima = () => {
    const i = todas.findIndex((f) => f.id === atual?.id);
    const seguinte =
      todas.slice(i + 1).find((f) => !f.conferencia) ??
      todas.find((f) => f.id !== atual?.id && !f.conferencia);
    setAberta(seguinte?.id ?? null);
  };

  return (
    <div className="grid min-h-0 flex-1 gap-4 px-4 sm:px-6 lg:grid-cols-[260px_minmax(0,1fr)_minmax(0,1fr)] lg:px-10">
      <div className="surface-card flex max-h-[75vh] flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
          <span className="text-xs font-medium text-muted-foreground">
            {todas.filter((f) => f.conferencia).length} de {todas.length} conferidas
          </span>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Só faltando
            <Switch checked={soFaltando} onCheckedChange={setSoFaltando} />
          </label>
        </div>
        <ul className="custom-scroll flex-1 overflow-y-auto p-1">
          {lista.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => setAberta(f.id)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted/60",
                  atual?.id === f.id && "bg-muted",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{f.nome}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {quando(f.criadaEm)} · {rotulo(ESTAGIO, f.ficha?.estagio)}
                  </span>
                </span>
                {f.conferencia === "certa" ? (
                  <Check className="h-4 w-4 shrink-0 text-success" />
                ) : f.conferencia === "errada" ? (
                  <X className="h-4 w-4 shrink-0 text-danger" />
                ) : (
                  f.marcas.length > 0 && (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />
                  )
                )}
              </button>
            </li>
          ))}
          {!lista.length && (
            <li className="px-3 py-10 text-center text-sm text-muted-foreground">
              Tudo conferido.
            </li>
          )}
        </ul>
      </div>
      {atual && <Conversa ficha={atual} />}
      {atual && <Ficha key={atual.id} ficha={atual} aoConferir={proxima} />}
    </div>
  );
}

function Conversa({ ficha }: { ficha: FichaNaLista }) {
  const buscar = useServerFn(conversaDaFicha);
  const q = useQuery({
    queryKey: ["conversa-da-ficha", ficha.id],
    queryFn: () => buscar({ data: { id: ficha.id } }),
  });
  return (
    <section className="surface-card custom-scroll max-h-[75vh] overflow-y-auto p-5">
      <h2 className="mb-4 text-sm font-semibold">Conversa</h2>
      {q.isLoading && <Carregando />}
      <div className="flex flex-col gap-1.5">
        {(q.data ?? []).map((m) => (
          <div
            key={m.id}
            className={cn(
              "max-w-[85%] rounded-2xl px-3.5 py-2 text-sm",
              m.fromMe ? "self-end bg-muted" : "self-start border border-border bg-white",
            )}
          >
            <p className="whitespace-pre-wrap break-words">{m.texto}</p>
            <p className="mt-0.5 text-right text-3xs text-muted-foreground">{quando(m.em)}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Linha({
  rotulo: r,
  valor,
  prova,
  forte,
}: {
  rotulo: string;
  valor: React.ReactNode;
  prova?: string | null;
  forte?: boolean;
}) {
  if (valor === null || valor === undefined || valor === "") return null;
  return (
    <div className="py-2.5">
      <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">{r}</p>
      <p className={cn("mt-0.5 text-sm", forte && "font-semibold text-danger")}>{valor}</p>
      {prova && (
        <p className="mt-1 border-l-2 border-border pl-2 text-xs italic text-muted-foreground">
          “{prova}”
        </p>
      )}
    </div>
  );
}

function Ficha({ ficha: f, aoConferir }: { ficha: FichaNaLista; aoConferir: () => void }) {
  const x = f.ficha ?? {};
  const qc = useQueryClient();
  const conferir = useServerFn(conferirFicha);
  const [nota, setNota] = useState(f.conferenciaNota ?? "");
  const [escrevendo, setEscrevendo] = useState(f.conferencia === "errada");
  const marcar = useMutation({
    mutationFn: (conferencia: "certa" | "errada" | null) =>
      conferir({ data: { id: f.id, conferencia, nota } }),
    onSuccess: (_r, conferencia) => {
      qc.setQueryData<FichaNaLista[]>(["conversa-fichas"], (lista) =>
        lista?.map((y) =>
          y.id === f.id ? { ...y, conferencia, conferenciaNota: nota || null } : y,
        ),
      );
      qc.invalidateQueries({ queryKey: ["painel-da-leitura"] });
      if (conferencia) aoConferir();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <section className="surface-card flex max-h-[75vh] flex-col overflow-hidden">
      <div className="custom-scroll flex-1 overflow-y-auto px-5 pt-5">
        <h2 className="text-sm font-semibold">Ficha</h2>
        {f.marcas.length > 0 && (
          <div className="mt-3 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
            Descartado pela checagem: {f.marcas.join(" · ")}
          </div>
        )}
        <div className="divide-y divide-border/60">
          <Linha rotulo="Resumo" valor={x.resumo} />
          <Linha
            rotulo="Pediu para parar"
            valor={x.pediu_para_parar?.valor === "sim" ? "Sim" : null}
            prova={x.pediu_para_parar?.evidencia}
            forte
          />
          <Linha
            rotulo="Pediu uma pessoa"
            valor={x.pediu_humano?.valor === "sim" ? "Sim" : null}
            prova={x.pediu_humano?.evidencia}
          />
          <Linha
            rotulo="Pediu um tempo"
            valor={x.pediu_pausa?.prazo}
            prova={x.pediu_pausa?.evidencia}
          />
          <Linha rotulo="Quer" valor={x.intencao?.texto} prova={x.intencao?.evidencia} />
          <Linha rotulo="Produto" valor={x.produto_de_interesse} />
          <Linha
            rotulo="Pediu e não temos"
            valor={x.pediu_algo_que_nao_temos?.texto}
            prova={x.pediu_algo_que_nao_temos?.evidencia}
          />
          <Linha rotulo="Em que pé está" valor={rotulo(ESTAGIO, x.estagio)} />
          <Linha
            rotulo="Desfecho"
            valor={rotulo(DESFECHO, x.desfecho?.valor)}
            prova={x.desfecho?.evidencia}
          />
          <Linha
            rotulo="Sentimento"
            valor={rotulo(SENTIMENTO, x.sentimento?.valor)}
            prova={x.sentimento?.evidencia}
          />
          <Linha
            rotulo="Objeção"
            valor={x.objecao_declarada?.texto}
            prova={x.objecao_declarada?.evidencia}
          />
          <Linha
            rotulo="Engajamento"
            valor={`${rotulo(ENGAJAMENTO, x.engajamento)} · compromisso ${x.nivel_de_compromisso ?? 0} de 5`}
          />
          <Linha
            rotulo="Pendência"
            valor={
              x.pendencia_aberta
                ? `${x.pendencia_aberta.de_quem === "da_empresa" ? "Da clínica" : "Do cliente"}: ${x.pendencia_aberta.texto}`
                : null
            }
            prova={x.pendencia_aberta?.evidencia}
          />
          <Linha rotulo="Silêncio" valor={rotulo(SILENCIO, x.tipo_de_silencio)} />
          {(x.falha_do_atendimento ?? []).map((z: any, i: number) => (
            <Linha
              key={`f${i}`}
              rotulo={`Falha · ${rotulo(FALHA, z.tipo)}`}
              valor={z.texto}
              prova={z.evidencia}
            />
          ))}
          {(x.fatos_novos ?? []).map((z: any, i: number) => (
            <Linha
              key={`d${i}`}
              rotulo={z.sensivel ? "Contou (sensível)" : "Contou"}
              valor={z.texto}
              prova={z.evidencia}
            />
          ))}
          <Linha
            rotulo="Confiança"
            valor={
              x.confianca
                ? `${rotulo(CONFIANCA, x.confianca.valor)}${x.confianca.motivo ? ` — ${x.confianca.motivo}` : ""}`
                : null
            }
          />
        </div>
        <p className="pb-4 pt-2 text-3xs text-muted-foreground">
          {f.modelo ?? "modelo ?"} · {f.tokensEntrada ?? 0} + {f.tokensSaida ?? 0} tokens
        </p>
      </div>

      {/* ── A conferência ───────────────────────────────────────────────── */}
      <div className="border-t border-border/70 bg-white/70 p-4">
        {escrevendo && (
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="O que a ficha errou? (opcional)"
            rows={2}
            className="mb-3 w-full resize-none rounded-xl border border-border bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
          />
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            disabled={marcar.isPending}
            className={cn(f.conferencia === "errada" && "border-danger text-danger")}
            onClick={() => (escrevendo ? marcar.mutate("errada") : setEscrevendo(true))}
          >
            <X className="h-4 w-4" />
            {escrevendo ? "Salvar como errada" : "Errada"}
          </Button>
          <Button
            variant="premium"
            disabled={marcar.isPending}
            onClick={() => marcar.mutate("certa")}
          >
            {marcar.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            Certa
          </Button>
        </div>
        {f.conferencia && (
          <button
            type="button"
            onClick={() => marcar.mutate(null)}
            className="mt-2 w-full text-center text-xs text-muted-foreground hover:text-foreground"
          >
            Desfazer conferência
          </button>
        )}
      </div>
    </section>
  );
}

// ── Ajustes ────────────────────────────────────────────────────────────────

function Ajustes({ p }: { p: PainelDaLeitura }) {
  const qc = useQueryClient();
  const salvar = useServerFn(salvarAjustesDaLeitura);
  const salvas = useMemo(() => p.perguntas.map(({ id, texto }) => ({ id, texto })), [p]);
  const [ligada, setLigada] = useState(p.ligada);
  const [sombra, setSombra] = useState(p.recoveryModo !== "desligado");
  const [perguntas, setPerguntas] = useState(salvas);
  const [nova, setNova] = useState("");
  useEffect(() => {
    setLigada(p.ligada);
    setSombra(p.recoveryModo !== "desligado");
    setPerguntas(salvas);
  }, [p.ligada, p.recoveryModo, salvas]);

  const mudou =
    ligada !== p.ligada ||
    sombra !== (p.recoveryModo !== "desligado") ||
    JSON.stringify(perguntas) !== JSON.stringify(salvas);

  const gravar = useMutation({
    mutationFn: () => salvar({ data: { ligada, recoveryEmSombra: sombra, perguntas } }),
    onSuccess: () => {
      toast.success("Ajustes salvos");
      qc.invalidateQueries({ queryKey: ["painel-da-leitura"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const adicionar = () => {
    const t = nova.trim();
    if (!t || perguntas.length >= 10) return;
    setPerguntas([...perguntas, { id: "", texto: t }]);
    setNova("");
  };

  return (
    <div className="grid max-w-2xl gap-5 px-4 sm:px-6 lg:px-10">
      <section className="surface-card flex items-start gap-4 p-5 sm:p-6">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Ler as conversas</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            A cada 10 minutos, as conversas paradas há meia hora são lidas e viram uma ficha: o que
            a pessoa quer, o que falta, se pediu para parar. Áudios são transcritos.
          </p>
        </div>
        <Switch checked={ligada} onCheckedChange={setLigada} aria-label="Ler as conversas" />
      </section>

      <section className="surface-card flex items-start gap-4 p-5 sm:p-6">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Recovery em modo sombra</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Com a ficha em mãos, ele decide quem retomar, quando e com qual mensagem — mas não envia
            nada. Vocês conferem na aba Recovery antes de ele ganhar a chave de enviar.
          </p>
        </div>
        <Switch
          checked={sombra}
          onCheckedChange={setSombra}
          disabled={!ligada}
          aria-label="Recovery em modo sombra"
        />
      </section>

      <section className="surface-card p-5 sm:p-6">
        <h2 className="text-sm font-semibold">Suas perguntas</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Perguntas de sim ou não que a leitura responde em toda conversa, sempre com o trecho que
          prova. Ex.: “A pessoa perguntou sobre parcelamento?”
        </p>
        {perguntas.length > 0 && (
          <ul className="mt-4 divide-y divide-border/70">
            {perguntas.map((q, i) => (
              <li key={q.id || `nova-${i}`} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1 text-sm">{q.texto}</span>
                <button
                  type="button"
                  onClick={() => setPerguntas(perguntas.filter((_, j) => j !== i))}
                  className="press grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label="Remover pergunta"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {perguntas.length < 10 && (
          <form
            className="mt-4 flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              adicionar();
            }}
          >
            <input
              value={nova}
              onChange={(e) => setNova(e.target.value)}
              maxLength={200}
              placeholder="Nova pergunta"
              className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
            <Button type="submit" variant="outline" size="sm" disabled={!nova.trim()}>
              <Plus className="h-4 w-4" /> Adicionar
            </Button>
          </form>
        )}
      </section>

      <div className="flex justify-end">
        <Button
          variant="premium"
          disabled={!mudou || gravar.isPending}
          onClick={() => gravar.mutate()}
        >
          {gravar.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          Salvar ajustes
        </Button>
      </div>
    </div>
  );
}

// ── Recovery ───────────────────────────────────────────────────────────────

type FiltroDoRecovery = "todas" | "mandar" | "chamar_equipe" | "nao_mandar";

const TOM_DA_DECISAO: Record<string, string> = {
  mandar: "bg-foreground text-white",
  chamar_equipe: "bg-coral-soft text-coral",
  nao_mandar: "bg-muted text-muted-foreground",
  pausar: "bg-muted text-muted-foreground",
  parar: "bg-danger-soft text-danger",
};

function Recovery({ modo }: { modo: PainelDaLeitura["recoveryModo"] }) {
  const buscar = useServerFn(listarRecovery);
  const q = useQuery({
    queryKey: ["recovery-avaliacoes"],
    queryFn: () => buscar(),
    staleTime: 60_000,
  });
  const [filtro, setFiltro] = useState<FiltroDoRecovery>("mandar");
  const todas = q.data ?? [];
  const conta = (d: string) => todas.filter((a) => a.decisao === d).length;
  const lista = todas.filter((a) =>
    filtro === "todas"
      ? true
      : filtro === "nao_mandar"
        ? a.decisao === "nao_mandar" || a.decisao === "pausar" || a.decisao === "parar"
        : a.decisao === filtro,
  );

  if (q.isLoading) return <Carregando />;

  return (
    <div className="grid max-w-3xl gap-5 px-4 sm:px-6 lg:px-10">
      <section className="surface-card p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "mt-1 h-2 w-2 shrink-0 rounded-full",
              modo === "desligado" ? "bg-muted-foreground/40" : "bg-warning",
            )}
          />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">
              {modo === "desligado" ? "Recovery desligado" : "Modo sombra"}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Um motor só para follow-up, retomada e reativação. Ele lê a ficha de cada conversa
              parada e decide em momentos que dependem de como ela parou. Aqui está o que ele
              <strong className="font-medium text-foreground"> faria</strong> — nada foi enviado.
            </p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3 text-center">
          <Contagem numero={conta("mandar")} rotulo="Mandaria" />
          <Contagem numero={conta("chamar_equipe")} rotulo="Chamaria a equipe" />
          <Contagem
            numero={conta("nao_mandar") + conta("pausar") + conta("parar")}
            rotulo="Não mandaria"
          />
        </div>
      </section>

      <div className="max-w-lg">
        <Segmentado
          rotulo="Filtrar decisões"
          valor={filtro}
          aoMudar={setFiltro}
          opcoes={[
            { id: "mandar", rotulo: "Mandaria" },
            { id: "chamar_equipe", rotulo: "Equipe" },
            { id: "nao_mandar", rotulo: "Não" },
            { id: "todas", rotulo: "Todas" },
          ]}
        />
      </div>

      {!lista.length ? (
        <div className="grid place-items-center rounded-3xl border border-dashed border-border px-6 py-16 text-center">
          <p className="text-base font-semibold">Nada por aqui ainda</p>
          <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
            O Recovery avalia de 10 em 10 minutos, das 8h às 20h, as conversas que já têm ficha.
          </p>
        </div>
      ) : (
        <ul className="grid gap-3">
          {lista.map((a) => (
            <CartaoDoRecovery key={a.id} a={a} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Contagem({ numero, rotulo: r }: { numero: number; rotulo: string }) {
  return (
    <div className="rounded-2xl bg-muted/60 px-3 py-3">
      <p className="text-2xl font-semibold tabular-nums tracking-tight">{numero}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{r}</p>
    </div>
  );
}

function CartaoDoRecovery({ a }: { a: AvaliacaoDoRecovery }) {
  const qc = useQueryClient();
  const conferir = useServerFn(conferirRecovery);
  const marcar = useMutation({
    mutationFn: (conferencia: "boa" | "ruim" | null) =>
      conferir({ data: { id: a.id, conferencia } }),
    onSuccess: (_r, conferencia) =>
      qc.setQueryData<AvaliacaoDoRecovery[]>(["recovery-avaliacoes"], (l) =>
        l?.map((x) => (x.id === a.id ? { ...x, conferencia } : x)),
      ),
    onError: (e) => toast.error((e as Error).message),
  });
  const Icone = a.decisao === "mandar" ? Send : a.decisao === "chamar_equipe" ? Users : X;

  return (
    <li className="surface-card p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{a.nome}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {FASE_DO_RECOVERY[a.fase]} · {depoisDaParada(a.momentoMin)} depois de parar ·{" "}
            {rotulo(RITMO_DO_RECOVERY, a.ritmo)}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
            TOM_DA_DECISAO[a.decisao],
          )}
        >
          <Icone className="h-3 w-3" />
          {DECISAO_DO_RECOVERY[a.decisao]}
        </span>
      </div>

      {a.mensagem && (
        <div className="mt-4 flex justify-end">
          <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-gradient-primary px-3.5 py-2 text-sm text-white">
            {a.mensagem}
          </p>
        </div>
      )}

      {a.motivo && (
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {a.abordagem && (
            <span className="font-medium text-foreground">
              {rotulo(ABORDAGEM_DO_RECOVERY, a.abordagem)} ·{" "}
            </span>
          )}
          {a.motivo}
        </p>
      )}

      <div className="mt-4 flex items-center gap-2">
        <span className="text-3xs uppercase tracking-wide text-muted-foreground">
          {a.quemDecidiu === "regra" ? "Regra fixa" : "IA"} · {quando(a.criadaEm)}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <span className="mr-1 text-xs text-muted-foreground">Decisão certa?</span>
          <button
            type="button"
            aria-label="Boa decisão"
            disabled={marcar.isPending}
            onClick={() => marcar.mutate(a.conferencia === "boa" ? null : "boa")}
            className={cn(
              "press grid h-8 w-8 place-items-center rounded-full transition-colors",
              a.conferencia === "boa"
                ? "bg-success text-white"
                : "text-muted-foreground hover:bg-muted",
            )}
          >
            <ThumbsUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Decisão ruim"
            disabled={marcar.isPending}
            onClick={() => marcar.mutate(a.conferencia === "ruim" ? null : "ruim")}
            className={cn(
              "press grid h-8 w-8 place-items-center rounded-full transition-colors",
              a.conferencia === "ruim"
                ? "bg-danger text-white"
                : "text-muted-foreground hover:bg-muted",
            )}
          >
            <ThumbsDown className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </li>
  );
}
