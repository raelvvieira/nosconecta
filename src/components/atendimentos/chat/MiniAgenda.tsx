import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getAgendaOverview } from "@/lib/agenda/agenda.functions";
import { faixaNaGrade, statusStyle } from "@/components/agenda/appointment-utils";
import { unidadeDaConversa } from "@/lib/atendimentos/numero-da-conversa";
import { useUnitSelection } from "@/lib/settings/unit-context";
import { localDateStr } from "@/lib/date";
import { ehReserva, rotuloDoPeriodo } from "@/lib/agenda/reservas";
import { cn } from "@/lib/utils";

/**
 * A agenda do consultório em miniatura, aberta de dentro da conversa (11/12).
 *
 * Uma réplica enxuta da Agenda: um dia por vez, a grade das 8h às 20h com os
 * horários ocupados, e "Agendar" para marcar a pessoa da conversa. Tocar num
 * espaço livre já abre o agendamento naquele horário.
 */
const INICIO = 8;
const FIM = 20;
const ALTURA_HORA = 36;

const emMinutos = (h: string) => {
  const [hh, mm] = String(h ?? "").split(":");
  return Number(hh || 0) * 60 + Number(mm || 0);
};
const topo = (h: string) => ((emMinutos(h) - INICIO * 60) / 60) * ALTURA_HORA;
const altura = (a: string, b: string) =>
  Math.max(((emMinutos(b) - emMinutos(a)) / 60) * ALTURA_HORA, 18);

function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDateStr(d);
}

interface Bloco {
  id: string;
  inicio: string;
  fim: string;
  titulo: string;
  sub: string;
  bg: string;
  borda: string;
  texto: string;
  tracejado?: boolean;
}

export function MiniAgenda({
  onAgendar,
  conversationId,
}: {
  /** A agenda é a da unidade do número desta conversa. */
  conversationId: string;
  onAgendar: (preset: { date: string; time?: string | null }) => void;
}) {
  const hoje = localDateStr();
  const [dia, setDia] = useState(hoje);
  const { units } = useUnitSelection();
  const unidade = unidadeDaConversa(conversationId, units);
  const buscar = useServerFn(getAgendaOverview);
  const q = useQuery({
    queryKey: ["agenda-overview-mini", unidade],
    queryFn: () => buscar({ data: { unitId: unidade ?? undefined } }),
    staleTime: 30_000,
  });

  const blocos = useMemo<Bloco[]>(() => {
    const d = q.data;
    if (!d) return [];
    const doDia: Bloco[] = [];
    for (const a of d.appointments) {
      if (a.date !== dia || a.status === "cancelled") continue;
      const s = statusStyle(a.status, a.type);
      doDia.push({
        id: a.id,
        inicio: a.startTime,
        fim: a.endTime,
        titulo: a.patientName,
        sub: a.professionalName ?? "",
        bg: s.bg,
        borda: s.badge,
        texto: s.text,
        tracejado: a.aguardaAprovacao,
      });
    }
    for (const l of d.locacoes ?? []) {
      if (l.date !== dia) continue;
      doDia.push({
        id: `loc:${l.id}`,
        inicio: l.startTime,
        fim: l.endTime,
        titulo: l.locatario || "Locação",
        sub: "Locação",
        bg: "var(--violet-soft)",
        borda: "var(--violet)",
        texto: "var(--violet)",
        tracejado: l.status === "pending",
      });
    }
    for (const b of d.blockedTimes) {
      if (b.date !== dia || ehReserva(b)) continue;
      doDia.push({
        id: `blk:${b.id}`,
        // Dia inteiro (00:00 a 23:59) vira a grade toda, e não um bloco que
        // começa acima dela.
        inicio: faixaNaGrade(b.startTime, b.endTime, INICIO, FIM).inicio,
        fim: faixaNaGrade(b.startTime, b.endTime, INICIO, FIM).fim,
        titulo: b.reason || "Compromisso",
        sub: "",
        bg: "var(--surface-muted)",
        borda: "var(--foreground-subtle)",
        texto: "var(--muted-foreground)",
      });
    }
    return doDia.sort((a, b) => a.inicio.localeCompare(b.inicio));
  }, [q.data, dia]);

  const reservas = (q.data?.blockedTimes ?? []).filter((b) => b.date === dia && ehReserva(b));

  // Lado a lado quando coincidem, como na Agenda.
  const colunas = useMemo(() => {
    const lugar = new Map<string, { col: number; de: number }>();
    let grupo: Bloco[] = [];
    let fimDoGrupo = -1;
    const fechar = () => {
      const fins: number[] = [];
      for (const b of grupo) {
        let c = fins.findIndex((f) => f <= emMinutos(b.inicio));
        if (c < 0) c = fins.push(0) - 1;
        fins[c] = emMinutos(b.fim);
        lugar.set(b.id, { col: c, de: 0 });
      }
      for (const b of grupo) lugar.get(b.id)!.de = fins.length;
      grupo = [];
    };
    for (const b of blocos) {
      if (emMinutos(b.inicio) >= fimDoGrupo) fechar();
      grupo.push(b);
      fimDoGrupo = Math.max(fimDoGrupo, emMinutos(b.fim));
    }
    fechar();
    return lugar;
  }, [blocos]);

  const titulo = new Date(`${dia}T12:00:00`).toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "short",
  });
  const horas = Array.from({ length: FIM - INICIO }, (_, i) => INICIO + i);

  return (
    <div className="flex w-[340px] flex-col">
      <div className="flex items-center gap-1 px-3 pb-2 pt-3">
        <button
          type="button"
          onClick={() => setDia(somarDias(dia, -1))}
          aria-label="Dia anterior"
          className="press grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-muted"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-sm font-semibold capitalize">{titulo}</p>
          {dia !== hoje && (
            <button
              type="button"
              onClick={() => setDia(hoje)}
              className="text-2xs text-muted-foreground hover:text-foreground"
            >
              Voltar para hoje
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setDia(somarDias(dia, 1))}
          aria-label="Próximo dia"
          className="press grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-muted"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {reservas.map((r) => (
        <p
          key={r.id}
          className="mx-3 mb-2 truncate rounded-lg bg-info-soft px-3 py-1.5 text-2xs text-info"
        >
          <span className="font-semibold">
            Reservado para{" "}
            {q.data?.appointments.find((a) => a.professionalId === r.professionalId)
              ?.professionalName ?? "outra pessoa"}
          </span>{" "}
          · {rotuloDoPeriodo(r.startTime, r.endTime)}
        </p>
      ))}

      <div className="custom-scroll relative mx-3 h-[340px] overflow-y-auto rounded-xl border border-border/60">
        {q.isLoading ? (
          <p className="grid h-full place-items-center text-xs text-muted-foreground">
            Carregando a agenda…
          </p>
        ) : (
          <div className="relative" style={{ height: (FIM - INICIO) * ALTURA_HORA }}>
            {horas.map((h) => (
              <button
                key={h}
                type="button"
                onClick={(e) => {
                  const meia = e.nativeEvent.offsetY >= ALTURA_HORA / 2;
                  onAgendar({
                    date: dia,
                    time: `${String(h).padStart(2, "0")}:${meia ? "30" : "00"}`,
                  });
                }}
                className="absolute inset-x-0 flex items-start border-t border-border/50 text-left hover:bg-muted/40"
                style={{ top: (h - INICIO) * ALTURA_HORA, height: ALTURA_HORA }}
                aria-label={`Agendar às ${h}h`}
              >
                <span className="w-10 shrink-0 pl-2 pt-0.5 text-3xs tabular-nums text-muted-foreground">
                  {String(h).padStart(2, "0")}:00
                </span>
              </button>
            ))}
            {blocos.map((b) => {
              const l = colunas.get(b.id) ?? { col: 0, de: 1 };
              return (
                <div
                  key={b.id}
                  className="pointer-events-none absolute overflow-hidden rounded-md px-1.5 py-0.5"
                  style={{
                    top: topo(b.inicio),
                    height: altura(b.inicio, b.fim),
                    left: `calc(44px + (100% - 48px) * ${l.col / l.de})`,
                    width: `calc((100% - 48px) / ${l.de} - 2px)`,
                    background: b.bg,
                    borderLeft: `2px ${b.tracejado ? "dashed" : "solid"} ${b.borda}`,
                  }}
                  title={`${b.inicio} – ${b.fim} · ${b.titulo}${b.sub ? ` · ${b.sub}` : ""}`}
                >
                  <p
                    className="truncate text-3xs font-semibold leading-tight"
                    style={{ color: b.texto }}
                  >
                    <span className="tabular-nums font-normal">{b.inicio}</span> {b.titulo}
                  </p>
                  {b.sub && altura(b.inicio, b.fim) > 26 && (
                    <p className="truncate text-3xs leading-tight text-muted-foreground">{b.sub}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 px-3 py-3">
        <p className={cn("text-2xs text-muted-foreground")}>Toque num horário livre</p>
        <Button
          size="sm"
          variant="premium"
          className="gap-1.5"
          onClick={() => onAgendar({ date: dia })}
        >
          <Plus className="h-4 w-4" />
          Agendar
        </Button>
      </div>
    </div>
  );
}
