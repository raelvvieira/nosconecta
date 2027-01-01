import { FiltroDeUnidade } from "@/components/settings/FiltroDeUnidade";
import { useState } from "react";
import { useAvisosPorAgendamento } from "@/lib/notifications/use-avisos";
import { ROTULO_DO_AVISO, TOM_DO_AVISO, type TipoDeAviso } from "@/lib/notifications/tipo-do-aviso";
import {
  useRegisterMobileFab,
  useRegisterIlhaHandlers,
} from "@/components/finance/mobile-fab-context";
import {
  SlidersHorizontal,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CalendarCheck,
  CheckCircle2,
  Clock,
  UserCheck,
  UserPlus,
  UserX,
  Lock,
} from "lucide-react";
import { resumoDaAgenda } from "@/lib/agenda/resumo-da-agenda";
import { GrupoDeKpis } from "@/components/finance/GrupoDeKpis";
import { KpiCard } from "@/components/finance/KpiCard";
import { EtiquetaDaReserva } from "../ReservaDeCadeira";
import { ehReserva } from "@/lib/agenda/reservas";
import { cn } from "@/lib/utils";
import type {
  Appointment,
  BlockedTime,
  AgendaFilters,
  AppointmentStatus,
  Professional,
  Room,
} from "../types";
import { ehDiaInteiro, statusStyle, STATUS_LABEL, TYPE_LABEL } from "../appointment-utils";
import { type ExtrasDaConclusao, MobileAppointmentSheet } from "./MobileAppointmentSheet";
export type { ExtrasDaConclusao };
import { MobileFilterSheet } from "./MobileFilterSheet";
import { MobileCalendarSheet } from "./MobileCalendarSheet";

const DAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MONTHS_PT = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const MONTHS_CAP = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

type MobileTab = "day" | "list" | "month";

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

function getMondayOfWeek(d: Date): Date {
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diff);
  monday.setHours(0, 0, 0, 0);
  return monday;
}

interface Props {
  appointments: Appointment[];
  blockedTimes: BlockedTime[];
  selectedDate: Date;
  filters: AgendaFilters;
  professionals: Professional[];
  rooms: Room[];
  onDateChange: (d: Date) => void;
  onFiltersChange: (f: AgendaFilters) => void;
  onNewAppointment: () => void;
  onNewBlock: () => void;
  onBlockClick: (b: BlockedTime) => void;
  onEditAppointment: (a: Appointment) => void;
  onStatusChange: (id: string, status: AppointmentStatus, extras?: ExtrasDaConclusao) => void;
}

// ─── Stats carousel ──────────────────────────────────────────────────────────

function StatsCarousel({ appointments, date }: { appointments: Appointment[]; date: string }) {
  const today = appointments.filter((a) => a.date === date);
  const total = today.length;
  const confirmed = today.filter(
    (a) => a.status === "confirmed" || a.status === "completed",
  ).length;
  const pending = today.filter((a) => a.status === "pending").length;
  const missed = today.filter((a) => a.status === "missed").length;
  // Sem agendamento nenhum a porcentagem virava um travessão — uma linha de
  // texto para dizer nada. Agora simplesmente não há linha.
  const pct = (n: number) => (total > 0 ? `${Math.round((n / total) * 100)}% do total` : undefined);

  const { novos, agenda } = resumoDaAgenda(appointments);

  const cards = [
    {
      icon: UserPlus,
      tone: novos.noRitmo ? ("success" as const) : ("warning" as const),
      label: "Novos no mês",
      value: `${novos.total}/${novos.meta}`,
      nota: novos.atingida
        ? "meta batida"
        : `hoje ${novos.hoje} de ${novos.metaDiaria} · ${novos.precisaPorDia}/dia faltam`,
    },
    {
      icon: UserCheck,
      tone: "success" as const,
      label: "Comparecimento",
      value: agenda.comparecimentoPct === null ? "—" : `${Math.round(agenda.comparecimentoPct)}%`,
      nota:
        agenda.cancelamentoPct === null
          ? undefined
          : `cancelaram ${Math.round(agenda.cancelamentoPct)}%`,
    },
    {
      icon: CalendarCheck,
      tone: "violet" as const,
      label: "Atendimentos Hoje",
      value: String(total),
      nota: total > 0 ? "Total de agendamentos" : undefined,
    },
    {
      icon: CheckCircle2,
      tone: "success" as const,
      label: "Confirmados",
      value: String(confirmed),
      nota: pct(confirmed),
    },
    {
      icon: Clock,
      tone: "warning" as const,
      label: "Pendentes",
      value: String(pending),
      nota: pct(pending),
    },
    {
      icon: UserX,
      tone: "danger" as const,
      label: "Faltas",
      value: String(missed),
      nota: pct(missed),
    },
  ];

  return (
    <GrupoDeKpis>
      {cards.map((c) => (
        <KpiCard
          key={c.label}
          label={c.label}
          value={c.value}
          icon={c.icon}
          tone={c.tone}
          nota={c.nota}
          footer={c.nota && <span className="text-muted-foreground">{c.nota}</span>}
        />
      ))}
    </GrupoDeKpis>
  );
}

// ─── Date selector ───────────────────────────────────────────────────────────

function DateSelector({
  selectedDate,
  onDateChange,
}: {
  selectedDate: Date;
  onDateChange: (d: Date) => void;
}) {
  const weekStart = getMondayOfWeek(selectedDate);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });
  const selStr = toDateStr(selectedDate);

  const shiftWeek = (dir: -1 | 1) => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + dir * 7);
    onDateChange(d);
  };

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => shiftWeek(-1)}
        aria-label="Semana anterior"
        className="h-10 w-7 shrink-0 grid place-items-center rounded-xl text-muted-foreground active:bg-surface-muted"
      >
        <ChevronLeft className="h-4 w-4" strokeWidth={2} />
      </button>

      {/* Sete colunas iguais que sempre cabem, em vez de uma faixa que rola:
          com a barra de rolagem da página aparecendo (dia com agendamentos),
          a faixa perdia largura e o sábado saía cortado. */}
      <div className="grid min-w-0 flex-1 grid-cols-7 gap-1">
        {days.map((d) => {
          const ds = toDateStr(d);
          const active = ds === selStr;
          return (
            <button
              key={ds}
              type="button"
              onClick={() => onDateChange(d)}
              className={cn(
                "flex min-w-0 flex-col items-center rounded-xl py-2 transition-[background-color,color,box-shadow]",
                !active && "bg-white",
              )}
              style={
                active
                  ? {
                      background: "var(--gradient-primary)",
                      color: "var(--primary-foreground)",
                      boxShadow: "var(--shadow-brand)",
                    }
                  : { border: "1px solid var(--border)", color: "var(--foreground-secondary)" }
              }
            >
              <span
                className={cn(
                  "text-2xs font-medium",
                  active ? "text-white/90" : "text-muted-foreground",
                )}
              >
                {DAYS_SHORT[d.getDay()]}
              </span>
              <span className="text-base font-bold mt-0.5">{d.getDate()}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => shiftWeek(1)}
        aria-label="Próxima semana"
        className="h-10 w-7 shrink-0 grid place-items-center rounded-xl text-muted-foreground active:bg-surface-muted"
      >
        <ChevronRight className="h-4 w-4" strokeWidth={2} />
      </button>
    </div>
  );
}

// ─── Appointment card ────────────────────────────────────────────────────────

function AppointmentCard({
  appt,
  onClick,
  comAviso,
}: {
  appt: Appointment;
  onClick: () => void;
  /** Aviso da equipe em aberto para esta consulta — na prática, "pediu
   *  remarcar". Vem por prop e não por hook porque este card é desenhado
   *  dentro de um laço; consultar por card seria uma consulta por linha. */
  /** O tipo do aviso em aberto, ou `null` quando não há. Ver
   *  `tipo-do-aviso.ts`: era um booleano, e por isso a etiqueta escrevia
   *  "pediu remarcar" em cima de qualquer aviso. */
  comAviso: TipoDeAviso | null;
}) {
  const s = statusStyle(appt.status, appt.type);
  const cancelado = appt.status === "cancelled";
  // Varredura de 23/10: hora, bolinha de status, avatar com iniciais, nome,
  // selo de status e seta disputavam uma linha de 360px — e quem perdia era
  // o nome do paciente, cortado em "Gustavo Ahr…". Ficou o essencial: a hora
  // à esquerda, o nome inteiro, o procedimento e, numa linha só, o status
  // (na cor dele) com quem atende. A cor do status vira uma barra fina na
  // borda — o que a bolinha e o selo diziam duas vezes.
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "surface-card relative flex w-full items-stretch gap-3.5 overflow-hidden py-3.5 pl-4 pr-4 text-left transition-transform active:scale-[0.985]",
        cancelado && "opacity-60",
      )}
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-[3px]"
        style={{ background: s.badge }}
      />
      <div className="flex w-11 shrink-0 flex-col pt-0.5">
        <span className="text-[15px] font-semibold tabular-nums leading-tight text-foreground">
          {appt.startTime}
        </span>
        <span className="text-2xs tabular-nums text-muted-foreground">{appt.endTime}</span>
      </div>

      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "line-clamp-2 text-[15px] font-semibold leading-snug text-foreground",
            cancelado && "line-through decoration-foreground-subtle",
          )}
        >
          {appt.patientName}
        </p>
        <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted-foreground">
          {appt.procedureName}
        </p>
        <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-2xs">
          <span className="shrink-0 font-semibold" style={{ color: s.text }}>
            {STATUS_LABEL[appt.status]}
          </span>
          {appt.professionalName && (
            <>
              <span className="text-foreground-subtle">·</span>
              <span className="truncate text-foreground-subtle">{appt.professionalName}</span>
            </>
          )}
        </p>
        {(appt.type === "return" || comAviso) && (
          <p className="mt-1.5 flex flex-wrap gap-1">
            {appt.type === "return" && (
              <span className="rounded-full bg-violet-soft px-1.5 py-0.5 text-3xs font-semibold text-violet">
                {TYPE_LABEL.return}
              </span>
            )}
            {comAviso && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-3xs font-semibold",
                  TOM_DO_AVISO[comAviso],
                )}
              >
                {ROTULO_DO_AVISO[comAviso]}
              </span>
            )}
          </p>
        )}
      </div>
    </button>
  );
}

function BlockCard({ block, onClick }: { block: BlockedTime; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="press w-full p-4 flex items-center gap-3 text-left"
      style={{
        borderRadius: "var(--radius-feature)",
        border: "1px solid var(--divider)",
        background:
          "repeating-linear-gradient(135deg,color-mix(in oklab, var(--foreground-subtle) 8%, transparent),color-mix(in oklab, var(--foreground-subtle) 8%, transparent) 8px,color-mix(in oklab, var(--foreground-subtle) 14%, transparent) 8px,color-mix(in oklab, var(--foreground-subtle) 14%, transparent) 16px)",
      }}
    >
      <div className="flex flex-col items-center shrink-0 w-12">
        {ehDiaInteiro(block.startTime, block.endTime) ? (
          <span className="text-center text-2xs font-bold leading-tight text-muted-foreground">
            Dia inteiro
          </span>
        ) : (
          <>
            <span className="text-sm font-bold text-muted-foreground">{block.startTime}</span>
            <span className="text-3xs text-foreground-subtle">{block.endTime}</span>
          </>
        )}
      </div>
      <div className="h-11 w-11 rounded-full grid place-items-center bg-divider shrink-0">
        <Lock className="h-4 w-4 text-muted-foreground" strokeWidth={2} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-foreground-secondary">Bloqueado</p>
        <p className="text-xs text-muted-foreground truncate">{block.reason}</p>
      </div>
    </button>
  );
}

// ─── Empty state ─────────────────────────────────────────────────────────────

function EmptyState({ onNew: _onNew }: { onNew: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="h-14 w-14 rounded-2xl grid place-items-center bg-surface-muted mb-4">
        <CalendarDays className="h-6 w-6 text-foreground-subtle" strokeWidth={1.5} />
      </div>
      <p className="text-sm text-muted-foreground">Nenhum agendamento para este dia.</p>
    </div>
  );
}

// ─── Month grid (mobile tab) ─────────────────────────────────────────────────

function MonthGrid({
  appointments,
  selectedDate,
  onSelectDay,
}: {
  appointments: Appointment[];
  selectedDate: Date;
  onSelectDay: (d: Date) => void;
}) {
  const [cursor, setCursor] = useState(
    new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1),
  );
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array(firstDay === 0 ? 6 : firstDay - 1).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const todayStr = toDateStr(new Date());

  const statusDots = (day: number) => {
    const ds = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const dayAppts = appointments.filter((a) => a.date === ds);
    return [...new Set(dayAppts.map((a) => statusStyle(a.status, a.type).badge))].slice(0, 3);
  };

  return (
    <div className="surface-card p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-base font-semibold text-foreground">
          {MONTHS_CAP[month]}, {year}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setCursor(new Date(year, month - 1, 1))}
            aria-label="Mês anterior"
            className="h-8 w-8 grid place-items-center rounded-lg border border-border text-muted-foreground"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => setCursor(new Date(year, month + 1, 1))}
            aria-label="Próximo mês"
            className="h-8 w-8 grid place-items-center rounded-lg border border-border text-muted-foreground"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 mb-1">
        {["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => (
          <div key={i} className="text-center text-3xs font-semibold text-muted-foreground py-1">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((day, i) => {
          if (!day) return <div key={i} />;
          const ds = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const isToday = ds === todayStr;
          const isSelected = toDateStr(selectedDate) === ds;
          const dots = statusDots(day);
          return (
            <button
              key={i}
              type="button"
              onClick={() => onSelectDay(new Date(year, month, day))}
              className="flex flex-col items-center py-1 rounded-xl active:bg-surface-muted"
            >
              <span
                className="text-sm font-medium w-8 h-8 flex items-center justify-center rounded-full"
                style={
                  isSelected
                    ? { background: "var(--gradient-primary)", color: "var(--primary-foreground)" }
                    : isToday
                      ? { border: "1.5px solid var(--pink)", color: "var(--pink)" }
                      : { color: "var(--foreground-secondary)" }
                }
              >
                {day}
              </span>
              <div className="flex gap-0.5 h-1.5 mt-0.5">
                {!isSelected &&
                  dots.map((c, idx) => (
                    <div
                      key={idx}
                      style={{ width: 4, height: 4, borderRadius: 9999, background: c }}
                    />
                  ))}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Main ────────────────────────────────────────────────────────────────────

export function MobileAgenda({
  appointments,
  blockedTimes,
  selectedDate,
  filters,
  professionals,
  rooms,
  onDateChange,
  onFiltersChange,
  onNewAppointment,
  onNewBlock,
  onBlockClick,
  onEditAppointment,
  onStatusChange,
}: Props) {
  const comAviso = useAvisosPorAgendamento();
  const [tab, setTab] = useState<MobileTab>("day");
  const [detailAppt, setDetailAppt] = useState<Appointment | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);

  useRegisterMobileFab({ label: "Novo Agendamento", onClick: onNewAppointment });
  // Só os handlers. Rótulo e ícone destes dois botões são fixos na rota da
  // Agenda e ficam em `destinos.ts`, para a ilha conseguir desenhá-los antes
  // desta tela montar — senão, durante o carregamento, a barra aparecia com o
  // "+" sozinho encostado na borda.
  useRegisterIlhaHandlers({
    compromisso: onNewBlock,
    calendario: () => setCalendarOpen(true),
  });

  const selStr = toDateStr(selectedDate);

  const matchesFilters = (a: Appointment) => {
    if (filters.professionalId && a.professionalId !== filters.professionalId) return false;
    if (filters.roomId && a.roomId !== filters.roomId) return false;
    if (filters.type && a.type !== filters.type) return false;
    if (filters.status && a.status !== filters.status) return false;
    return true;
  };

  const dayAppts = appointments
    .filter((a) => a.date === selStr && matchesFilters(a))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  const doDia = blockedTimes.filter((b) => b.date === selStr);
  const dayBlocks = doDia.filter((b) => !ehReserva(b));
  const reservasDoDia = doDia.filter(
    (b) =>
      ehReserva(b) &&
      (!filters.professionalId || b.professionalId === filters.professionalId) &&
      (!filters.roomId || b.roomId === filters.roomId),
  );

  // Day timeline = appointments + blocks ordered by time
  const timelineItems: (
    | { kind: "appt"; data: Appointment }
    | { kind: "block"; data: BlockedTime }
  )[] = [
    ...dayAppts.map((a) => ({ kind: "appt" as const, data: a })),
    ...dayBlocks.map((b) => ({ kind: "block" as const, data: b })),
  ].sort((x, y) => x.data.startTime.localeCompare(y.data.startTime));

  // List view = whole visible week grouped by date
  const weekStart = getMondayOfWeek(selectedDate);
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });

  const isToday = selStr === toDateStr(new Date());
  const subtitle = isToday
    ? `Hoje, ${selectedDate.getDate()} de ${MONTHS_PT[selectedDate.getMonth()]}`
    : `${DAYS_SHORT[selectedDate.getDay()]}, ${selectedDate.getDate()} de ${MONTHS_PT[selectedDate.getMonth()]}`;

  const tabs: { id: MobileTab; label: string }[] = [
    { id: "day", label: "Dia" },
    { id: "list", label: "Lista" },
    { id: "month", label: "Mês" },
  ];

  return (
    <div className="lg:hidden flex-1 min-w-0 min-h-dvh" style={{ background: "var(--surface)" }}>
      <div className="px-4 pt-6 pb-28 space-y-5">
        {/* Header */}
        <header>
          <div className="min-w-0">
            <h1 className="text-2xl md:text-3xl font-semibold text-foreground">Agenda</h1>
            <p className="text-sm text-muted-foreground mt-1 capitalize">{subtitle}</p>
          </div>
        </header>

        <FiltroDeUnidade />

        {/* Stats carousel */}
        <StatsCarousel appointments={appointments} date={selStr} />

        {/* Filters button */}
        <button
          type="button"
          onClick={() => setFilterOpen(true)}
          className="w-full flex items-center gap-2 px-4 h-11 rounded-lg bg-white border border-border text-foreground-secondary"
          style={{ boxShadow: "var(--shadow-2)" }}
        >
          <SlidersHorizontal className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
          <span className="text-sm font-medium text-foreground-secondary">Filtros</span>
        </button>

        {/* Date selector */}
        <DateSelector selectedDate={selectedDate} onDateChange={onDateChange} />

        {/* Tabs */}
        <div
          className="flex gap-1 bg-white p-1 rounded-lg"
          style={{ border: "1px solid var(--border)" }}
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                "flex-1 py-2 text-sm font-medium rounded-sm transition-colors",
                tab === t.id ? "text-pink" : "text-muted-foreground",
              )}
              style={
                tab === t.id
                  ? { background: "color-mix(in oklab, var(--pink) 12%, transparent)" }
                  : {}
              }
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        {tab === "day" && reservasDoDia.length > 0 && (
          <div className="space-y-2">
            {reservasDoDia.map((r) => (
              <EtiquetaDaReserva
                key={r.id}
                grande
                reserva={r}
                profissional={
                  professionals.find((p) => p.id === r.professionalId)?.name ?? "Profissional"
                }
                cadeira={rooms.find((s) => s.id === r.roomId)?.name ?? "Cadeira"}
                onClick={() => onBlockClick(r)}
              />
            ))}
          </div>
        )}
        {tab === "day" &&
          (timelineItems.length === 0 ? (
            <EmptyState onNew={onNewAppointment} />
          ) : (
            <div>
              {/* A linha do tempo com bolinhas saiu: a cor do status já está na
                  borda de cada card, e a hora à esquerda já diz a ordem. */}
              <div className="space-y-2.5">
                {timelineItems.map((item) => (
                  <div key={item.kind + item.data.id}>
                    {item.kind === "appt" ? (
                      <AppointmentCard
                        appt={item.data}
                        comAviso={comAviso.get(item.data.id) ?? null}
                        onClick={() => {
                          // Horário de outra profissional: só ocupa espaço.
                          if (item.data.oculto) return;
                          setDetailAppt(item.data);
                        }}
                      />
                    ) : (
                      <BlockCard block={item.data} onClick={() => onBlockClick(item.data)} />
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}

        {tab === "list" && (
          <div className="space-y-5">
            {weekDays.map((d) => {
              const ds = toDateStr(d);
              const items = appointments
                .filter((a) => a.date === ds && matchesFilters(a))
                .sort((a, b) => a.startTime.localeCompare(b.startTime));
              if (items.length === 0) return null;
              return (
                <div key={ds} className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-foreground capitalize px-1">
                    {DAYS_SHORT[d.getDay()]}, {d.getDate()} de {MONTHS_PT[d.getMonth()]}
                  </h3>
                  {items.map((a) => (
                    <AppointmentCard
                      key={a.id}
                      appt={a}
                      comAviso={comAviso.get(a.id) ?? null}
                      onClick={() => setDetailAppt(a)}
                    />
                  ))}
                </div>
              );
            })}
            {weekDays.every(
              (d) =>
                appointments.filter((a) => a.date === toDateStr(d) && matchesFilters(a)).length ===
                0,
            ) && <EmptyState onNew={onNewAppointment} />}
          </div>
        )}

        {tab === "month" && (
          <MonthGrid
            appointments={appointments.filter(matchesFilters)}
            selectedDate={selectedDate}
            onSelectDay={(d) => {
              onDateChange(d);
              setTab("day");
            }}
          />
        )}
      </div>

      {/* Sheets */}
      <MobileAppointmentSheet
        appointment={detailAppt}
        open={!!detailAppt}
        onClose={() => setDetailAppt(null)}
        onStatusChange={onStatusChange}
        onEdit={onEditAppointment}
      />
      <MobileFilterSheet
        open={filterOpen}
        filters={filters}
        professionals={professionals}
        rooms={rooms}
        onClose={() => setFilterOpen(false)}
        onApply={onFiltersChange}
      />
      <MobileCalendarSheet
        open={calendarOpen}
        selectedDate={selectedDate}
        appointments={appointments}
        onClose={() => setCalendarOpen(false)}
        onSelect={onDateChange}
      />
    </div>
  );
}
