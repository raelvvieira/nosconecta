import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { PageHeading } from "@/components/layout/PageHeading";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { Sidebar } from "@/components/finance/Sidebar";
import { AbasDaInteligencia } from "@/components/inteligencia/AbasDaInteligencia";
import { JornadaComercial } from "@/components/inteligencia/JornadaComercial";
import { OndeAgir } from "@/components/inteligencia/OndeAgir";
import { getJornadaComercial } from "@/lib/inteligencia/inteligencia.functions";
import {
  FiltroDoPeriodo,
  PainelDoAtendimento,
} from "@/components/atendimentos/painel/PainelDoAtendimento";
import { getFunilDeLeads } from "@/lib/atendimentos/funis.functions";
import { getPainelDoAtendimento, getPicoDaSemana } from "@/lib/atendimentos/painel.functions";
import { PUBLICOS } from "@/lib/atendimentos/publico";

const searchSchema = z.object({
  /** Sem ele, "hoje". */
  periodo: z.enum(["hoje", "ontem", "7d", "30d", "mes", "mes_passado", "90d"]).optional(),
  funil: z.enum(PUBLICOS.map((p) => p.value) as [string, ...string[]]).optional(),
});

export const Route = createFileRoute("/inteligencia/comercial")({
  ssr: false,
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Comercial · Inteligência · NÓS Conecta" },
      { name: "description", content: "Conversas, tempo de resposta e funil do WhatsApp." },
    ],
  }),
  errorComponent: ({ error }) => (
    <ResponsiveRouteState
      error={error}
      title="Não foi possível carregar o dashboard"
      description="Houve uma falha ao buscar as métricas de atendimento. Tente novamente em instantes."
    />
  ),
  notFoundComponent: () => <ResponsiveRouteState title="Página não encontrada" notFound />,
  component: DashboardPage,
});

function DashboardPage() {
  const { periodo = "hoje", funil: funilDaUrl } = Route.useSearch();
  const publico = (PUBLICOS.find((p) => p.value === funilDaUrl)?.value ??
    PUBLICOS[0].value) as (typeof PUBLICOS)[number]["value"];
  const navigate = Route.useNavigate();

  const buscarPainel = useServerFn(getPainelDoAtendimento);
  const buscarPico = useServerFn(getPicoDaSemana);
  const buscarFunil = useServerFn(getFunilDeLeads);
  const buscarJornada = useServerFn(getJornadaComercial);

  const painel = useQuery({
    queryKey: ["painel-atendimento", periodo],
    queryFn: () => buscarPainel({ data: { filtro: periodo } }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const pico = useQuery({
    queryKey: ["painel-atendimento-pico"],
    queryFn: () => buscarPico(),
    staleTime: 10 * 60_000,
  });
  const funil = useQuery({
    queryKey: ["painel-atendimento-funil", publico],
    queryFn: () => buscarFunil({ data: { publico } }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  const jornada = useQuery({
    queryKey: ["inteligencia-jornada", periodo],
    queryFn: () => buscarJornada({ data: { filtro: periodo } }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
  });

  if (painel.error && !painel.data) throw painel.error;

  return (
    <div className="app-bg min-h-dvh lg:flex">
      <Sidebar />
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col overflow-x-clip lg:h-dvh lg:overflow-y-auto">
        <main className="flex flex-1 flex-col pb-nav lg:pb-8">
          <div className="mx-auto w-full max-w-[1360px]">
            <PageHeading
              className="px-4 pb-4 pt-6 sm:px-6 lg:px-10 lg:pt-7"
              title="Comercial"
              subtitle="Do primeiro contato ao atendimento: onde o paciente para."
              actions={
                <FiltroDoPeriodo
                  valor={periodo}
                  onChange={(f) =>
                    navigate({
                      search: (prev) => ({ ...prev, periodo: f === "hoje" ? undefined : f }),
                    })
                  }
                />
              }
            />
            <div className="px-4 sm:px-6 lg:px-10">
              <AbasDaInteligencia />
              {/* Sem isto, uma leitura que falha deixa o período ANTERIOR na tela sem
            aviso — parece que o filtro não funciona. */}
              {painel.isError && painel.data && (
                <p
                  role="alert"
                  className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger"
                >
                  Não foi possível carregar este período. Os números abaixo são do período anterior.
                  <button
                    type="button"
                    className="font-semibold underline"
                    onClick={() => painel.refetch()}
                  >
                    Tentar de novo
                  </button>
                </p>
              )}
              <PainelDoAtendimento
                dados={painel.data ?? null}
                pico={pico.data ?? null}
                funil={funil.data ?? null}
                atualizando={painel.isFetching && painel.isPlaceholderData}
                publico={publico}
                onPublico={(p) =>
                  navigate({
                    search: (prev) => ({ ...prev, funil: p === PUBLICOS[0].value ? undefined : p }),
                  })
                }
              />
              <div className="mt-6">
                <OndeAgir areas={["Comercial"]} />
              </div>
              <JornadaComercial
                dados={jornada.data ?? null}
                atualizando={jornada.isFetching && jornada.isPlaceholderData}
              />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
