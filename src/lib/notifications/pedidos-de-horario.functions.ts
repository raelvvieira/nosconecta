/* eslint-disable @typescript-eslint/no-explicit-any -- cliente sem tipos gerados */
import { createServerFn } from "@tanstack/react-start";
import { exigeArea } from "@/lib/auth/area.middleware";

export interface PedidoDeHorarioNovo {
  id: string;
  title: string;
  body: string | null;
  url: string | null;
  createdAt: string;
}

/** Pedidos de horário ainda não vistos (últimos 7 dias), para o pop-up. */
export const pedidosDeHorarioNovos = createServerFn({ method: "GET" })
  .middleware([exigeArea("agenda")])
  .handler(async ({ context }): Promise<PedidoDeHorarioNovo[]> => {
    // Quem aprova é a clínica; a parceira não recebe este aviso.
    if (context.memberRole === "dentist") return [];
    const desde = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const { data, error } = await (context.supabase as any)
      .from("clinic_notifications")
      .select("id, title, body, url, created_at")
      .eq("owner_id", context.ownerId)
      .eq("kind", "pedido_horario")
      .is("read_at", null)
      .gte("created_at", desde)
      .order("created_at", { ascending: false })
      .limit(10);
    if (error) return [];
    return (data ?? []).map((r: any) => ({
      id: String(r.id),
      title: String(r.title ?? ""),
      body: r.body ?? null,
      url: r.url ?? null,
      createdAt: String(r.created_at),
    }));
  });

/** "Vi": o pedido sai do pop-up (continua no sino, já lido). */
export const marcarPedidoVisto = createServerFn({ method: "POST" })
  .middleware([exigeArea("agenda")])
  .inputValidator((input: { ids: string[] }) => ({
    ids: (input?.ids ?? []).map(String).slice(0, 50),
  }))
  .handler(async ({ data, context }) => {
    if (!data.ids.length) return { ok: true as const };
    const { error } = await (context.supabase as any)
      .from("clinic_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("owner_id", context.ownerId)
      .in("id", data.ids);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
