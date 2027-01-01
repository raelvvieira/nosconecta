// Recupera mensagens que não chegaram ao espelho.
//
// ── Por que existe ───────────────────────────────────────────────────────
//
// O espelho só é alimentado pelo webhook. Quando a conexão do WhatsApp fica
// "aberta" mas para de entregar as mensagens recebidas (aconteceu em
// 29–30/11: o dia inteiro só com as enviadas), nada avisa e nada recupera — o
// que chegou no celular nunca aparece no sistema.
//
// Esta função pergunta à Evolution quais mensagens ela guardou nas últimas N
// horas e grava no espelho as que faltam. Só o espelho: não avisa, não aciona
// a assistente nem as automações — são mensagens antigas, e responder agora a
// algo de ontem seria pior do que não responder.
//
// Só o sistema chama (chave de serviço). Sempre do `ownerId` informado.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { evolutionFetch, marcadorDaInstancia } from "../_shared/evolution-api.ts";
import { gravarMensagemEspelhada } from "../_shared/espelho-evolution.ts";
import { mensagemDoEvento } from "../_shared/evolution-mapear.ts";
import { soOSistema } from "../_shared/so-o-sistema.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const POR_PAGINA = 100;
const MAX_PAGINAS = 60;
const TEMPO_MAXIMO_MS = 45_000;

/** A Evolution devolve `{ messages: { records } }` (v2) ou a lista direto. */
function registros(resposta: any): any[] {
  if (Array.isArray(resposta)) return resposta;
  if (Array.isArray(resposta?.messages?.records)) return resposta.messages.records;
  if (Array.isArray(resposta?.messages)) return resposta.messages;
  if (Array.isArray(resposta?.records)) return resposta.records;
  return [];
}

function instante(m: any): number {
  const n = Number(m?.messageTimestamp);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n < 10_000_000_000 ? n * 1000 : n;
}

/** Todos os números abertos da clínica: cada unidade pode ter o seu (01/01). */
async function ressincronizarTodos(ownerId: string, horas: number, simular: boolean) {
  const { data, error } = await supabase
    .from("wa_instances")
    .select("instance_name")
    .eq("owner_id", ownerId)
    .eq("status", "open");
  if (error) throw new Error(error.message);
  const nomes = (data ?? []).map((l: any) => String(l.instance_name));
  if (!nomes.length) return { ok: false, motivo: "nenhuma conexão aberta" };
  const partes = await Promise.all(
    nomes.map((nome: string) => ressincronizar(ownerId, nome, horas, simular)),
  );
  const soma = (campo: "encontradas" | "jaTinha" | "gravadas" | "recebidas" | "falhas") =>
    partes.reduce((total, p) => total + p[campo], 0);
  return {
    ok: true,
    horas,
    simular,
    encontradas: soma("encontradas"),
    jaTinha: soma("jaTinha"),
    gravadas: soma("gravadas"),
    recebidas: soma("recebidas"),
    falhas: soma("falhas"),
    incompleto: partes.some((p) => p.incompleto),
    numeros: partes,
  };
}

async function ressincronizar(ownerId: string, instancia: string, horas: number, simular: boolean) {
  const { marcar, unidade } = await marcadorDaInstancia(supabase, ownerId, instancia);
  const desde = Date.now() - horas * 3_600_000;
  const comeco = Date.now();

  let encontradas = 0;
  let gravadas = 0;
  let recebidas = 0;
  let jaTinha = 0;
  let falhas = 0;
  let incompleto = false;
  let maisAntiga: number | null = null;

  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    if (Date.now() - comeco > TEMPO_MAXIMO_MS) {
      incompleto = true;
      break;
    }
    const resposta = await evolutionFetch(
      `/chat/findMessages/${encodeURIComponent(instancia)}`,
      {
        method: "POST",
        body: JSON.stringify({
          where: {
            messageTimestamp: {
              gte: new Date(desde).toISOString(),
              lte: new Date().toISOString(),
            },
          },
          page: pagina,
          offset: POR_PAGINA,
        }),
      },
      30_000,
    );
    const lote = registros(resposta).filter((r) => {
      const t = instante(r);
      // Sem data não dá para dizer que é do período: fica de fora.
      return t >= desde;
    });
    const bruto = registros(resposta).length;
    if (bruto === 0) break;
    encontradas += lote.length;

    // Quais destas o espelho já tem.
    const ids = lote.map((r) => String(r?.key?.id ?? "")).filter(Boolean);
    const tem = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabase
        .from("wa_messages")
        .select("crm_message_id")
        .eq("owner_id", ownerId)
        .in("crm_message_id", ids.slice(i, i + 200));
      if (error) throw new Error(`espelho: ${error.message}`);
      for (const l of data ?? []) tem.add(String(l.crm_message_id));
    }

    for (const r of lote) {
      const t = instante(r);
      if (maisAntiga === null || t < maisAntiga) maisAntiga = t;
      const m = mensagemDoEvento(r);
      if (!m) continue;
      if (tem.has(m.crmMessageId)) {
        jaTinha++;
        continue;
      }
      if (!m.fromMe) recebidas++;
      if (simular) {
        gravadas++;
        continue;
      }
      try {
        await gravarMensagemEspelhada(supabase, ownerId, m, r, marcar, unidade);
        gravadas++;
      } catch (e) {
        falhas++;
        console.warn("[wa-ressincronizar]", e instanceof Error ? e.message : e);
      }
    }
    if (bruto < POR_PAGINA) break;
  }

  return {
    ok: true,
    instancia,
    horas,
    simular,
    encontradas,
    jaTinha,
    /** Com `simular`, quantas SERIAM gravadas. */
    gravadas,
    /** Das gravadas, quantas são mensagens recebidas (de pacientes). */
    recebidas,
    falhas,
    incompleto,
    maisAntiga: maisAntiga ? new Date(maisAntiga).toISOString() : null,
  };
}

Deno.serve(async (req) => {
  const recusa = soOSistema(req);
  if (recusa) return recusa;
  try {
    const body = (await req.json().catch(() => ({}))) as {
      ownerId?: string;
      horas?: number;
      simular?: boolean;
    };
    if (!body.ownerId) {
      return Response.json({ error: "ownerId é obrigatório" }, { status: 400 });
    }
    const horas = Math.min(168, Math.max(1, Number(body.horas) || 48));
    return Response.json(
      await ressincronizarTodos(String(body.ownerId), horas, body.simular === true),
    );
  } catch (e) {
    console.error("[wa-ressincronizar]", e instanceof Error ? e.message : e);
    return Response.json(
      { ok: false, motivo: e instanceof Error ? e.message : "falhou" },
      { status: 200 },
    );
  }
});
