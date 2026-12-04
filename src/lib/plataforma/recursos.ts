// O que o plano do consultório liga no site. A regra é a mesma das Edge
// Functions: vem de `supabase/functions/_shared/plano-do-consultorio.ts`,
// importada daqui para não existir uma segunda versão.
import { menusOcultosValidos, type RecursosDoConsultorio } from "@/lib/auth/niveis-de-acesso";
import {
  consultorioParado,
  semIaPorque,
  type FichaDoPlano,
} from "../../../supabase/functions/_shared/plano-do-consultorio";

export { consultorioParado, semIaPorque, type FichaDoPlano };

export interface FichaDoSite extends FichaDoPlano {
  club_ligado: boolean | null;
  menus_ocultos?: string[] | null;
}

/** Sem ficha (consultório de antes das fichas), tudo continua ligado: não se
 *  tira nada de ninguém por falta de cadastro. */
export function recursosDaFicha(ficha: FichaDoSite | null, agora: Date): RecursosDoConsultorio {
  if (!ficha) return { ia: true, club: true };
  return {
    ia: semIaPorque(ficha) === null,
    club: !!ficha.club_ligado,
    ocultos: menusOcultosValidos(ficha.menus_ocultos),
  };
}

/** A ficha de quem está logado, pela própria sessão (a regra de leitura de
 *  `clinicas` deixa cada consultório ler a sua). `null` se não há ou falhou. */
export async function lerFichaDoSite(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tabela nova, fora do types.ts do Lovable
  supabase: any,
  ownerId: string,
): Promise<FichaDoSite | null> {
  const { data, error } = await supabase
    .from("clinicas")
    .select("situacao, club_ligado, menus_ocultos")
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error) return null;
  return (data as FichaDoSite | null) ?? null;
}
