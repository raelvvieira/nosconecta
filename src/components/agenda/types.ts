import type { ProcedimentoDoAgendamento } from "@/lib/agenda/procedimentos";

export type AppointmentStatus =
  | "confirmed"
  | "pending"
  | "in_progress"
  | "completed"
  | "missed"
  | "cancelled";

export type AppointmentType = "consultation" | "evaluation" | "procedure" | "return" | "emergency";

export type ViewMode = "day" | "week" | "month" | "professionals" | "rooms";

export interface Professional {
  id: string;
  name: string;
  specialty: string;
  unitId?: string | null;
}

export interface Room {
  id: string;
  name: string;
  /** Unidade a que a cadeira pertence. É por ela que o agendamento descobre
   *  sua unidade: cadeira e unidade são a mesma informação dita de dois
   *  jeitos, e pedir as duas separadas abriria espaço para se contradizerem. */
  unitId?: string | null;
  /** Nome da unidade, para mostrar junto do nome da cadeira na escolha. */
  unitName?: string | null;
  /** Cadeira e sala CRUAS, separadas do `name` — que já vem com as duas
   *  juntas. O seletor precisa das partes soltas para não repetir a unidade
   *  quando a sala tem o nome dela (ver `rotuloDeSala`). */
  chairName?: string | null;
  roomName?: string | null;
}

export interface Procedure {
  id: string;
  name: string;
  /** O nome completo do catálogo, quando `name` é o nome curto. Para a busca. */
  fullName?: string;
  duration: number;
  price: number;
}

export type NotificationKind = "confirmation" | "reminder_day_before" | "reminder_day_of";
export type NotificationChannel = "email" | "sms" | "whatsapp";
export type NotificationStatus = "pending" | "sent" | "failed" | "skipped";

export interface AppointmentNotification {
  /** Qual aviso. Além dos três do caminho antigo, os das automações:
   *  `wa:confirmacao`, `wa:lembrete_d3`… — ver `avisoDaConsulta` em
   *  `atendimento-automations`. */
  kind: string;
  channel: string;
  status: NotificationStatus;
  sentAt: string | null;
  /** Quando a linha nasceu — é a hora do aviso que falhou, que não tem
   *  `sentAt`. */
  criadoEm?: string | null;
}

export interface Appointment {
  id: string;
  /** De que unidade é. */
  unitId?: string | null;
  patientId?: string;
  patientName: string;
  /**
   * O RESUMO dos procedimentos, unidos por " + " ("Limpeza + Restauração").
   * Continua sendo o que o card do calendário, a agenda do celular e o
   * lembrete de WhatsApp mostram. A lista abaixo é a verdade; este é o texto.
   */
  procedureName: string;
  /**
   * Os procedimentos da sessão. Vazia é válida — o agendamento vira
   * "Consulta", como sempre foi.
   */
  procedures?: ProcedimentoDoAgendamento[];
  professionalId: string;
  professionalName: string;
  roomId: string;
  roomName: string;
  date: string;
  startTime: string;
  endTime: string;
  status: AppointmentStatus;
  type: AppointmentType;
  expectedRevenue: number;
  /**
   * Valor cobrado no dia. `null` = atendimento ainda não confirmado como
   * realizado; `0` = foi gratuito. É este valor, e não o previsto, que vai
   * como conversão para a Meta.
   */
  actualRevenue?: number | null;
  notes?: string;
  generateFinancial?: boolean;
  notifications?: AppointmentNotification[];
  /** Quando o agendamento foi registrado (ISO) — é o que conta os "novos" da semana. */
  criadoEm?: string | null;
  /** Última alteração (ISO) — num cancelado, é a hora em que cancelou. */
  atualizadoEm?: string | null;
  /** Marcado por uma profissional parceira: espera a clínica aprovar. */
  aguardaAprovacao?: boolean;
  /**
   * Atendimento de OUTRA profissional, visto por uma parceira: só ocupa o
   * horário. Vem do servidor sem paciente, procedimento nem valores, e a tela
   * não abre nem arrasta.
   */
  oculto?: boolean;
}

/** Reserva de sala de um locatário. Só aparece na grade (não se arrasta nem se
 *  edita ali): quem decide é a tela Locações. */
export interface LocacaoNaAgenda {
  id: string;
  unitId?: string | null;
  roomId: string;
  date: string;
  startTime: string;
  endTime: string;
  locatario: string;
  /** Pendente enquanto a clínica não confirma. */
  status: "pending" | "approved";
}

export interface BlockedTime {
  id: string;
  unitId?: string | null;
  professionalId: string;
  roomId: string;
  date: string;
  startTime: string;
  endTime: string;
  reason: string;
  /** Reserva segura a cadeira PARA a pessoa; compromisso tira a pessoa da agenda. */
  tipo?: "compromisso" | "reserva";
}

export interface WaitingListItem {
  id: string;
  unitId?: string | null;
  patientName: string;
  procedureName: string;
  daysWaiting: number;
}

export interface AgendaFilters {
  professionalId: string;
  roomId: string;
  type: string;
  status: string;
}
