/* eslint-disable @typescript-eslint/no-explicit-any -- coluna nova, fora do types.ts do Lovable */
import type { RecursosDoConsultorio } from "@/lib/auth/niveis-de-acesso";

/**
 * O Club é da clínica, mas nem toda unidade participa (`clinic_units.club_ativo`).
 *
 * Porto Alegre, por exemplo, não tem. Quem só trabalha numa unidade dessas não
 * vê o Club em lugar nenhum; quem trabalha nas duas continua vendo o programa,
 * e ele some só nos pacientes e agendamentos da unidade que não participa.
 */
export function clubParaAsUnidades(
  minhas: readonly string[],
  semClub: ReadonlySet<string>,
): boolean {
  // Sem unidade conhecida não há o que restringir: vale o plano da clínica.
  if (!minhas.length) return true;
  return minhas.some((id) => !semClub.has(id));
}

/** As unidades que ficaram de fora. Erro de leitura (coluna ainda ausente)
 *  vale "nenhuma": é o comportamento de antes desta regra. */
export async function unidadesSemClub(supabase: any, ownerId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("clinic_units")
    .select("id")
    .eq("owner_id", ownerId)
    .eq("club_ativo", false);
  if (error) return new Set();
  return new Set(((data ?? []) as any[]).map((u) => String(u.id)));
}

/** Os recursos do consultório com o Club desligado para quem só trabalha em
 *  unidade que não participa. Administrador não é restringido: ele não tem
 *  unidade própria. */
export async function recursosDoMembro(
  supabase: any,
  pessoa: { ownerId: string; userId: string; isAdmin: boolean; unitId: string | null },
  recursos: RecursosDoConsultorio,
): Promise<RecursosDoConsultorio> {
  if (!recursos.club || pessoa.isAdmin) return recursos;
  const [semClub, vinculos] = await Promise.all([
    unidadesSemClub(supabase, pessoa.ownerId),
    supabase
      .from("clinic_member_units")
      .select("unit_id, clinic_members!inner(user_id)")
      .eq("owner_id", pessoa.ownerId)
      .eq("clinic_members.user_id", pessoa.userId),
  ]);
  // Não deu para saber todas as unidades da pessoa: melhor mostrar do que
  // esconder o Club de quem também atende onde ele existe.
  if (!semClub.size || vinculos.error) return recursos;
  const minhas = ((vinculos.data ?? []) as any[]).map((v) => String(v.unit_id));
  if (pessoa.unitId) minhas.push(pessoa.unitId);
  return clubParaAsUnidades(minhas, semClub) ? recursos : { ...recursos, club: false };
}

/** Barra a ação do Club em paciente de unidade que não participa. */
export async function exigirPacienteComClub(
  supabase: any,
  ownerId: string,
  patientId: string,
): Promise<void> {
  const [semClub, ficha] = await Promise.all([
    unidadesSemClub(supabase, ownerId),
    supabase
      .from("patients")
      .select("unit_id")
      .eq("id", patientId)
      .eq("owner_id", ownerId)
      .maybeSingle(),
  ]);
  if (ficha.data?.unit_id && semClub.has(String(ficha.data.unit_id)))
    throw new Error("O NÓS Club não funciona na unidade deste paciente.");
}
