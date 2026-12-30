import { useRef, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { FiltrosDaAgenda } from "./FiltrosDaAgenda";
import { useAvisosPorAgendamento } from "@/lib/notifications/use-avisos";
import { ROTULO_DO_AVISO, TOM_DO_AVISO } from "@/lib/notifications/tipo-do-aviso";
import type { Appointment, BlockedTime, LocacaoNaAgenda, ViewMode, AgendaFilters } from "./types";
import {
  HOURS,
  HOUR_HEIGHT,
  START_HOUR,
  ehDiaInteiro,
  faixaNaGrade,
  apptTop,
  apptHeight,
  statusStyle,
  STATUS_LABEL,
  TYPE_LABEL,
} from "./appointment-utils";
import { useCalendarDrag, type AlvoArraste, type ItemArrastavel } from "./useCalendarDrag";
import { lugaresNaColuna, COLUNA_INTEIRA } from "@/lib/agenda/sobreposicao";
import { BuscaNaAgenda } from "./BuscaNaAgenda";
import { EtiquetaDaReserva } from "./ReservaDeCadeira";
import { ehReserva } from "@/lib/agenda/reservas";

/** Onde a grade termina: a última linha de `HOURS` mais uma hora. */
const FIM_DA_GRADE = HOURS[HOURS.length - 1] + 1;

const DAYS_PT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MONTHS_PT = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

function getWeekDays(weekStart: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });
}

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getMondayOfWeek(d: Date): Date {
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diff);
  return monday;
}

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: "day", label: "Dia" },
  { id: "week", label: "Semana" },
  { id: "month", label: "Mês" },
  { id: "professionals", label: "Profissionais" },
  { id: "rooms", label: "Salas" },
];

interface Props {
  appointments: Appointment[];
  blockedTimes: BlockedTime[];
  /** Reservas dos locatários: pendentes (tracejado) até a clínica confirmar. */
  locacoes?: LocacaoNaAgenda[];
  filters: AgendaFilters;
  selectedDate: Date;
  onDateChange: (d: Date) => void;
  onAppointmentClick: (appt: Appointment) => void;
  /** Clicou num espaço vazio: abre um agendamento novo naquele dia e horário. */
  onSlotClick?: (date: string, time: string) => void;
  onBlockClick?: (block: BlockedTime) => void;
  /** Arrastou um bloco para outro horário/dia. Sem isto, o arraste fica off. */
  onMove?: (item: ItemArrastavel, alvo: AlvoArraste, tipo: "consulta" | "compromisso") => void;
  professionals: { id: string; name: string }[];
  rooms: { id: string; name: string }[];
  onFiltersChange: (f: AgendaFilters) => void;
}

function MonthView({
  appointments,
  selectedDate,
  onDateChange,
}: {
  appointments: Appointment[];
  selectedDate: Date;
  onDateChange: (d: Date) => void;
}) {
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array(firstDay === 0 ? 6 : firstDay - 1).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const countForDay = (day: number) => {
    const ds = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return appointments.filter((a) => a.date === ds).length;
  };

  return (
    <div className="p-4">
      <div className="grid grid-cols-7 mb-2">
        {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((d) => (
          <div key={d} className="text-center text-2xs font-semibold text-muted-foreground py-2">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, i) => {
          if (!day) return <div key={i} />;
          const count = countForDay(day);
          const isToday =
            toDateStr(new Date()) ===
            `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const isSelected = selectedDate.getDate() === day && selectedDate.getMonth() === month;
          return (
            <button
              key={i}
              type="button"
              onClick={() => onDateChange(new Date(year, month, day))}
              className="flex flex-col items-center gap-1 p-2 rounded-xl hover:bg-surface transition-colors"
            >
              <span
                className="text-sm font-medium w-7 h-7 flex items-center justify-center rounded-full"
                style={
                  isSelected
                    ? {
                        background: "var(--gradient-primary)",
                        color: "var(--primary-foreground)",
                      }
                    : isToday
                      ? { border: "2px solid var(--pink)", color: "var(--pink)" }
                      : { color: "var(--foreground)" }
                }
              >
                {day}
              </span>
              {count > 0 && (
                <span className="text-3xs font-medium" style={{ color: "var(--pink)" }}>
                  {count} apmt{count > 1 ? "s" : ""}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function WeeklyCalendar({
  appointments,
  blockedTimes,
  locacoes = [],
  filters,
  selectedDate,
  onDateChange,
  onAppointmentClick,
  onSlotClick,
  onBlockClick,
  onMove,
  professionals,
  rooms,
  onFiltersChange,
}: Props) {
  const comAviso = useAvisosPorAgendamento();
  const [view, setView] = useState<ViewMode>("week");
  const scrollRef = useRef<HTMLDivElement>(null);
  const weekStart = getMondayOfWeek(selectedDate);
  const weekDays = getWeekDays(weekStart);
  const todayStr = toDateStr(new Date());

  const displayDays = view === "day" ? [selectedDate] : weekDays;

  // Duas instâncias porque são duas entidades diferentes no banco, com
  // gravações diferentes — e assim cada uma tem seu próprio estado de arraste
  // sem precisar carregar um "tipo" por dentro do hook.
  const arrasteConsulta = useCalendarDrag({
    ativo: view !== "month" && Boolean(onMove),
    onDrop: (item, alvo) => onMove?.(item, alvo, "consulta"),
  });
  const arrasteCompromisso = useCalendarDrag({
    ativo: view !== "month" && Boolean(onMove),
    onDrop: (item, alvo) => onMove?.(item, alvo, "compromisso"),
  });

  useEffect(() => {
    if (scrollRef.current) {
      const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
      const top = (nowMinutes - START_HOUR * 60) * (HOUR_HEIGHT / 60);
      scrollRef.current.scrollTo({ top: Math.max(0, top - 100), behavior: "smooth" });
    }
  }, [view]);

  const filtered = appointments.filter((a) => {
    if (filters.professionalId && a.professionalId !== filters.professionalId) return false;
    if (filters.roomId && a.roomId !== filters.roomId) return false;
    if (filters.type && a.type !== filters.type) return false;
    if (filters.status && a.status !== filters.status) return false;
    return true;
  });

  const filteredBlocked = blockedTimes.filter((b) => {
    if (filters.professionalId && b.professionalId !== filters.professionalId) return false;
    if (filters.roomId && b.roomId !== filters.roomId) return false;
    return true;
  });

  // Reserva não disputa espaço com as consultas: vira etiqueta no topo do dia e
  // um fundo leve na coluna. Compromisso continua sendo bloco.
  const reservas = filteredBlocked.filter(ehReserva);

  const now = new Date();
  const nowTop = (now.getHours() * 60 + now.getMinutes() - START_HOUR * 60) * (HOUR_HEIGHT / 60);
  const showNowLine = now.getHours() >= START_HOUR && now.getHours() <= 19;

  const navigateWeek = (dir: -1 | 1) => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + dir * (view === "day" ? 1 : 7));
    onDateChange(d);
  };

  const weekLabel =
    view === "week"
      ? `${weekDays[0].getDate()} – ${weekDays[6].getDate()} ${MONTHS_PT[weekDays[6].getMonth()]} ${weekDays[6].getFullYear()}`
      : `${selectedDate.getDate()} de ${MONTHS_PT[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;

  return (
    <div className="surface-card flex flex-col">
      {/* Top bar */}
      <div className="flex flex-col gap-3 p-4 border-b border-border">
        {/* View tabs */}
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1 bg-surface rounded-xl p-1">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setView(v.id)}
                className={cn(
                  "px-3 py-1.5 text-sm font-medium rounded-lg transition-colors",
                  view === v.id ? "text-pink" : "text-muted-foreground hover:text-foreground",
                )}
                style={
                  view === v.id
                    ? { background: "color-mix(in oklab, var(--pink) 12%, transparent)" }
                    : {}
                }
              >
                {v.label}
              </button>
            ))}
          </div>

          {/* Busca ao lado das visões, na mesma linha */}
          <div className="flex min-w-[200px] flex-1">
            <BuscaNaAgenda
              appointments={appointments}
              onEscolher={(a) => {
                onDateChange(new Date(`${a.date}T12:00:00`));
                onAppointmentClick(a);
              }}
            />
          </div>

          {/* Filtros */}
          <FiltrosDaAgenda
            filters={filters}
            professionals={professionals}
            rooms={rooms}
            onFiltersChange={onFiltersChange}
          />
        </div>

        {/* Navigation */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigateWeek(-1)}
            aria-label="Semana anterior"
            className="h-8 w-8 grid place-items-center rounded-xl border border-border text-muted-foreground hover:bg-surface transition-colors"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => onDateChange(new Date())}
            className="text-sm font-semibold text-foreground hover:text-pink transition-colors min-w-[200px] text-left"
          >
            {weekLabel}
          </button>
          <button
            type="button"
            onClick={() => navigateWeek(1)}
            aria-label="Próxima semana"
            className="h-8 w-8 grid place-items-center rounded-xl border border-border text-muted-foreground hover:bg-surface transition-colors"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      </div>

      {/* Month view */}
      {view === "month" && (
        <MonthView
          appointments={filtered}
          selectedDate={selectedDate}
          onDateChange={(d) => {
            onDateChange(d);
            setView("day");
          }}
        />
      )}

      {/* Week/Day/Professionals/Rooms grid */}
      {view !== "month" && (
        <>
          {/* Day headers */}
          <div className="flex border-b border-border">
            <div className="w-16 shrink-0" />
            {displayDays.map((day) => {
              const ds = toDateStr(day);
              const isToday = ds === todayStr;
              const isSelected = ds === toDateStr(selectedDate);
              return (
                <div
                  key={ds}
                  className="flex-1 flex flex-col items-center py-3 cursor-pointer hover:bg-surface-subtle transition-colors"
                  onClick={() => onDateChange(day)}
                >
                  <span className="text-2xs font-medium text-muted-foreground">
                    {DAYS_PT[day.getDay()]}
                  </span>
                  <span
                    className="mt-1 h-8 w-8 flex items-center justify-center rounded-full text-sm font-semibold"
                    style={
                      isToday || isSelected
                        ? {
                            background: "var(--gradient-primary)",
                            color: "var(--primary-foreground)",
                          }
                        : { color: "var(--foreground)" }
                    }
                  >
                    {day.getDate()}
                  </span>
                </div>
              );
            })}
          </div>

          {displayDays.some((d) => reservas.some((r) => r.date === toDateStr(d))) && (
            <div className="flex border-b border-border">
              <div className="flex w-16 shrink-0 items-center justify-end pr-2 text-3xs text-muted-foreground">
                Reservas
              </div>
              {displayDays.map((day) => {
                const ds = toDateStr(day);
                return (
                  <div key={ds} className="min-w-0 flex-1 space-y-1 p-1">
                    {reservas
                      .filter((r) => r.date === ds)
                      .map((r) => (
                        <EtiquetaDaReserva
                          key={r.id}
                          reserva={r}
                          profissional={
                            professionals.find((p) => p.id === r.professionalId)?.name ??
                            "Profissional"
                          }
                          cadeira={rooms.find((s) => s.id === r.roomId)?.name ?? "Cadeira"}
                          onClick={() => onBlockClick?.(r)}
                        />
                      ))}
                  </div>
                );
              })}
            </div>
          )}

          {/* Scrollable grid */}
          <div
            ref={scrollRef}
            data-agenda-scroll=""
            className="overflow-y-auto"
            style={{ maxHeight: 560 }}
          >
            <div className="flex">
              {/* Hour labels */}
              <div className="w-16 shrink-0 flex flex-col">
                {HOURS.map((h) => (
                  <div
                    key={h}
                    className="flex items-start justify-end pr-2 text-2xs text-muted-foreground"
                    style={{ height: HOUR_HEIGHT, paddingTop: 4 }}
                  >
                    {String(h).padStart(2, "0")}:00
                  </div>
                ))}
              </div>

              {/* Day columns */}
              <div className="flex flex-1 min-w-0">
                {displayDays.map((day) => {
                  const ds = toDateStr(day);
                  const isToday = ds === todayStr;
                  const dayAppts = filtered.filter((a) => a.date === ds);
                  const dayBlocked = filteredBlocked.filter((b) => b.date === ds && !ehReserva(b));
                  const dayLocacoes = locacoes.filter(
                    (l) => l.date === ds && (!filters.roomId || l.roomId === filters.roomId),
                  );
                  // Quem divide largura com quem. TUDO que ocupa a grade entra
                  // na mesma conta — consulta, locação e compromisso —, para
                  // nada ficar desenhado por cima de nada: o que acontece ao
                  // mesmo tempo fica lado a lado, cada um na sua faixa.
                  // (Antes só as consultas dividiam; locação e compromisso
                  // ocupavam a largura toda e ficavam por baixo delas.)
                  const lugares = lugaresNaColuna([
                    ...dayAppts,
                    ...dayLocacoes.map((l) => ({ ...l, id: `loc:${l.id}` })),
                    ...dayBlocked.map((b) => ({ ...b, id: `blk:${b.id}` })),
                  ]);
                  const faixa = (id: string) => {
                    const lugar = lugares.get(id) ?? COLUNA_INTEIRA;
                    return {
                      left: `calc(${lugar.esquerda * 100}% + 4px)`,
                      width: `calc(${lugar.largura * 100}% - 8px)`,
                    };
                  };

                  return (
                    <div
                      key={ds}
                      // Única marca do dia no DOM: o `key` do React não chega
                      // até aqui, e o arraste precisa saber sobre qual coluna o
                      // dedo está para descobrir a data de destino.
                      data-day={ds}
                      className="flex-1 relative min-w-0"
                      style={{ borderLeft: "1px solid var(--border)" }}
                    >
                      {/* Hour lines */}
                      {HOURS.map((h) => (
                        <div
                          key={h}
                          // Clique no vazio marca na hora cheia ou na meia hora,
                          // conforme a metade do quadrado que foi clicada. As
                          // consultas ficam por cima e seguram o próprio clique.
                          onClick={
                            onSlotClick
                              ? (e) => {
                                  const y = e.nativeEvent.offsetY;
                                  const meia = y >= HOUR_HEIGHT / 2;
                                  onSlotClick(
                                    ds,
                                    `${String(h).padStart(2, "0")}:${meia ? "30" : "00"}`,
                                  );
                                }
                              : undefined
                          }
                          className={onSlotClick ? "cursor-pointer hover:bg-muted/40" : undefined}
                          style={{
                            position: "absolute",
                            top: (h - START_HOUR) * HOUR_HEIGHT,
                            left: 0,
                            right: 0,
                            height: HOUR_HEIGHT,
                            borderTop: "1px solid var(--border)",
                            background: isToday
                              ? "color-mix(in oklab, var(--pink) 1.5%, transparent)"
                              : undefined,
                          }}
                        />
                      ))}

                      {reservas
                        .filter((r) => r.date === ds)
                        .map((r) => {
                          const f = faixaNaGrade(r.startTime, r.endTime, START_HOUR, FIM_DA_GRADE);
                          return (
                            <div
                              key={r.id}
                              aria-hidden
                              className="pointer-events-none absolute inset-x-0"
                              style={{
                                top: apptTop(f.inicio),
                                height: apptHeight(f.inicio, f.fim),
                                background: "color-mix(in oklab, var(--info) 5%, transparent)",
                              }}
                            />
                          );
                        })}

                      {/* Current time line */}
                      {isToday && showNowLine && (
                        <div
                          style={{
                            position: "absolute",
                            top: nowTop,
                            left: 0,
                            right: 0,
                            zIndex: 10,
                            display: "flex",
                            alignItems: "center",
                          }}
                        >
                          <div
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: 9999,
                              background: "var(--pink)",
                              marginLeft: -3.5,
                            }}
                          />
                          <div style={{ flex: 1, height: 2, background: "var(--pink)" }} />
                        </div>
                      )}

                      {/* Locações dos locatários: pendente = tracejado, confirmada = cheio. */}
                      {dayLocacoes.map((l) => (
                        <a
                          key={l.id}
                          href="/locacoes"
                          title={`Locação · ${l.locatario}${l.status === "pending" ? " (aguardando confirmação)" : ""}`}
                          className="text-left hover:brightness-95"
                          style={{
                            position: "absolute",
                            top: apptTop(l.startTime),
                            ...faixa(`loc:${l.id}`),
                            height: Math.max(apptHeight(l.startTime, l.endTime), 28),
                            overflow: "hidden",
                            background:
                              l.status === "pending"
                                ? "color-mix(in oklab, var(--violet) 7%, transparent)"
                                : "var(--violet-soft)",
                            border: `1.5px ${l.status === "pending" ? "dashed" : "solid"} var(--violet)`,
                            borderRadius: "var(--radius-chip)",
                            padding: "4px 8px",
                            display: "flex",
                            flexDirection: "column",
                            justifyContent: "flex-start",
                            gap: 1,
                          }}
                        >
                          <span
                            className="text-3xs tabular-nums truncate"
                            style={{ color: "var(--violet)" }}
                          >
                            {l.startTime} – {l.endTime}
                          </span>
                          <span
                            className="text-2xs font-semibold truncate"
                            style={{ color: "var(--violet)" }}
                          >
                            {l.locatario || "Locatário"}
                          </span>
                          <span className="text-3xs truncate" style={{ color: "var(--violet)" }}>
                            {l.status === "pending" ? "Locação · aguardando" : "Locação"}
                          </span>
                        </a>
                      ))}

                      {/* Blocked times */}
                      {dayBlocked.map((b) => (
                        // Era uma `div` inerte: dava para criar um compromisso
                        // e nunca mais abri-lo, editá-lo ou removê-lo.
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            // Arrastou e soltou aqui mesmo? O clique que vem a
                            // seguir não pode abrir a gaveta.
                            if (arrasteCompromisso.consumiuClique()) return;
                            onBlockClick?.(b);
                          }}
                          {...(onMove
                            ? {
                                ...arrasteCompromisso.handlers,
                                onPointerDown: arrasteCompromisso.handlers.onPointerDown({
                                  id: b.id,
                                  date: b.date,
                                  startTime: b.startTime,
                                  endTime: b.endTime,
                                }),
                              }
                            : {})}
                          className="text-left hover:brightness-95"
                          style={{
                            position: "absolute",
                            top: apptTop(
                              faixaNaGrade(b.startTime, b.endTime, START_HOUR, FIM_DA_GRADE).inicio,
                            ),
                            ...faixa(`blk:${b.id}`),
                            height: Math.max(
                              apptHeight(
                                faixaNaGrade(b.startTime, b.endTime, START_HOUR, FIM_DA_GRADE)
                                  .inicio,
                                faixaNaGrade(b.startTime, b.endTime, START_HOUR, FIM_DA_GRADE).fim,
                              ),
                              28,
                            ),
                            overflow: "hidden",
                            touchAction: onMove ? "none" : undefined,
                            cursor: onMove ? "grab" : undefined,
                            background:
                              "repeating-linear-gradient(135deg,color-mix(in oklab, var(--foreground-subtle) 8%, transparent),color-mix(in oklab, var(--foreground-subtle) 8%, transparent) 8px,color-mix(in oklab, var(--foreground-subtle) 14%, transparent) 8px,color-mix(in oklab, var(--foreground-subtle) 14%, transparent) 16px)",
                            border: "1px solid var(--divider)",
                            borderRadius: "var(--radius-chip)",
                            padding: "4px 8px",
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "flex-start",
                            gap: 1,
                          }}
                        >
                          <span className="text-3xs tabular-nums text-muted-foreground truncate">
                            {ehDiaInteiro(b.startTime, b.endTime)
                              ? "Dia inteiro"
                              : `${b.startTime} – ${b.endTime}`}
                          </span>
                          <span className="text-2xs text-muted-foreground font-medium truncate max-w-full">
                            {b.reason}
                          </span>
                        </button>
                      ))}

                      {/* Appointments */}
                      {dayAppts.map((appt) => {
                        const s = statusStyle(appt.status, appt.type);
                        const lugar = lugares.get(appt.id) ?? COLUNA_INTEIRA;
                        // Dividindo a faixa com outra consulta, o cartão tem
                        // 60–80px: horário completo, nome inteiro, procedimento,
                        // profissional e etiqueta não cabem, e tudo virava
                        // "Ana Claudia Can…". Ali ele mostra só o essencial; o
                        // resto fica no `title` e na gaveta. O que é "estreito"
                        // é decidido pelo CSS (container query, 104px), não
                        // pela fração: a mesma fração dá larguras diferentes
                        // conforme a janela.
                        const dividido = lugar.largura < 1;
                        const alturaDoCartao = Math.max(
                          apptHeight(appt.startTime, appt.endTime),
                          32,
                        );
                        const primeiroNome =
                          String(appt.patientName ?? "")
                            .trim()
                            .split(/\s+/)[0] || appt.patientName;
                        const aviso = comAviso.get(appt.id);
                        return (
                          <button
                            key={appt.id}
                            type="button"
                            title={[
                              `${appt.startTime} – ${appt.endTime}`,
                              appt.patientName,
                              appt.procedureName,
                              appt.professionalName,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                            onClick={() => {
                              if (arrasteConsulta.consumiuClique()) return;
                              // Horário de outra profissional: só ocupa espaço.
                              if (appt.oculto) return;
                              onAppointmentClick(appt);
                            }}
                            {...(onMove && !appt.oculto
                              ? {
                                  ...arrasteConsulta.handlers,
                                  onPointerDown: arrasteConsulta.handlers.onPointerDown({
                                    id: appt.id,
                                    date: appt.date,
                                    startTime: appt.startTime,
                                    endTime: appt.endTime,
                                  }),
                                }
                              : {})}
                            style={{
                              position: "absolute",
                              top: apptTop(appt.startTime),
                              // `calc` em cima da fração: a margem de 4px é
                              // fixa e a largura é relativa, então a conta
                              // precisa acontecer no CSS. Dividir em pixel
                              // aqui exigiria medir a coluna, e ela muda com a
                              // janela.
                              left: `calc(${lugar.esquerda * 100}% + 4px)`,
                              width: `calc(${lugar.largura * 100}% - 8px)`,
                              height: alturaDoCartao,
                              // Sem isto, as três linhas do cartão (horário,
                              // nome, procedimento, profissional) vazam para
                              // fora de uma consulta de 30 min, que tem 32px, e
                              // pousam em cima do cartão de baixo. Cortar é o
                              // certo: o detalhe inteiro está na gaveta, a um
                              // clique.
                              overflow: "hidden",
                              background: s.bg,
                              border: `1px solid ${s.border}`,
                              // Faixa na cor do status: nos cartões estreitos
                              // ela leva o que o pontinho levaria.
                              borderLeft: dividido ? `3px solid ${s.badge}` : undefined,
                              // Marcado por uma parceira e ainda sem a
                              // aprovação da clínica: tracejado, como a
                              // locação pendente.
                              ...(appt.aguardaAprovacao
                                ? { borderStyle: "dashed", borderWidth: 2, opacity: 0.85 }
                                : {}),
                              ...(appt.oculto ? { opacity: 0.55 } : {}),
                              borderRadius: "var(--radius-chip)",
                              padding: dividido ? "3px 6px" : "4px 8px",
                              textAlign: "left",
                              // `touch-action: none` é o que deixa o dedo
                              // arrastar o card em vez de rolar a grade.
                              touchAction: onMove && !appt.oculto ? "none" : undefined,
                              cursor: appt.oculto ? "default" : onMove ? "grab" : "pointer",
                              transition: "box-shadow 0.15s ease",
                            }}
                            // `@container`: os filhos mudam conforme a largura
                            // do PRÓPRIO cartão. Em hover, o cartão sobe na
                            // pilha para quem está atrás dele não ficar preso.
                            className="@container z-5 hover:z-20 hover:shadow-md"
                          >
                            <div className="flex items-start justify-between gap-1">
                              <div className="flex flex-col min-w-0">
                                <span className="flex items-center gap-1 text-3xs font-semibold text-foreground-secondary">
                                  <span className="truncate">
                                    {/* Durante o arraste, o rótulo mostra o
                                        horário de destino — é a confirmação de
                                        onde o bloco vai cair. */}
                                    {arrasteConsulta.arrastando?.id === appt.id &&
                                    arrasteConsulta.alvo ? (
                                      `${arrasteConsulta.alvo.startTime} – ${arrasteConsulta.alvo.endTime}`
                                    ) : (
                                      <>
                                        {appt.startTime}
                                        <span className="hidden @min-[104px]:inline">
                                          {" "}
                                          – {appt.endTime}
                                        </span>
                                      </>
                                    )}
                                  </span>
                                  {/* Retorno vinha sem nenhuma marca visual: a cor
                                      do card é só do status, e TYPE_LABEL estava
                                      importado aqui sem nunca ser usado. */}
                                  {appt.type === "return" && (
                                    <span className="hidden shrink-0 rounded-full bg-violet-soft px-1.5 text-3xs font-semibold text-violet @min-[104px]:inline">
                                      {TYPE_LABEL.return}
                                    </span>
                                  )}
                                  {/* Aviso da equipe em aberto para esta
                                      consulta. Fica aqui, e não só no sino,
                                      porque é olhando o dia que a pessoa
                                      decide o que fazer com o horário.

                                      A etiqueta diz o que o aviso É. Até
                                      01/10 ela escrevia "pediu remarcar" em
                                      cima de qualquer um — e errava 23 de 24
                                      vezes, porque quase todo aviso é
                                      "resposta não entendida". */}
                                  {aviso && (
                                    <>
                                      <span
                                        className={cn(
                                          "hidden shrink-0 rounded-full px-1.5 text-3xs font-semibold @min-[104px]:inline",
                                          TOM_DO_AVISO[aviso],
                                        )}
                                      >
                                        {ROTULO_DO_AVISO[aviso]}
                                      </span>
                                      {/* Estreito: o texto da etiqueta não cabe,
                                          fica um ponto (o texto está no title). */}
                                      <span
                                        aria-label={ROTULO_DO_AVISO[aviso]}
                                        className={cn(
                                          "h-1.5 w-1.5 shrink-0 rounded-full @min-[104px]:hidden",
                                          aviso === "remarcar" ? "bg-danger" : "bg-warning",
                                        )}
                                      />
                                    </>
                                  )}
                                </span>
                                <span className="text-2xs font-semibold text-foreground truncate">
                                  <span className="@min-[104px]:hidden">{primeiroNome}</span>
                                  <span className="hidden @min-[104px]:inline">
                                    {appt.patientName}
                                  </span>
                                </span>
                                {/* O que sobra de altura: um cartão de 30 min
                                    (32px) só tem lugar para horário e nome. */}
                                {alturaDoCartao >= 58 && (
                                  <span className="text-3xs text-muted-foreground truncate">
                                    {appt.procedureName}
                                  </span>
                                )}
                                {alturaDoCartao >= 58 && (
                                  <span className="hidden text-3xs text-muted-foreground truncate @min-[104px]:block">
                                    {appt.professionalName}
                                  </span>
                                )}
                              </div>
                              <div
                                className={cn(
                                  "mt-0.5 shrink-0",
                                  dividido && "hidden @min-[104px]:block",
                                )}
                                style={{
                                  width: 7,
                                  height: 7,
                                  borderRadius: 9999,
                                  background: s.badge,
                                }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-3 p-4 border-t border-border">
            {(
              [
                ["Confirmado", "var(--success)"],
                ["Pendente", "var(--coral)"],
                ["Em andamento", "var(--violet)"],
                ["Faltou", "var(--danger)"],
                ["Bloqueado", "var(--foreground-subtle)"],
              ] as [string, string][]
            ).map(([label, color]) => (
              <div key={label} className="flex items-center gap-1.5">
                <div style={{ width: 8, height: 8, borderRadius: 9999, background: color }} />
                <span className="text-2xs text-muted-foreground">{label}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
