// Quem já está na estrutura nova da IA (15/12): Leitura da conversa, Memória,
// Alma, Recovery e Painel do dono.
//
// As rotinas antigas que fazem o mesmo trabalho consultam isto e ficam de
// fora nessas contas, para nada rodar em dobro:
//   - o Recovery Engine antigo (`agente-followup` e a sequência que nasce em
//     `atendimento.ts`) dá lugar ao Recovery novo (`recovery`);
//   - as Lições (`agente-licoes`) e o Olho de Deus (`olho-de-deus`) dão lugar
//     à Leitura da conversa e ao Painel do dono, que leem as mesmas conversas.

// deno-lint-ignore no-explicit-any
type Supabase = any;

async function chaves(supabase: Supabase, ownerId: string) {
  const { data } = await supabase
    .from("clinicas")
    .select("leitura_da_conversa, recovery_modo")
    .eq("owner_id", ownerId)
    .maybeSingle();
  return {
    leitura: !!data?.leitura_da_conversa,
    recovery: !!data?.recovery_modo && data.recovery_modo !== "desligado",
  };
}

/** O Recovery novo cuida desta conta (em sombra ou ligado). */
export async function usaRecoveryNovo(supabase: Supabase, ownerId: string): Promise<boolean> {
  try {
    return (await chaves(supabase, ownerId)).recovery;
  } catch {
    return false;
  }
}

/** A Leitura da conversa cuida desta conta. */
export async function usaLeituraNova(supabase: Supabase, ownerId: string): Promise<boolean> {
  try {
    return (await chaves(supabase, ownerId)).leitura;
  } catch {
    return false;
  }
}
