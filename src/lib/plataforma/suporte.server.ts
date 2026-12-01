/* eslint-disable @typescript-eslint/no-explicit-any -- tabela nova, fora de types.ts. */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { souDaPlataformaNoServidor } from "@/lib/plataforma/plataforma.server";

/** Quanto dura uma entrada na conta de um consultório. */
export const MINUTOS_DE_SUPORTE = 60;

export interface SuporteAtivo {
  ownerId: string;
  expiraEm: string;
}

/**
 * O consultório que esta pessoa está visitando agora ("Entrar na conta"), ou
 * `null`. Mesma regra da função `suporte_owner_ativo()` do banco — as duas
 * têm de concordar, senão a tela mostraria uma conta e o banco entregaria outra.
 */
export async function suporteAtivo(userId: string): Promise<SuporteAtivo | null> {
  const { data, error } = await (supabaseAdmin as any)
    .from("plataforma_acessos_de_suporte")
    .select("owner_id, expira_em")
    .eq("user_id", userId)
    .is("encerrado_em", null)
    .gt("expira_em", new Date().toISOString())
    .order("iniciado_em", { ascending: false })
    .limit(1);
  // Sem a tabela (migration ainda não aplicada) não há visita nenhuma.
  if (error || !data?.length) return null;
  if (!(await souDaPlataformaNoServidor(userId))) return null;
  return { ownerId: String(data[0].owner_id), expiraEm: String(data[0].expira_em) };
}
