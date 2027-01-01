// O reaviso da dúvida, com banco e push. A regra está em
// `reaviso-da-duvida.ts`; aqui só se lê, se reserva e se avisa.

import { pushToOwner } from "./push.ts";
import {
  deveReavisar,
  MAXIMO_DE_REAVISOS,
  noHorarioDeAtendimento,
  textoDoReaviso,
} from "./reaviso-da-duvida.ts";

/**
 * Reavisa as dúvidas que ninguém respondeu. Devolve quantos avisos saíram.
 *
 * Nunca levanta: roda dentro da rotina de minuto em minuto, e um aviso que
 * falha não pode derrubar o resto dela.
 */
export async function reavisarDuvidas(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  ownerId: string,
  minutos: number | null | undefined,
  agora: Date,
): Promise<number> {
  if (!minutos || minutos <= 0) return 0;
  // Fora do horário nem consulta o banco: nada sairia.
  if (!noHorarioDeAtendimento(agora)) return 0;
  try {
    const desde = new Date(agora.getTime() - 24 * 60 * 60_000).toISOString();
    const { data, error } = await supabase
      .from("ai_agent_sessions")
      .select(
        "id, conversation_id, contact_name, duvida_pendente_em, duvida_reavisos, duvida_reaviso_em, equipe_falou_em",
      )
      .eq("owner_id", ownerId)
      .not("duvida_pendente", "is", null)
      .gte("duvida_pendente_em", desde)
      .lt("duvida_reavisos", MAXIMO_DE_REAVISOS)
      .limit(50);
    if (error) throw new Error(error.message);

    let enviados = 0;
    // deno-lint-ignore no-explicit-any
    for (const s of (data ?? []) as any[]) {
      const reavisos = Number(s.duvida_reavisos ?? 0);
      const deve = deveReavisar(
        {
          pendenteEm: s.duvida_pendente_em,
          reavisos,
          ultimoReavisoEm: s.duvida_reaviso_em,
          equipeFalouEm: s.equipe_falou_em,
        },
        agora,
        minutos,
      );
      if (!deve) continue;
      // Reserva ANTES de avisar, e só se o contador ainda é o que foi lido:
      // duas rodadas ao mesmo tempo não mandam o mesmo aviso duas vezes.
      const { data: reservado } = await supabase
        .from("ai_agent_sessions")
        .update({ duvida_reavisos: reavisos + 1, duvida_reaviso_em: agora.toISOString() })
        .eq("id", s.id)
        .eq("duvida_reavisos", reavisos)
        .select("id");
      if (!reservado?.length) continue;
      await pushToOwner(
        supabase,
        ownerId,
        "luna_duvida",
        {
          ...textoDoReaviso(
            s.contact_name,
            s.duvida_pendente_em,
            agora,
            reavisos + 1 >= MAXIMO_DE_REAVISOS,
          ),
          url: "/atendimentos/chat",
          soDaConversa: s.conversation_id,
        },
        {},
      );
      enviados++;
    }
    return enviados;
  } catch (e) {
    console.warn("[reaviso] não rodou:", e instanceof Error ? e.message : e);
    return 0;
  }
}
