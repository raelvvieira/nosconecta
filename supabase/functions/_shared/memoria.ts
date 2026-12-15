// A Memória do cliente: o que já se sabe desta pessoa, lido da última ficha
// da Leitura da conversa. Entra na instrução da Luna antes de ela responder,
// para ela não perguntar de novo o que a pessoa já contou nem esquecer o que
// ficou combinado.
//
// Só fatos com evidência conferida, e nunca os sensíveis (saúde, dinheiro,
// família): a ficha marca cada fato, e os marcados não saem daqui.

import { foneCanonico } from "./inteligencia-do-lead.ts";
import { fichaGuardada, type Ficha } from "./leitura-da-conversa.ts";

// deno-lint-ignore no-explicit-any
type Supabase = any;

/** O bloco da instrução. Vazio quando não há nada que valha dizer. */
export function secaoDaMemoria(f: Ficha | null): string {
  if (!f) return "";
  const linhas: string[] = [];
  if (f.resumo) linhas.push(`- Até aqui: ${f.resumo}`);
  if (f.intencao?.texto) linhas.push(`- Quer: ${f.intencao.texto}`);
  if (f.produto_de_interesse) linhas.push(`- Interesse: ${f.produto_de_interesse}`);
  if (f.objecao_declarada?.texto)
    linhas.push(`- Objeção que ela disse: ${f.objecao_declarada.texto}`);
  if (f.pendencia_aberta)
    linhas.push(
      `- Ficou pendente (${f.pendencia_aberta.de_quem === "da_empresa" ? "da clínica" : "dela"}): ${f.pendencia_aberta.texto}`,
    );
  if (f.pediu_pausa) {
    const r = f.pediu_pausa.retorno_em;
    const dia =
      r && /^\d{4}-\d{2}-\d{2}$/.test(r) ? ` (combinado: ${r.slice(8, 10)}/${r.slice(5, 7)})` : "";
    linhas.push(`- Pediu um tempo: ${f.pediu_pausa.prazo || "sem prazo"}${dia}`);
  }
  for (const fato of (f.fatos_novos ?? []).filter((x) => !x.sensivel).slice(0, 6))
    linhas.push(`- Contou: ${fato.texto}`);
  if (!linhas.length) return "";
  return [
    "MEMÓRIA DESTA PESSOA (de conversas anteriores; use sem repetir perguntas já respondidas, e nunca diga que tem uma ficha):",
    ...linhas,
  ].join("\n");
}

/** A última ficha da pessoa, se a conta usa a Leitura da conversa. */
export async function memoriaDaPessoa(
  supabase: Supabase,
  ownerId: string,
  telefone: string | null | undefined,
): Promise<string> {
  try {
    const fone = foneCanonico(String(telefone ?? "").split("@")[0]);
    if (!fone) return "";
    const { data } = await supabase
      .from("conversa_fichas")
      .select("ficha")
      .eq("owner_id", ownerId)
      .eq("fone", fone)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return secaoDaMemoria(fichaGuardada(data?.ficha));
  } catch {
    // Sem memória a Luna responde como antes; nunca deixa de responder.
    return "";
  }
}
