import { Armchair } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmentado } from "@/components/ui/segmentado";
import { Combobox } from "@/components/finance/Combobox";
import { FAIXA_DO_PERIODO, periodoDaReserva, rotuloDoPeriodo } from "@/lib/agenda/reservas";
import { diaParaLer, overlaps } from "@/lib/date";
import type { Appointment, BlockedTime, Professional, Room } from "./types";

const PERIODOS = [
  { id: "dia" as const, rotulo: "Dia todo" },
  { id: "manha" as const, rotulo: "Manhã" },
  { id: "tarde" as const, rotulo: "Tarde" },
  { id: "horario" as const, rotulo: "Horário" },
];

/** A etiqueta da reserva na agenda: "Lays · dia todo". */
export function EtiquetaDaReserva({
  reserva,
  profissional,
  cadeira,
  onClick,
  grande,
}: {
  reserva: BlockedTime;
  profissional: string;
  cadeira: string;
  onClick?: () => void;
  /** A versão do celular: cartão da largura da tela, com a cadeira escrita. */
  grande?: boolean;
}) {
  const periodo = rotuloDoPeriodo(reserva.startTime, reserva.endTime);
  const titulo = `${cadeira} reservada para ${profissional} · ${periodo}`;
  if (grande)
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={titulo}
        className="press flex w-full items-center gap-3 rounded-2xl bg-info-soft px-4 py-3 text-left"
      >
        <Armchair className="h-5 w-5 shrink-0 text-info" strokeWidth={1.75} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">
            Reservado para {profissional}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {cadeira} · {periodo}
          </span>
        </span>
      </button>
    );
  return (
    <button
      type="button"
      onClick={onClick}
      title={titulo}
      aria-label={titulo}
      className="press flex w-full min-w-0 items-center gap-1 rounded-full bg-info-soft px-2 py-1 text-2xs text-info"
    >
      <Armchair className="h-3 w-3 shrink-0" strokeWidth={2} />
      <span className="truncate">
        <span className="font-semibold">{profissional.split(" ")[0]}</span> · {periodo}
      </span>
    </button>
  );
}

/** Os campos da reserva, dentro da gaveta de compromisso. */
export function CamposDaReserva({
  form,
  mudar,
  ateData,
  setAteData,
  isEdit,
  professionals,
  rooms,
  appointments,
}: {
  form: Partial<BlockedTime>;
  mudar: (campos: Partial<BlockedTime>) => void;
  ateData: string;
  setAteData: (v: string) => void;
  isEdit: boolean;
  professionals: Professional[];
  rooms: Room[];
  appointments: Appointment[];
}) {
  const inicio = form.startTime ?? "";
  const fim = form.endTime ?? "";
  const periodo = periodoDaReserva(inicio, fim);
  const ultimo = ateData && ateData > (form.date ?? "") ? ateData : (form.date ?? "");

  const profissional = professionals.find((p) => p.id === form.professionalId)?.name;
  const cadeira = rooms.find((r) => r.id === form.roomId)?.name;

  // O que outras pessoas já marcaram ali: a reserva não desmarca ninguém, então
  // quem reserva precisa saber antes de salvar.
  const deOutros =
    form.roomId && form.professionalId
      ? appointments.filter(
          (a) =>
            a.roomId === form.roomId &&
            a.professionalId !== form.professionalId &&
            a.status !== "cancelled" &&
            a.date >= (form.date ?? "") &&
            a.date <= ultimo &&
            overlaps(inicio, fim, a.startTime, a.endTime),
        )
      : [];

  return (
    <>
      <div className="space-y-2">
        <Label className="text-sm text-foreground-secondary">Para quem</Label>
        <Combobox
          value={form.professionalId ?? ""}
          onChange={(v) => mudar({ professionalId: v })}
          options={professionals.map((p) => ({ value: p.id, label: p.name }))}
          placeholder="Escolher profissional"
          searchPlaceholder="Buscar profissional..."
          emptyText="Nenhum profissional encontrado"
        />
      </div>

      <div className="space-y-2">
        <Label className="text-sm text-foreground-secondary">Cadeira</Label>
        <Combobox
          value={form.roomId ?? ""}
          onChange={(v) => mudar({ roomId: v })}
          options={rooms.map((r) => ({ value: r.id, label: r.name }))}
          placeholder="Escolher cadeira"
          searchPlaceholder="Buscar cadeira..."
          emptyText="Nenhuma cadeira encontrada"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className={isEdit ? "col-span-2 min-w-0 space-y-2" : "min-w-0 space-y-2"}>
          <Label className="text-sm text-foreground-secondary">{isEdit ? "Dia" : "De"}</Label>
          <Input
            type="date"
            value={form.date}
            onChange={(e) => mudar({ date: e.target.value })}
            className="w-full min-w-0 rounded-xl border-border"
          />
        </div>
        {!isEdit && (
          <div className="min-w-0 space-y-2">
            <Label className="text-sm text-foreground-secondary">Até (opcional)</Label>
            <Input
              type="date"
              value={ateData}
              min={form.date}
              onChange={(e) => setAteData(e.target.value)}
              className="w-full min-w-0 rounded-xl border-border"
            />
          </div>
        )}
      </div>

      <div className="space-y-3 [&_[role=radio]]:px-1 [&_[role=radio]]:text-xs">
        <Segmentado
          valor={periodo}
          opcoes={PERIODOS}
          rotulo="Período da reserva"
          aoMudar={(p) => {
            const faixa = p === "horario" ? { inicio: "14:00", fim: "18:00" } : FAIXA_DO_PERIODO[p];
            mudar({ startTime: faixa.inicio, endTime: faixa.fim });
          }}
        />
        {periodo === "horario" && (
          <div className="grid grid-cols-2 gap-3">
            <Input
              type="time"
              aria-label="Início"
              value={inicio}
              onChange={(e) => mudar({ startTime: e.target.value })}
              className="w-full min-w-0 rounded-xl border-border"
            />
            <Input
              type="time"
              aria-label="Fim"
              value={fim}
              onChange={(e) => mudar({ endTime: e.target.value })}
              className="w-full min-w-0 rounded-xl border-border"
            />
          </div>
        )}
      </div>

      <p className="text-xs leading-5 text-muted-foreground">
        {profissional && cadeira
          ? `Só ${profissional} marca nesta cadeira durante a reserva.`
          : "Durante a reserva, só essa pessoa marca nesta cadeira."}
      </p>

      {deOutros.length > 0 && (
        <p className="rounded-xl bg-warning-soft px-3 py-2 text-xs leading-5 text-foreground">
          {deOutros.length === 1
            ? `Já há uma consulta de ${deOutros[0].professionalName || "outra pessoa"} nesta cadeira, em ${diaParaLer(deOutros[0].date)} às ${deOutros[0].startTime}. Ela continua marcada.`
            : `Já há ${deOutros.length} consultas de outras pessoas nesta cadeira nesse período. Elas continuam marcadas.`}
        </p>
      )}
    </>
  );
}
