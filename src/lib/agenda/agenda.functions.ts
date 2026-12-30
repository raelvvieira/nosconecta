import { createServerFn } from "@tanstack/react-start";
import { reservaDeOutraPessoa, rotuloDoPeriodo } from "@/lib/agenda/reservas";
import { requireClinicMembership } from "@/lib/auth/clinic-context.middleware";
import { resolveUnitId } from "@/lib/auth/resolve-unit";
import { gravarTolerandoColunaAusente, semColuna } from "@/lib/schema-fallback";
import {
  nomeDosProcedimentos,
  semRepetidos,
  valorDosProcedimentos,
  type ProcedimentoDoAgendamento,
} from "./procedimentos";
import { clinicTodayStr, localDateStr } from "@/lib/date";
import { clienteAdmin } from "@/lib/auth/cliente-admin";
import { mesDe } from "./resumo-da-agenda";
import { decidirRecebimento } from "@/lib/finance/recebimento-do-atendimento";
import { recusaDoValor } from "./valor-ao-concluir";
import { comoGravar, recusaDoPagamento } from "./forma-de-pagamento";
import {
  ORIGEM_DA_SEGUNDA_PARTE,
  dividirPagamento,
  type SegundoPagamento,
} from "./pagamento-dividido";
import { valorDaConversao } from "@/lib/integrations/valor-da-conversao";
import type {
  Appointment,
  AppointmentNotification,
  AppointmentStatus,
  AppointmentType,
  BlockedTime,
  LocacaoNaAgenda,
  WaitingListItem,
} from "@/components/agenda/types";

export interface AgendaOverview {
  /** Quantas vezes um agendamento foi remarcado neste mês (histórico por gatilho;
   *  só conta de quando a tabela existe em diante). */
  remarcacoesNoMes: number;
  appointments: Appointment[];
  blockedTimes: BlockedTime[];
  /** Reservas de sala dos locatários (pendentes e confirmadas). */
  locacoes: LocacaoNaAgenda[];
  waitingList: WaitingListItem[];
}

function mapAppointment(
  row: any,
  notifications: AppointmentNotification[],
  procedures: ProcedimentoDoAgendamento[] = [],
): Appointment {
  return {
    id: row.id,
    procedures,
    patientId: row.patient_id ?? undefined,
    patientName: row.patient_name,
    procedureName: row.procedure_name,
    professionalId: row.professional_id ?? "",
    professionalName: row.professional_name,
    roomId: row.room_id ?? "",
    roomName: row.room_name ?? "",
    date: row.date,
    startTime: String(row.start_time).slice(0, 5),
    endTime: String(row.end_time).slice(0, 5),
    status: row.status,
    type: row.type,
    expectedRevenue: Number(row.expected_revenue),
    // Nulo continua nulo: é o que distingue "não confirmado" de "foi de graça".
    actualRevenue:
      row.actual_revenue === null || row.actual_revenue === undefined
        ? null
        : Number(row.actual_revenue),
    notes: row.notes ?? undefined,
    generateFinancial: row.generate_financial,
    notifications,
    criadoEm: row.created_at ?? null,
    atualizadoEm: row.updated_at ?? null,
    aguardaAprovacao: row.aguarda_aprovacao === true,
  };
}

/**
 * Um horário de outra profissional, como a parceira enxerga: só o bloco.
 * Nome do paciente, procedimento, valores e observações NUNCA saem daqui.
 */
function somarDiasAgenda(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- linha crua do banco
function horarioOcupado(row: any): Appointment {
  return {
    id: `ocupado:${row.id}`,
    patientName: "Ocupado",
    procedureName: "",
    professionalId: row.professional_id ?? "",
    professionalName: row.professional_name ?? "",
    roomId: row.room_id ?? "",
    roomName: row.room_name ?? "",
    date: row.date,
    startTime: String(row.start_time).slice(0, 5),
    endTime: String(row.end_time).slice(0, 5),
    status: row.status,
    type: row.type,
    expectedRevenue: 0,
    actualRevenue: null,
    notifications: [],
    oculto: true,
  };
}

function mapBlockedTime(row: any): BlockedTime {
  return {
    id: row.id,
    professionalId: row.professional_id ?? "",
    roomId: row.room_id ?? "",
    date: row.date,
    startTime: String(row.start_time).slice(0, 5),
    endTime: String(row.end_time).slice(0, 5),
    reason: row.reason ?? "",
    tipo: row.tipo === "reserva" ? "reserva" : "compromisso",
  };
}

function mapWaitingListItem(row: any): WaitingListItem {
  const created = new Date(row.created_at);
  const daysWaiting = Math.max(0, Math.floor((Date.now() - created.getTime()) / 86_400_000));
  return {
    id: row.id,
    patientName: row.patient_name,
    procedureName: row.procedure_name,
    daysWaiting,
  };
}

/**
 * A lista de procedimentos de um agendamento — com um plano B.
 *
 * Quando a tabela de itens responde, ela manda. Quando não há item nenhum
 * — porque a migration ainda não rodou, ou porque o agendamento nasceu antes
 * dela — o resumo que já está na linha vira um item só, com a duração real
 * reservada na agenda.
 *
 * Sem esse plano B o formulário abriria VAZIO um agendamento que tem
 * procedimento, e salvar apagaria o que estava lá. O resumo é o que a tela
 * sempre mostrou; reconstruí-lo é o mesmo que a migration faz no backfill.
 */
function procedimentosDaLinha(
  row: any,
  porAgendamento: Map<string, ProcedimentoDoAgendamento[]>,
): ProcedimentoDoAgendamento[] {
  const itens = porAgendamento.get(row.id);
  if (itens?.length) return itens;
  const nome = String(row.procedure_name ?? "").trim();
  if (!nome) return [];
  return [
    {
      procedureId: row.procedure_id ?? null,
      name: nome,
      price: Number(row.expected_revenue ?? 0),
      duration: minutosEntre(row.start_time, row.end_time),
    },
  ];
}

/** Minutos entre dois "HH:MM(:SS)". Nunca negativo. */
function minutosEntre(inicio: unknown, fim: unknown): number {
  const emMinutos = (h: unknown) => {
    const [hh, mm] = String(h ?? "").split(":");
    return Number(hh || 0) * 60 + Number(mm || 0);
  };
  return Math.max(0, emMinutos(fim) - emMinutos(inicio));
}

export const getAgendaOverview = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { unitId?: string } | undefined) => ({ unitId: input?.unitId ?? null }))
  .handler(async ({ data, context }): Promise<AgendaOverview> => {
    const supabase = context.supabase;
    // Não-admin nunca escolhe: sempre a própria unidade. Admin sem escolha
    // nenhuma vê todas — `null` não filtra.
    const unitFilter = context.isAdmin ? data.unitId : context.unitId;
    const comUnidade = (q: any) => (unitFilter ? q.eq("unit_id", unitFilter) : q);

    // As reservas dos locatários, para a grade mostrar o horário ocupado —
    // pendente até a clínica confirmar. Sem a tabela (migration não aplicada) a
    // agenda segue sem elas.
    const locRes: any = await comUnidade(
      (supabase as any)
        .from("locacoes")
        .select("id, room_id, inicio, fim, status, tenant_nome")
        .eq("owner_id", context.ownerId)
        .in("status", ["pending", "approved"])
        .order("inicio", { ascending: true })
        .limit(500),
    );

    const [apptRes, blockRes, waitRes, notifRes, procRes] = await Promise.all([
      comUnidade(
        supabase
          .from("appointments")
          .select("*")
          .eq("owner_id", context.ownerId)
          .order("date", { ascending: true })
          .order("start_time", { ascending: true })
          .limit(2000),
      ),
      comUnidade(
        supabase
          .from("blocked_times")
          .select("*")
          .eq("owner_id", context.ownerId)
          .order("date", { ascending: true })
          .limit(1000),
      ),
      comUnidade(
        supabase
          .from("waiting_list")
          .select("*")
          .eq("owner_id", context.ownerId)
          .order("created_at", { ascending: true })
          .limit(200),
      ),
      // Sem filtro de unidade aqui de propósito: a tabela não tem unit_id
      // próprio (é escopada via join com appointments na RLS — ver migration).
      // Notificação de agendamento fora do recorte simplesmente não casa com
      // nenhum id do `apptRes` já filtrado, e o mapa abaixo a ignora.
      // Só WhatsApp: é o único canal que a agenda mostra (ver
      // `AvisosDeWhatsapp`). O e-mail e o SMS do caminho antigo continuam na
      // tabela, mas nunca chegaram a ninguém, e as linhas de controle das
      // automações (`channel = "automation"`) não são aviso — são a trava
      // contra lembrete duplicado.
      supabase
        .from("appointment_notifications")
        .select("appointment_id, kind, channel, status, sent_at, created_at")
        .eq("owner_id", context.ownerId)
        .eq("channel", "whatsapp")
        .limit(5000),
      // Mesmo raciocínio do bloco acima: sem filtro de unidade, e o mapa
      // descarta o que não casa com nenhum agendamento do recorte.
      //
      // O erro NÃO é lançado: entre o deploy e a migration a tabela não
      // existe, e a agenda inteira não pode parar de abrir por causa do
      // detalhamento. Sem ela, cada agendamento cai na lista de um item
      // reconstruída a partir do próprio resumo (ver `procedimentosDaLinha`).
      // `as any` porque a tabela é nova e `types.ts` — gerado pelo Lovable, e
      // que não editamos — ainda não a conhece. Mesmo caminho dos cartões.
      (supabase as any)
        .from("appointment_procedures")
        .select(
          "appointment_id, procedure_id, procedure_name, price, duration_minutes, position, quantity, unit",
        )
        .eq("owner_id", context.ownerId)
        .order("position", { ascending: true })
        .limit(8000),
    ]);
    // Remarcações do mês. Sem a tabela (migration pendente) vale zero: a agenda
    // não pode deixar de abrir por causa de um indicador.
    const { de: inicioDoMes } = mesDe(clinicTodayStr());
    const eventosRes = await (supabase as any)
      .from("appointment_events")
      .select("appointment_id, at")
      .eq("owner_id", context.ownerId)
      .eq("kind", "remarcou")
      .gte("at", `${inicioDoMes}T00:00:00-03:00`)
      .limit(5000);
    const idsDoRecorte = new Set(((apptRes.data ?? []) as any[]).map((r) => r.id));
    const remarcacoesNoMes = eventosRes.error
      ? 0
      : ((eventosRes.data ?? []) as any[]).filter((e) => idsDoRecorte.has(e.appointment_id)).length;
    if (apptRes.error) throw new Error(apptRes.error.message);
    if (blockRes.error) throw new Error(blockRes.error.message);
    if (waitRes.error) throw new Error(waitRes.error.message);
    if (notifRes.error) throw new Error(notifRes.error.message);

    const notifByAppt = new Map<string, AppointmentNotification[]>();
    for (const row of (notifRes.data ?? []) as any[]) {
      const list = notifByAppt.get(row.appointment_id) ?? [];
      list.push({
        kind: row.kind,
        channel: row.channel,
        status: row.status,
        sentAt: row.sent_at,
        criadoEm: row.created_at ?? null,
      });
      notifByAppt.set(row.appointment_id, list);
    }

    const procByAppt = new Map<string, ProcedimentoDoAgendamento[]>();
    for (const row of (procRes.data ?? []) as any[]) {
      const list = procByAppt.get(row.appointment_id) ?? [];
      list.push({
        procedureId: row.procedure_id ?? null,
        name: row.procedure_name,
        price: Number(row.price ?? 0),
        duration: Number(row.duration_minutes ?? 0),
        quantity: row.quantity == null ? null : Number(row.quantity),
        unit: row.unit ?? null,
      });
      procByAppt.set(row.appointment_id, list);
    }

    // A profissional parceira: o banco já só devolveu os atendimentos dela.
    // Os dos outros entram como horário ocupado, lidos pelo servidor e
    // despidos de tudo que identifica o paciente.
    let ocupados: Appointment[] = [];
    if (context.memberRole === "dentist") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- linhas cruas
      const meus = new Set(((apptRes.data ?? []) as any[]).map((r) => r.id));
      const admin = await clienteAdmin();
      let q = admin
        .from("appointments")
        .select(
          "id, professional_id, professional_name, room_id, room_name, date, start_time, end_time, status, type",
        )
        .eq("owner_id", context.ownerId)
        .neq("status", "cancelled")
        .gte("date", somarDiasAgenda(clinicTodayStr(), -60))
        .limit(3000);
      if (unitFilter) q = q.eq("unit_id", unitFilter);
      const { data: outros, error: erroOutros } = await q;
      if (erroOutros) throw new Error(erroOutros.message);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- linhas cruas
      ocupados = ((outros ?? []) as any[]).filter((r) => !meus.has(r.id)).map(horarioOcupado);
    }

    return {
      remarcacoesNoMes,
      appointments: [
        ...(apptRes.data ?? []).map((row: any) =>
          mapAppointment(row, notifByAppt.get(row.id) ?? [], procedimentosDaLinha(row, procByAppt)),
        ),
        ...ocupados,
      ],
      blockedTimes: (blockRes.data ?? []).map(mapBlockedTime),
      locacoes: ((locRes?.data ?? []) as any[]).map((l) => ({
        id: String(l.id),
        roomId: String(l.room_id),
        date: String(l.inicio).slice(0, 10),
        startTime: String(l.inicio).slice(11, 16),
        endTime: String(l.fim).slice(11, 16),
        locatario: String(l.tenant_nome ?? ""),
        status: l.status === "approved" ? ("approved" as const) : ("pending" as const),
      })),
      waitingList: (waitRes.data ?? []).map(mapWaitingListItem),
    };
  });

/** O que a tela inicial precisa saber do dia — e nada além disso.
 *
 *  Não reaproveita `getAgendaOverview` de propósito: aquela carrega até 2000
 *  agendamentos porque o calendário navega mês a mês. A tela inicial só mostra
 *  hoje, e pagar aquele custo em toda abertura do app seria desperdício.
 *  As contagens são as MESMAS de `AgendaStatsCards` — se um dia divergirem, é
 *  bug em um dos dois. */
export interface HomeToday {
  date: string;
  total: number;
  confirmed: number;
  pending: number;
  missed: number;
  /** Os que ainda estão por vir hoje, em ordem de horário. */
  next: {
    id: string;
    time: string;
    patientName: string;
    procedureName: string;
    professionalName: string;
    status: AppointmentStatus;
  }[];
}

export const getHomeToday = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { unitId?: string } | undefined) => ({ unitId: input?.unitId ?? null }))
  .handler(async ({ data, context }): Promise<HomeToday> => {
    const supabase: any = context.supabase;
    const unitFilter = context.isAdmin ? data.unitId : context.unitId;
    const hoje = localDateStr();

    let q = supabase
      .from("appointments")
      .select("id, patient_name, procedure_name, professional_name, start_time, status")
      .eq("owner_id", context.ownerId)
      .eq("date", hoje)
      .order("start_time", { ascending: true });
    if (unitFilter) q = q.eq("unit_id", unitFilter);

    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);

    const lista = (rows ?? []) as any[];
    const conta = (...status: string[]) => lista.filter((a) => status.includes(a.status)).length;

    return {
      date: hoje,
      total: lista.length,
      confirmed: conta("confirmed", "completed"),
      pending: conta("pending"),
      missed: conta("missed"),
      next: lista
        .filter(
          (a) => a.status === "pending" || a.status === "confirmed" || a.status === "in_progress",
        )
        .slice(0, 3)
        .map((a) => ({
          id: a.id,
          time: String(a.start_time).slice(0, 5),
          patientName: a.patient_name,
          procedureName: a.procedure_name,
          professionalName: a.professional_name || "",
          status: a.status as AppointmentStatus,
        })),
    };
  });

// ---------- appointments: mutations ----------

/** Colunas lidas depois de gravar, para decidir a transição de status. */
const COLUNAS_TRANSICAO = [
  "status",
  "patient_id",
  "patient_name",
  "procedure_name",
  "professional_id",
  "date",
  "actual_revenue",
  "expected_revenue",
  "generate_financial",
  "room_id",
  "room_name",
  "professional_name",
  "start_time",
  "end_time",
  "unit_id",
];
const SELECT_TRANSICAO = COLUNAS_TRANSICAO.join(", ");
const SELECT_TRANSICAO_SEM_VALOR = COLUNAS_TRANSICAO.filter((c) => c !== "actual_revenue").join(
  ", ",
);

/**
 * Um atendimento só é dado como realizado com o valor cobrado junto.
 *
 * Zero é aceito de propósito — atendimento de cortesia existe. O que não passa
 * é nulo, que significa "ninguém preencheu". Essa distinção só é possível
 * porque `actual_revenue` é anulável, diferente de `expected_revenue`, que é
 * NOT NULL DEFAULT 0 e por isso não consegue diferenciar as duas coisas.
 */
/**
 * Concluir um atendimento exige o valor cobrado, e ele tem de ser maior que
 * zero.
 *
 * ── Por que zero deixou de passar ──────────────────────────────────────
 *
 * Zero era aceito de propósito, para o atendimento de cortesia. Decisão da
 * clínica em 01/10, depois de ver o efeito na prática: o valor é o que faz a
 * venda contar no ROAS e no custo por compra da campanha, e **um zero esquecido
 * é indistinguível de uma cortesia de verdade.** Em toda a base havia uma única
 * conclusão com zero — contra o risco diário de a recepção confirmar sem
 * preencher e a venda sumir do painel da Meta.
 *
 * Entre perder uma cortesia por mês e perder vendas em silêncio, a clínica
 * escolheu exigir o valor.
 *
 * ── Por que a checagem mora no SERVIDOR ────────────────────────────────
 *
 * A tela também trava o botão, mas tela é conveniência: ela some num
 * `curl`, num app desatualizado e no dia em que alguém criar um caminho novo
 * para concluir. Esta função é por onde os DOIS pontos de entrada passam
 * (`saveAppointment` e `updateAppointmentStatus`), e é ela que garante.
 *
 * `completed` também foi tirado do seletor de status do formulário, pelo mesmo
 * motivo — ver o comentário em `AppointmentDrawer`.
 */
/**
 * A regra vive em `valor-ao-concluir.ts`, módulo puro e testado. Aqui ela só
 * vira exceção — a tela usa a MESMA função para acender o botão, e nenhum dos
 * dois reimplementa o critério.
 */
function assertValorAoConcluir(
  status: AppointmentStatus | undefined,
  actualRevenue: number | null | undefined,
): void {
  if (status !== "completed") return;
  const recusa = recusaDoValor(actualRevenue);
  if (recusa) throw new Error(recusa.mensagem);
}

const appointmentInput = (input: {
  id?: string;
  patientId?: string | null;
  patientName: string;
  /**
   * O resumo, mantido por compatibilidade: vinte arquivos leem
   * `procedure_name`, cinco deles Edge Functions. Quando `procedures` vem, ele
   * é DERIVADO dela e este campo é ignorado.
   */
  procedureName?: string;
  /** A lista de verdade. Vazia é válida — o agendamento vira "Consulta". */
  procedures?: ProcedimentoDoAgendamento[];
  professionalId?: string | null;
  professionalName: string;
  roomId?: string | null;
  roomName?: string | null;
  date: string;
  startTime: string;
  endTime: string;
  status?: AppointmentStatus;
  type?: AppointmentType;
  expectedRevenue?: number;
  actualRevenue?: number | null;
  notes?: string | null;
  generateFinancial?: boolean;
  /**
   * Não mandar a confirmação na criação.
   *
   * Existe por causa do retorno pré-agendado. `createAppointment` avisa o
   * paciente sem olhar a data, então um retorno criado hoje para daqui a seis
   * meses dispararia e-mail, SMS e WhatsApp **agora**, com o texto já trazendo
   * a data de daqui a meio ano. Os lembretes automáticos não precisam disso:
   * o cron varre por data e pega o retorno na véspera, na hora certa.
   */
  skipConfirmation?: boolean;
  /** Data do retorno a pré-agendar quando este save conclui o atendimento. */
  retornoEm?: string | null;
  /**
   * "Pagamento já recebido", marcado na confirmação do atendimento.
   *
   * Ausente significa SIM, e é de propósito: quem confirma um atendimento
   * está registrando que ele aconteceu e foi pago. O caminho que fica a
   * receber — o plano de tratamento parcelado — é que precisa dizer.
   */
  pagamentoRecebido?: boolean;
  /** Como foi pago, e em quantas vezes. Ver `forma-de-pagamento.ts`. */
  forma?: string | null;
  parcelas?: number | null;
  /** A segunda forma de pagamento, quando o valor foi dividido em duas. */
  segundoPagamento?: SegundoPagamento | null;
  /**
   * Quem indicou este paciente, quando ele veio pelo NÓS Club.
   *
   * O id do paciente que indicou. A indicação nasce PENDENTE junto com o
   * agendamento e se confirma sozinha quando este mesmo agendamento for
   * concluído — ver `club.functions.ts`.
   */
  indicadoPor?: string | null;
}) => {
  const recusaPagamento = recusaDoPagamento(input.forma, input.parcelas);
  if (recusaPagamento) throw new Error(recusaPagamento.mensagem);
  if (!input.patientName?.trim()) throw new Error("Informe o nome do paciente");
  if (!input.date) throw new Error("Informe a data");
  if (!input.startTime || !input.endTime) throw new Error("Informe o horário");
  // A regra vive aqui, e não só na tela, porque são quatro caminhos de
  // interface que chegam a "concluído" — o botão do celular, e o formulário
  // em três telas — mais o caso de um agendamento já NASCER concluído, já que
  // o mesmo validador serve create e update. Validar no cliente cobriria um.
  assertValorAoConcluir(input.status, input.actualRevenue);
  // `undefined` não é lista vazia.
  //
  // Lista vazia é "este agendamento não tem procedimento" e manda apagar os
  // itens. Ausente é "não estou falando de procedimento" — quem arrasta um
  // bloco no calendário, por exemplo, reenvia a linha inteira e não pode
  // apagar a lista de passagem. Só que o arrastar MANDA a lista, porque ela
  // veio na leitura; esta distinção existe para o caminho que não mandar.
  //
  // Clique duplo não pode dobrar valor e duração em silêncio.
  const procedimentos = input.procedures === undefined ? null : semRepetidos(input.procedures);
  // O app escreve o resumo mesmo com o gatilho existindo. Parece redundante e
  // não é: enquanto a migration não roda, a tabela de itens não existe e ESTA
  // é a única escrita do nome e do valor. Com ela no ar, o gatilho reescreve
  // exatamente o mesmo texto logo depois.
  const temLista = (procedimentos?.length ?? 0) > 0;

  return {
    id: input.id,
    __procedures: procedimentos,
    patient_id: input.patientId || null,
    patient_name: input.patientName.trim(),
    procedure_name: temLista
      ? nomeDosProcedimentos(procedimentos!)
      : input.procedureName?.trim() || "Consulta",
    professional_id: input.professionalId || null,
    professional_name: input.professionalName?.trim() || "",
    room_id: input.roomId || null,
    room_name: input.roomName?.trim() || null,
    date: input.date,
    start_time: input.startTime,
    end_time: input.endTime,
    status: input.status ?? "pending",
    type: input.type ?? "consultation",
    expected_revenue: temLista
      ? valorDosProcedimentos(procedimentos!)
      : (input.expectedRevenue ?? 0),
    // `undefined` vira `null` só quando veio explicitamente nulo; sem a chave,
    // preserva o que já está gravado no update.
    actual_revenue: input.actualRevenue ?? null,
    notes: input.notes?.trim() || null,
    generate_financial: input.generateFinancial ?? true,
    // Fora do payload da tabela — só orienta o handler. Removido antes do insert.
    __skipConfirmation: Boolean(input.skipConfirmation),
    __retornoEm: input.retornoEm ?? null,
    __pagamentoRecebido: input.pagamentoRecebido ?? true,
    __forma: input.forma ?? null,
    __parcelas: input.parcelas ?? null,
    __segundoPagamento: input.segundoPagamento ?? null,
    __indicadoPor: input.indicadoPor ?? null,
  };
};

/**
 * Criação de agendamento sem a casca de server function.
 *
 * Existe separada porque o funil também cria agendamento — um "Ganho" vira um
 * atendimento já concluído. Duplicar este corpo lá significaria duas
 * implementações de notificação, conversão e recebimento saindo do ar uma da
 * outra em silêncio; um handler não pode chamar outro handler diretamente,
 * então o miolo vira função comum e os dois entram por aqui.
 */

/**
 * Grava a lista de procedimentos de um agendamento.
 *
 * ── Apaga e reescreve ───────────────────────────────────────────────────
 *
 * Comparar item a item para decidir o que mudou seria mais código para o mesmo
 * resultado: a lista tem dois ou três itens, e o gatilho recalcula o resumo de
 * qualquer jeito. Existe uma janela de milissegundos, dentro do servidor, em
 * que o agendamento fica sem procedimento — ninguém a observa, e o passo
 * seguinte a fecha.
 *
 * ── Silencioso quando a tabela não existe ───────────────────────────────
 *
 * Entre o deploy e a migration, `appointment_procedures` não existe. O
 * agendamento precisa continuar sendo salvo: o nome e o valor já foram
 * escritos direto na linha por `appointmentInput`, então o que se perde nessa
 * janela é só a lista detalhada — não o agendamento.
 */
async function gravarProcedimentos(
  supabase: any,
  ownerId: string,
  unitId: string | null,
  appointmentId: string,
  procedimentos: ProcedimentoDoAgendamento[],
): Promise<void> {
  const semTabela = (e: any) =>
    !!e &&
    (e.code === "42P01" ||
      e.code === "PGRST205" ||
      /does not exist|schema cache/i.test(String(e.message ?? "")));

  const { error: erroApagar } = await supabase
    .from("appointment_procedures")
    .delete()
    .eq("appointment_id", appointmentId)
    .eq("owner_id", ownerId);
  if (erroApagar) {
    if (semTabela(erroApagar)) return;
    throw new Error(erroApagar.message);
  }

  if (procedimentos.length === 0) return;

  const { error } = await supabase.from("appointment_procedures").insert(
    procedimentos.map((p, i) => ({
      owner_id: ownerId,
      unit_id: unitId,
      appointment_id: appointmentId,
      procedure_id: p.procedureId || null,
      procedure_name: p.name,
      price: p.price ?? 0,
      duration_minutes: Math.max(0, Math.trunc(p.duration ?? 0)),
      quantity: p.quantity && p.quantity > 0 ? p.quantity : null,
      unit: p.quantity && p.quantity > 0 ? (p.unit ?? null) : null,
      position: i,
    })),
  );
  if (error && !semTabela(error)) throw new Error(error.message);
}

/**
 * Ajusta SÓ os procedimentos (e as quantidades) de um atendimento que já existe.
 *
 * É o caso de quem chega para um procedimento e decide fazer mais um: a
 * recepção corrige a lista ali no card, antes de confirmar. Não passa pelo
 * `updateAppointment` de propósito — ele regrava a linha inteira e dispara a
 * transição de status; aqui nada disso muda. O resumo (`procedure_name`) e o
 * valor previsto são recalculados pelo gatilho do banco.
 */
export const salvarProcedimentosDoAtendimento = createServerFn({ method: "POST" })
  .inputValidator((input: { appointmentId: string; procedures: ProcedimentoDoAgendamento[] }) => {
    if (!input?.appointmentId) throw new Error("Atendimento inválido.");
    if (!Array.isArray(input.procedures) || input.procedures.length === 0)
      throw new Error("Deixe pelo menos um procedimento.");
    return { appointmentId: input.appointmentId, procedures: semRepetidos(input.procedures) };
  })
  .middleware([requireClinicMembership])
  .handler(async ({ data, context }) => {
    const supabase: any = context.supabase;
    const { data: a, error } = await supabase
      .from("appointments")
      .select("id, unit_id")
      .eq("id", data.appointmentId)
      .eq("owner_id", context.ownerId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!a) throw new Error("Atendimento não encontrado.");
    await gravarProcedimentos(supabase, context.ownerId, a.unit_id ?? null, a.id, data.procedures);
    return {
      ok: true as const,
      procedureName: nomeDosProcedimentos(data.procedures),
      expectedRevenue: valorDosProcedimentos(data.procedures),
    };
  });

/**
 * Grava o lembrete na lista "Retornos a agendar". Devolve "sem-tabela" quando a
 * migração ainda não foi aplicada, para o chamador cair no caminho antigo.
 * Concluir, reabrir e concluir de novo não empilha: o índice único por
 * atendimento recusa o segundo, e aqui só atualizamos a data prevista.
 */
async function registrarRetornoNaLista(
  supabase: any,
  ownerId: string,
  appointmentId: string,
  row: any,
  dataPrevista: string,
): Promise<"ok" | "sem-tabela"> {
  const registro = {
    owner_id: ownerId,
    unit_id: row.unit_id ?? null,
    patient_id: row.patient_id ?? null,
    patient_name: row.patient_name,
    origem_appointment_id: appointmentId,
    procedure_name: row.procedure_name || null,
    professional_id: row.professional_id ?? null,
    professional_name: row.professional_name || null,
    hora_sugerida: row.start_time ? String(row.start_time).slice(0, 5) : null,
    hora_fim_sugerida: row.end_time ? String(row.end_time).slice(0, 5) : null,
    data_prevista: dataPrevista,
    situacao: "aguardando",
  };
  const { error } = await supabase.from("retornos_a_agendar").insert(registro);
  if (!error) return "ok";
  if (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|schema cache/i.test(String(error.message ?? ""))
  )
    return "sem-tabela";
  if (error.code === "23505") {
    const { error: e2 } = await supabase
      .from("retornos_a_agendar")
      .update({ data_prevista: dataPrevista, updated_at: new Date().toISOString() })
      .eq("owner_id", ownerId)
      .eq("origem_appointment_id", appointmentId)
      .eq("situacao", "aguardando");
    if (e2) throw new Error(e2.message);
    return "ok";
  }
  throw new Error(error.message);
}

export async function criarAgendamento(
  supabase: any,
  ownerId: string,
  row: Record<string, any>,
  opcoes: {
    skipConfirmation?: boolean;
    retornoEm?: string | null;
    /** A confirmação marcou "pagamento já recebido". Ausente = sim. */
    pagamentoRecebido?: boolean;
    /** Como foi pago, e em quantas vezes. Ausente = ninguém informou. */
    forma?: string | null;
    parcelas?: number | null;
    segundoPagamento?: SegundoPagamento | null;
    /** O paciente que indicou este, quando veio pelo NÓS Club. */
    indicadoPor?: string | null;
  } = {},
): Promise<{ id: string }> {
  // `__procedures` orienta este handler e NÃO é coluna — sai do payload antes
  // do insert, como `__skipConfirmation` e `__retornoEm` já saíam.
  const { __procedures: procedimentos = null, ...colunas } = row as Record<string, any>;

  // Registrar o que já aconteceu nunca é barrado: a cadeira foi usada de fato.
  if (colunas.status !== "completed" && String(colunas.date) >= clinicTodayStr())
    await exigirCadeiraLivreDeReserva(supabase, ownerId, colunas as any);

  const { data: inserted, error } = await gravarTolerandoColunaAusente({
    coluna: "actual_revenue",
    exigida: colunas.status === "completed",
    motivo: "O valor cobrado ainda não pode ser gravado.",
    tentar: (sem) =>
      supabase
        .from("appointments")
        .insert({ ...(sem ? semColuna(colunas, "actual_revenue") : colunas), owner_id: ownerId })
        .select("id")
        .single(),
  });
  if (error) throw new Error(error.message);

  if (procedimentos) {
    await gravarProcedimentos(
      supabase,
      ownerId,
      colunas.unit_id ?? null,
      inserted.id,
      procedimentos as ProcedimentoDoAgendamento[],
    );
  }

  // Data já passada nunca notifica, tenha vindo `skipConfirmation` ou não.
  // Registrar um atendimento antigo — para ter o histórico no sistema — não
  // pode disparar "confirme sua consulta" de uma consulta de semana passada.
  // A regra mora aqui, e não na tela, porque quatro telas criam agendamento.
  const jaAconteceu = String(colunas.date) < clinicTodayStr();

  // ── O aviso de confirmação pelo Brevo saiu daqui (27/09) ──────────────
  //
  // Ele tentava e-mail, SMS e WhatsApp-do-Brevo a cada agendamento criado.
  // Medido: o e-mail foi pulado em 15 das 16 tentativas ("Paciente sem e-mail
  // cadastrado" — nenhum dos 23 pacientes com consulta futura tem e-mail), o
  // SMS falhou nas 12 restantes porque a conta Brevo não tem pacote de SMS, e
  // o WhatsApp do Brevo nunca foi configurado. Três tentativas por
  // agendamento, zero mensagens entregues, e a tela de Notificações cheia de
  // "falhou".
  //
  // Quem avisa o paciente agora é a automação "Aviso de Agendamento
  // Confirmado", pelo WhatsApp da clínica, no mesmo evento
  // `appointment.created` despachado logo abaixo — e essa entrega: 5 enviadas
  // seguidas entre 23 e 26/09. Manter os dois faria o paciente receber a
  // mesma confirmação duas vezes por dois caminhos.
  //
  // `send-appointment-notification` continua no projeto e continua chamável:
  // religar é voltar esta chamada e reagendar o cron desagendado em
  // `20260927120000_resposta_pelo_evolution.sql`.
  const { dispatchMetaCapiEvent } = await import("@/lib/integrations/meta-capi.server");
  await dispatchMetaCapiEvent(ownerId, "appointment.created", {
    entityId: inserted.id,
    patientId: row.patient_id,
    contactName: row.patient_name,
    // Só o previsto existe neste momento — o atendimento ainda não aconteceu.
    // Passa pela mesma função para zero virar "sem valor" em vez de R$ 0,00.
    amount: valorDaConversao(null, row.expected_revenue),
  });
  /**
   * As automações, com as DUAS guardas.
   *
   * `jaAconteceu` — registrar um atendimento de ontem, para ter o histórico e
   * mandar a conversão à Meta, não pode disparar "seu horário foi marcado"
   * para quem já foi atendido. A Meta CAPI acima fica fora da guarda de
   * propósito: é justamente o motivo de o registro retroativo existir.
   *
   * `skipConfirmation` — passou a valer aqui, e antes não valia. Ele existia
   * só para travar o aviso do Brevo, e o Ganho do funil o passa exatamente
   * por isso ("ganho é sempre retroativo", ver `deals.functions.ts`). Mas a
   * automação NUNCA foi checada contra ele: um Ganho confirmado hoje criava um
   * agendamento `completed` com a data de hoje — `jaAconteceu` compara com
   * `<`, e hoje não é passado — e o paciente recebia "seu agendamento está
   * confirmado ✅" de um atendimento que já tinha acontecido.
   *
   * Com o Brevo fora, o sinalizador tinha acabado de virar decoração. Agora
   * ele faz o que o nome diz, no único caminho que ainda avisa alguém.
   */
  const naoAvisar = jaAconteceu || Boolean(opcoes.skipConfirmation);
  const { dispatchAutomationEvent } = await import("@/lib/atendimentos/automations.server");
  if (!naoAvisar)
    await dispatchAutomationEvent(ownerId, "appointment.created", {
      entityId: inserted.id,
      patientId: row.patient_id,
      contactName: row.patient_name,
      amount: row.expected_revenue,
      appointment: {
        date: row.date ?? null,
        startTime: row.start_time ?? null,
        procedureName: row.procedure_name ?? null,
        professionalName: row.professional_name ?? null,
        unitId: row.unit_id ?? null,
      },
    });

  // ── A indicação do NÓS Club ─────────────────────────────────────────────
  //
  // Nasce PENDENTE, presa a este agendamento. Quem a confirma é a conclusão do
  // atendimento, lá embaixo em `onStatusTransition` — o mesmo clique que a
  // recepção já dá, sem uma segunda tela perguntando a mesma coisa.
  //
  // Antes da conclusão de propósito: um agendamento que nasce `completed`
  // (registro retroativo, Ganho do funil) precisa da indicação já existindo
  // para a confirmação logo abaixo encontrá-la.
  // Unidade que não participa do Club não gera indicação.
  const { unidadesSemClub } = await import("@/lib/club/unidades-do-club");
  if (
    opcoes.indicadoPor &&
    !(await unidadesSemClub(supabase, ownerId)).has(String(row.unit_id ?? ""))
  ) {
    const { registrarIndicacaoDoAgendamento } = await import("@/lib/club/club.functions");
    await registrarIndicacaoDoAgendamento(supabase, ownerId, {
      indicadorId: opcoes.indicadoPor,
      appointmentId: inserted.id,
      indicadoId: colunas.patient_id ?? null,
      indicadoNome: String(colunas.patient_name ?? ""),
    });
  }

  // Nascendo já concluído (registro retroativo pela agenda, ou um Ganho do
  // funil), a conversão e o recebimento saem do mesmo lugar que qualquer outra
  // conclusão — `statusAnterior` nulo conta como transição.
  if (row.status === "completed") {
    await onStatusTransition(
      supabase,
      ownerId,
      inserted.id,
      null,
      { ...row, actual_revenue: row.actual_revenue ?? null } as any,
      {
        retornoEm: opcoes.retornoEm,
        pagamentoRecebido: opcoes.pagamentoRecebido,
        // Faltavam aqui: o registro retroativo criado já concluído nascia sem
        // forma de pagamento no recebimento.
        forma: opcoes.forma,
        parcelas: opcoes.parcelas,
        segundoPagamento: opcoes.segundoPagamento,
        registroRetroativo: jaAconteceu,
      },
    );
  }
  return { id: inserted.id };
}

/** O cadastro de profissional de quem está logado (a parceira). */
async function profissionalDaParceira(context: {
  supabase: unknown;
  ownerId: string;
}): Promise<{ id: string; nome: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- cliente sem tipos gerados
  const supabase: any = context.supabase;
  const { data: auth } = await supabase.auth.getUser();
  const { data: m } = await supabase
    .from("clinic_members")
    .select("professional_id, name")
    .eq("user_id", auth?.user?.id ?? "")
    .eq("owner_id", context.ownerId)
    .maybeSingle();
  if (!m?.professional_id)
    throw new Error("Seu cadastro ainda não está ligado a um profissional. Fale com a clínica.");
  const admin = await clienteAdmin();
  const { data: p } = await admin
    .from("professionals")
    .select("id, name")
    .eq("id", m.professional_id)
    .eq("owner_id", context.ownerId)
    .maybeSingle();
  return { id: String(m.professional_id), nome: String(p?.name ?? m.name ?? "") };
}

/**
 * A clínica aprova um horário marcado por uma profissional parceira. Só quem
 * tem a agenda completa aprova (o banco também impede a parceira). Na
 * aprovação o paciente recebe a confirmação, que ficou segurada até aqui.
 */
export const aprovarAgendamento = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { id: string }) => {
    if (!input?.id) throw new Error("Agendamento inválido.");
    return { id: String(input.id) };
  })
  .handler(async ({ data, context }) => {
    if (context.memberRole === "dentist") throw new Error("Só a clínica aprova este horário.");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- cliente sem tipos gerados
    const supabase: any = context.supabase;
    const { data: linhas, error } = await supabase
      .from("appointments")
      .update({ aguarda_aprovacao: false })
      .eq("id", data.id)
      .eq("owner_id", context.ownerId)
      .eq("aguarda_aprovacao", true)
      .select("*");
    if (error) throw new Error(error.message);
    const row = linhas?.[0];
    if (!row) throw new Error("Este horário já foi aprovado ou não existe mais.");
    if (String(row.date) >= clinicTodayStr() && row.status !== "cancelled") {
      const { dispatchAutomationEvent } = await import("@/lib/atendimentos/automations.server");
      await dispatchAutomationEvent(context.ownerId, "appointment.created", {
        entityId: row.id,
        patientId: row.patient_id,
        contactName: row.patient_name,
        amount: row.expected_revenue,
        appointment: {
          date: row.date ?? null,
          startTime: row.start_time ?? null,
          procedureName: row.procedure_name ?? null,
          professionalName: row.professional_name ?? null,
          unitId: row.unit_id ?? null,
        },
      });
    }
    return { ok: true as const };
  });

export const createAppointment = createServerFn({ method: "POST" })
  .inputValidator((input: Parameters<typeof appointmentInput>[0] & { unitId?: string }) => ({
    ...appointmentInput(input),
    // Fora do payload de colunas do `appointmentInput` de propósito: unidade
    // não é editável em update (agendamento não troca de local sozinho), só
    // resolvida na criação — por isso fica de fora do mapeamento compartilhado.
    unitId: input.unitId,
  }))
  .middleware([requireClinicMembership])
  .handler(async ({ data, context }) => {
    const {
      id: _ignored,
      __skipConfirmation: skipConfirmation,
      __retornoEm: retornoEm,
      __pagamentoRecebido: pagamentoRecebido,
      __forma: forma,
      __parcelas: parcelas,
      __segundoPagamento: segundoPagamento,
      __indicadoPor: indicadoPor,
      unitId: rawUnitId,
      ...row
    } = data;
    const unitId = await resolveUnitId(context, rawUnitId);
    // A profissional parceira só marca para ela mesma, e o horário espera a
    // clínica aprovar. O paciente só é avisado depois da aprovação.
    const parceira =
      context.memberRole === "dentist" ? await profissionalDaParceira(context) : null;
    const linha = parceira
      ? {
          ...row,
          unit_id: unitId,
          professional_id: parceira.id,
          professional_name: parceira.nome,
          aguarda_aprovacao: true,
        }
      : { ...row, unit_id: unitId };
    // types.ts é gerado pelo Lovable a partir do banco e só passa a conhecer
    // actual_revenue depois que a migration rodar lá. Mesmo escape que
    // patients.functions.ts já usa, até a regeneração.
    const criado = await criarAgendamento(context.supabase as any, context.ownerId, linha, {
      skipConfirmation: parceira ? true : skipConfirmation,
      retornoEm,
      pagamentoRecebido,
      forma,
      parcelas,
      segundoPagamento,
      indicadoPor,
    });
    // Marcado pela parceira: a clínica recebe o aviso para aprovar.
    if (parceira) {
      const { avisarPedidoDeHorario } =
        await import("@/lib/notifications/pedidos-de-horario.server");
      const l = linha as Record<string, unknown>;
      await avisarPedidoDeHorario(context.ownerId, {
        quem: parceira.nome,
        tipo: "atendimento",
        dia: String(l.date ?? ""),
        inicio: String(l.start_time ?? ""),
        fim: String(l.end_time ?? ""),
        sala: l.room_name ? String(l.room_name) : null,
        paciente: l.patient_name ? String(l.patient_name) : null,
      });
    }
    return criado;
  });

/**
 * Avisa a Meta de uma mudança de status — **só quando ela de fato aconteceu**.
 *
 * O `event_id` é `<evento>:<id>:<status>`, e a tabela de eventos não tem
 * unique nessa coluna: reenviar depende inteiramente da deduplicação da Meta,
 * que só vale por uma janela. Sem esta guarda, corrigir o valor de um
 * atendimento já confirmado e salvar de novo mandaria uma segunda conversão —
 * ou seja, receita contada em dobro.
 *
 * O valor da conversão é o cobrado; o previsto só entra enquanto não há
 * cobrado, para os outros status.
 */
async function onStatusTransition(
  supabase: any,
  ownerId: string,
  id: string,
  statusAnterior: string | null | undefined,
  row: {
    status: string;
    patient_id: string | null;
    patient_name: string;
    procedure_name?: string | null;
    professional_id?: string | null;
    date?: string | null;
    actual_revenue: number | null;
    expected_revenue: number | null;
    generate_financial?: boolean | null;
    room_id?: string | null;
    room_name?: string | null;
    professional_name?: string | null;
    start_time?: string | null;
    end_time?: string | null;
    unit_id?: string | null;
  },
  /**
   * Um objeto, e não mais três posicionais no fim.
   *
   * A forma antiga era a causa do bug: `receberEm` era o 7º argumento, dois
   * dos três chamadores paravam no 6º, e omitir um opcional não é erro de
   * tipo — ninguém via. Com objeto, esquecer vira um campo ausente com
   * default explícito e legível em cada chamada.
   */
  opcoes: {
    retornoEm?: string | null;
    /** A pessoa marcou "pagamento já recebido" na confirmação. */
    pagamentoRecebido?: boolean;
    /** A segunda forma de pagamento, quando o valor foi dividido em duas. */
    segundoPagamento?: SegundoPagamento | null;
    /** Como foi pago, e em quantas vezes. Vira `payment_method` e
     *  `installment_total` no recebimento — é o que permite cruzar o
     *  atendimento com o crédito que a maquininha deposita dias depois. */
    forma?: string | null;
    parcelas?: number | null;
    /** Registro retroativo: o agendamento NASCEU com data no passado, só para
     *  ficar no histórico. Silencia as automações; a Meta continua recebendo. */
    registroRetroativo?: boolean;
  } = {},
): Promise<{ patientName: string; startTime: string }[]> {
  const { retornoEm, registroRetroativo } = opcoes;
  if (statusAnterior === row.status) return [];

  const { dispatchMetaCapiEvent } = await import("@/lib/integrations/meta-capi.server");
  // `valorDaConversao` e não `??`: zero NÃO é nulo, e dois agendamentos de
  // R$ 1.500 saíram para a Meta valendo R$ 0,00 por causa disso. Ver o
  // comentário longo em `valor-da-conversao.ts`.
  await dispatchMetaCapiEvent(ownerId, "appointment.status_changed", {
    entityId: `${id}:${row.status}`,
    status: row.status,
    patientId: row.patient_id,
    contactName: row.patient_name,
    amount: valorDaConversao(row.actual_revenue, row.expected_revenue),
  });
  // Marcar como concluído um atendimento de ontem é rotina (a recepção esquece
  // no dia e lança depois), e a automação de pós-atendimento DEVE disparar
  // nesse caso. Silenciar só quando o agendamento nasceu retroativo.
  const { dispatchAutomationEvent } = await import("@/lib/atendimentos/automations.server");
  if (!registroRetroativo)
    await dispatchAutomationEvent(ownerId, "appointment.status_changed", {
      entityId: `${id}:${row.status}`,
      status: row.status,
      patientId: row.patient_id,
      contactName: row.patient_name,
      amount: row.actual_revenue ?? row.expected_revenue ?? null,
      appointment: {
        date: row.date ?? null,
        startTime: row.start_time ?? null,
        procedureName: row.procedure_name ?? null,
        professionalName: row.professional_name ?? null,
        unitId: row.unit_id ?? null,
      },
    });

  // Cumpre o que o interruptor "Gerar cobrança ao concluir" sempre prometeu.
  // Dentro da guarda de transição: reconfirmar ou reeditar não gera segunda
  // cobrança. Best-effort como o resto — uma falha no financeiro não pode
  // desfazer a conclusão do atendimento, que já aconteceu no mundo real.
  if (row.status === "completed" && row.generate_financial) {
    try {
      if (!row.unit_id)
        throw new Error("Agendamento sem unidade — não é possível gerar o recebimento.");
      const { createAppointmentReceivable } = await import("@/lib/finance/receivables.functions");
      // Financeiro pelo servidor: o navegador não lê essas tabelas.
      const fin = await clienteAdmin();
      // O default "pago" mora AQUI, e não dentro de
      // `createAppointmentReceivable`: lá embaixo ele seria herdado por quem
      // conclui item de plano de tratamento, que é o caso oposto — o
      // procedimento foi feito, o dinheiro vem depois.
      //
      // Qualquer caminho que esqueça de mandar a marca cai em "pago", que é a
      // intenção de quem confirma um atendimento. O jeito de errar passa a
      // ser o comportamento desejado.
      const { dueDate, paidOn } = decidirRecebimento({
        dataDoAtendimento: row.date ?? null,
        // `clinicTodayStr`, nunca `localDateStr`: o Worker roda em UTC, e
        // depois das 21h de Brasília o "hoje" dele já é amanhã.
        hoje: clinicTodayStr(),
        pagamentoRecebido: opcoes.pagamentoRecebido ?? true,
      });
      // O sinal já entrou no financeiro quando foi pago. O recebimento do
      // atendimento é só o SALDO — senão o sinal contaria duas vezes. O valor
      // cobrado (`actual_revenue`, o total) não muda: é ele que vai para a Meta.
      const { data: sinais } = await fin
        .from("atendimento_sinais")
        .select("valor")
        .eq("owner_id", ownerId)
        .eq("appointment_id", id);
      const { saldoAReceber } = await import("./sinal");
      const aReceber = saldoAReceber(Number(row.actual_revenue ?? 0), sinais ?? []);
      // Pago em duas formas: dois recebimentos, um por forma, que somam
      // exatamente o saldo. Sem segunda parte válida, tudo fica no primeiro.
      const partes = dividirPagamento(aReceber, opcoes.segundoPagamento);
      if (partes.segunda > 0) {
        await createAppointmentReceivable(fin, ownerId, row.unit_id, {
          amount: partes.segunda,
          description: `${row.procedure_name || "Atendimento"} · ${row.patient_name} (2ª forma)`,
          dueDate,
          patientId: row.patient_id,
          professionalId: row.professional_id ?? null,
          paidOn,
          origem: { source_type: ORIGEM_DA_SEGUNDA_PARTE, source_id: String(id) },
          pagamento: comoGravar(
            opcoes.segundoPagamento?.forma ?? null,
            opcoes.segundoPagamento?.parcelas ?? null,
          ),
        });
      }
      await createAppointmentReceivable(fin, ownerId, row.unit_id, {
        amount: partes.primeira,
        description: `${row.procedure_name || "Atendimento"} · ${row.patient_name}`,
        dueDate,
        patientId: row.patient_id,
        professionalId: row.professional_id ?? null,
        paidOn,
        // A procedência da receita, e a trava contra cobrar duas vezes o mesmo
        // atendimento. A guarda de transição acima já evita o caso comum; esta
        // pega o caso de o status ir, voltar e ir de novo.
        appointmentId: id,
        // Como foi pago. A tradução acontece em `comoGravar` e não aqui, para
        // a tela e o banco nunca discordarem sobre o que é "parcelado".
        pagamento: comoGravar(opcoes.forma ?? null, opcoes.parcelas ?? null),
      });
    } catch (e) {
      console.error("[agenda] recebimento do atendimento concluído", e);
    }
  }

  // ── O NÓS Club ──────────────────────────────────────────────────────────
  //
  // "A confirmação de que um agendamento aconteceu já é a confirmação de que a
  // indicação validou", nas palavras da clínica. É literalmente isto: o
  // programa inteiro de indicação não tem tela de validar nada — ele acontece
  // aqui, no clique que a recepção já dava antes de o Club existir.
  //
  // Best-effort como o recebimento acima: o atendimento aconteceu no mundo
  // real, e nada do Club pode desfazer isso.
  if (row.status === "completed" || row.status === "cancelled") {
    const club = await import("@/lib/club/club.functions");
    if (row.status === "completed") {
      const r = await club.confirmarPeloAtendimento(supabase, ownerId, id);
      if (r.niveis.length) console.log(`[club] ${row.patient_name} desbloqueou: ${r.niveis}`);
    } else {
      // Agendamento cancelado derruba a indicação pendente. O crédito já pago
      // NÃO volta — ver o comentário em `cancelarPeloAtendimento`.
      await club.cancelarPeloAtendimento(supabase, ownerId, id);
    }
  }

  // Retorno pré-agendado. Mora aqui, e não no cliente, porque são dois
  // caminhos que concluem um atendimento — o formulário e o botão do celular —
  // e os dois passam por esta função. Duplicar no cliente sairia do ar.
  if (row.status === "completed" && retornoEm) {
    // O retorno agora é um LEMBRETE na lista "Retornos a agendar" da barra
    // lateral — não um evento na agenda. Ninguém combinou aquele horário com o
    // paciente, e o evento ocupava vaga e disparava lembrete de consulta que
    // ele nunca marcou. Só se a tabela ainda não existir (migração não
    // aplicada) cai no comportamento antigo abaixo.
    const lista = await registrarRetornoNaLista(supabase, ownerId, id, row, retornoEm);
    if (lista !== "sem-tabela") return [];

    const inicio = String(row.start_time ?? "09:00").slice(0, 5);
    const fim = String(row.end_time ?? "10:00").slice(0, 5);

    const { overlaps } = await import("@/lib/date");
    const { data: doDia } = await supabase
      .from("appointments")
      .select("patient_name, start_time, end_time")
      .eq("owner_id", ownerId)
      .eq("date", retornoEm)
      .neq("status", "cancelled");

    const conflitos = (doDia ?? [])
      .filter((r: any) =>
        overlaps(inicio, fim, String(r.start_time).slice(0, 5), String(r.end_time).slice(0, 5)),
      )
      .map((r: any) => ({
        patientName: r.patient_name,
        startTime: String(r.start_time).slice(0, 5),
      }));

    const retorno = {
      owner_id: ownerId,
      // Mesma unidade do atendimento original — um retorno nunca troca de local sozinho.
      unit_id: row.unit_id ?? null,
      patient_id: row.patient_id,
      patient_name: row.patient_name,
      procedure_name: row.procedure_name || "Consulta",
      professional_id: row.professional_id ?? null,
      professional_name: row.professional_name ?? "",
      room_id: row.room_id ?? null,
      room_name: row.room_name ?? null,
      date: retornoEm,
      start_time: inicio,
      end_time: fim,
      status: "pending",
      type: "return",
      expected_revenue: row.expected_revenue ?? 0,
      actual_revenue: null,
      notes: `Retorno do atendimento de ${String(row.date ?? "")
        .split("-")
        .reverse()
        .join("/")}.`,
      generate_financial: true,
    };
    // O retorno nasce pendente, sem valor cobrado — pode ir sem a coluna.
    const { error } = await gravarTolerandoColunaAusente({
      coluna: "actual_revenue",
      exigida: false,
      motivo: "",
      tentar: (sem) =>
        supabase.from("appointments").insert(sem ? semColuna(retorno, "actual_revenue") : retorno),
    });
    if (error) throw new Error(error.message);

    // Nenhuma confirmação é disparada de propósito: o insert é direto, sem
    // passar por createAppointment. Avisar hoje um paciente sobre uma consulta
    // daqui a seis meses seria ruído — e os lembretes automáticos, que varrem
    // por data, pegam este retorno na véspera do jeito certo.
    return conflitos;
  }

  return [];
}

export const updateAppointment = createServerFn({ method: "POST" })
  .inputValidator(appointmentInput)
  .middleware([requireClinicMembership])
  .handler(async ({ data, context }) => {
    if (!data.id) throw new Error("Agendamento inválido");
    // Nenhum destes é coluna: orientam o handler e saem do payload.
    const {
      id,
      __skipConfirmation: _ignored,
      __retornoEm: retornoEm,
      __pagamentoRecebido: pagamentoRecebido,
      __forma: forma,
      __parcelas: parcelas,
      __segundoPagamento: segundoPagamento,
      // Não é coluna, e não vira indicação numa edição: a indicação nasce com
      // o agendamento. Editar um agendamento antigo para dizer "ah, foi
      // indicação" é um caso que a tela do membro cobre melhor, com o botão de
      // adicionar indicação.
      __indicadoPor: _semIndicacaoNoUpdate,
      __procedures: procedimentos,
      ...row
    } = data;
    const supabase: any = context.supabase;

    // Lido antes do update: é a única forma de saber que ESTE save foi o que
    // concluiu o atendimento. Antes, salvar o formulário com status concluído
    // não avisava a Meta de nada.
    const { data: antes } = await supabase
      .from("appointments")
      .select("status, date, start_time, end_time, room_id, professional_id")
      .eq("id", id)
      .eq("owner_id", context.ownerId)
      .maybeSingle();

    // Só quando o save muda lugar, hora ou quem atende: uma consulta marcada
    // antes da reserva precisa continuar podendo ser confirmada e editada.
    const mudouDeLugar =
      !antes ||
      antes.date !== row.date ||
      String(antes.start_time).slice(0, 5) !== String(row.start_time).slice(0, 5) ||
      String(antes.end_time).slice(0, 5) !== String(row.end_time).slice(0, 5) ||
      (antes.room_id ?? null) !== (row.room_id ?? null) ||
      (antes.professional_id ?? null) !== (row.professional_id ?? null);
    if (
      mudouDeLugar &&
      row.status !== "cancelled" &&
      row.status !== "completed" &&
      row.date >= clinicTodayStr()
    )
      await exigirCadeiraLivreDeReserva(supabase, context.ownerId, row);

    const { data: updated, error } = await gravarTolerandoColunaAusente({
      coluna: "actual_revenue",
      exigida: row.status === "completed",
      motivo: "O valor cobrado ainda não pode ser gravado.",
      tentar: (sem) =>
        supabase
          .from("appointments")
          .update(sem ? semColuna(row, "actual_revenue") : row)
          .eq("id", id)
          .eq("owner_id", context.ownerId)
          .select(sem ? SELECT_TRANSICAO_SEM_VALOR : SELECT_TRANSICAO)
          .single(),
    });
    if (error) throw new Error(error.message);

    // A unidade não vem no payload de update (agendamento não troca de local),
    // então sai da linha que acabou de ser gravada.
    if (procedimentos) {
      await gravarProcedimentos(
        supabase,
        context.ownerId,
        updated?.unit_id ?? null,
        id,
        procedimentos as ProcedimentoDoAgendamento[],
      );
    }

    const conflitos = await onStatusTransition(
      supabase,
      context.ownerId,
      id,
      antes?.status,
      updated,
      { retornoEm, pagamentoRecebido, forma, parcelas, segundoPagamento },
    );
    return { ok: true, conflitos };
  });

export const updateAppointmentStatus = createServerFn({ method: "POST" })
  .inputValidator(
    (input: {
      id: string;
      status: AppointmentStatus;
      actualRevenue?: number | null;
      /** Data do retorno pré-agendado, quando houver. */
      retornoEm?: string | null;
      /** Decidido na confirmação, não no agendamento: gera o recebimento? */
      generateFinancial?: boolean;
      /** Decidido na confirmação, pelo mesmo motivo: já foi pago? */
      pagamentoRecebido?: boolean;
      /** Como foi pago e em quantas vezes — o celular não mandava, e o
       *  recebimento nascia sem forma. */
      forma?: string | null;
      parcelas?: number | null;
      segundoPagamento?: SegundoPagamento | null;
    }) => {
      assertValorAoConcluir(input.status, input.actualRevenue);
      return input;
    },
  )
  .middleware([requireClinicMembership])
  .handler(async ({ data, context }) => {
    const supabase: any = context.supabase;
    const { data: antes } = await supabase
      .from("appointments")
      .select("status")
      .eq("id", data.id)
      .eq("owner_id", context.ownerId)
      .maybeSingle();

    // O valor só é gravado ao concluir; os outros status não mexem nele.
    const patch: Record<string, unknown> = { status: data.status };
    if (data.status === "completed") {
      patch.actual_revenue = data.actualRevenue;
      // Gravado antes do `select`, para que `onStatusTransition` leia a escolha
      // feita agora na confirmação, e não a que estava salva no agendamento.
      if (data.generateFinancial !== undefined) patch.generate_financial = data.generateFinancial;
    }

    const { data: updated, error } = await gravarTolerandoColunaAusente({
      coluna: "actual_revenue",
      exigida: data.status === "completed",
      motivo: "O valor cobrado ainda não pode ser gravado.",
      tentar: (sem) =>
        supabase
          .from("appointments")
          .update(sem ? semColuna(patch, "actual_revenue") : patch)
          .eq("id", data.id)
          .eq("owner_id", context.ownerId)
          .select(sem ? SELECT_TRANSICAO_SEM_VALOR : SELECT_TRANSICAO)
          .single(),
    });
    if (error) throw new Error(error.message);

    const conflitos = await onStatusTransition(
      supabase,
      context.ownerId,
      data.id,
      antes?.status,
      updated,
      {
        retornoEm: data.retornoEm,
        pagamentoRecebido: data.pagamentoRecebido,
        forma: data.forma,
        parcelas: data.parcelas,
        segundoPagamento: data.segundoPagamento,
      },
    );
    return { ok: true, conflitos };
  });

export const deleteAppointment = createServerFn({ method: "POST" })
  .inputValidator((input: { id: string }) => input)
  .middleware([requireClinicMembership])
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("appointments")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- blocked times: mutations ----------

const blockedTimeInput = (input: {
  professionalId: string;
  roomId?: string | null;
  date: string;
  startTime: string;
  endTime: string;
  reason?: string | null;
  tipo?: "compromisso" | "reserva";
}) => {
  if (!input.professionalId) throw new Error("Selecione o profissional");
  if (input.tipo === "reserva" && !input.roomId) throw new Error("Escolha a cadeira");
  if (input.startTime && input.endTime && input.endTime <= input.startTime)
    throw new Error("O fim precisa ser depois do início");
  if (!input.date) throw new Error("Informe a data");
  if (!input.startTime || !input.endTime) throw new Error("Informe o horário");
  return {
    professional_id: input.professionalId,
    room_id: input.roomId || null,
    date: input.date,
    start_time: input.startTime,
    end_time: input.endTime,
    reason: input.reason?.trim() || null,
    tipo: input.tipo === "reserva" ? "reserva" : "compromisso",
  };
};

/**
 * A cadeira está reservada para outra pessoa neste horário?
 *
 * Mora no servidor porque quatro telas marcam consulta, e só a Agenda tem as
 * reservas em memória para avisar antes. Erro de leitura não impede marcar.
 */
async function exigirCadeiraLivreDeReserva(
  supabase: any,
  ownerId: string,
  alvo: {
    date: string;
    start_time: string;
    end_time: string;
    room_id?: string | null;
    professional_id?: string | null;
  },
  /** A própria reserva, ao editá-la. */
  ignorarId?: string,
): Promise<void> {
  if (!alvo.room_id) return;
  const { data } = await supabase
    .from("blocked_times")
    .select("*")
    .eq("owner_id", ownerId)
    .eq("tipo", "reserva")
    .eq("room_id", alvo.room_id)
    .eq("date", alvo.date);
  const reserva = reservaDeOutraPessoa(
    {
      date: alvo.date,
      startTime: String(alvo.start_time).slice(0, 5),
      endTime: String(alvo.end_time).slice(0, 5),
      roomId: alvo.room_id,
      professionalId: alvo.professional_id,
    },
    ((data ?? []) as any[]).filter((b) => b.id !== ignorarId).map(mapBlockedTime),
  );
  if (!reserva) return;
  const { data: dona } = await supabase
    .from("professionals")
    .select("name")
    .eq("id", reserva.professionalId)
    .maybeSingle();
  throw new Error(
    `Esta cadeira está reservada para ${dona?.name ?? "outra pessoa"} (${rotuloDoPeriodo(reserva.startTime, reserva.endTime)}).`,
  );
}

/** Mais que isto num só lançamento é quase certamente engano na data. */
const MAXIMO_DE_DIAS_POR_COMPROMISSO = 62;

/** Os dias de `de` até `ate`, inclusive, em `YYYY-MM-DD`. */
function diasEntre(de: string, ate: string): string[] {
  const dias: string[] = [];
  const d = new Date(`${de}T12:00:00Z`);
  const fim = new Date(`${ate}T12:00:00Z`);
  while (d <= fim && dias.length <= MAXIMO_DE_DIAS_POR_COMPROMISSO) {
    dias.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return dias;
}

export const createBlockedTime = createServerFn({ method: "POST" })
  .inputValidator(
    (
      input: Parameters<typeof blockedTimeInput>[0] & {
        unitId?: string;
        /** Fechar vários dias seguidos: um compromisso por dia, até esta data. */
        ateData?: string | null;
      },
    ) => ({
      ...blockedTimeInput(input),
      unitId: input.unitId,
      ateData: input.ateData || null,
    }),
  )
  .middleware([requireClinicMembership])
  .handler(async ({ data, context }) => {
    const { unitId: rawUnitId, ateData, ...row } = data;
    const unitId = await resolveUnitId(context, rawUnitId);
    const dias = ateData && ateData > row.date ? diasEntre(row.date, ateData) : [row.date];
    if (dias.length > MAXIMO_DE_DIAS_POR_COMPROMISSO)
      throw new Error(`Dá para fechar até ${MAXIMO_DE_DIAS_POR_COMPROMISSO} dias de uma vez.`);
    // types.ts ainda não conhece unit_id (Lovable regenera depois da migration).
    const supabase: any = context.supabase;
    // Duas reservas da mesma cadeira para pessoas diferentes não seguram nada.
    if (row.tipo === "reserva")
      for (const date of dias)
        await exigirCadeiraLivreDeReserva(supabase, context.ownerId, { ...row, date });
    const { data: inserted, error } = await supabase
      .from("blocked_times")
      .insert(dias.map((date) => ({ ...row, date, owner_id: context.ownerId, unit_id: unitId })))
      .select("id");
    if (error) throw new Error(error.message);
    return { id: inserted?.[0]?.id as string, dias: dias.length };
  });

// Editar e excluir não existiam: dava para criar um compromisso e nunca mais
// tirá-lo da agenda. Passa a existir agora que ele deixou de ser um bloco
// hachurado inerte — compromisso é justamente o que mais muda de horário.

export const updateBlockedTime = createServerFn({ method: "POST" })
  .inputValidator((input: Parameters<typeof blockedTimeInput>[0] & { id: string }) => ({
    ...blockedTimeInput(input),
    id: input.id,
  }))
  .middleware([requireClinicMembership])
  .handler(async ({ data, context }) => {
    const { id, ...row } = data;
    if (!id) throw new Error("Compromisso inválido");
    // types.ts ainda não conhece `tipo`.
    const supabase: any = context.supabase;
    if (row.tipo === "reserva")
      await exigirCadeiraLivreDeReserva(supabase, context.ownerId, row, id);
    const { error } = await supabase
      .from("blocked_times")
      .update(row)
      .eq("id", id)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteBlockedTime = createServerFn({ method: "POST" })
  .inputValidator((input: { id: string }) => input)
  .middleware([requireClinicMembership])
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("blocked_times")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Agendamentos do mesmo profissional que colidem com uma faixa de horário.
 *
 * Serve para avisar antes de criar um retorno em cima de outro atendimento. O
 * calendário posiciona todos os cards com `left: 4, right: 4` e o mesmo
 * `zIndex`, então uma sobreposição não aparece como conflito — aparece como um
 * card escondido atrás do outro. Sem este aviso, ninguém notaria.
 */
export const findConflicts = createServerFn({ method: "GET" })
  .inputValidator(
    (input: { date: string; startTime: string; endTime: string; professionalId?: string | null }) =>
      input,
  )
  .middleware([requireClinicMembership])
  .handler(async ({ data, context }): Promise<{ patientName: string; startTime: string }[]> => {
    const supabase: any = context.supabase;
    let query = supabase
      .from("appointments")
      .select("patient_name, start_time, end_time")
      .eq("owner_id", context.ownerId)
      .eq("date", data.date)
      .neq("status", "cancelled");
    if (data.professionalId) query = query.eq("professional_id", data.professionalId);
    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);

    const { overlaps } = await import("@/lib/date");
    return (rows ?? [])
      .filter((r: any) =>
        overlaps(
          data.startTime,
          data.endTime,
          String(r.start_time).slice(0, 5),
          String(r.end_time).slice(0, 5),
        ),
      )
      .map((r: any) => ({
        patientName: r.patient_name,
        startTime: String(r.start_time).slice(0, 5),
      }));
  });
