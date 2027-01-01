import { useEffect, useState } from "react";
import { Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { localDateStr, durationBetween, endTimeFrom } from "@/lib/date";
import { Segmentado } from "@/components/ui/segmentado";
import { cn } from "@/lib/utils";
import { ALTURA_PARADA, useAlturaParada } from "@/lib/ui/altura-parada";
import { useTravarRolagem } from "@/lib/ui/travar-rolagem";
import { DIA_INTEIRO, ehDiaInteiro } from "./appointment-utils";
import { CamposDaReserva } from "./ReservaDeCadeira";
import type { Appointment, BlockedTime, Professional, Room } from "./types";

/**
 * Compromisso da equipe: reunião, almoço, treinamento — o que ocupa a agenda
 * sem ser atendimento de paciente.
 *
 * Continua gravando em `blocked_times`, a mesma tabela do antigo "Bloquear
 * Horário". O que mudou é o que dá para fazer com ele: antes o motivo saía de
 * uma lista fechada de seis opções, o bloco no calendário não era clicável, e
 * não existiam `updateBlockedTime` nem `deleteBlockedTime` — ou seja, criar um
 * bloqueio era definitivo. Um compromisso que não dá para remarcar nem cancelar
 * não serve, e compromisso é justamente o que mais muda de horário.
 */
interface Props {
  open: boolean;
  /** Preenchido = edição; vazio = novo. */
  commitment?: BlockedTime | null;
  defaultDate?: string;
  professionals: Professional[];
  rooms: Room[];
  /** Para avisar o que já está marcado na cadeira que se vai reservar. */
  appointments?: Appointment[];
  isSaving?: boolean;
  onClose: () => void;
  /** `ateData`: fechar vários dias seguidos (só ao criar um dia inteiro). */
  onSave: (data: Partial<BlockedTime> & { ateData?: string | null }) => void;
  onDelete?: (id: string) => void;
  /** Trocar para o formulário de consulta, quando o seletor faz sentido. */
  onTrocarParaConsulta?: () => void;
}

const MOTIVOS = [
  "Almoço",
  "Treinamento",
  "Reunião",
  "Manutenção",
  "Particular",
  "Feriado",
  "Recesso",
  "Viagem",
];
const OUTRO = "Outro";
const DURACOES = [15, 30, 45, 60, 90, 120, 180, 240];

export function CommitmentDrawer({
  open,
  commitment,
  defaultDate,
  professionals,
  rooms,
  appointments = [],
  isSaving,
  onClose,
  onSave,
  onDelete,
  onTrocarParaConsulta,
}: Props) {
  const isEdit = Boolean(commitment?.id);
  useTravarRolagem(open);
  const alturaParada = useAlturaParada(open);

  const inicial = (): Partial<BlockedTime> => ({
    id: commitment?.id,
    professionalId: commitment?.professionalId ?? "",
    roomId: commitment?.roomId ?? "",
    date: commitment?.date ?? defaultDate ?? localDateStr(),
    startTime: commitment?.startTime ?? "12:00",
    endTime: commitment?.endTime ?? "13:00",
    reason: commitment?.reason ?? "Almoço",
    tipo: commitment?.tipo ?? "compromisso",
  });

  const [form, setForm] = useState<Partial<BlockedTime>>(inicial);
  const [diaInteiro, setDiaInteiro] = useState(
    ehDiaInteiro(commitment?.startTime, commitment?.endTime),
  );
  /** Último dia, quando fecha vários. Vazio = só o dia da data. */
  const [ateData, setAteData] = useState("");
  // O horário de antes, para voltar a ele se desmarcar "Dia inteiro".
  const [horarioAntes, setHorarioAntes] = useState({ inicio: "12:00", fim: "13:00" });
  // Motivo fora da lista significa que alguém escreveu o próprio — o campo
  // livre precisa nascer aberto ao reabrir esse compromisso.
  const [motivoLivre, setMotivoLivre] = useState(
    Boolean(commitment?.reason && !MOTIVOS.includes(commitment.reason)),
  );

  useEffect(() => {
    if (!open) return;
    setForm(inicial());
    setMotivoLivre(Boolean(commitment?.reason && !MOTIVOS.includes(commitment.reason)));
    setDiaInteiro(ehDiaInteiro(commitment?.startTime, commitment?.endTime));
    setAteData("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, commitment?.id]);

  const duracao = durationBetween(form.startTime ?? "12:00", form.endTime ?? "13:00");
  const opcoesDuracao = DURACOES.includes(duracao)
    ? DURACOES
    : [...DURACOES, duracao].sort((a, b) => a - b);

  const reserva = form.tipo === "reserva";

  const trocarTipo = (tipo: "compromisso" | "reserva") => {
    if (tipo === form.tipo) return;
    setAteData("");
    setMotivoLivre(false);
    setDiaInteiro(false);
    setForm((f) => ({
      ...f,
      tipo,
      // Reserva quase sempre é do dia todo; compromisso quase nunca.
      ...(tipo === "reserva"
        ? { reason: "", startTime: DIA_INTEIRO.inicio, endTime: DIA_INTEIRO.fim }
        : { reason: "Almoço", startTime: "12:00", endTime: "13:00" }),
    }));
  };

  const salvarReserva = () => {
    if (!form.professionalId) return void toast.error("Escolha para quem é a reserva");
    if (!form.roomId) return void toast.error("Escolha a cadeira");
    if ((form.endTime ?? "") <= (form.startTime ?? ""))
      return void toast.error("O fim precisa ser depois do início");
    if (ateData && ateData < (form.date ?? ""))
      return void toast.error("O último dia não pode ser antes do primeiro");
    onSave({ ...form, ateData: !isEdit && ateData ? ateData : null });
  };

  const handleSave = () => {
    if (reserva) return salvarReserva();
    if (!form.professionalId) {
      toast.error("Selecione o profissional");
      return;
    }
    if (!form.reason?.trim()) {
      toast.error("Informe o motivo do compromisso");
      return;
    }
    if (diaInteiro && ateData && ateData < (form.date ?? "")) {
      toast.error("O último dia não pode ser antes do primeiro");
      return;
    }
    onSave({ ...form, ateData: diaInteiro && !isEdit && ateData ? ateData : null });
  };

  const marcarDiaInteiro = (ligar: boolean) => {
    setDiaInteiro(ligar);
    if (ligar) {
      setHorarioAntes({ inicio: form.startTime ?? "12:00", fim: form.endTime ?? "13:00" });
      setForm((f) => ({ ...f, startTime: DIA_INTEIRO.inicio, endTime: DIA_INTEIRO.fim }));
    } else {
      setAteData("");
      setForm((f) => ({ ...f, startTime: horarioAntes.inicio, endTime: horarioAntes.fim }));
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="flex-1 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      <div
        className={cn(
          ALTURA_PARADA,
          "flex w-full max-w-[420px] flex-col overflow-hidden bg-white lg:h-auto",
        )}
        style={{ boxShadow: "var(--shadow-3)", ...alturaParada }}
      >
        <div className="flex items-center justify-between px-6 py-5 border-b border-border">
          <h2 className="text-lg font-semibold text-foreground">
            {reserva
              ? isEdit
                ? "Reserva de cadeira"
                : "Nova reserva"
              : isEdit
                ? "Compromisso"
                : "Novo Compromisso"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 grid place-items-center rounded-xl text-muted-foreground hover:bg-surface transition-colors"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <div
          data-rolagem
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-clip overscroll-contain px-6 py-5"
        >
          {/* Seletor Consulta/Compromisso, só ao criar: trocar o tipo de um
              compromisso já salvo significaria migrar de tabela. */}
          {!isEdit && onTrocarParaConsulta && (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-10 flex-1 rounded-full"
                onClick={onTrocarParaConsulta}
              >
                Consulta
              </Button>
              <Button type="button" variant="premium" className="h-10 flex-1 rounded-full">
                Compromisso
              </Button>
            </div>
          )}

          {!isEdit && (
            <div className="space-y-2">
              <Segmentado
                valor={form.tipo ?? "compromisso"}
                aoMudar={trocarTipo}
                rotulo="O que marcar"
                opcoes={[
                  { id: "compromisso", rotulo: "Fechar horário" },
                  { id: "reserva", rotulo: "Reservar cadeira" },
                ]}
              />
            </div>
          )}

          {reserva ? (
            <CamposDaReserva
              form={form}
              mudar={(campos) => setForm((f) => ({ ...f, ...campos }))}
              ateData={ateData}
              setAteData={setAteData}
              isEdit={isEdit}
              professionals={professionals}
              rooms={rooms}
              appointments={appointments}
            />
          ) : (
            <>
              <div className="space-y-2">
                <Label className="text-sm text-foreground-secondary">Motivo *</Label>
                <select
                  className="w-full text-sm border border-border rounded-xl px-3 py-2 text-foreground bg-white focus:outline-none"
                  value={motivoLivre ? OUTRO : form.reason}
                  onChange={(e) => {
                    if (e.target.value === OUTRO) {
                      setMotivoLivre(true);
                      setForm((f) => ({ ...f, reason: "" }));
                    } else {
                      setMotivoLivre(false);
                      setForm((f) => ({ ...f, reason: e.target.value }));
                    }
                  }}
                >
                  {MOTIVOS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                  <option value={OUTRO}>Outro…</option>
                </select>
                {motivoLivre && (
                  <Input
                    autoFocus
                    placeholder="Descreva o compromisso"
                    value={form.reason ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
                    className="rounded-xl border-border"
                  />
                )}
              </div>

              <div className="space-y-2">
                <Label className="text-sm text-foreground-secondary">Profissional *</Label>
                <select
                  className="w-full text-sm border border-border rounded-xl px-3 py-2 text-foreground bg-white focus:outline-none"
                  value={form.professionalId}
                  onChange={(e) => setForm((f) => ({ ...f, professionalId: e.target.value }))}
                >
                  <option value="">Selecionar...</option>
                  {professionals.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <Label className="text-sm text-foreground-secondary">Sala</Label>
                <select
                  className="w-full text-sm border border-border rounded-xl px-3 py-2 text-foreground bg-white focus:outline-none"
                  value={form.roomId}
                  onChange={(e) => setForm((f) => ({ ...f, roomId: e.target.value }))}
                >
                  <option value="">Todas as salas</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Dia inteiro: fecha a agenda do dia (00:00 a 23:59). É o jeito de
              bloquear feriado, recesso ou viagem, e é o que a IA lê para não
              oferecer horário naquele dia. */}
              <label className="flex items-start gap-3 rounded-xl border border-border px-3 py-3 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
                  checked={diaInteiro}
                  onChange={(e) => marcarDiaInteiro(e.target.checked)}
                />
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium text-foreground">Dia inteiro</span>
                  <span className="block text-xs text-muted-foreground">
                    Fecha a agenda do dia todo. Ninguém agenda em cima, nem a IA.
                  </span>
                </span>
              </label>

              {diaInteiro && !isEdit ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="min-w-0 space-y-2">
                    <Label className="text-sm text-foreground-secondary">De</Label>
                    <Input
                      type="date"
                      value={form.date}
                      onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                      className="w-full min-w-0 rounded-xl border-border"
                    />
                  </div>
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
                </div>
              ) : (
                <div className="space-y-2">
                  <Label className="text-sm text-foreground-secondary">Data</Label>
                  <Input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                    className="rounded-xl border-border"
                  />
                </div>
              )}

              {!diaInteiro && (
                <>
                  {/* `min-w-0` pelo mesmo motivo da consulta: o Safari dá largura
                mínima própria ao `input[type=time]` e, sem isto, ele transborda
                por cima do campo ao lado em telas estreitas. */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="min-w-0 space-y-2">
                      <Label className="text-sm text-foreground-secondary">Início</Label>
                      <Input
                        type="time"
                        value={form.startTime}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            startTime: e.target.value,
                            endTime: endTimeFrom(e.target.value, duracao),
                          }))
                        }
                        className="w-full min-w-0 rounded-xl border-border"
                      />
                    </div>
                    {/* Mesma troca da consulta: duração no lugar do horário de fim. */}
                    <div className="min-w-0 space-y-2">
                      <Label className="text-sm text-foreground-secondary">Duração (min)</Label>
                      <select
                        className="w-full text-sm border border-border rounded-xl px-3 py-2 text-foreground bg-white focus:outline-none"
                        value={duracao}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            endTime: endTimeFrom(f.startTime ?? "12:00", Number(e.target.value)),
                          }))
                        }
                      >
                        {opcoesDuracao.map((min) => (
                          <option key={min} value={min}>
                            {min}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-border flex gap-3">
          {isEdit && onDelete && (
            <Button
              variant="outline"
              onClick={() => onDelete(commitment!.id)}
              disabled={isSaving}
              className="rounded-xl text-danger"
              aria-label={reserva ? "Excluir reserva" : "Excluir compromisso"}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
          <Button variant="outline" onClick={onClose} className="flex-1 rounded-xl">
            Cancelar
          </Button>
          <Button
            onClick={handleSave}
            disabled={isSaving}
            className="flex-1 rounded-xl text-white"
            style={{ background: "var(--gradient-primary)" }}
          >
            {isSaving ? "Salvando..." : reserva && !isEdit ? "Reservar" : "Salvar"}
          </Button>
        </div>
      </div>
    </div>
  );
}
