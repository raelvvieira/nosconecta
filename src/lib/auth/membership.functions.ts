import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { MemberRole } from "@/lib/auth/clinic-context.middleware";
import {
  extrasValidos,
  type AreaDoApp,
  type RecursosDoConsultorio,
} from "@/lib/auth/niveis-de-acesso";
import { consultorioParado, lerFichaDoSite, recursosDaFicha } from "@/lib/plataforma/recursos";
import { recursosDoMembro } from "@/lib/club/unidades-do-club";

export interface MembershipStatus {
  status: "pending" | "active" | "rejected" | "disabled";
  role: MemberRole | null;
  /** Áreas que o administrador concedeu a esta pessoa além do nível dela. */
  acessosExtras: AreaDoApp[];
  unitId: string | null;
  name: string | null;
  /** O que o plano liga, para a rota respeitar além do nível. */
  recursos: RecursosDoConsultorio | null;
  /** O consultório inteiro parou: o teste venceu ou a plataforma suspendeu.
   *  `null` = funcionando. */
  parado: "suspenso" | null;
  /** "Entrar na conta": o consultório parceiro que a plataforma está visitando. */
  visita?: { nome: string; expiraEm: string } | null;
}

/**
 * Estado da matrícula do usuário logado na clínica.
 *
 * Diferente de `requireClinicMembership`: aqui usamos só `requireSupabaseAuth`
 * de propósito — o trabalho desta função é justamente descobrir se a
 * matrícula existe, então ela precisa funcionar para QUALQUER login válido,
 * inclusive um pendente ou sem linha nenhuma em `clinic_members`. `null`
 * significa "nenhuma linha ainda" (autocadastro em andamento ou conta
 * órfã) — quem decide o que fazer com isso é o `MembershipGate`, não aqui.
 * A segurança de dado real nunca depende deste retorno: é a RLS.
 */
export const getMembershipStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MembershipStatus | null> => {
    const supabase: any = context.supabase;

    // Em visita a um consultório parceiro, a pessoa é o administrador de lá.
    const { suporteAtivo } = await import("@/lib/plataforma/suporte.server");
    const visita = await suporteAtivo(context.userId);
    if (visita) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tabelas fora de types.ts
      const adm: any = supabaseAdmin;
      const ficha = await lerFichaDoSite(adm, visita.ownerId);
      // Quem administra a plataforma vê tudo; o que está escondido para o
      // cliente vai à parte, para o menu mostrar que só ela enxerga.
      const doCliente = recursosDaFicha(ficha, new Date());
      const { data: clinica } = await adm
        .from("clinicas")
        .select("nome")
        .eq("owner_id", visita.ownerId)
        .maybeSingle();
      return {
        status: "active",
        role: "admin",
        acessosExtras: [],
        unitId: null,
        name: null,
        recursos: { ...doCliente, ocultos: [], soVoce: doCliente.ocultos ?? [] },
        // Quem dá suporte nunca fica trancado pela conta parada do cliente.
        parado: null,
        visita: { nome: String(clinica?.nome ?? "consultório"), expiraEm: visita.expiraEm },
      };
    }

    const { data, error } = await supabase
      .from("clinic_members")
      .select("status, role, unit_id, name, owner_id, acessos_extras")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (error) throw new Error("Falha ao verificar seu cadastro.");
    if (!data) return null;
    const ficha =
      data.status === "active" && data.owner_id
        ? await lerFichaDoSite(supabase, String(data.owner_id))
        : null;
    const agora = new Date();
    return {
      status: data.status as MembershipStatus["status"],
      role: (data.role ?? null) as MemberRole | null,
      acessosExtras: extrasValidos(data.acessos_extras),
      unitId: data.unit_id ?? null,
      name: data.name ?? null,
      recursos:
        data.status === "active"
          ? await recursosDoMembro(
              supabase,
              {
                ownerId: String(data.owner_id),
                userId: context.userId,
                isAdmin: data.role === "admin",
                unitId: data.unit_id ?? null,
              },
              recursosDaFicha(ficha, agora),
            )
          : null,
      parado: consultorioParado(ficha) ? "suspenso" : null,
    };
  });
