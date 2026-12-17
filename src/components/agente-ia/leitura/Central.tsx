/* eslint-disable @typescript-eslint/no-explicit-any -- a ficha é jsonb livre lido do banco */
import { useEffect, useMemo, useState } from "react";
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
import { Segmentado } from "@/components/ui/segmentado";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  conferirFicha,
  conferirRecovery,
  conversaDaFicha,
  listarFichas,
  listarRecovery,
  definirModoDoRecovery,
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
  SOBRE_O_RITMO,
  ENGAJAMENTO,
  ESTAGIO,
  FALHA,
  SENTIMENTO,
  SILENCIO,
  rotulo,
} from "@/lib/atendimentos/rotulosDaLeitura";
import { cn } from "@/lib/utils";
import {
  bolhasDaMensagem,
  INTERVALO_MINIMO,
  MAXIMO_POR_DIA,
  MAXIMO_POR_SILENCIO,
  MOMENTOS,
} from "../../../../supabase/functions/_shared/recovery.ts";

/**
 * A Leitura da conversa, o Recovery e o Painel do dono, como blocos.
 *
 * Moravam numa página de Atendimentos; desde 15/12 são abas da página do
 * Agente de IA, que é onde se gerencia a estrutura nova inteira. Os blocos
 * são só para o administrador: o servidor confere de novo em cada chamada.
 */
export const META_DE_CONFERENCIA = 30;

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

export function Carregando() {
  return (
    <div className="flex justify-center py-16">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
  );
}

// ── Visão geral ────────────────────────────────────────────────────────────

/** O que pede alguém agora: os quatro sinais da ficha que mudam o que se faz. */
export function Destaques({ p }: { p: PainelDaLeitura }) {
  return (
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
  );
}

export function VisaoGeral({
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
        <div>{periodo}</div>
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
    <div className="grid gap-5">
      {periodo}

      <Destaques p={p} />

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
    <div className="grid place-items-center rounded-3xl border border-dashed border-border px-6 py-20 text-center">
      <p className="text-base font-semibold">{titulo}</p>
      <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">{texto}</p>
    </div>
  );
}

// ── Conferir ───────────────────────────────────────────────────────────────

export function Conferir() {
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
    <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[260px_minmax(0,1fr)_minmax(0,1fr)]">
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

export function AjustesDaLeitura({ p }: { p: PainelDaLeitura }) {
  const qc = useQueryClient();
  const salvar = useServerFn(salvarAjustesDaLeitura);
  const salvas = useMemo(() => p.perguntas.map(({ id, texto }) => ({ id, texto })), [p]);
  const [ligada, setLigada] = useState(p.ligada);
  const [perguntas, setPerguntas] = useState(salvas);
  const [nova, setNova] = useState("");
  useEffect(() => {
    setLigada(p.ligada);
    setPerguntas(salvas);
  }, [p.ligada, salvas]);

  const mudou = ligada !== p.ligada || JSON.stringify(perguntas) !== JSON.stringify(salvas);

  const gravar = useMutation({
    mutationFn: () => salvar({ data: { ligada, perguntas } }),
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
    <div className="grid max-w-2xl gap-5">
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
type VistaDoRecovery = "atividade" | "como";

const TOM_DA_DECISAO: Record<string, string> = {
  mandar: "bg-foreground text-white",
  chamar_equipe: "bg-coral-soft text-coral",
  nao_mandar: "bg-muted text-muted-foreground",
  pausar: "bg-muted text-muted-foreground",
  parar: "bg-danger-soft text-danger",
};

/** O que aconteceu de verdade, quando a avaliação já valia envio. */
const DECISAO_FEITA: Record<string, string> = {
  nao_mandar: "Não mandou",
  chamar_equipe: "Chamou a equipe",
  pausar: "Esperou",
  parar: "Parou",
};

function rotuloDaDecisao(a: AvaliacaoDoRecovery): string {
  if (a.modo !== "ligado") return DECISAO_DO_RECOVERY[a.decisao];
  if (a.decisao === "mandar") return a.enviadaEm ? "Enviada" : "Não saiu";
  return DECISAO_FEITA[a.decisao] ?? DECISAO_DO_RECOVERY[a.decisao];
}

const RITMOS = Object.keys(MOMENTOS) as (keyof typeof MOMENTOS)[];

const FASE_DE = (min: number) =>
  min <= 1440 ? "continuidade" : min <= 30 * 1440 ? "retomada" : "reativacao";

const TOM_DA_FASE: Record<string, string> = {
  continuidade: "bg-success-soft text-success",
  retomada: "bg-coral-soft text-coral",
  reativacao: "bg-muted text-muted-foreground",
};

const NUNCA_MANDA = [
  "Pediu para não receber mensagens. Vale para sempre.",
  "Já tem horário marcado.",
  "Disse que desistiu ou que resolveu em outro lugar.",
  "Já chegou ao limite de mensagens deste silêncio ou do dia.",
];

const CHAMA_A_EQUIPE = [
  "A próxima resposta é da clínica: ficou uma pergunta da pessoa sem resposta.",
  "A pessoa pediu para falar com alguém da equipe.",
  "Disse que agendou ou fechou, e a equipe precisa confirmar no sistema.",
];

type Modo = PainelDaLeitura["recoveryModo"];

export function Recovery({ modo, ligadoDesde }: { modo: Modo; ligadoDesde?: string | null }) {
  const buscar = useServerFn(listarRecovery);
  const q = useQuery({
    queryKey: ["recovery-avaliacoes"],
    queryFn: () => buscar(),
    staleTime: 60_000,
  });
  const [vista, setVista] = useState<VistaDoRecovery>("atividade");
  const [filtro, setFiltro] = useState<FiltroDoRecovery>("todas");
  const todas = q.data ?? [];
  const conta = (d: string) => todas.filter((a) => a.decisao === d).length;
  const enviadas = todas.filter((a) => a.enviadaEm).length;
  const lista = todas.filter((a) =>
    filtro === "todas"
      ? true
      : filtro === "nao_mandar"
        ? a.decisao === "nao_mandar" || a.decisao === "pausar" || a.decisao === "parar"
        : a.decisao === filtro,
  );

  const qc = useQueryClient();
  const definir = useServerFn(definirModoDoRecovery);
  const [confirmando, setConfirmando] = useState(false);
  const mudar = useMutation({
    mutationFn: (m: Modo) => definir({ data: { modo: m } }),
    onSuccess: (_r, m) => {
      qc.invalidateQueries({ queryKey: ["painel-da-leitura"] });
      toast.success(
        m === "ligado"
          ? "Recovery enviando"
          : m === "sombra"
            ? "Recovery em modo sombra"
            : "Recovery desligado",
      );
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const ligado = modo === "ligado";

  if (q.isLoading) return <Carregando />;

  return (
    <div className="grid max-w-3xl gap-5">
      <section className="surface-card p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "mt-1 h-2 w-2 shrink-0 rounded-full",
              modo === "ligado"
                ? "bg-success"
                : modo === "sombra"
                  ? "bg-warning"
                  : "bg-muted-foreground/40",
            )}
          />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">
              {modo === "ligado"
                ? "Recovery enviando"
                : modo === "sombra"
                  ? "Modo sombra"
                  : "Recovery desligado"}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Um motor só para follow-up, retomada e reativação. Ele lê a ficha de cada conversa
              parada e decide em momentos que dependem de como ela parou.{" "}
              {modo === "ligado" ? (
                "As mensagens decididas são enviadas pelo WhatsApp."
              ) : modo === "sombra" ? (
                <>
                  Aqui está o que ele
                  <strong className="font-medium text-foreground"> faria</strong>. Nada é enviado.
                </>
              ) : (
                "Desligado, a conta volta para o follow-up antigo."
              )}
            </p>
            {ligado && ligadoDesde && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-muted/70 px-2.5 py-1 text-xs text-foreground-secondary">
                <Clock className="h-3 w-3" />
                Só envia para conversa que parou depois de {quando(ligadoDesde)}, e só onde a equipe
                não escreveu
              </p>
            )}
          </div>
        </div>
        <div className="mt-5 max-w-md">
          <Segmentado
            rotulo="Modo do Recovery"
            valor={modo}
            aoMudar={(m) => (m === "ligado" ? setConfirmando(true) : mudar.mutate(m))}
            opcoes={[
              { id: "desligado", rotulo: "Desligado" },
              { id: "sombra", rotulo: "Sombra" },
              { id: "ligado", rotulo: "Enviando" },
            ]}
          />
        </div>
        <Dialog open={confirmando} onOpenChange={setConfirmando}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Ligar o envio do Recovery?</DialogTitle>
            </DialogHeader>
            <p className="text-sm leading-relaxed text-muted-foreground">
              A partir de agora, as mensagens que o Recovery decidir mandar saem de verdade pelo
              WhatsApp, em nome da assistente, e contam na cota diária. Vale só para conversa que
              parar depois de ligar: as que já estavam paradas continuam só avaliadas. Quem pediu
              para parar ou já tem horário marcado nunca recebe.
            </p>
            <div className="mt-2 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirmando(false)}>
                Cancelar
              </Button>
              <Button
                variant="premium"
                disabled={mudar.isPending}
                onClick={() => mudar.mutate("ligado", { onSettled: () => setConfirmando(false) })}
              >
                Ligar o envio
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        <div className="mt-5 grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
          <Contagem numero={enviadas} rotulo="Enviadas" />
          <Contagem numero={conta("mandar") - enviadas} rotulo="Só simuladas" />
          <Contagem numero={conta("chamar_equipe")} rotulo="Para a equipe" />
          <Contagem
            numero={conta("nao_mandar") + conta("pausar") + conta("parar")}
            rotulo="Sem mensagem"
          />
        </div>
      </section>

      <div className="max-w-xs">
        <Segmentado
          rotulo="O que ver"
          valor={vista}
          aoMudar={setVista}
          opcoes={[
            { id: "atividade", rotulo: "Atividade" },
            { id: "como", rotulo: "Como funciona" },
          ]}
        />
      </div>

      {vista === "como" ? (
        <ComoFunciona todas={todas} />
      ) : (
        <>
          <div className="max-w-lg">
            <Segmentado
              rotulo="Filtrar decisões"
              valor={filtro}
              aoMudar={setFiltro}
              opcoes={[
                { id: "todas", rotulo: "Todas" },
                { id: "mandar", rotulo: "Mensagens" },
                { id: "chamar_equipe", rotulo: "Equipe" },
                { id: "nao_mandar", rotulo: "Sem mensagem" },
              ]}
            />
          </div>

          {!lista.length ? (
            <div className="grid place-items-center rounded-3xl border border-dashed border-border px-6 py-16 text-center">
              <p className="text-base font-semibold">Nada por aqui ainda</p>
              <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
                O Recovery avalia de 10 em 10 minutos, das 8h às 21h, as conversas que já têm ficha.
              </p>
            </div>
          ) : (
            <ul className="grid gap-3">
              {lista.map((a) => (
                <CartaoDoRecovery key={a.id} a={a} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/**
 * O mapa do Recovery: os ritmos (o que antes eram as trilhas), os momentos de
 * cada um e as regras fixas. É leitura: os tempos moram no código do motor e
 * valem para todas as conversas.
 */
function ComoFunciona({ todas }: { todas: AvaliacaoDoRecovery[] }) {
  const [ritmo, setRitmo] = useState<(typeof RITMOS)[number]>("quente");
  const momentos = MOMENTOS[ritmo];
  const sobre = SOBRE_O_RITMO[ritmo];
  const doRitmo = todas.filter((a) => a.ritmo === ritmo);

  return (
    <div className="grid gap-5">
      <section className="grid gap-2 rounded-2xl bg-muted/40 p-4">
        <p className="text-sm font-medium">Cadência inteligente</p>
        <p className="text-sm text-muted-foreground">
          Quem decide se manda e quando é a IA, lendo a conversa: o que ficou pendente, quanto a
          pessoa estava decidida, em que horas ela costuma escrever e o que ela disse sobre quando
          estaria livre. Ela também pode pedir para olhar de novo num horário escolhido por ela.
        </p>
        <p className="mt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Limites que ela não passa
        </p>
        <ul className="grid gap-1.5 text-sm text-muted-foreground">
          <li>Só das 8h às 21h, olhando as conversas de 10 em 10 minutos.</li>
          <li>
            No dia seguinte, conversa quente ou morna recebe um toque leve por padrão, a não ser que
            a pessoa tenha pedido um tempo.
          </li>
          <li>
            No máximo {MAXIMO_POR_DIA} mensagens por pessoa em 24 horas, com pelo menos{" "}
            {INTERVALO_MINIMO.continuidade / 60} horas entre elas no primeiro dia e{" "}
            {INTERVALO_MINIMO.retomada / 60} horas depois disso.
          </li>
          <li>
            Um total por silêncio, que depende do ritmo. Depois disso ele para até a pessoa
            responder.
          </li>
          <li>Antes de enviar ele confere de novo se ninguém escreveu nesse meio-tempo.</li>
        </ul>
      </section>

      <section className="surface-card grid gap-4 p-5 sm:p-6">
        <div>
          <h3 className="text-sm font-semibold">Ritmos</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            O ritmo vem de como a conversa parou. Ele define de quanto em quanto tempo o Recovery
            olha de novo.
          </p>
        </div>
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {RITMOS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRitmo(r)}
              className={cn(
                "press shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                r === ritmo
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-white text-foreground-secondary hover:bg-muted",
              )}
            >
              {rotulo(RITMO_DO_RECOVERY, r)}
            </button>
          ))}
        </div>

        <div className="grid gap-4 rounded-2xl border border-border p-4">
          <div>
            <p className="text-sm font-semibold">{rotulo(RITMO_DO_RECOVERY, ritmo)}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{sobre?.quando}</p>
            <p className="mt-2 text-sm">
              <span className="text-muted-foreground">O que ele busca: </span>
              {sobre?.busca}
            </p>
            <p className="mt-1 text-sm">
              <span className="text-muted-foreground">Limite neste silêncio: </span>
              {MAXIMO_POR_SILENCIO[ritmo] === 1
                ? "1 mensagem"
                : `até ${MAXIMO_POR_SILENCIO[ritmo]} mensagens`}
            </p>
          </div>

          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Quando ele olha a conversa de novo
          </p>
          <ol className="grid gap-0">
            {(momentos.length ? momentos : [null]).map((m, i, l) => {
              const fase = m === null ? "retomada" : FASE_DE(m);
              return (
                <li key={i} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-foreground text-3xs font-semibold text-background">
                      {i + 1}
                    </span>
                    {i < l.length - 1 && <span className="w-px flex-1 bg-border" />}
                  </div>
                  <div
                    className={cn(
                      "flex min-w-0 flex-1 items-center gap-2",
                      i < l.length - 1 && "pb-4",
                    )}
                  >
                    <p className="text-sm">
                      {m === null ? (
                        "No dia que a pessoa combinou, às 9h"
                      ) : (
                        <>
                          <span className="font-medium tabular-nums">{depoisDaParada(m)}</span>
                          <span className="text-muted-foreground"> depois de parar</span>
                        </>
                      )}
                    </p>
                    <span
                      className={cn(
                        "ml-auto shrink-0 rounded-full px-2 py-0.5 text-3xs font-medium uppercase tracking-wide",
                        TOM_DA_FASE[fase],
                      )}
                    >
                      {FASE_DO_RECOVERY[fase]}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>

          <p className="text-xs leading-relaxed text-muted-foreground">
            Estes são os momentos de olhar, não de enviar. Em cada um a IA pode mandar, esperar,
            chamar a equipe ou não mandar, e pode marcar um momento extra por conta própria. Se a
            pessoa responder, o ciclo recomeça.
            {doRitmo.length > 0 && (
              <>
                {" "}
                <span className="text-foreground-secondary">
                  {doRitmo.length}{" "}
                  {doRitmo.length === 1 ? "avaliação recente" : "avaliações recentes"} neste ritmo.
                </span>
              </>
            )}
          </p>
        </div>
      </section>

      <section className="surface-card grid gap-3 p-5 sm:p-6">
        <h3 className="text-sm font-semibold">As três fases</h3>
        <dl className="grid gap-3 text-sm">
          <div>
            <dt className="font-medium">Continuidade · primeiras 24 horas</dt>
            <dd className="text-muted-foreground">
              Termina o que ficou em andamento: uma pergunta sem resposta, um dado que falta.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Retomada · do dia 2 ao dia 30</dt>
            <dd className="text-muted-foreground">
              A conversa esfriou. Só manda se tiver um motivo novo e útil para a pessoa.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Reativação · depois de 30 dias</dt>
            <dd className="text-muted-foreground">Ainda desligada.</dd>
          </div>
        </dl>
      </section>

      <div className="grid gap-5 sm:grid-cols-2">
        <section className="surface-card grid content-start gap-3 p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <OctagonX className="h-4 w-4 text-danger" /> Nunca manda quando
          </h3>
          <ul className="grid gap-2 text-sm text-muted-foreground">
            {NUNCA_MANDA.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
        <section className="surface-card grid content-start gap-3 p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Users className="h-4 w-4 text-coral" /> Chama a equipe quando
          </h3>
          <ul className="grid gap-2 text-sm text-muted-foreground">
            {CHAMA_A_EQUIPE.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      </div>

      <section className="surface-card grid gap-3 p-5 sm:p-6">
        <div>
          <h3 className="text-sm font-semibold">Jeitos de voltar</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            A IA escolhe um destes pela ficha e pela conversa, e nunca repete o mesmo duas vezes
            seguidas.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {Object.values(ABORDAGEM_DO_RECOVERY).map((a) => (
            <span
              key={a}
              className="rounded-full border border-border px-2.5 py-1 text-xs text-foreground-secondary"
            >
              {a}
            </span>
          ))}
        </div>
      </section>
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
          {rotuloDaDecisao(a)}
        </span>
      </div>

      {a.mensagem && (
        <div className="mt-4 grid justify-items-end gap-1.5">
          {bolhasDaMensagem(a.mensagem).map((b, i) => (
            <p
              key={i}
              className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-gradient-primary px-3.5 py-2 text-sm text-white"
            >
              {b}
            </p>
          ))}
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
