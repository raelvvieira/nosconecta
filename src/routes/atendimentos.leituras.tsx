/* eslint-disable @typescript-eslint/no-explicit-any -- a ficha é jsonb livre lido do banco */
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { PageHeading } from "@/components/layout/PageHeading";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import {
  conversaDaFicha,
  listarFichas,
  type FichaNaLista,
} from "@/lib/atendimentos/leituras.functions";
import { cn } from "@/lib/utils";

// A conferência da Leitura da conversa (15/12): a conversa ao lado da ficha,
// para conferir se a IA registrou só o que foi dito.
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

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

function LeiturasPage() {
  const buscar = useServerFn(listarFichas);
  const fichas = useQuery({
    queryKey: ["conversa-fichas"],
    queryFn: () => buscar(),
    staleTime: 60_000,
  });
  const [aberta, setAberta] = useState<string | null>(null);
  const lista = fichas.data ?? [];
  const atual = lista.find((f) => f.id === aberta) ?? lista[0] ?? null;

  const resumo = useMemo(() => {
    const n = lista.length;
    const marcadas = lista.filter((f) => f.marcas.length).length;
    const tokens = lista.reduce((s, f) => s + (f.tokensEntrada ?? 0) + (f.tokensSaida ?? 0), 0);
    return { n, marcadas, mediaTokens: n ? Math.round(tokens / n) : 0 };
  }, [lista]);

  return (
    <main className="flex flex-1 flex-col pb-nav lg:pb-8">
      <PageHeading
        className="px-4 pb-4 pt-6 sm:px-6 lg:px-10 lg:pt-7"
        title="Leituras da conversa"
        subtitle={`${resumo.n} fichas · ${resumo.marcadas} com algo descartado pela conferência · ~${resumo.mediaTokens} tokens por leitura`}
      />
      {fichas.isLoading ? (
        <p className="px-10 text-sm text-muted-foreground">Carregando…</p>
      ) : !lista.length ? (
        <p className="px-10 text-sm text-muted-foreground">
          Nenhuma ficha ainda. A leitura roda a cada 10 minutos, em conversas paradas há 30 minutos.
        </p>
      ) : (
        <div className="grid min-h-0 flex-1 gap-4 px-4 sm:px-6 lg:grid-cols-[260px_minmax(0,1fr)_minmax(0,1fr)] lg:px-10">
          <ul className="surface-card max-h-[75vh] overflow-y-auto p-1">
            {lista.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => setAberta(f.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-muted/60",
                    atual?.id === f.id && "bg-muted",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{f.nome}</span>
                    <span className="block text-xs text-muted-foreground">
                      {quando(f.criadaEm)} · {f.ficha?.estagio}
                    </span>
                  </span>
                  {f.marcas.length > 0 && (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />
                  )}
                </button>
              </li>
            ))}
          </ul>
          {atual && <Conversa ficha={atual} />}
          {atual && <Ficha ficha={atual} />}
        </div>
      )}
    </main>
  );
}

function Conversa({ ficha }: { ficha: FichaNaLista }) {
  const buscar = useServerFn(conversaDaFicha);
  const q = useQuery({
    queryKey: ["conversa-da-ficha", ficha.id],
    queryFn: () => buscar({ data: { id: ficha.id } }),
  });
  return (
    <section className="surface-card max-h-[75vh] overflow-y-auto p-4">
      <h2 className="mb-3 text-sm font-semibold">Conversa (até a leitura)</h2>
      {q.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
      <div className="flex flex-col gap-1.5">
        {(q.data ?? []).map((m) => (
          <div
            key={m.id}
            className={cn(
              "max-w-[85%] rounded-2xl px-3 py-1.5 text-sm",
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
  rotulo,
  valor,
  prova,
}: {
  rotulo: string;
  valor: React.ReactNode;
  prova?: string | null;
}) {
  if (valor === null || valor === undefined || valor === "") return null;
  return (
    <div className="border-b border-border/60 py-2 text-sm last:border-0">
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <p className="font-medium">{valor}</p>
      {prova && <p className="mt-0.5 text-xs italic text-muted-foreground">“{prova}”</p>}
    </div>
  );
}

function Ficha({ ficha: f }: { ficha: FichaNaLista }) {
  const x = f.ficha ?? {};
  return (
    <section className="surface-card max-h-[75vh] overflow-y-auto p-4">
      <h2 className="mb-1 text-sm font-semibold">Ficha</h2>
      {f.marcas.length > 0 && (
        <div className="mb-2 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
          Descartado na conferência: {f.marcas.join(" · ")}
        </div>
      )}
      <Linha rotulo="Resumo" valor={x.resumo} />
      <Linha rotulo="Intenção" valor={x.intencao?.texto} prova={x.intencao?.evidencia} />
      <Linha rotulo="Produto de interesse" valor={x.produto_de_interesse} />
      <Linha
        rotulo="Pediu algo que não temos"
        valor={x.pediu_algo_que_nao_temos?.texto}
        prova={x.pediu_algo_que_nao_temos?.evidencia}
      />
      <Linha rotulo="Estágio" valor={x.estagio} />
      <Linha rotulo="Desfecho" valor={x.desfecho?.valor} prova={x.desfecho?.evidencia} />
      <Linha rotulo="Sentimento" valor={x.sentimento?.valor} prova={x.sentimento?.evidencia} />
      <Linha
        rotulo="Pediu humano"
        valor={x.pediu_humano?.valor === "sim" ? "sim" : null}
        prova={x.pediu_humano?.evidencia}
      />
      <Linha
        rotulo="Pediu para parar"
        valor={x.pediu_para_parar?.valor === "sim" ? "SIM" : null}
        prova={x.pediu_para_parar?.evidencia}
      />
      <Linha rotulo="Pediu pausa" valor={x.pediu_pausa?.prazo} prova={x.pediu_pausa?.evidencia} />
      <Linha
        rotulo="Objeção declarada"
        valor={x.objecao_declarada?.texto}
        prova={x.objecao_declarada?.evidencia}
      />
      <Linha rotulo="Compromisso (0 a 5)" valor={String(x.nivel_de_compromisso ?? "")} />
      <Linha rotulo="Engajamento" valor={x.engajamento} />
      <Linha
        rotulo="Pendência"
        valor={
          x.pendencia_aberta
            ? `${x.pendencia_aberta.de_quem === "da_empresa" ? "Da clínica" : "Do cliente"}: ${x.pendencia_aberta.texto}`
            : null
        }
        prova={x.pendencia_aberta?.evidencia}
      />
      <Linha rotulo="Tipo de silêncio" valor={x.tipo_de_silencio} />
      {(x.falha_do_atendimento ?? []).map((z: any, i: number) => (
        <Linha
          key={`f${i}`}
          rotulo={`Falha do atendimento · ${z.tipo}`}
          valor={z.texto}
          prova={z.evidencia}
        />
      ))}
      {(x.fatos_novos ?? []).map((z: any, i: number) => (
        <Linha
          key={`d${i}`}
          rotulo={`Fato${z.sensivel ? " (sensível)" : ""}`}
          valor={z.texto}
          prova={z.evidencia}
        />
      ))}
      <Linha
        rotulo="Confiança"
        valor={
          x.confianca
            ? `${x.confianca.valor}${x.confianca.motivo ? ` — ${x.confianca.motivo}` : ""}`
            : null
        }
      />
      <p className="mt-2 text-3xs text-muted-foreground">
        {f.modelo ?? "modelo ?"} · {f.tokensEntrada ?? 0} + {f.tokensSaida ?? 0} tokens
      </p>
    </section>
  );
}
