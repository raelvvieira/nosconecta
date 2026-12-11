import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { aprovarAgendamento } from "@/lib/agenda/agenda.functions";
import type { Appointment } from "./types";

const dataCurta = (dia: string) =>
  new Date(`${dia}T12:00:00`).toLocaleDateString("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });

/**
 * Os horários que as profissionais parceiras marcaram e a clínica ainda não
 * aprovou. Só aparece para quem tem a agenda completa, e só quando há algum.
 */
export function AguardandoAprovacao({
  appointments,
  onAbrir,
}: {
  appointments: Appointment[];
  onAbrir: (a: Appointment) => void;
}) {
  const qc = useQueryClient();
  const aprovar = useServerFn(aprovarAgendamento);
  const m = useMutation({
    mutationFn: (id: string) => aprovar({ data: { id } }),
    onSuccess: () => {
      toast.success("Horário aprovado. O paciente recebe a confirmação.");
      qc.invalidateQueries({ queryKey: ["agenda-overview"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const pendentes = appointments
    .filter((a) => a.aguardaAprovacao && a.status !== "cancelled")
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  if (!pendentes.length) return null;
  return (
    <section className="surface-card p-4" aria-label="Horários aguardando aprovação">
      <div className="flex items-center gap-2">
        <Clock className="h-4 w-4 text-warning" />
        <h2 className="text-sm font-semibold">Aguardando sua aprovação</h2>
        <span className="text-xs text-muted-foreground">{pendentes.length}</span>
      </div>
      <ul className="mt-2 divide-y divide-border/60">
        {pendentes.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
            <button
              type="button"
              onClick={() => onAbrir(a)}
              className="min-w-0 flex-1 text-left hover:underline"
            >
              <span className="font-medium">{a.patientName}</span>
              <span className="text-muted-foreground">
                {" "}
                · {dataCurta(a.date)} às {a.startTime} · {a.professionalName}
              </span>
            </button>
            <Button
              size="sm"
              variant="premium"
              className="gap-1.5"
              disabled={m.isPending}
              onClick={() => m.mutate(a.id)}
            >
              <Check className="h-4 w-4" />
              Aprovar
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-muted-foreground">Para recusar, abra o horário e cancele.</p>
    </section>
  );
}
