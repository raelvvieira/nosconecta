import { createServerFn } from "@tanstack/react-start";
import { exigeAgenteIa } from "@/lib/auth/area.middleware";
import {
  CASOS_INICIAIS,
  conferirResposta,
  type FalaDoTeste,
  type PublicoDoTeste,
} from "../../../supabase/functions/_shared/banco-de-testes.ts";

/**
 * Versões do manual e banco de testes da assistente.
 *
 * Tudo aqui é do administrador: o manual decide o que a IA fala com paciente,
 * e voltar uma versão ou rodar um rascunho é mexer nele.
 */

function soAdmin(context: { isAdmin?: boolean }) {
  if (!context.isAdmin) throw new Error("Só o administrador mexe no manual e nos testes.");
}

async function simular(body: Record<string, unknown>): Promise<any> {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY ausentes");
  const res = await fetch(`${url}/functions/v1/ai-playbook`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${serviceKey}` },
    body: JSON.stringify({ ...body, action: "simular" }),
    signal: AbortSignal.timeout(120_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error ?? `Falha ao simular (${res.status})`);
  return json;
}

// ── Versões do manual ─────────────────────────────────────────────────────

export interface VersaoDoManual {
  id: string;
  titulo: string;
  tamanho: number;
  criadaEm: string;
}

export const listarVersoesDoManual = createServerFn({ method: "GET" })
  .middleware([exigeAgenteIa])
  .handler(async ({ context }): Promise<VersaoDoManual[]> => {
    soAdmin(context);
    const supabase: any = context.supabase;
    const { data, error } = await supabase
      .from("ai_manual_versoes")
      .select("id, titulo, tamanho, created_at")
      .eq("owner_id", context.ownerId)
      .order("created_at", { ascending: false })
      .limit(40);
    if (error) throw new Error(error.message);
    return (data ?? []).map((v: any) => ({
      id: String(v.id),
      titulo: String(v.titulo ?? ""),
      tamanho: Number(v.tamanho ?? 0),
      criadaEm: String(v.created_at),
    }));
  });

/** Põe uma versão antiga de volta no ar. O gatilho do banco guarda esta
 *  volta como versão nova, então dá para desfazer a volta também. */
export const voltarVersaoDoManual = createServerFn({ method: "POST" })
  .middleware([exigeAgenteIa])
  .inputValidator((input: { id: string }) => {
    if (!input?.id) throw new Error("Escolha a versão.");
    return input;
  })
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    soAdmin(context);
    const supabase: any = context.supabase;
    const { data: versao, error } = await supabase
      .from("ai_manual_versoes")
      .select("texto")
      .eq("owner_id", context.ownerId)
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!versao?.texto) throw new Error("Versão não encontrada.");
    const { error: erroAoGravar } = await supabase
      .from("ai_agents")
      .update({ instrucao_base: versao.texto, updated_at: new Date().toISOString() })
      .eq("owner_id", context.ownerId);
    if (erroAoGravar) throw new Error(erroAoGravar.message);
    return { ok: true };
  });

// ── Banco de testes ───────────────────────────────────────────────────────

export interface ResultadoDoTeste {
  resposta: string;
  respondeu: boolean;
  falhas: string[];
  em: string;
}

export interface TesteDaAssistente {
  id: string;
  titulo: string;
  historico: FalaDoTeste[];
  mensagem: string;
  publico: PublicoDoTeste;
  deveConter: string[];
  naoPodeConter: string[];
  /** A última rodada com o manual no ar, e a de antes dela para comparar. */
  atual: ResultadoDoTeste | null;
  anterior: ResultadoDoTeste | null;
  /** A última rodada com um rascunho, se foi depois da última no ar. */
  rascunho: ResultadoDoTeste | null;
}

function resultadoDoBanco(r: any): ResultadoDoTeste {
  return {
    resposta: String(r.resposta ?? ""),
    respondeu: !!r.respondeu,
    falhas: Array.isArray(r.falhas) ? r.falhas.map(String) : [],
    em: String(r.created_at),
  };
}

export const listarTestes = createServerFn({ method: "GET" })
  .middleware([exigeAgenteIa])
  .handler(async ({ context }): Promise<TesteDaAssistente[]> => {
    soAdmin(context);
    const supabase: any = context.supabase;
    const { data: testes, error } = await supabase
      .from("ai_testes")
      .select("*")
      .eq("owner_id", context.ownerId)
      .order("ordem", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    const { data: resultados, error: erroDosResultados } = await supabase
      .from("ai_teste_resultados")
      .select("teste_id, manual, resposta, respondeu, falhas, created_at")
      .eq("owner_id", context.ownerId)
      .order("created_at", { ascending: false })
      .limit(600);
    if (erroDosResultados) throw new Error(erroDosResultados.message);

    return (testes ?? []).map((t: any) => {
      const dele = (resultados ?? []).filter((r: any) => r.teste_id === t.id);
      const noAr = dele.filter((r: any) => r.manual === "atual");
      const emRascunho = dele.find((r: any) => r.manual === "rascunho");
      return {
        id: String(t.id),
        titulo: String(t.titulo ?? ""),
        historico: Array.isArray(t.historico) ? t.historico : [],
        mensagem: String(t.mensagem ?? ""),
        publico: (t.publico ?? "atendimento") as PublicoDoTeste,
        deveConter: Array.isArray(t.deve_conter) ? t.deve_conter : [],
        naoPodeConter: Array.isArray(t.nao_pode_conter) ? t.nao_pode_conter : [],
        atual: noAr[0] ? resultadoDoBanco(noAr[0]) : null,
        anterior: noAr[1] ? resultadoDoBanco(noAr[1]) : null,
        rascunho: emRascunho ? resultadoDoBanco(emRascunho) : null,
      };
    });
  });

/** Cria os casos de partida. Só os que ainda não existem, pelo título. */
export const criarTestesIniciais = createServerFn({ method: "POST" })
  .middleware([exigeAgenteIa])
  .handler(async ({ context }): Promise<{ criados: number }> => {
    soAdmin(context);
    const supabase: any = context.supabase;
    const { data: existentes, error } = await supabase
      .from("ai_testes")
      .select("titulo")
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    const ja = new Set((existentes ?? []).map((t: any) => String(t.titulo)));
    const novos = CASOS_INICIAIS.filter((c) => !ja.has(c.titulo)).map((c, i) => ({
      owner_id: context.ownerId,
      titulo: c.titulo,
      historico: c.historico,
      mensagem: c.mensagem,
      publico: c.publico,
      deve_conter: c.deveConter,
      nao_pode_conter: c.naoPodeConter,
      ordem: ja.size + i,
    }));
    if (novos.length) {
      const { error: erroAoCriar } = await supabase.from("ai_testes").insert(novos);
      if (erroAoCriar) throw new Error(erroAoCriar.message);
    }
    return { criados: novos.length };
  });

export const salvarTeste = createServerFn({ method: "POST" })
  .middleware([exigeAgenteIa])
  .inputValidator(
    (input: {
      id?: string;
      titulo: string;
      historico: FalaDoTeste[];
      mensagem: string;
      publico?: PublicoDoTeste;
      deveConter: string[];
      naoPodeConter: string[];
    }) => {
      if (!input.titulo?.trim()) throw new Error("Dê um nome ao teste.");
      if (!input.mensagem?.trim()) throw new Error("Escreva a mensagem do paciente.");
      return input;
    },
  )
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    soAdmin(context);
    const supabase: any = context.supabase;
    const campos = {
      owner_id: context.ownerId,
      titulo: data.titulo.trim().slice(0, 120),
      historico: (data.historico ?? []).slice(-20),
      mensagem: data.mensagem.trim().slice(0, 2000),
      publico: data.publico ?? "atendimento",
      deve_conter: (data.deveConter ?? []).slice(0, 20),
      nao_pode_conter: (data.naoPodeConter ?? []).slice(0, 30),
      updated_at: new Date().toISOString(),
    };
    if (data.id) {
      const { error } = await supabase
        .from("ai_testes")
        .update(campos)
        .eq("owner_id", context.ownerId)
        .eq("id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id };
    }
    const { data: criado, error } = await supabase
      .from("ai_testes")
      .insert({ ...campos, ordem: 1000 })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: String(criado.id) };
  });

export const excluirTeste = createServerFn({ method: "POST" })
  .middleware([exigeAgenteIa])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    soAdmin(context);
    const supabase: any = context.supabase;
    const { error } = await supabase
      .from("ai_testes")
      .delete()
      .eq("owner_id", context.ownerId)
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Roda UM caso. A tela chama um por vez: cada caso é uma chamada ao modelo, e
 * rodar o banco inteiro numa requisição só estouraria o tempo do servidor.
 *
 * Com `rascunho`, a simulação usa aquele texto no lugar do manual gravado.
 * Nada vai para paciente e nada muda no manual.
 */
export const rodarTeste = createServerFn({ method: "POST" })
  .middleware([exigeAgenteIa])
  .inputValidator((input: { id: string; rascunho?: string }) => {
    if (!input?.id) throw new Error("Escolha o teste.");
    return input;
  })
  .handler(async ({ data, context }): Promise<ResultadoDoTeste> => {
    soAdmin(context);
    const supabase: any = context.supabase;
    const { data: teste, error } = await supabase
      .from("ai_testes")
      .select("*")
      .eq("owner_id", context.ownerId)
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!teste) throw new Error("Teste não encontrado.");

    const comRascunho = !!data.rascunho?.trim();
    const json = await simular({
      ownerId: context.ownerId,
      texto: teste.mensagem,
      historico: Array.isArray(teste.historico) ? teste.historico : [],
      publico: teste.publico,
      manual: comRascunho ? data.rascunho : undefined,
    });
    const resposta = (json.enviados ?? [])
      .map((e: any) => String(e?.texto ?? ""))
      .filter(Boolean)
      .join("\n");
    const respondeu = !!json.respondeu;
    const falhas = conferirResposta(
      {
        deveConter: Array.isArray(teste.deve_conter) ? teste.deve_conter : [],
        naoPodeConter: Array.isArray(teste.nao_pode_conter) ? teste.nao_pode_conter : [],
      },
      resposta,
      respondeu,
      json.motivo ?? null,
    );
    const linha = {
      owner_id: context.ownerId,
      teste_id: teste.id,
      manual: comRascunho ? "rascunho" : "atual",
      resposta,
      respondeu,
      motivo: json.motivo ?? null,
      falhas,
    };
    const { data: gravado, error: erroAoGravar } = await supabase
      .from("ai_teste_resultados")
      .insert(linha)
      .select("created_at")
      .single();
    if (erroAoGravar) throw new Error(erroAoGravar.message);
    return { resposta, respondeu, falhas, em: String(gravado.created_at) };
  });
