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
  conferencia: "certa" | "errada" | null;
  conferenciaNota: string | null;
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
      conferencia: f.conferencia ?? null,
      conferenciaNota: f.conferencia_nota ?? null,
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

// ── A ficha de uma pessoa (chat e Pipeline) ────────────────────────────────

export interface FichaDaPessoa {
  ficha: any;
  lidaAte: string;
}

/** A ficha mais recente de uma pessoa, pelo telefone. `null` = ainda não lida. */
export const fichaDaPessoa = createServerFn({ method: "GET" })
  .middleware([exigeAtendimentos])
  .inputValidator((input: { telefone: string | null }) => ({
    telefone: String(input?.telefone ?? ""),
  }))
  .handler(async ({ data, context }): Promise<FichaDaPessoa | null> => {
    const { foneCanonico } =
      await import("../../../supabase/functions/_shared/inteligencia-do-lead.ts");
    const fone = foneCanonico(data.telefone.split("@")[0]);
    if (!fone) return null;
    const { data: f } = await (context.supabase as any)
      .from("conversa_fichas")
      .select("ficha, lida_ate")
      .eq("owner_id", context.ownerId)
      .eq("fone", fone)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return f ? { ficha: f.ficha, lidaAte: String(f.lida_ate) } : null;
  });

// ── A conferência humana ───────────────────────────────────────────────────

export const conferirFicha = createServerFn({ method: "POST" })
  .middleware([exigeAtendimentos])
  .inputValidator(
    (input: { id: string; conferencia: "certa" | "errada" | null; nota?: string }) => ({
      id: String(input?.id ?? ""),
      conferencia:
        input?.conferencia === "certa" || input?.conferencia === "errada"
          ? input.conferencia
          : null,
      nota:
        String(input?.nota ?? "")
          .trim()
          .slice(0, 500) || null,
    }),
  )
  .handler(async ({ data, context }) => {
    soAdministrador(context as any);
    const { error } = await (context.supabase as any)
      .from("conversa_fichas")
      .update({
        conferencia: data.conferencia,
        conferencia_nota: data.nota,
        conferida_em: data.conferencia ? new Date().toISOString() : null,
        conferida_por: data.conferencia ? ((context as any).userId ?? null) : null,
      })
      .eq("owner_id", context.ownerId)
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ── O painel ───────────────────────────────────────────────────────────────

export interface PainelDaLeitura {
  ligada: boolean;
  fichas: number;
  pessoas: number;
  marcadas: number;
  conferidas: { certas: number; erradas: number };
  tokensPorLeitura: number;
  silencios: { chave: string; n: number }[];
  falhas: { chave: string; n: number }[];
  desfechos: { chave: string; n: number }[];
  estagios: { chave: string; n: number }[];
  naoTemos: { texto: string; n: number }[];
  pediuParar: number;
  pediuHumano: number;
  pausas: number;
  pendenciasDaClinica: number;
  perguntas: { id: string; texto: string; sim: number; nao: number }[];
}

const contar = (lista: (string | null | undefined)[]) => {
  const m = new Map<string, number>();
  for (const x of lista) if (x) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].map(([chave, n]) => ({ chave, n })).sort((a, b) => b.n - a.n);
};

export const painelDaLeitura = createServerFn({ method: "GET" })
  .middleware([exigeAtendimentos])
  .inputValidator((input: { dias?: number } | undefined) => ({
    dias: Math.min(90, Math.max(1, Number(input?.dias) || 30)),
  }))
  .handler(async ({ data, context }): Promise<PainelDaLeitura> => {
    soAdministrador(context as any);
    const supabase: any = context.supabase;
    const desde = new Date(Date.now() - data.dias * 86_400_000).toISOString();
    const [{ data: linhas, error }, { data: clinica }] = await Promise.all([
      supabase
        .from("conversa_fichas")
        .select("fone, ficha, marcas, tokens_entrada, tokens_saida, conferencia, created_at")
        .eq("owner_id", context.ownerId)
        .gte("created_at", desde)
        .order("created_at", { ascending: false })
        .limit(3000),
      supabase
        .from("clinicas")
        .select("leitura_da_conversa, perguntas_da_leitura")
        .eq("owner_id", context.ownerId)
        .maybeSingle(),
    ]);
    if (error) throw new Error(error.message);
    const todas = (linhas ?? []) as any[];
    // A foto de cada pessoa é a ficha mais recente dela.
    const atual = new Map<string, any>();
    for (const l of todas) if (!atual.has(l.fone)) atual.set(l.fone, l.ficha);
    const fichas = [...atual.values()];
    const perguntas = (
      Array.isArray(clinica?.perguntas_da_leitura) ? clinica.perguntas_da_leitura : []
    ) as {
      id: string;
      texto: string;
    }[];
    const naoTemos = contar(fichas.map((f) => f?.pediu_algo_que_nao_temos?.texto?.toLowerCase?.()));
    const tokens = todas.reduce((s, l) => s + (l.tokens_entrada ?? 0) + (l.tokens_saida ?? 0), 0);
    return {
      ligada: !!clinica?.leitura_da_conversa,
      fichas: todas.length,
      pessoas: fichas.length,
      marcadas: todas.filter((l) => (l.marcas ?? []).length).length,
      conferidas: {
        certas: todas.filter((l) => l.conferencia === "certa").length,
        erradas: todas.filter((l) => l.conferencia === "errada").length,
      },
      tokensPorLeitura: todas.length ? Math.round(tokens / todas.length) : 0,
      silencios: contar(fichas.map((f) => f?.tipo_de_silencio)),
      falhas: contar(
        fichas.flatMap((f) => (f?.falha_do_atendimento ?? []).map((x: any) => x?.tipo)),
      ),
      desfechos: contar(fichas.map((f) => f?.desfecho?.valor)),
      estagios: contar(fichas.map((f) => f?.estagio)),
      naoTemos: naoTemos.slice(0, 8).map((x) => ({ texto: x.chave, n: x.n })),
      pediuParar: fichas.filter((f) => f?.pediu_para_parar?.valor === "sim").length,
      pediuHumano: fichas.filter((f) => f?.pediu_humano?.valor === "sim").length,
      pausas: fichas.filter((f) => f?.pediu_pausa).length,
      pendenciasDaClinica: fichas.filter((f) => f?.pendencia_aberta?.de_quem === "da_empresa")
        .length,
      perguntas: perguntas.map((q) => {
        const respostas = fichas.map(
          (f) => (f?.perguntas_do_dono ?? []).find((r: any) => r?.pergunta_id === q.id)?.resposta,
        );
        return {
          id: q.id,
          texto: q.texto,
          sim: respostas.filter((r) => r === "sim").length,
          nao: respostas.filter((r) => r === "nao").length,
        };
      }),
    };
  });

// ── Ajustes ────────────────────────────────────────────────────────────────

export const salvarAjustesDaLeitura = createServerFn({ method: "POST" })
  .middleware([exigeAtendimentos])
  .inputValidator((input: { ligada: boolean; perguntas: { id?: string; texto: string }[] }) => ({
    ligada: input?.ligada === true,
    perguntas: (input?.perguntas ?? [])
      .map((q, i) => ({
        id: String(q.id ?? "").trim() || `p${Date.now().toString(36)}${i}`,
        texto: String(q.texto ?? "")
          .trim()
          .slice(0, 200),
      }))
      .filter((q) => q.texto)
      .slice(0, 10),
  }))
  .handler(async ({ data, context }) => {
    soAdministrador(context as any);
    const { clienteAdmin } = await import("@/lib/auth/cliente-admin");
    const admin = await clienteAdmin();
    const { error } = await admin
      .from("clinicas")
      .update({ leitura_da_conversa: data.ligada, perguntas_da_leitura: data.perguntas })
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
