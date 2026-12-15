/* eslint-disable @typescript-eslint/no-explicit-any -- tabelas novas, fora de types.ts */
import { createServerFn } from "@tanstack/react-start";
import { exigeAtendimentos } from "@/lib/auth/area.middleware";

/**
 * A conferência da Leitura da conversa: as fichas gravadas e, para cada uma,
 * a conversa que ela leu. É com esta tela que 30 fichas são conferidas contra
 * as conversas antes de a ficha passar a mandar em mais coisas.
 */
export interface FichaNaLista {
  id: string;
  fone: string;
  nome: string;
  lidaAte: string;
  criadaEm: string;
  marcas: string[];
  modelo: string | null;
  tokensEntrada: number | null;
  tokensSaida: number | null;
  ficha: any;
}

export interface MensagemDaConferencia {
  id: string;
  fromMe: boolean;
  texto: string;
  em: string;
}

function soAdministrador(context: { isAdmin?: boolean; emVisita?: boolean }) {
  if (!context.isAdmin && !context.emVisita)
    throw new Error("A conferência das leituras é só para o administrador.");
}

export const listarFichas = createServerFn({ method: "GET" })
  .middleware([exigeAtendimentos])
  .handler(async ({ context }): Promise<FichaNaLista[]> => {
    soAdministrador(context as any);
    const supabase: any = context.supabase;
    const { data, error } = await supabase
      .from("conversa_fichas")
      .select(
        "id, fone, crm_contact_id, lida_ate, created_at, marcas, modelo, tokens_entrada, tokens_saida, ficha",
      )
      .eq("owner_id", context.ownerId)
      .order("created_at", { ascending: false })
      .limit(80);
    if (error) throw new Error(error.message);
    const contatos = [...new Set((data ?? []).map((f: any) => f.crm_contact_id).filter(Boolean))];
    const nomes = new Map<string, string>();
    if (contatos.length) {
      const { data: cts } = await supabase
        .from("wa_contacts")
        .select("crm_contact_id, name, nome_definido")
        .eq("owner_id", context.ownerId)
        .in("crm_contact_id", contatos);
      for (const c of cts ?? [])
        nomes.set(String(c.crm_contact_id), c.nome_definido || c.name || "");
    }
    return (data ?? []).map((f: any) => ({
      id: String(f.id),
      fone: String(f.fone),
      nome: nomes.get(String(f.crm_contact_id)) || f.fone,
      lidaAte: String(f.lida_ate),
      criadaEm: String(f.created_at),
      marcas: f.marcas ?? [],
      modelo: f.modelo ?? null,
      tokensEntrada: f.tokens_entrada ?? null,
      tokensSaida: f.tokens_saida ?? null,
      ficha: f.ficha,
    }));
  });

/** A conversa como estava quando a ficha foi gravada (até `lidaAte`). */
export const conversaDaFicha = createServerFn({ method: "GET" })
  .middleware([exigeAtendimentos])
  .inputValidator((input: { id: string }) => {
    if (!input?.id) throw new Error("Ficha inválida.");
    return { id: String(input.id) };
  })
  .handler(async ({ data, context }): Promise<MensagemDaConferencia[]> => {
    soAdministrador(context as any);
    const supabase: any = context.supabase;
    const { data: f, error } = await supabase
      .from("conversa_fichas")
      .select("conversation_id, crm_contact_id, lida_ate")
      .eq("owner_id", context.ownerId)
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!f) throw new Error("Ficha não encontrada.");
    const { data: msgs, error: e2 } = await supabase
      .from("wa_messages")
      .select("id, from_me, body, transcricao, tem_anexo, sent_at")
      .eq("owner_id", context.ownerId)
      .eq("crm_conversation_id", f.conversation_id)
      .lte("sent_at", f.lida_ate)
      .order("sent_at", { ascending: false })
      .limit(70);
    if (e2) throw new Error(e2.message);
    return [...(msgs ?? [])].reverse().map((m: any) => ({
      id: String(m.id),
      fromMe: !!m.from_me,
      texto: m.transcricao
        ? `[áudio] ${m.transcricao}`
        : String(m.body ?? "").trim() || (m.tem_anexo ? "[anexo]" : ""),
      em: String(m.sent_at),
    }));
  });
