import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PageHeading } from "@/components/layout/PageHeading";
import {
  useQuery,
  useSuspenseQuery,
  useMutation,
  useQueryClient,
  queryOptions,
} from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { localDateStr } from "@/lib/date";
import { trechoAntigo } from "@/lib/agenda/janela";
import { z } from "zod";
import { toast } from "sonner";
import { CalendarDays, Plus, Lock, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sidebar } from "@/components/finance/Sidebar";
import { AgendaStatsCards } from "@/components/agenda/AgendaStatsCards";
import { EmpenhoDaRecepcao } from "@/components/agenda/EmpenhoDaRecepcao";
import { AguardandoAprovacao } from "@/components/agenda/AguardandoAprovacao";
import { WeeklyCalendar } from "@/components/agenda/WeeklyCalendar";
import { AppointmentDrawer, type OpcoesDoSave } from "@/components/agenda/AppointmentDrawer";
import { ResumoDoPaciente } from "@/components/agenda/ResumoDoPaciente";
import { CommitmentDrawer } from "@/components/agenda/CommitmentDrawer";
import type { RetornoDaLista } from "@/lib/agenda/retornos.functions";
import { enviarReciboDoAtendimento } from "@/lib/agenda/recibo.functions";
import type { SegundoPagamento } from "@/lib/agenda/pagamento-dividido";
import { RightSidebar } from "@/components/agenda/RightSidebar";
import { type ExtrasDaConclusao, MobileAgenda } from "@/components/agenda/mobile/MobileAgenda";
import { STATUS_LABEL } from "@/components/agenda/appointment-utils";
import type {
  Appointment,
  AgendaFilters,
  AppointmentStatus,
  BlockedTime,
} from "@/components/agenda/types";
import { useUnitSelection } from "@/lib/settings/unit-context";
import { appointmentPayload, useSaveAppointment } from "@/lib/agenda/useSaveAppointment";
import { daUnidade } from "@/lib/agenda/da-unidade";
import { FiltroDeUnidade } from "@/components/settings/FiltroDeUnidade";
import { useAgendaCatalog } from "@/lib/agenda/useAppointmentForm";
import { reservaDeOutraPessoa } from "@/lib/agenda/reservas";
import { acharSobreposicoes, type Sobreposicao } from "@/lib/agenda/conflicts";
import { OverlapDialog } from "@/components/agenda/OverlapDialog";
import type { AlvoArraste, ItemArrastavel } from "@/components/agenda/useCalendarDrag";
import { formatBRL } from "@/lib/finance/format";
import {
  getAgendaAntiga,
  getAgendaOverview,
  updateAppointment,
  updateAppointmentStatus,
  createBlockedTime,
  updateBlockedTime,
  deleteBlockedTime,
  type AgendaOverview,
} from "@/lib/agenda/agenda.functions";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { RouteSkeleton } from "@/components/layout/RouteSkeleton";

const agendaSearchSchema = z.object({
  patientId: z.string().optional(),
  patientName: z.string().optional(),
  newAppointment: z.boolean().optional(),
});

const agendaOverviewOpts = (fetcher: () => Promise<AgendaOverview>) =>
  queryOptions({
    queryKey: ["agenda-overview"],
    queryFn: () => fetcher(),
    staleTime: 15_000,
  });

export const Route = createFileRoute("/agenda")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Agenda · NÓS Conecta" },
      { name: "description", content: "Gerencie os agendamentos da sua clínica." },
    ],
  }),
  validateSearch: agendaSearchSchema,
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(agendaOverviewOpts(getAgendaOverview as any)),
  pendingComponent: () => <RouteSkeleton shape="agenda" />,
  // 150ms evita o piscar em navegação instantânea; 400ms de mínimo
  // evita que o esqueleto apareça e suma num susto.
  pendingMs: 150,
  pendingMinMs: 400,
  errorComponent: ({ error }) => (
    <ResponsiveRouteState error={error} title="Não foi possível carregar a agenda" />
  ),
  notFoundComponent: () => <ResponsiveRouteState title="Agenda não encontrada" notFound />,
  component: AgendaPage,
});

function AgendaPage() {
  const search = Route.useSearch();
  const router = useRouter();
  const qc = useQueryClient();
  // O mesmo catálogo do chat e do celular, do mesmo lugar. Estava duplicado
  // aqui — o que é justamente o que o comentário de `useAgendaCatalog` avisa
  // que sai do ar em silêncio: a unidade da cadeira, adicionada no hook, não
  // chegava nesta cópia.
  const {
    professionals: todosOsProfissionais,
    rooms: todasAsSalas,
    procedures,
  } = useAgendaCatalog();

  const fetchOverview = useServerFn(getAgendaOverview);
  const updateStatusFn = useServerFn(updateAppointmentStatus);
  const enviarReciboFn = useServerFn(enviarReciboDoAtendimento);
  const updateApptFn = useServerFn(updateAppointment);
  const createBlockFn = useServerFn(createBlockedTime);
  const { selectedUnitId, unidadeNaTela, nivel } = useUnitSelection();
  // Profissional parceira: vê os próprios atendimentos e o resto como ocupado.
  const parceira = nivel === "dentist";
  const updateBlockFn = useServerFn(updateBlockedTime);
  const deleteBlockFn = useServerFn(deleteBlockedTime);

  const { data: agenda } = useSuspenseQuery(agendaOverviewOpts(fetchOverview as any));
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  // Mês antigo: só é lido quando alguém navega até ele. A chave começa igual à
  // da agenda, então editar uma consulta antiga também a recarrega.
  const fetchAntiga = useServerFn(getAgendaAntiga);
  const trecho = trechoAntigo(localDateStr(selectedDate), localDateStr());
  const antiga = useQuery({
    queryKey: ["agenda-overview", "antiga", trecho?.de, trecho?.ate],
    queryFn: () => fetchAntiga({ data: trecho! }),
    enabled: !!trecho,
    staleTime: 60_000,
  });
  const antigas = trecho ? antiga.data : undefined;
  const todosOsAgendamentos = useMemo(
    () => (antigas ? [...antigas, ...agenda.appointments] : agenda.appointments),
    [antigas, agenda.appointments],
  );
  // Uma unidade por vez (quem cuida das duas escolhe no filtro). O recorte é
  // aqui, e não no servidor, para trocar de unidade na hora, sem recarregar.
  const appointments = useMemo(
    () => daUnidade(todosOsAgendamentos, unidadeNaTela),
    [todosOsAgendamentos, unidadeNaTela],
  );
  const blocked = useMemo(
    () => daUnidade(agenda.blockedTimes, unidadeNaTela),
    [agenda.blockedTimes, unidadeNaTela],
  );
  const locacoes = useMemo(
    () => daUnidade(agenda.locacoes ?? [], unidadeNaTela),
    [agenda.locacoes, unidadeNaTela],
  );
  const rooms = useMemo(
    () => daUnidade(todasAsSalas, unidadeNaTela),
    [todasAsSalas, unidadeNaTela],
  );
  // Profissional que atende nas duas entra na lista das duas.
  const professionals = useMemo(() => {
    if (!unidadeNaTela) return todosOsProfissionais;
    const atendem = new Set(appointments.map((a) => a.professionalId));
    return todosOsProfissionais.filter((p) => p.unitId === unidadeNaTela || atendem.has(p.id));
  }, [todosOsProfissionais, appointments, unidadeNaTela]);
  const remarcacoes = Object.entries(agenda.remarcacoesPorUnidade).reduce(
    (t, [u, n]) => (!unidadeNaTela || u === unidadeNaTela ? t + n : t),
    0,
  );
  // Os números do topo são dela: horário de outra profissional não conta.
  const meusAgendamentos = parceira ? appointments.filter((a) => !a.oculto) : appointments;

  const invalidate = () => qc.invalidateQueries({ queryKey: ["agenda-overview"] });

  const [filters, setFilters] = useState<AgendaFilters>({
    professionalId: "",
    roomId: "",
    type: "",
    status: "",
  });
  // O profissional e a sala escolhidos são de uma unidade: trocar de unidade com
  // eles ligados deixaria a agenda vazia sem explicação.
  useEffect(() => {
    setFilters((f) => ({ ...f, professionalId: "", roomId: "" }));
  }, [unidadeNaTela]);

  const [apptDrawerOpen, setApptDrawerOpen] = useState(false);
  const [blockDrawerOpen, setBlockDrawerOpen] = useState(false);
  const [selectedAppt, setSelectedAppt] = useState<Appointment | null>(null);
  // O dia e a hora do espaço vazio clicado na grade; nulo no "+ Novo".
  const [novoNoHorario, setNovoNoHorario] = useState<{ date: string; time: string } | null>(null);
  // Item da lista "Retornos a agendar" que está virando consulta de verdade.
  const [retornoEmAgendamento, setRetornoEmAgendamento] = useState<RetornoDaLista | null>(null);
  const [selectedBlock, setSelectedBlock] = useState<BlockedTime | null>(null);

  useEffect(() => {
    if (!search.newAppointment) return;
    setNovoNoHorario(null);
    setSelectedAppt(null);
    setApptDrawerOpen(true);
    router.navigate({
      to: "/agenda",
      search: (previous: Record<string, unknown>) => ({ ...previous, newAppointment: undefined }),
      replace: true,
    });
  }, [search.newAppointment, router]);

  const todayStr = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, "0")}-${String(selectedDate.getDate()).padStart(2, "0")}`;

  // Mesma gravação usada pelo chat (useSaveAppointment) — ver comentário lá
  // sobre por que isso não pode ser duplicado.
  const saveApptMutation = useSaveAppointment({
    onSaved: () => {
      setApptDrawerOpen(false);
      setSelectedAppt(null);
      setRetornoEmAgendamento(null);
    },
  });

  const saveBlockMutation = useMutation({
    mutationFn: (data: Partial<(typeof blocked)[number]> & { ateData?: string | null }) => {
      const payload = {
        professionalId: data.professionalId ?? "",
        roomId: data.roomId || null,
        date: data.date ?? todayStr,
        startTime: data.startTime ?? "12:00",
        endTime: data.endTime ?? "13:00",
        reason: data.reason ?? null,
        tipo: data.tipo,
      };
      // Criar devolve { id }, editar devolve { ok } — o retorno não é usado.
      if (data.id)
        return updateBlockFn({ data: { ...payload, id: data.id } }).then(() => undefined);
      // Mesma regra do agendamento: a sala decide a unidade. Sem isto, criar
      // um bloqueio numa clínica com duas unidades caía em "Selecione a
      // unidade." sem ter onde escolher.
      const unidadeDaSala = payload.roomId
        ? (rooms.find((r) => r.id === payload.roomId)?.unitId ?? null)
        : null;
      return createBlockFn({
        data: {
          ...payload,
          unitId: unidadeDaSala ?? selectedUnitId ?? unidadeNaTela ?? undefined,
          ateData: data.ateData ?? null,
        },
      }).then(() => undefined);
    },
    onSuccess: (_r, data) => {
      if (data.tipo === "reserva")
        toast.success(data.id ? "Reserva atualizada" : "Cadeira reservada");
      else toast.success(data.id ? "Compromisso atualizado" : "Compromisso criado");
      invalidate();
      setBlockDrawerOpen(false);
      setSelectedBlock(null);
    },
    onError: (e: any) => toast.error(e?.message ?? "Não deu para salvar"),
  });

  const deleteBlockMutation = useMutation({
    mutationFn: (id: string) => deleteBlockFn({ data: { id } }),
    onSuccess: () => {
      toast.success("Removido da agenda");
      invalidate();
      setBlockDrawerOpen(false);
      setSelectedBlock(null);
    },
    onError: (e: any) => toast.error(e?.message ?? "Não deu para excluir"),
  });

  /**
   * O retorno é criado mesmo havendo choque de horário — o aviso existe porque
   * o calendário empilha cards sobrepostos com o mesmo z-index, sem sinalizar
   * conflito nenhum. Sem esta mensagem, o retorno ficaria escondido atrás de
   * outro atendimento e ninguém saberia.
   */
  const avisarRetorno = (
    retornoEm: string,
    conflitos: { patientName: string; startTime: string }[],
  ) => {
    const quando = retornoEm.split("-").reverse().join("/");
    if (conflitos.length) {
      toast.warning(
        `Retorno criado em ${quando}, mas ${conflitos[0].patientName} já tem atendimento às ${conflitos[0].startTime}.`,
      );
    } else {
      toast.success(`Retorno anotado para chamar em ${quando}`);
    }
  };

  const statusMutation = useMutation({
    mutationFn: async ({
      id,
      status,
      actualRevenue,
      retornoEm,
      generateFinancial,
      pagamentoRecebido,
      forma,
      parcelas,
      enviarRecibo,
      segundoPagamento,
    }: {
      id: string;
      status: AppointmentStatus;
      actualRevenue?: number;
      retornoEm?: string | null;
      generateFinancial?: boolean;
      pagamentoRecebido?: boolean;
      forma?: string | null;
      parcelas?: number | null;
      enviarRecibo?: boolean;
      segundoPagamento?: SegundoPagamento | null;
    }) => {
      const r = await updateStatusFn({
        data: {
          id,
          status,
          actualRevenue,
          retornoEm,
          generateFinancial,
          pagamentoRecebido,
          forma,
          parcelas,
          segundoPagamento,
        },
      });
      // O recibo sai depois da confirmação gravada; se falhar, o atendimento
      // segue confirmado e só o aviso muda.
      let recibo: string | null = null;
      if (enviarRecibo) {
        try {
          await enviarReciboFn({ data: { appointmentId: id } });
          recibo = "enviado";
        } catch (e) {
          recibo = (e as Error)?.message || "Não foi possível enviar o recibo.";
        }
      }
      return { ...r, recibo };
    },
    onSuccess: (r, { status, actualRevenue, retornoEm }) => {
      if (r.recibo === "enviado") toast.success("Recibo enviado");
      else if (r.recibo) toast.error(`Recibo não enviado: ${r.recibo}`);
      toast.success(
        status === "completed" && actualRevenue !== undefined
          ? `Atendimento confirmado · ${formatBRL(actualRevenue)}`
          : `Status alterado para ${STATUS_LABEL[status]}`,
      );
      if (retornoEm) avisarRetorno(retornoEm, r?.conflitos ?? []);
      invalidate();
    },
    onError: (e: any) => toast.error(e?.message ?? "Erro ao alterar status"),
  });

  const handleSaveAppt = (data: Partial<Appointment>, opcoes?: OpcoesDoSave) =>
    saveApptMutation.mutate({
      data,
      existingId: selectedAppt?.id,
      retornoEm: opcoes?.retornoEm,
      nome: opcoes?.nome,
      pagamentoRecebido: opcoes?.pagamentoRecebido,
      forma: opcoes?.forma,
      parcelas: opcoes?.parcelas,
      indicadoPor: opcoes?.indicadoPor,
      retornoId: selectedAppt ? null : (retornoEmAgendamento?.id ?? null),
      enviarRecibo: opcoes?.enviarRecibo,
      segundoPagamento: opcoes?.segundoPagamento,
    });
  const handleSaveBlock = (data: Partial<(typeof blocked)[number]> & { ateData?: string | null }) =>
    saveBlockMutation.mutate(data);

  /**
   * Abrir um agendamento — e em qual dos dois modos.
   *
   * No computador o clique no bloco da agenda é "quero ver": o modal abre em
   * leitura, com o botão "Editar" no rodapé. No celular a gaveta de leitura
   * já apareceu antes, e só se chega aqui tocando em "Editar agendamento" —
   * então lá o formulário abre direto.
   */
  const [abrirEditando, setAbrirEditando] = useState(false);

  const handleApptClick = (appt: Appointment, editando = false) => {
    // Horário de outra profissional (visto pela parceira): não abre nada.
    if (appt.oculto) return;
    setSelectedAppt(appt);
    setAbrirEditando(editando);
    setApptDrawerOpen(true);
  };

  // Aqui existia um aviso "Recebimento previsto gerado: <paciente>" que era
  // falso — nada era gerado, nem no banco nem no financeiro. Quem gera o
  // recebimento agora é o servidor, ao confirmar com valor, e o aviso é o da
  // própria mutação.
  const handleStatusChange = (id: string, status: AppointmentStatus, extras?: ExtrasDaConclusao) =>
    statusMutation.mutate({ id, status, ...(extras ?? {}) });

  // ─── Arrastar na agenda ────────────────────────────────────────────────
  //
  // O que a gente move fica guardado até a confirmação: havendo sobreposição, o
  // diálogo abre e a gravação só acontece se a pessoa insistir. O card volta
  // sozinho para o lugar de origem enquanto isso — o hook limpa o `transform`
  // ao soltar, e a lista continua sendo a do servidor.
  const [pendente, setPendente] = useState<{
    item: ItemArrastavel;
    alvo: AlvoArraste;
    tipo: "consulta" | "compromisso";
    conflitos: Sobreposicao[];
  } | null>(null);

  const moverMutation = useMutation({
    mutationFn: async ({
      item,
      alvo,
      tipo,
    }: {
      item: ItemArrastavel;
      alvo: AlvoArraste;
      tipo: "consulta" | "compromisso";
    }) => {
      if (tipo === "compromisso") {
        const b = blocked.find((x) => x.id === item.id);
        if (!b) throw new Error("Compromisso não encontrado");
        await updateBlockFn({
          data: {
            id: b.id,
            professionalId: b.professionalId ?? "",
            roomId: b.roomId || null,
            date: alvo.date,
            startTime: alvo.startTime,
            endTime: alvo.endTime,
            reason: b.reason ?? null,
            tipo: b.tipo,
          },
        });
        return;
      }

      const a = appointments.find((x) => x.id === item.id);
      if (!a) throw new Error("Agendamento não encontrado");
      // O agendamento inteiro, não só os campos que mudaram: o servidor grava a
      // linha toda, e um payload parcial apagaria paciente, valores e notas.
      await updateApptFn({
        data: {
          id: a.id,
          ...appointmentPayload(
            { ...a, date: alvo.date, startTime: alvo.startTime, endTime: alvo.endTime },
            a.patientId ?? null,
          ),
        },
      });
    },
    onSuccess: (_r, { alvo }) => {
      toast.success(`Movido para ${alvo.date.split("-").reverse().join("/")} às ${alvo.startTime}`);
      setPendente(null);
      invalidate();
    },
    onError: (e: any) => {
      toast.error(e?.message ?? "Erro ao mover");
      setPendente(null);
    },
  });

  const handleMove = (
    item: ItemArrastavel,
    alvo: AlvoArraste,
    tipo: "consulta" | "compromisso",
  ) => {
    if (tipo === "consulta") {
      const a = appointments.find((x) => x.id === item.id);
      const reserva = reservaDeOutraPessoa(
        { ...alvo, roomId: a?.roomId, professionalId: a?.professionalId },
        blocked,
      );
      if (reserva) {
        toast.error(
          `Cadeira reservada para ${professionals.find((p) => p.id === reserva.professionalId)?.name ?? "outra pessoa"} nesse dia.`,
        );
        return;
      }
    }
    const conflitos = acharSobreposicoes(
      { ...alvo, ignorarId: item.id },
      // Nas duas unidades: a mesma pessoa não atende em duas cidades ao mesmo tempo.
      todosOsAgendamentos,
      agenda.blockedTimes,
    );
    if (conflitos.length) {
      setPendente({ item, alvo, tipo, conflitos });
      return;
    }
    moverMutation.mutate({ item, alvo, tipo });
  };

  const openNewAppointment = () => {
    setNovoNoHorario(null);
    setSelectedAppt(null);
    setApptDrawerOpen(true);
  };

  return (
    <div className="min-h-dvh flex" style={{ background: "var(--surface)" }}>
      <Sidebar />

      {/* Mobile */}
      <MobileAgenda
        appointments={appointments}
        blockedTimes={blocked}
        selectedDate={selectedDate}
        filters={filters}
        professionals={professionals}
        rooms={rooms}
        onDateChange={setSelectedDate}
        onFiltersChange={setFilters}
        onNewAppointment={openNewAppointment}
        onNewBlock={() => setBlockDrawerOpen(true)}
        onBlockClick={(b) => {
          setSelectedBlock(b);
          setBlockDrawerOpen(true);
        }}
        onEditAppointment={(appt) => handleApptClick(appt, true)}
        onStatusChange={handleStatusChange}
      />

      {/* Desktop */}
      <main className="hidden lg:block flex-1 min-w-0 px-4 md:px-6 lg:px-10 py-6 md:py-8 space-y-6 pb-nav lg:pb-8">
        {/* Header */}
        <PageHeading
          icon={CalendarDays}
          title="Agenda"
          subtitle="Gerencie os agendamentos da sua clínica"
          actions={
            <>
              <Button
                onClick={() => {
                  setNovoNoHorario(null);
                  setSelectedAppt(null);
                  setApptDrawerOpen(true);
                }}
                variant="premium"
                className="gap-2 font-semibold"
              >
                <Plus className="h-4 w-4" />
                <span className="hidden sm:inline">Novo Agendamento</span>
                <span className="sm:hidden">Agendar</span>
              </Button>
              <Button variant="outline" onClick={() => setBlockDrawerOpen(true)} className="gap-2">
                <Lock className="h-4 w-4" />
                <span className="hidden sm:inline">Bloqueio de Horário</span>
              </Button>
              <Button variant="outline" className="gap-2">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </>
          }
        />

        <FiltroDeUnidade className="max-w-md" />

        {/* O empenho da recepção no WhatsApp, hoje (não é da parceira) */}
        {!parceira && <EmpenhoDaRecepcao appointments={appointments} date={todayStr} />}

        {parceira && (
          <p className="text-sm text-muted-foreground">
            Você vê os seus pacientes. Os outros horários aparecem como ocupados. O que você marca
            fica tracejado até a clínica aprovar.
          </p>
        )}

        {!parceira && <AguardandoAprovacao appointments={appointments} onAbrir={handleApptClick} />}

        {/* Stats */}
        <AgendaStatsCards
          appointments={meusAgendamentos}
          date={todayStr}
          remarcacoes={remarcacoes}
        />

        {/* Main layout */}
        <div className="grid grid-cols-1 xl:grid-cols-4 gap-5">
          {/* Calendar */}
          <div className={parceira ? "xl:col-span-4" : "xl:col-span-3"}>
            <WeeklyCalendar
              appointments={appointments}
              blockedTimes={blocked}
              locacoes={locacoes}
              filters={filters}
              selectedDate={selectedDate}
              onDateChange={setSelectedDate}
              onAppointmentClick={handleApptClick}
              onSlotClick={(date, time) => {
                setNovoNoHorario({ date, time });
                setSelectedAppt(null);
                setApptDrawerOpen(true);
              }}
              onBlockClick={(b) => {
                setSelectedBlock(b);
                setBlockDrawerOpen(true);
              }}
              onMove={handleMove}
              professionals={professionals}
              rooms={rooms}
              onFiltersChange={setFilters}
            />
          </div>

          {/* Right sidebar (retornos e fila de espera são da clínica) */}
          <div className={parceira ? "hidden" : "hidden xl:block"}>
            <RightSidebar
              selectedDate={selectedDate}
              appointments={appointments}
              onDateChange={setSelectedDate}
              onAgendarRetorno={(r) => {
                setRetornoEmAgendamento(r);
                setNovoNoHorario(null);
                setSelectedAppt(null);
                setApptDrawerOpen(true);
              }}
            />
          </div>
        </div>
      </main>

      {/* Drawers */}
      <AppointmentDrawer
        open={apptDrawerOpen}
        appointment={selectedAppt}
        defaultDate={novoNoHorario?.date ?? retornoEmAgendamento?.data_prevista ?? todayStr}
        defaultTime={novoNoHorario?.time ?? null}
        defaultPatient={
          retornoEmAgendamento
            ? {
                // Sem ficha: o formulário cria uma, como em qualquer nome digitado.
                id: (retornoEmAgendamento.patient_id ?? undefined) as string,
                name: retornoEmAgendamento.patient_name,
              }
            : search.patientId && search.patientName
              ? { id: search.patientId, name: search.patientName }
              : null
        }
        defaultRetorno={
          retornoEmAgendamento
            ? {
                procedureName: retornoEmAgendamento.procedure_name,
                professionalId: retornoEmAgendamento.professional_id,
                professionalName: retornoEmAgendamento.professional_name,
                startTime: retornoEmAgendamento.hora_sugerida,
                endTime: retornoEmAgendamento.hora_fim_sugerida,
              }
            : null
        }
        catalog={{ professionals: todosOsProfissionais, rooms, procedures }}
        blockedTimes={blocked}
        isSaving={saveApptMutation.isPending}
        abrirEditando={abrirEditando}
        /* Quem é a pessoa, na coluna ao lado.
           Só em EDIÇÃO: em "Novo Agendamento" ainda não há paciente, e sem a
           prop o modal volta à largura de sempre.
           Os agendamentos vão como estão — já estão todos em memória, então o
           histórico aparece na hora, sem esperar a rede. */
        resumo={
          selectedAppt ? (
            <ResumoDoPaciente
              patientId={selectedAppt.patientId}
              patientName={selectedAppt.patientName}
              appointments={appointments}
              appointmentId={selectedAppt.id}
            />
          ) : undefined
        }
        onClose={() => {
          setApptDrawerOpen(false);
          setSelectedAppt(null);
          setRetornoEmAgendamento(null);
        }}
        onSave={handleSaveAppt}
        onTrocarParaCompromisso={() => {
          setApptDrawerOpen(false);
          setSelectedAppt(null);
          setSelectedBlock(null);
          setBlockDrawerOpen(true);
        }}
      />
      <CommitmentDrawer
        open={blockDrawerOpen}
        commitment={selectedBlock}
        defaultDate={todayStr}
        professionals={professionals}
        rooms={rooms}
        appointments={appointments}
        isSaving={saveBlockMutation.isPending || deleteBlockMutation.isPending}
        onClose={() => {
          setBlockDrawerOpen(false);
          setSelectedBlock(null);
        }}
        onSave={handleSaveBlock}
        onDelete={(id) => deleteBlockMutation.mutate(id)}
        onTrocarParaConsulta={() => {
          setBlockDrawerOpen(false);
          setSelectedBlock(null);
          openNewAppointment();
        }}
      />

      <OverlapDialog
        conflitos={pendente?.conflitos ?? null}
        destino={pendente?.alvo ?? null}
        isPending={moverMutation.isPending}
        onCancel={() => setPendente(null)}
        onConfirm={() => pendente && moverMutation.mutate(pendente)}
      />
    </div>
  );
}
