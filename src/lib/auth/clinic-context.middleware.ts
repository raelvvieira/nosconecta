import { extrasValidos } from "@/lib/auth/niveis-de-acesso";
import { createMiddleware } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type MemberRole = "admin" | "socia" | "reception" | "dentist" | "finance" | "tenant";

/**
 * Resolve, a partir de quem logou (`context.userId`, o `auth.uid()` puro),
 * a qual clínica essa pessoa pertence e com que papel/unidade.
 *
 * Não edita `auth-middleware.ts` (proibido pelo projeto) — compõe com ele.
 * `context.userId`/`context.supabase`/`context.claims` continuam disponíveis
 * depois deste middleware; ele só ACRESCENTA `ownerId`/`memberRole`/
 * `permissions`/`unitId`/`isAdmin`.
 *
 * Todo server function que hoje faz `.eq("owner_id", context.userId)` deve
 * trocar `requireSupabaseAuth` por este middleware e usar `context.ownerId`
 * no lugar — `context.userId` continua sendo "quem é essa pessoa", nunca
 * mais "de quem são os dados".
 *
 * O `throw` abaixo é rede de segurança pra quem bater direto no endpoint com
 * um token de conta pendente/recusada — a barreira real é a RLS (uma conta
 * sem linha `active` em `clinic_members` nunca bate `current_owner_id()` em
 * nenhuma política, então toda leitura/escrita já volta vazia mesmo que
 * algum server function novo esqueça de usar este middleware).
 */
export const requireClinicMembership = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ next, context }) => {
    const supabase: any = context.supabase;
    const { data: member, error } = await supabase
      .from("clinic_members")
      .select("owner_id, unit_id, role, status, permissions, acessos_extras")
      .eq("user_id", context.userId)
      .maybeSingle();

    if (error) throw new Error("Falha ao verificar associação da conta à clínica.");

    // "Entrar na conta": quem administra a plataforma e abriu a conta de um
    // consultório parceiro age como o administrador de lá, até o prazo acabar.
    // O banco aplica a mesma troca em `current_owner_id()`.
    const { suporteAtivo } = await import("@/lib/plataforma/suporte.server");
    const visita = await suporteAtivo(context.userId);
    if (visita) {
      return next({
        context: {
          ownerId: visita.ownerId,
          memberRole: "admin" as MemberRole | null,
          acessosExtras: extrasValidos([]),
          permissions: [] as string[],
          unitId: null as string | null,
          isAdmin: true,
          /** A plataforma dentro da conta de um cliente: vê os menus escondidos. */
          emVisita: true,
        },
      });
    }
    if (!member || member.status !== "active") {
      throw new Error("ACCOUNT_NOT_APPROVED");
    }
    // O locatário não é da equipe: nenhuma função da clínica atende ele. Só as
    // de locação (`exigeLocatario`) leem a matrícula dele por conta própria.
    if (member.role === "tenant") throw new Error("Seu nível de acesso não inclui esta área.");

    return next({
      context: {
        ownerId: member.owner_id as string,
        memberRole: (member.role ?? null) as MemberRole | null,
        /** Áreas concedidas a esta pessoa pelo administrador, além do nível. */
        acessosExtras: extrasValidos(member.acessos_extras),
        permissions: (member.permissions ?? []) as string[],
        // null = admin, enxerga todas as unidades da clínica.
        unitId: (member.unit_id ?? null) as string | null,
        isAdmin: member.role === "admin",
        emVisita: false,
      },
    });
  });
