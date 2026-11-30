import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarCheck, CalendarClock, CalendarX, UserX } from "lucide-react";
import { z } from "zod";
import { GrupoDeKpis } from "@/components/finance/GrupoDeKpis";
import { KpiCard } from "@/components/finance/KpiCard";
import { Sidebar } from "@/components/finance/Sidebar";
import { AbasDaInteligencia } from "@/components/inteligencia/AbasDaInteligencia";
import { OndeAgir } from "@/components/inteligencia/OndeAgir";
import { PageHeading } from "@/components/layout/PageHeading";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { Segmentado } from "@/components/ui/segmentado";
import { variacao } from "@/lib/gestao/indicadores";
import { getOperacao } from "@/lib/inteligencia/inteligencia.functions";
import { emPontos, somarDias, type JanelaEmDias } from "@/lib/inteligencia/regras";
import { cn } from "@/lib/utils";

// Operação: onde a agenda está perdendo capacidade. Realizados, faltas e
// cancelamentos do período (dias completos, contra a janela anterior do mesmo
// tamanho) e o que já está reservado para os próximos 7 dias.

const searchSchema = z.object({
  dias: z.union([z.literal(7), z.literal(30)]).optional(),
  unidade: z.string().uuid().optional(),
});

export const Route = createFileRoute("/inteligencia/operacao")({
  ssr: false,
  head: () => ({ meta: [{ title: "Operação · Inteligência · NÓS Conecta" }] }),
  validateSearch: searchSchema,
  errorComponent: ({ error }) => (
    <ResponsiveRouteState error={error} title="Não foi possível carregar a operação" />
  ),
  notFoundComponent: () => <ResponsiveRouteState title="Página não encontrada" notFound />,
  component: OperacaoPage,
});

const br = (iso: string) => iso.slice(5).split("-").reverse().join("/");
const janelaTexto = (j: JanelaEmDias) => `${br(j.de)} a ${br(j.ate)}`;
const pctTexto = (v: number | null) => (v == null ? "—" : `${v.toFixed(1).replace(".", ",")}%`);

function OperacaoPage() {
  const { dias = 7, unidade } = Route.useSearch();
  const navigate = Route.useNavigate();
  const buscar = useServerFn(getOperacao);
  const q = useQuery({
    queryKey: ["inteligencia-operacao", dias, unidade ?? "todas"],
    queryFn: () => buscar({ data: { dias, unitId: unidade ?? null } }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  if (q.error && !q.data) throw q.error;
  const d = q.data;
  const realizados = variacao(d?.atual.realizados ?? null, d?.anterior.realizados ?? null);
  const pontosDeFalta = emPontos(d?.atual.taxaDeFaltas ?? null, d?.anterior.taxaDeFaltas ?? null);
  const maximo = Math.max(1, ...(d?.porDia.atual ?? []), ...(d?.porDia.anterior ?? []));

  return (
    <div className="app-bg flex h-dvh overflow-hidden">
      <Sidebar />
      <main className="custom-scroll sem-arrasto-lateral min-w-0 flex-1 overflow-y-auto px-4 py-6 pb-nav md:px-6 md:py-8 lg:px-10 lg:pb-12">
        <div className="mx-auto w-full max-w-[1360px]">
          <PageHeading
            title="Operação"
            subtitle={
              d
                ? `${d.soMinhaAgenda ? "Sua agenda · " : ""}${janelaTexto(d.janelas.atual)}, comparado com ${janelaTexto(d.janelas.anterior)}`
                : "Carregando…"
            }
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {d && d.unidades.length > 1 && (
                  <select
                    value={unidade ?? ""}
                    onChange={(e) =>
                      navigate({
                        search: (prev) => ({ ...prev, unidade: e.target.value || undefined }),
                      })
                    }
                    aria-label="Unidade"
                    className="h-10 rounded-full border border-border bg-card px-4 text-sm shadow-1"
                  >
                    <option value="">Todas as unidades</option>
                    {d.unidades.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nome}
                      </option>
                    ))}
                  </select>
                )}
                <div className="w-52">
                  <Segmentado
                    rotulo="Período"
                    valor={String(dias) as "7" | "30"}
                    aoMudar={(v) =>
                      navigate({
                        search: (prev) => ({ ...prev, dias: v === "30" ? 30 : undefined }),
                      })
                    }
                    opcoes={[
                      { id: "7", rotulo: "7 dias" },
                      { id: "30", rotulo: "30 dias" },
                    ]}
                  />
                </div>
              </div>
            }
          />

          <AbasDaInteligencia className="mb-0 mt-4" />

          {q.isError && d && (
            <p
              role="alert"
              className="mt-4 rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger"
            >
              Não foi possível atualizar. Os números abaixo são da última leitura.
            </p>
          )}

          {d?.semVinculo ? (
            <p className="mt-8 max-w-prose rounded-2xl bg-card p-5 text-sm text-muted-foreground shadow-1">
              Seu acesso ainda não está ligado a uma ficha de profissional, então não há agenda para
              mostrar aqui. Peça para quem administra ligar a sua ficha em Configurações › Pessoal.
            </p>
          ) : (
            <div
              className={cn(
                "mt-6 space-y-6 transition-opacity duration-300",
                q.isPlaceholderData && "opacity-60",
              )}
            >
              <GrupoDeKpis>
                <KpiCard
                  label="Atendimentos realizados"
                  value={d ? String(d.atual.realizados) : "—"}
                  icon={CalendarCheck}
                  tone="success"
                  highlight
                  deltaPct={realizados.deltaPct ?? undefined}
                  footer={
                    <span className="text-muted-foreground">
                      antes: {d ? d.anterior.realizados : "—"}
                    </span>
                  }
                />
                <KpiCard
                  label="Taxa de faltas"
                  value={pctTexto(d?.atual.taxaDeFaltas ?? null)}
                  icon={UserX}
                  tone="warning"
                  footer={
                    <span className="text-muted-foreground">
                      {d ? `${d.atual.faltas} de ${d.atual.faltas + d.atual.realizados}` : "—"}
                      {pontosDeFalta != null && (
                        <span
                          className={cn(
                            "ml-1.5 font-medium",
                            // Menos falta é o resultado favorável.
                            pontosDeFalta <= 0 ? "text-success" : "text-danger",
                          )}
                        >
                          {pontosDeFalta > 0 ? "+" : ""}
                          {String(pontosDeFalta).replace(".", ",")} p.p.
                        </span>
                      )}
                    </span>
                  }
                />
                <KpiCard
                  label="Cancelamentos"
                  value={d ? String(d.atual.cancelados) : "—"}
                  icon={CalendarX}
                  tone="danger"
                  footer={
                    <span className="text-muted-foreground">
                      antes: {d ? d.anterior.cancelados : "—"}
                    </span>
                  }
                />
                <KpiCard
                  label="Reservadas nos próximos 7 dias"
                  value={d ? String(d.proximas) : "—"}
                  icon={CalendarClock}
                  tone="violet"
                  footer={
                    d ? (
                      <Link to="/agenda" className="font-medium text-pink hover:underline">
                        Abrir a Agenda
                      </Link>
                    ) : null
                  }
                />
              </GrupoDeKpis>
              <OndeAgir areas={["Agenda", "Locações"]} />

              <section className="rounded-3xl bg-card p-5 shadow-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-semibold tracking-[-0.01em]">
                    Atendimentos concluídos por dia
                  </h2>
                  <p className="flex items-center gap-3 text-2xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <i className="h-2.5 w-2.5 rounded-sm bg-pink" /> Período atual
                    </span>
                    <span className="flex items-center gap-1.5">
                      <i className="h-2.5 w-2.5 rounded-sm border border-foreground/40 bg-muted" />{" "}
                      Período anterior
                    </span>
                  </p>
                </div>
                <div
                  className="mt-5 flex h-48 items-end gap-1 sm:gap-2"
                  role="img"
                  aria-label={
                    d
                      ? `Concluídos por dia. Atual: ${d.porDia.atual.join(", ")}. Anterior: ${d.porDia.anterior.join(", ")}.`
                      : undefined
                  }
                >
                  {(d?.porDia.atual ?? []).map((v, i) => {
                    const antes = d!.porDia.anterior[i] ?? 0;
                    const dia = somarDias(d!.janelas.atual.de, i);
                    return (
                      <div
                        key={dia}
                        className="group flex h-full min-w-0 flex-1 flex-col justify-end"
                        title={`${br(dia)}: ${v} (antes: ${antes})`}
                      >
                        {d!.dias === 7 && (
                          <span className="mb-1 text-center text-2xs font-semibold tabular-nums">
                            {v}
                          </span>
                        )}
                        <div className="flex min-h-0 flex-1 items-end justify-center gap-1">
                          <span
                            className="w-1/2 max-w-7 rounded-t-md border border-b-0 border-foreground/30 bg-muted transition-[height] duration-300 ease-out motion-reduce:transition-none"
                            style={{ height: `${(antes / maximo) * 100}%` }}
                          />
                          <span
                            className="w-1/2 max-w-7 rounded-t-md bg-pink transition-[height] duration-300 ease-out motion-reduce:transition-none"
                            style={{ height: `${(v / maximo) * 100}%` }}
                          />
                        </div>
                        {(d!.dias === 7 || i % 5 === 0) && (
                          <span className="mt-1 truncate text-center text-3xs text-muted-foreground tabular-nums">
                            {br(dia)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-3xl bg-card p-5 shadow-1">
                <h2 className="text-base font-semibold tracking-[-0.01em]">
                  Horas reservadas por profissional
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  De hoje aos próximos 6 dias. É o tempo já reservado, não a ocupação: o sistema
                  ainda não tem o horário de trabalho de cada profissional.
                </p>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[20rem] text-sm">
                    <thead>
                      <tr className="text-left text-2xs uppercase tracking-[0.08em] text-muted-foreground">
                        <th className="py-2 font-medium">Profissional</th>
                        <th className="py-2 text-right font-medium">Consultas</th>
                        <th className="py-2 text-right font-medium">Horas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(d?.carga ?? []).map((l) => (
                        <tr key={l.id} className="border-t border-border/60">
                          <td className="py-2.5">{l.nome}</td>
                          <td className="py-2.5 text-right tabular-nums">{l.consultas}</td>
                          <td className="py-2.5 text-right tabular-nums">
                            {String(l.horas).replace(".", ",")} h
                          </td>
                        </tr>
                      ))}
                      {d && d.carga.length === 0 && (
                        <tr>
                          <td colSpan={3} className="py-4 text-muted-foreground">
                            Nada reservado para os próximos 7 dias.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
