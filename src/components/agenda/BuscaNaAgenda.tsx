import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Search, X } from "lucide-react";
import { searchPatients } from "@/lib/patients/patients.functions";
import { localDateStr } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { Appointment } from "./types";

/**
 * Busca na agenda (14/12): por nome, telefone ou qualquer dado do
 * agendamento (procedimento, profissional, sala, observação). Escolher um
 * resultado leva a agenda até o dia e abre o atendimento.
 */
const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function BuscaNaAgenda({
  appointments,
  onEscolher,
}: {
  appointments: Appointment[];
  onEscolher: (a: Appointment) => void;
}) {
  const [texto, setTexto] = useState("");
  const [termo, setTermo] = useState("");
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setTermo(texto.trim()), 250);
    return () => clearTimeout(t);
  }, [texto]);
  useEffect(() => {
    const fora = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, []);

  // Telefone (e nome do cadastro) vêm da busca de pacientes do servidor.
  const buscarPacientes = useServerFn(searchPatients);
  const pacientes = useQuery({
    queryKey: ["patients-search", termo],
    queryFn: () => buscarPacientes({ data: { q: termo } }),
    enabled: termo.length >= 2,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
  const buscando = texto.trim().length >= 2 && (pacientes.isFetching || termo !== texto.trim());

  const resultados = useMemo(() => {
    if (termo.length < 2) return [];
    const t = semAcento(termo);
    const ids = new Set((pacientes.data ?? []).map((p) => p.id));
    const hoje = localDateStr();
    const achados = appointments.filter((a) => {
      if (a.oculto) return false;
      if (a.patientId && ids.has(a.patientId)) return true;
      return semAcento(
        [a.patientName, a.procedureName, a.professionalName, a.roomName, a.notes].join(" "),
      ).includes(t);
    });
    // Próximos primeiro (do mais perto ao mais longe), depois os que já foram.
    const chave = (a: Appointment) => `${a.date} ${a.startTime}`;
    const futuros = achados
      .filter((a) => a.date >= hoje)
      .sort((a, b) => chave(a).localeCompare(chave(b)));
    const passados = achados
      .filter((a) => a.date < hoje)
      .sort((a, b) => chave(b).localeCompare(chave(a)));
    return [...futuros, ...passados].slice(0, 12);
  }, [termo, appointments, pacientes.data]);

  const dia = (d: string) =>
    new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
    });

  return (
    <div ref={caixa} className="relative w-full max-w-[280px]">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setAberto(true);
        }}
        onFocus={() => setAberto(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setTexto("");
            setAberto(false);
          }
          if (e.key === "Enter" && resultados[0]) {
            onEscolher(resultados[0]);
            setAberto(false);
          }
        }}
        placeholder="Buscar na agenda"
        aria-label="Buscar na agenda por nome, telefone ou dados do agendamento"
        className="h-8 w-full rounded-full border border-border bg-white pl-9 pr-8 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-foreground/30"
      />
      {buscando ? (
        <Loader2 className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground/70" />
      ) : (
        texto && (
          <button
            type="button"
            onClick={() => setTexto("")}
            aria-label="Limpar busca"
            className="absolute right-2 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-muted"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )
      )}

      {aberto && texto.trim().length >= 2 && (
        <div className="absolute right-0 top-10 z-30 w-[min(360px,90vw)] overflow-hidden rounded-2xl border border-border bg-card/95 shadow-2 backdrop-blur-xl">
          {!resultados.length ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">
              {buscando ? "Buscando…" : "Nada encontrado na agenda."}
            </p>
          ) : (
            <ul className="max-h-[320px] overflow-y-auto py-1">
              {resultados.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onEscolher(a);
                      setAberto(false);
                    }}
                    className={cn(
                      "flex w-full items-baseline gap-3 px-4 py-2 text-left hover:bg-muted/60",
                      a.status === "cancelled" && "opacity-60",
                    )}
                  >
                    <span className="w-[86px] shrink-0 text-xs tabular-nums text-muted-foreground">
                      {dia(a.date)} · {a.startTime}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.patientName}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[a.procedureName, a.professionalName].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
