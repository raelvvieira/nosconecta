// Conectar e desconectar o WhatsApp na Evolution própria.
//
// ── O que isto tira da frente de quem usa ───────────────────────────────
//
// Sem esta função, conectar exige abrir o painel da Evolution e digitar a API
// key — uma chave de 64 caracteres que dá controle total do WhatsApp da
// clínica. Pedir isso a quem só quer ligar o telefone é errado por dois
// motivos: é difícil, e espalha a chave por telas e áreas de transferência.
//
// Aqui a chave mora no ambiente do Supabase e nunca sai dele. A tela chama
// esta função; esta função chama a Evolution.
//
// ── E o campo de número também some ─────────────────────────────────────
//
// O caminho antigo, pelo CRM, pedia o número antes de gerar o QR. A Evolution
// não precisa: quem escaneia É o número, e ela descobre qual é na conexão.
// Um campo a menos para errar.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { evolutionFetch, unidadesDaClinica } from "../_shared/evolution-api.ts";
import { soOSistema } from "../_shared/so-o-sistema.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);
// A leitura dos segredos e a chamada em si moram em `_shared/evolution-api.ts`:
// o envio de mensagem também fala com a Evolution, e duas cópias da mesma
// coisa divergem em silêncio.
const evolution = evolutionFetch;

/**
 * A instância desta clínica — ou desta UNIDADE —, criando uma se ainda não
 * houver.
 *
 * O nome sai do id do dono (e da unidade), não de um campo na tela: nome de
 * instância é detalhe de infraestrutura, e pedir para alguém inventar um só
 * criaria chance de duas clínicas escolherem o mesmo.
 *
 * ── Uma por unidade (28/12) ─────────────────────────────────────────────
 *
 * Sem unidade, ou com a principal: o número de sempre — a instância da
 * principal ou a sem unidade mais antiga. Nenhuma clínica que já está
 * conectada muda de instância.
 *
 * Outra unidade: a instância marcada com ela, criada na primeira vez com a
 * marca já gravada. É a marca que faz as conversas dela não caírem nas da
 * principal (ver `_shared/conversa-por-numero.ts`).
 */
async function instanciaDoDono(
  ownerId: string,
  unidade: string | null = null,
  // Olhar o estado não cria nada: só abrir a tela de Conexão não pode deixar
  // uma instância nova esperando QR na Evolution.
  criar = true,
): Promise<string | null> {
  const [{ data: linhas }, { principal, todas }] = await Promise.all([
    supabase
      .from("wa_instances")
      .select("instance_name, unit_id")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: true }),
    unidadesDaClinica(supabase, ownerId),
  ]);
  const existentes = (linhas ?? []) as { instance_name: string; unit_id: string | null }[];
  const daUnidade = unidade && unidade !== principal ? unidade : null;

  if (daUnidade) {
    if (!todas.includes(daUnidade)) throw new Error("Essa unidade não é desta clínica.");
    const ja = existentes.find((l) => l.unit_id === daUnidade);
    if (ja) return ja.instance_name;
  } else {
    const ja =
      existentes.find((l) => principal && l.unit_id === principal) ??
      existentes.find((l) => !l.unit_id);
    if (ja) return ja.instance_name;
  }

  if (!criar) return null;

  // O id inteiro: com só os 8 primeiros caracteres, dois consultórios podiam
  // cair no mesmo nome, e o `upsert` abaixo entregaria a conexão de um para o
  // outro. Quem já tem instância (a NÓS) segue com o nome antigo, lido acima.
  const nome = daUnidade ? `nos-${ownerId}-${daUnidade}` : `nos-${ownerId}`;
  await evolution("/instance/create", {
    method: "POST",
    body: JSON.stringify({
      instanceName: nome,
      integration: "WHATSAPP-BAILEYS",
      qrcode: true,
      // O número de uma unidade nasce pedindo o histórico do aparelho: as
      // conversas antigas dele são de onde sai o que a unidade já pratica —
      // preços, condições, horários. O webhook guarda sem responder ninguém.
      ...(daUnidade ? { syncFullHistory: true } : {}),
    }),
  }).catch((e) => {
    // "already in use" não é erro aqui: significa que a instância existe na
    // Evolution mas não estava registrada deste lado. Registrar resolve.
    if (!/already|exists|in use/i.test(String(e?.message ?? ""))) throw e;
  });

  await supabase.from("wa_instances").upsert(
    {
      owner_id: ownerId,
      instance_name: nome,
      status: "connecting",
      unit_id: daUnidade ?? principal ?? null,
    },
    { onConflict: "instance_name" },
  );
  return nome;
}

const ESTADOS: Record<string, "open" | "connecting" | "close"> = {
  open: "open",
  connecting: "connecting",
  close: "close",
};

async function situacao(ownerId: string, unidade: string | null) {
  const nome = await instanciaDoDono(ownerId, unidade, !unidade);
  if (!nome) {
    return {
      ok: true,
      instancia: null,
      estado: "close",
      telefone: null,
      conectadoEm: null,
      ultimoEvento: null,
    };
  }
  const json = await evolution(`/instance/connectionState/${encodeURIComponent(nome)}`).catch(
    () => null,
  );
  const bruto = String(json?.instance?.state ?? json?.state ?? "").toLowerCase();
  const estado = ESTADOS[bruto] ?? "close";

  const { data: linha } = await supabase
    .from("wa_instances")
    .select("phone_e164, connected_at, last_event_at")
    .eq("instance_name", nome)
    .maybeSingle();

  // A tabela é atualizada pelo webhook; aqui a Evolution é a fonte da hora.
  // Divergir por alguns segundos é normal, e o estado que vale é o dela.
  await supabase
    .from("wa_instances")
    .update({ status: estado, updated_at: new Date().toISOString() })
    .eq("instance_name", nome);

  return {
    ok: true,
    instancia: nome,
    estado,
    telefone: linha?.phone_e164 ?? null,
    conectadoEm: linha?.connected_at ?? null,
    ultimoEvento: linha?.last_event_at ?? null,
  };
}

/**
 * O QR para escanear.
 *
 * O QR da Evolution expira em cerca de 40 segundos, e ela gera um novo a cada
 * chamada — por isso a tela repete esta chamada enquanto espera. Não há estado
 * a guardar deste lado.
 */
async function qrcode(ownerId: string, unidade: string | null) {
  const nome = await instanciaDoDono(ownerId, unidade);
  if (!nome) throw new Error("Sem instância para esta unidade.");

  const estadoAtual = await evolution(
    `/instance/connectionState/${encodeURIComponent(nome)}`,
  ).catch(() => null);
  const bruto = String(estadoAtual?.instance?.state ?? "").toLowerCase();
  // Já conectado não gera QR: pedir um faria a Evolution derrubar a sessão
  // que está funcionando para começar outra.
  if (ESTADOS[bruto] === "open") return { ok: true, estado: "open", qr: null, instancia: nome };

  const json = await evolution(`/instance/connect/${encodeURIComponent(nome)}`);
  const base64 = json?.base64 ?? json?.qrcode?.base64 ?? null;
  return {
    ok: true,
    estado: "connecting",
    instancia: nome,
    // Já no formato que a tag <img> aceita, para a tela não ter que adivinhar
    // se veio com ou sem o prefixo.
    qr: base64
      ? String(base64).startsWith("data:")
        ? base64
        : `data:image/png;base64,${base64}`
      : null,
    // O código de pareamento, para quem prefere digitar a escanear.
    codigo: json?.pairingCode ?? null,
  };
}

async function desconectar(ownerId: string, unidade: string | null) {
  const nome = await instanciaDoDono(ownerId, unidade);
  if (!nome) throw new Error("Sem instância para esta unidade.");
  await evolution(`/instance/logout/${encodeURIComponent(nome)}`, { method: "DELETE" });
  await supabase
    .from("wa_instances")
    .update({
      status: "close",
      // Desconectar de propósito uma unidade devolve os envios dela ao número
      // principal: sem telefone, ela volta a ser "sem número próprio".
      ...(unidade ? { phone_e164: null } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("instance_name", nome);
  return { ok: true, estado: "close" };
}

/**
 * Reiniciar a conexão sem desconectar o número.
 *
 * Quando a Evolution fica "conectada" mas para de entregar mensagens na hora
 * (chegam em lote, com horas de atraso), reiniciar a instância costuma
 * destravar sem precisar ler o QR de novo. A sessão do WhatsApp continua: só
 * o processo da instância recomeça.
 *
 * O método muda entre versões da Evolution (POST nas novas, PUT nas antigas):
 * tenta um e, se a rota não existir, o outro.
 */
async function reiniciar(ownerId: string, unidade: string | null) {
  const nome = await instanciaDoDono(ownerId, unidade);
  if (!nome) throw new Error("Sem instância para esta unidade.");
  const caminho = `/instance/restart/${encodeURIComponent(nome)}`;
  try {
    await evolution(caminho, { method: "POST" });
  } catch (e) {
    const status = (e as { status?: number })?.status;
    if (status !== 404 && status !== 405) throw e;
    await evolution(caminho, { method: "PUT" });
  }
  // Dá um respiro para a instância subir antes de perguntar o estado.
  await new Promise((r) => setTimeout(r, 4_000));
  return { ...(await situacao(ownerId, unidade)), reiniciada: true };
}

Deno.serve(async (req) => {
  const barrado = soOSistema(req);
  if (barrado) return barrado;
  try {
    const body = await req.json().catch(() => ({}));
    const ownerId = String(body?.ownerId ?? "");
    const action = String(body?.action ?? "");
    // Sem unidade: o número principal, como sempre. Ver `instanciaDoDono`.
    const unidade = body?.unidade ? String(body.unidade) : null;
    if (!ownerId || !action) {
      return Response.json({ error: "ownerId e action são obrigatórios" }, { status: 400 });
    }

    if (action === "status") return Response.json(await situacao(ownerId, unidade));
    if (action === "qrcode") return Response.json(await qrcode(ownerId, unidade));
    if (action === "desconectar") return Response.json(await desconectar(ownerId, unidade));
    if (action === "reiniciar") return Response.json(await reiniciar(ownerId, unidade));
    return Response.json({ error: `ação desconhecida: ${action}` }, { status: 400 });
  } catch (e) {
    console.error("[wa-conexao]", e);
    return Response.json(
      { error: e instanceof Error ? e.message : "Falha ao falar com a Evolution." },
      { status: 500 },
    );
  }
});
