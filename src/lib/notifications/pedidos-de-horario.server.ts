/* eslint-disable @typescript-eslint/no-explicit-any -- cliente sem tipos gerados */
import { clienteAdmin } from "@/lib/auth/cliente-admin";

/** O tipo do aviso de pedido de horário — é por ele que o pop-up o acha. */
export const KIND_PEDIDO_DE_HORARIO = "pedido_horario";

const fmtDia = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });

/**
 * Avisa a clínica que alguém pediu um horário (locação de sala ou atendimento
 * marcado por uma profissional parceira). Vai para o sino e para o pop-up.
 * Nunca derruba o pedido: se o aviso falhar, o pedido continua gravado e
 * aparece na tela de locações / na lista de aprovação da agenda.
 */
export async function avisarPedidoDeHorario(
  ownerId: string,
  p: {
    quem: string;
    tipo: "locacao" | "atendimento";
    dia: string;
    inicio: string;
    fim: string;
    sala?: string | null;
    paciente?: string | null;
    /** Só quem é desta unidade recebe o aviso. */
    unidade?: string | null;
  },
): Promise<void> {
  try {
    const quem = p.quem.trim() || "Alguém";
    const titulo =
      p.tipo === "locacao" ? `${quem} pediu uma sala` : `${quem} marcou um atendimento`;
    const partes = [
      `${fmtDia(p.dia)}, ${p.inicio.slice(0, 5)} – ${p.fim.slice(0, 5)}`,
      p.sala ? p.sala : null,
      p.paciente ? `Paciente: ${p.paciente}` : null,
      "Aguardando a sua aprovação.",
    ].filter(Boolean);
    const admin: any = await clienteAdmin();
    await admin.from("clinic_notifications").insert({
      owner_id: ownerId,
      kind: KIND_PEDIDO_DE_HORARIO,
      unit_id: p.unidade ?? null,
      title: titulo,
      body: partes.join(" · "),
      url: p.tipo === "locacao" ? "/locacoes" : "/agenda",
    });
  } catch (e) {
    console.error("[pedido de horário] aviso não gravado:", e instanceof Error ? e.message : e);
  }
}
