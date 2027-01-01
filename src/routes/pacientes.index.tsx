import { useUnitSelection } from "@/lib/settings/unit-context";
import { UnidadesDoPaciente } from "@/components/patients/UnidadesDoPaciente";
import { FiltroDeUnidade } from "@/components/settings/FiltroDeUnidade";
import { useMemo, useState } from "react";
import { PageHeading } from "@/components/layout/PageHeading";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  AlertTriangle,
  CalendarClock,
  ChevronRight,
  Plus,
  Search,
  UserPlus,
  Users,
} from "lucide-react";
import { formatWhatsappNumber } from "@/lib/atendimentos/phone";
import { Sidebar } from "@/components/finance/Sidebar";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { PatientFormSheet } from "@/components/patients/PatientFormSheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FichasDeTag } from "@/components/tags/FichasDeTag";
import { listarTags, mapaDeTags, todasAsAtribuicoes } from "@/lib/tags/tags.functions";
import { cn } from "@/lib/utils";
import { formatBRL } from "@/lib/finance/format";
import { localDateStr } from "@/lib/date";
import {
  getPatientsOverview,
  type PatientFilter,
  type PatientStatus,
  type PatientSummary,
  type PatientsOverview,
} from "@/lib/patients/patients.functions";

const searchSchema = z.object({
  q: z.string().optional(),
  status: z
    .enum(["all", "active", "in_treatment", "return_pending", "delinquent", "inactive"])
    .default("all"),
});
type PatientsSearch = z.infer<typeof searchSchema>;
type PatientsFetcher = (args: {
  data: PatientsSearch & { unitId?: string };
}) => Promise<PatientsOverview>;

const patientsQuery = (fetcher: PatientsFetcher, search: PatientsSearch, unidade: string | null) =>
  queryOptions({
    queryKey: ["patients", search, unidade],
    queryFn: () => fetcher({ data: { ...search, unitId: unidade ?? undefined } }),
    staleTime: 15_000,
  });

export const Route = createFileRoute("/pacientes/")({
  head: () => ({
    meta: [
      { title: "Pacientes · NÓS Conecta" },
      { name: "description", content: "Encontre e acompanhe os pacientes da clínica." },
    ],
  }),
  validateSearch: searchSchema,
  errorComponent: ({ error }) => (
    <ResponsiveRouteState
      error={error}
      title="Não foi possível carregar os pacientes"
      description="Houve uma falha ao buscar a lista de pacientes. Tente novamente em instantes."
    />
  ),
  notFoundComponent: () => (
    <ResponsiveRouteState
      title="Página de pacientes não encontrada"
      description="A página que você tentou acessar não está disponível."
      notFound
    />
  ),
  component: PatientsPage,
});

const FILTERS: { value: PatientFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "in_treatment", label: "Em tratamento" },
  { value: "return_pending", label: "Retorno pendente" },
  { value: "delinquent", label: "Inadimplente" },
];

const STATUS: Record<PatientStatus, { label: string; className: string }> = {
  active: { label: "Ativo", className: "bg-info-soft text-info" },
  in_treatment: { label: "Em tratamento", className: "bg-success-soft text-success" },
  return_pending: { label: "Retorno pendente", className: "bg-warning-soft text-warning" },
  delinquent: { label: "Inadimplente", className: "bg-danger-soft text-danger" },
  inactive: { label: "Inativo", className: "bg-muted text-muted-foreground" },
};

function patientContext(patient: PatientSummary) {
  if (patient.nextAppointment) {
    const today = localDateStr();
    const day =
      patient.nextAppointment.date === today
        ? "Hoje"
        : new Date(`${patient.nextAppointment.date}T00:00:00`).toLocaleDateString("pt-BR", {
            day: "2-digit",
            month: "short",
          });
    return `Próximo: ${day}, ${patient.nextAppointment.time}`;
  }
  if (patient.status === "delinquent")
    return `${formatBRL(patient.overdueAmount || 480)} em atraso`;
  if (patient.lastAppointment)
    return `Última consulta: ${new Date(`${patient.lastAppointment.date}T00:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })}`;
  return patient.treatmentName ? `Tratamento: ${patient.treatmentName}` : "Sem agendamento futuro";
}

function PatientsPage() {
  const search = Route.useSearch();
  const routeNavigate = Route.useNavigate();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fetchPatients = useServerFn(getPatientsOverview);
  const { unidadeNaTela } = useUnitSelection();
  const queryResult = useQuery(
    patientsQuery(fetchPatients as unknown as PatientsFetcher, search, unidadeNaTela),
  );
  const data: PatientsOverview = queryResult.data ?? {
    patients: [],
    total: 0,
    attention: { returns: 0, delinquent: 0 },
  };
  const [formOpen, setFormOpen] = useState(false);
  const [tagsEscolhidas, setTagsEscolhidas] = useState<Set<string>>(new Set());

  const fetchTags = useServerFn(listarTags);
  const fetchAtribuicoes = useServerFn(todasAsAtribuicoes);
  const tagsQuery = useQuery({
    queryKey: ["tags"],
    queryFn: () => fetchTags(),
    staleTime: 5 * 60_000,
  });
  const atribuicoesQuery = useQuery({
    queryKey: ["tags-atribuicoes"],
    queryFn: () => fetchAtribuicoes(),
    staleTime: 60_000,
  });
  const porPaciente = useMemo(
    () => mapaDeTags(atribuicoesQuery.data ?? []),
    [atribuicoesQuery.data],
  );
  // Recorte por tag no cliente: a lista já veio inteira do servidor, e uma
  // segunda ida ao banco só para cruzar tag seria trabalho repetido.
  const pacientesVisiveis = useMemo(() => {
    if (tagsEscolhidas.size === 0) return data.patients;
    return data.patients.filter((p) => {
      const doPaciente = porPaciente.get(p.id);
      if (!doPaciente) return false;
      for (const t of tagsEscolhidas) if (doPaciente.has(t)) return true;
      return false;
    });
  }, [data.patients, tagsEscolhidas, porPaciente]);

  const setSearch = (patch: Partial<PatientsSearch>) =>
    routeNavigate({
      search: (previous: PatientsSearch) => ({ ...previous, ...patch }),
    });

  return (
    <div className="min-h-dvh app-bg lg:flex">
      <Sidebar />
      <main className="w-full px-4 pb-nav pt-7 sm:px-6 lg:px-10 lg:pb-10 lg:pt-9">
        <PageHeading
          className="pr-16 lg:pr-0"
          icon={Users}
          title="Pacientes"
          subtitle="Encontre e acompanhe seus pacientes"
          acaoMobile={<BotaoMais onClick={() => setFormOpen(true)} rotulo="Novo paciente" />}
          actions={
            <Button
              variant="premium"
              className="hidden gap-2 lg:flex"
              onClick={() => setFormOpen(true)}
            >
              <UserPlus className="h-4 w-4" /> Novo paciente
            </Button>
          }
        />

        <FiltroDeUnidade className="mt-4 max-w-md lg:mt-7" />

        <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Buscar pacientes"
              value={search.q ?? ""}
              onChange={(event) => setSearch({ q: event.target.value || undefined })}
              className="h-12 rounded-2xl bg-white pl-12 text-sm shadow-soft lg:h-14"
              placeholder="Buscar"
            />
          </div>
        </div>

        <div className="scrollbar-none -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 lg:mt-5">
          {FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              onClick={() => setSearch({ status: filter.value })}
              className={cn(
                "h-9 shrink-0 rounded-full border px-3.5 text-sm font-medium transition-colors lg:h-11 lg:rounded-2xl lg:px-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                search.status === filter.value
                  ? "border-pink/25 bg-pink-soft text-pink"
                  : "border-border bg-white text-muted-foreground hover:text-foreground",
              )}
            >
              {filter.label}
            </button>
          ))}
        </div>

        {/* Só quando há algo: um bloco de meia tela para dizer "0" e "0" era o
            que mais pesava no celular. */}
        {data.attention.returns + data.attention.delinquent > 0 && (
          <section className="surface-card mt-6 overflow-hidden px-5 py-5 sm:px-6">
            <h2 className="text-lg font-semibold">Precisa de atenção</h2>
            <div className="mt-3 divide-y divide-border">
              <AttentionRow
                icon={CalendarClock}
                tone="warning"
                label={`${data.attention.returns} retornos atrasados`}
                onClick={() => setSearch({ status: "return_pending" })}
              />
              <AttentionRow
                icon={AlertTriangle}
                tone="danger"
                label={`${data.attention.delinquent} pacientes inadimplentes`}
                onClick={() => setSearch({ status: "delinquent" })}
              />
            </div>
          </section>
        )}

        <section className="mt-7">
          <div className="mb-3 flex items-center gap-2">
            <h2 className="text-xl font-semibold">
              {search.status === "all"
                ? "Todos os pacientes"
                : FILTERS.find((item) => item.value === search.status)?.label}
            </h2>
            <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
              {pacientesVisiveis.length}
            </span>
          </div>

          <FichasDeTag
            className="mb-3"
            tags={tagsQuery.data ?? []}
            escolhidas={tagsEscolhidas}
            onAlternar={(id) => {
              const next = new Set(tagsEscolhidas);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              setTagsEscolhidas(next);
            }}
            contar={(id) => data.patients.filter((p) => porPaciente.get(p.id)?.has(id)).length}
          />

          {pacientesVisiveis.length ? (
            <div className="surface-card divide-y divide-border overflow-hidden">
              {pacientesVisiveis.map((patient, index) => (
                <Link
                  key={patient.id}
                  to="/pacientes/$patientId"
                  params={{ patientId: patient.id }}
                  className="press group flex items-center gap-3 px-4 py-3 hover:bg-muted/25 active:bg-muted/40 sm:px-6 lg:min-h-[106px] lg:py-4"
                >
                  <span
                    className={cn(
                      "grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold lg:h-12 lg:w-12",
                      avatarTone(index),
                    )}
                  >
                    {patient.initials}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold">{patient.name}</span>
                      {/* "Ativo" em todo mundo não diz nada; no celular só a
                          exceção aparece. */}
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-1 text-2xs font-semibold",
                          STATUS[patient.status].className,
                          patient.status === "active" && "hidden lg:inline",
                        )}
                      >
                        {STATUS[patient.status].label}
                      </span>
                      <UnidadesDoPaciente paciente={patient} soQuandoMaisDeUma={!!unidadeNaTela} />
                    </span>
                    <span className="mt-0.5 block text-sm text-muted-foreground lg:mt-1">
                      {formatWhatsappNumber(patient.phone) ||
                        patient.phone ||
                        "Telefone não informado"}
                    </span>
                    <span
                      className={cn(
                        "mt-1 block truncate text-xs text-muted-foreground",
                        !patient.treatmentName && "hidden lg:block",
                      )}
                    >
                      {patientContext(patient)}
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              ))}
            </div>
          ) : (
            <div className="surface-card grid min-h-64 place-items-center px-6 text-center">
              <div>
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-coral-soft text-coral">
                  <Users className="h-5 w-5" />
                </span>
                <h3 className="mt-4 font-semibold">Nenhum paciente encontrado</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Ajuste a busca ou cadastre um novo paciente.
                </p>
              </div>
            </div>
          )}
        </section>
      </main>

      <PatientFormSheet
        open={formOpen}
        onOpenChange={setFormOpen}
        onSaved={(id) => {
          queryClient.invalidateQueries({ queryKey: ["patients"] });
          navigate({ to: "/pacientes/$patientId", params: { patientId: id } });
        }}
      />
    </div>
  );
}

function AttentionRow({
  icon: Icon,
  tone,
  label,
  onClick,
}: {
  icon: typeof AlertTriangle;
  tone: "warning" | "danger";
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 py-3 text-left hover:text-foreground"
    >
      <span
        className={cn(
          "grid h-10 w-10 place-items-center rounded-2xl",
          tone === "warning" ? "bg-warning-soft text-warning" : "bg-danger-soft text-danger",
        )}
      >
        <Icon className="h-5 w-5" />
      </span>
      <span className="flex-1 text-sm font-medium">{label}</span>
      <ChevronRight className="h-4 w-4 text-muted-foreground" />
    </button>
  );
}

function avatarTone(index: number) {
  return [
    "bg-violet-soft text-violet",
    "bg-warning-soft text-warning",
    "bg-pink-soft text-pink",
    "bg-info-soft text-info",
  ][index % 4];
}

/** O "+" do cabeçalho no celular: a ação principal da tela, sem tomar uma
 *  linha inteira. */
function BotaoMais({ onClick, rotulo }: { onClick: () => void; rotulo: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={rotulo}
      className="press grid h-10 w-10 place-items-center rounded-full bg-gradient-primary text-white shadow-brand"
    >
      <Plus className="h-5 w-5" strokeWidth={2.25} />
    </button>
  );
}
