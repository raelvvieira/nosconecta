import { createServerFn } from "@tanstack/react-start";
import { exigeArea } from "@/lib/auth/area.middleware";
import { clienteAdmin } from "@/lib/auth/cliente-admin";

/**
 * O empenho da recepção: quantas pessoas ela chamou no WhatsApp em cada dia,
 * quantas dessas conversas aconteceram (a pessoa respondeu), e quantas eram de
 * gente nova ou da base. A conta fica no banco (`atendimentos_por_dia`).
 */
export interface EmpenhoDoDia {
  dia: string;
  /** Pessoas para quem a recepção escreveu (IA e lembretes não contam). */
  chamadas: number;
  /** Das chamadas, as que responderam no mesmo dia. */
  atendidas: number;
  novos: number;
  daBase: number;
  /** Agendamentos criados no dia. */
  agendamentos: number;
}

/** Quantos dias o card mostra, contando hoje. */
export const DIAS_DO_EMPENHO = 7;

const diaNoBrasil = (ms: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(ms));

export const getEmpenhoDaRecepcao = createServerFn({ method: "GET" })
  .middleware([exigeArea("agenda")])
  .handler(async ({ context }): Promise<EmpenhoDoDia[]> => {
    const agora = Date.now();
    const admin = await clienteAdmin();
    const { data, error } = await admin.rpc("atendimentos_por_dia", {
      p_owner: context.ownerId,
      p_de: diaNoBrasil(agora - (DIAS_DO_EMPENHO - 1) * 86_400_000),
      p_ate: diaNoBrasil(agora),
    });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Record<string, unknown>[]).map((l) => ({
      dia: String(l.dia),
      chamadas: Number(l.chamadas ?? 0),
      atendidas: Number(l.atendidas ?? 0),
      novos: Number(l.novos ?? 0),
      daBase: Number(l.da_base ?? 0),
      agendamentos: Number(l.agendamentos ?? 0),
    }));
  });
