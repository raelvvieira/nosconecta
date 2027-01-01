/* eslint-disable @typescript-eslint/no-explicit-any --
   `locacoes` entra em types.ts só quando o Lovable regenerar. */
import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { clienteAdmin } from "@/lib/auth/cliente-admin";
import { exigeLocatario } from "@/lib/auth/locatario.middleware";
import { exigeArea } from "@/lib/auth/area.middleware";
import { clinicNowStamp } from "@/lib/date";
import { callEdgeFunction } from "@/lib/atendimentos/atendimentos.functions";
import { foneCanonico } from "../../../supabase/functions/_shared/inteligencia-do-lead.ts";
import {
  categoriaDaSala,
  ehTurno,
  horasEntre,
  janelaDoTurno,
  rotuloDoTurno,
  type TurnoId,
  mensagemDeConfirmacao,
  podeCancelar,
  recusaDoPedido,
  sobrepoe,
  totalDaLocacao,
  VALOR_HORA_PADRAO,
  type CategoriaDaSala,
} from "./regras";

const exigeAgendaDaArea = exigeArea("agenda");
/** O lado da CLÍNICA das locações: a agenda inteira, sem a parceira (ela vê
 *  a locação pelo lado de quem aluga). */
const exigeAgenda = createMiddleware({ type: "function" })
  .middleware([exigeAgendaDaArea])
  .server(async ({ next, context }) => {
    if ((context as { memberRole?: string | null }).memberRole === "dentist")
      throw new Error("Seu nível de acesso não inclui esta área.");
    return next();
  });

export interface SalaParaLocar {
  id: string;
  nome: string;
  categoria: CategoriaDaSala;
}

/** Um bloco de tempo ocupado. Só isto — nunca nome, procedimento ou paciente. */
export interface BlocoOcupado {
  roomId: string;
  inicio: string;
  fim: string;
  /** "mine" = reserva do próprio locatário; "other" = ocupado por outro motivo. */
  de: "mine" | "other";
}

export interface MinhaLocacao {
  id: string;
  roomId: string;
  sala: string;
  inicio: string;
  fim: string;
  status: "pending" | "approved" | "rejected" | "cancelled" | "completed";
  podeCancelar: boolean;
  paciente: string | null;
  /** "Por turno · Manhã" ou "Por hora". */
  tipo: string;
}

const dia = (s: string) => String(s ?? "").slice(0, 10);

/** Salas da unidade do locatário e preço da hora. */
export const salasDoLocatario = createServerFn({ method: "GET" })
  .middleware([exigeLocatario])
  .handler(async ({ context }): Promise<{ unidade: string; salas: SalaParaLocar[] }> => {
    const adm = await clienteAdmin();
    const [{ data: salas }, { data: unidade }] = await Promise.all([
      adm
        .from("clinic_chairs")
        .select("id, name")
        .eq("owner_id", context.ownerId)
        .eq("unit_id", context.unitId)
        .eq("active", true)
        .order("name"),
      adm
        .from("clinic_units")
        .select("name")
        .eq("owner_id", context.ownerId)
        .eq("id", context.unitId)
        .maybeSingle(),
    ]);
    return {
      unidade: String(unidade?.name ?? ""),
      salas: ((salas ?? []) as any[]).map((s) => ({
        id: String(s.id),
        nome: String(s.name ?? "").trim(),
        categoria: categoriaDaSala(s.name),
      })),
    };
  });

/**
 * Quando cada sala está ocupada, entre duas datas. Atendimentos da clínica
 * aparecem como bloco sem identificação: o locatário descobre que a sala está
 * ocupada, e só isso.
 */
export const ocupacaoDasSalas = createServerFn({ method: "GET" })
  .middleware([exigeLocatario])
  .inputValidator((input: { de: string; ate: string }) => {
    const ok = /^\d{4}-\d{2}-\d{2}$/;
    if (!ok.test(String(input?.de)) || !ok.test(String(input?.ate)))
      throw new Error("Período inválido.");
    return { de: input.de, ate: input.ate };
  })
  .handler(async ({ data, context }): Promise<BlocoOcupado[]> => {
    const adm = await clienteAdmin();
    const [{ data: consultas }, { data: locs }, { data: reservas }] = await Promise.all([
      adm
        .from("appointments")
        .select("room_id, date, start_time, end_time")
        .eq("owner_id", context.ownerId)
        .eq("unit_id", context.unitId)
        .gte("date", data.de)
        .lte("date", data.ate)
        .neq("status", "cancelled")
        .not("room_id", "is", null),
      adm
        .from("locacoes")
        .select("room_id, inicio, fim, tenant_user_id")
        .eq("owner_id", context.ownerId)
        .eq("unit_id", context.unitId)
        .in("status", ["pending", "approved"])
        .gte("inicio", `${data.de}T00:00:00`)
        .lt("inicio", `${data.ate}T23:59:59`),
      // Cadeira reservada para alguém da equipe não está livre para locação.
      adm
        .from("blocked_times")
        .select("room_id, date, start_time, end_time")
        .eq("owner_id", context.ownerId)
        .eq("unit_id", context.unitId)
        .eq("tipo", "reserva")
        .gte("date", data.de)
        .lte("date", data.ate),
    ]);
    const blocos: BlocoOcupado[] = [];
    for (const a of [...(consultas ?? []), ...(reservas ?? [])] as any[]) {
      blocos.push({
        roomId: String(a.room_id),
        inicio: `${a.date}T${String(a.start_time).slice(0, 5)}`,
        fim: `${a.date}T${String(a.end_time).slice(0, 5)}`,
        de: "other",
      });
    }
    for (const l of (locs ?? []) as any[]) {
      blocos.push({
        roomId: String(l.room_id),
        inicio: String(l.inicio).slice(0, 16).replace(" ", "T"),
        fim: String(l.fim).slice(0, 16).replace(" ", "T"),
        de: l.tenant_user_id === context.userId ? "mine" : "other",
      });
    }
    return blocos;
  });

export const pedirLocacao = createServerFn({ method: "POST" })
  .middleware([exigeLocatario])
  .inputValidator(
    (input: {
      roomId: string;
      inicio: string;
      fim: string;
      observacao?: string;
      pacienteId?: string | null;
      /** Locar por turno: o horário sai do turno, e inicio/fim só trazem o dia. */
      turno?: string | null;
    }) => ({
      turno: ehTurno(input?.turno) ? (input.turno as TurnoId) : null,
      pacienteId: input?.pacienteId ? String(input.pacienteId) : null,
      roomId: String(input?.roomId ?? ""),
      inicio: String(input?.inicio ?? ""),
      fim: String(input?.fim ?? ""),
      observacao: String(input?.observacao ?? "")
        .trim()
        .slice(0, 300),
    }),
  )
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    // Por turno, o horário vem do turno (não do que a tela mandou).
    if (data.turno) {
      const j = janelaDoTurno(data.turno, dia(data.inicio));
      if (!j) throw new Error("Escolha o dia do turno.");
      data.inicio = j.inicio;
      data.fim = j.fim;
    }
    const recusa = recusaDoPedido(data.inicio, data.fim, clinicNowStamp());
    if (recusa) throw new Error(recusa);
    const adm = await clienteAdmin();
    // A sala tem de ser da unidade DO LOCATÁRIO — o id vindo da tela não vale
    // por si só.
    const { data: sala } = await adm
      .from("clinic_chairs")
      .select("id, name")
      .eq("id", data.roomId)
      .eq("owner_id", context.ownerId)
      .eq("unit_id", context.unitId)
      .eq("active", true)
      .maybeSingle();
    if (!sala) throw new Error("Sala não encontrada.");
    // Consulta marcada nessa sala no mesmo horário? (Locação contra locação o
    // próprio banco barra.)
    const { data: consultas } = await adm
      .from("appointments")
      .select("start_time, end_time")
      .eq("owner_id", context.ownerId)
      .eq("room_id", data.roomId)
      .eq("date", dia(data.inicio))
      .neq("status", "cancelled");
    const { data: reservas } = await adm
      .from("blocked_times")
      .select("start_time, end_time")
      .eq("owner_id", context.ownerId)
      .eq("room_id", data.roomId)
      .eq("tipo", "reserva")
      .eq("date", dia(data.inicio));
    for (const a of [...(consultas ?? []), ...(reservas ?? [])] as any[]) {
      if (
        sobrepoe(
          { inicio: data.inicio, fim: data.fim },
          {
            inicio: `${dia(data.inicio)}T${String(a.start_time).slice(0, 5)}`,
            fim: `${dia(data.inicio)}T${String(a.end_time).slice(0, 5)}`,
          },
        )
      )
        throw new Error("Esse horário já está ocupado nessa sala.");
    }
    // O paciente, se vier, tem de ser DESTE locatário.
    if (data.pacienteId) {
      const { data: pac } = await adm
        .from("locatario_pacientes")
        .select("id")
        .eq("id", data.pacienteId)
        .eq("owner_id", context.ownerId)
        .eq("tenant_user_id", context.userId)
        .eq("arquivado", false)
        .maybeSingle();
      if (!pac) throw new Error("Paciente não encontrado.");
    }
    const { data: criada, error } = await adm
      .from("locacoes")
      .insert({
        paciente_id: data.pacienteId,
        modo: data.turno ? "turno" : "hora",
        turno: data.turno,
        owner_id: context.ownerId,
        unit_id: context.unitId,
        room_id: data.roomId,
        tenant_user_id: context.userId,
        tenant_nome: context.tenantNome,
        inicio: data.inicio,
        fim: data.fim,
        observacao: data.observacao || null,
      })
      .select("id")
      .single();
    if (error) {
      if (error.code === "23P01") throw new Error("Esse horário já está ocupado nessa sala.");
      throw new Error(error.message);
    }
    // A clínica fica sabendo na hora: sino + pop-up em qualquer tela.
    const { avisarPedidoDeHorario } = await import("@/lib/notifications/pedidos-de-horario.server");
    await avisarPedidoDeHorario(context.ownerId, {
      quem: context.tenantNome,
      tipo: "locacao",
      dia: data.inicio,
      inicio: data.inicio.slice(11, 16),
      fim: data.fim.slice(11, 16),
      sala: (sala as any)?.name ?? null,
      unidade: context.unitId,
    });
    return { id: String(criada.id) };
  });

export const minhasLocacoes = createServerFn({ method: "GET" })
  .middleware([exigeLocatario])
  .handler(async ({ context }): Promise<MinhaLocacao[]> => {
    const adm = await clienteAdmin();
    const { data } = await adm
      .from("locacoes")
      .select(
        "id, room_id, inicio, fim, status, modo, turno, clinic_chairs(name), locatario_pacientes(nome)",
      )
      .eq("owner_id", context.ownerId)
      .eq("tenant_user_id", context.userId)
      .order("inicio", { ascending: false })
      .limit(100);
    const agora = clinicNowStamp();
    return ((data ?? []) as any[]).map((l) => {
      const inicio = String(l.inicio).slice(0, 16).replace(" ", "T");
      return {
        id: String(l.id),
        roomId: String(l.room_id),
        sala: String(l.clinic_chairs?.name ?? "").trim(),
        inicio,
        fim: String(l.fim).slice(0, 16).replace(" ", "T"),
        status: l.status,
        paciente: l.locatario_pacientes?.nome ?? null,
        tipo: l.modo === "turno" ? `Por turno · ${rotuloDoTurno(l.turno)}` : "Por hora",
        podeCancelar:
          (l.status === "pending" || l.status === "approved") && podeCancelar(inicio, agora),
      };
    });
  });

export const cancelarMinhaLocacao = createServerFn({ method: "POST" })
  .middleware([exigeLocatario])
  .inputValidator((input: { id: string }) => ({ id: String(input?.id ?? "") }))
  .handler(async ({ data, context }) => {
    const adm = await clienteAdmin();
    const { data: l } = await adm
      .from("locacoes")
      .select("id, inicio, status")
      .eq("id", data.id)
      .eq("owner_id", context.ownerId)
      .eq("tenant_user_id", context.userId)
      .maybeSingle();
    if (!l || !["pending", "approved"].includes(l.status))
      throw new Error("Reserva não encontrada.");
    const inicio = String(l.inicio).slice(0, 16).replace(" ", "T");
    if (!podeCancelar(inicio, clinicNowStamp()))
      throw new Error("O cancelamento é possível até 24 horas antes. Fale com a clínica.");
    const { error } = await adm
      .from("locacoes")
      .update({ status: "cancelled" })
      .eq("id", l.id)
      .eq("owner_id", context.ownerId)
      .eq("tenant_user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ── Equipe ───────────────────────────────────────────────────────────────

export interface LocacaoDaEquipe {
  id: string;
  sala: string;
  inicio: string;
  fim: string;
  status: MinhaLocacao["status"];
  locatario: string;
  observacao: string | null;
  horasReais: number | null;
  valorHora: number | null;
  total: number | null;
  valorHoraPadrao: number;
  paciente: string | null;
  /** "Por turno · Manhã" ou "Por hora": o que o locatário pediu. */
  tipo: string;
  modo: "hora" | "turno";
  cobranca: "hora" | "turno" | null;
  /** "Esteticista · CRBM 123": o que o locatário informou, se informou. */
  perfil: string | null;
}

export const listarLocacoes = createServerFn({ method: "GET" })
  .middleware([exigeAgenda])
  .handler(async ({ context }): Promise<LocacaoDaEquipe[]> => {
    const adm = await clienteAdmin();
    let q = adm
      .from("locacoes")
      .select(
        "id, unit_id, tenant_user_id, inicio, fim, status, modo, turno, cobranca, tenant_nome, observacao, horas_reais, valor_hora, total, clinic_chairs(name), clinic_units(preco_hora_locacao), locatario_pacientes(nome)",
      )
      .eq("owner_id", context.ownerId)
      .order("inicio", { ascending: false })
      .limit(200);
    // Quem não é administrador só vê a própria unidade.
    if (!context.isAdmin && context.unitId) q = q.eq("unit_id", context.unitId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const ids = [...new Set(((data ?? []) as any[]).map((l) => String(l.tenant_user_id)))];
    const { data: membros } = ids.length
      ? await adm
          .from("clinic_members")
          .select("user_id, profissao, registro_profissional")
          .eq("owner_id", context.ownerId)
          .in("user_id", ids)
      : { data: [] };
    const perfilDe = new Map<string, string>(
      ((membros ?? []) as any[]).map((m) => [
        String(m.user_id),
        [m.profissao, m.registro_profissional].filter(Boolean).join(" · "),
      ]),
    );
    return ((data ?? []) as any[]).map((l) => ({
      id: String(l.id),
      perfil: perfilDe.get(String(l.tenant_user_id)) || null,
      modo: l.modo === "turno" ? "turno" : "hora",
      cobranca: l.cobranca ?? null,
      tipo: l.modo === "turno" ? `Por turno · ${rotuloDoTurno(l.turno)}` : "Por hora",
      sala: String(l.clinic_chairs?.name ?? "").trim(),
      inicio: String(l.inicio).slice(0, 16).replace(" ", "T"),
      fim: String(l.fim).slice(0, 16).replace(" ", "T"),
      status: l.status,
      locatario: String(l.tenant_nome ?? ""),
      observacao: l.observacao ?? null,
      horasReais: l.horas_reais == null ? null : Number(l.horas_reais),
      valorHora: l.valor_hora == null ? null : Number(l.valor_hora),
      total: l.total == null ? null : Number(l.total),
      valorHoraPadrao: Number(l.clinic_units?.preco_hora_locacao ?? VALOR_HORA_PADRAO),
      paciente: l.locatario_pacientes?.nome ?? null,
    }));
  });

async function locacaoDaClinica(adm: any, context: any, id: string) {
  let q = adm.from("locacoes").select("*").eq("id", id).eq("owner_id", context.ownerId);
  if (!context.isAdmin && context.unitId) q = q.eq("unit_id", context.unitId);
  const { data } = await q.maybeSingle();
  if (!data) throw new Error("Locação não encontrada.");
  return data as any;
}

export const decidirLocacao = createServerFn({ method: "POST" })
  .middleware([exigeAgenda])
  .inputValidator((input: { id: string; aprovar: boolean }) => ({
    id: String(input?.id ?? ""),
    aprovar: !!input?.aprovar,
  }))
  .handler(async ({ data, context }) => {
    const adm = await clienteAdmin();
    const l = await locacaoDaClinica(adm, context, data.id);
    if (l.status !== "pending") throw new Error("Esta reserva já foi decidida.");
    const { error } = await adm
      .from("locacoes")
      .update({
        status: data.aprovar ? "approved" : "rejected",
        decidido_em: new Date().toISOString(),
        decidido_por: context.userId,
      })
      .eq("id", l.id)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    if (data.aprovar)
      await avisarPaciente(adm, context.ownerId, l).catch((e) =>
        console.warn("[locacao] aviso ao paciente não saiu:", e?.message ?? e),
      );
    return { ok: true as const };
  });

/**
 * Confirmação ao paciente do locatário, pelo WhatsApp do consultório — só se o
 * locatário aceitou no autocadastro, a reserva tem paciente com telefone e o
 * aviso ainda não saiu. Falhar aqui não desfaz a aprovação.
 */
async function avisarPaciente(adm: any, ownerId: string, l: any) {
  if (!l.paciente_id || l.aviso_enviado_em) return;
  const [{ data: membro }, { data: pac }, { data: clin }, { data: uni }] = await Promise.all([
    adm
      .from("clinic_members")
      .select("name, avisos_automaticos")
      .eq("user_id", l.tenant_user_id)
      .eq("owner_id", ownerId)
      .maybeSingle(),
    adm
      .from("locatario_pacientes")
      .select("nome, telefone")
      .eq("id", l.paciente_id)
      .eq("owner_id", ownerId)
      .maybeSingle(),
    adm.from("clinicas").select("nome").eq("owner_id", ownerId).maybeSingle(),
    adm
      .from("clinic_units")
      .select("name")
      .eq("id", l.unit_id)
      .eq("owner_id", ownerId)
      .maybeSingle(),
  ]);
  if (!membro?.avisos_automaticos || !pac) return;
  const fone = foneCanonico(pac.telefone);
  if (!fone) return;
  const texto = mensagemDeConfirmacao({
    paciente: String(pac.nome),
    locatario: String(membro.name || l.tenant_nome || "Profissional"),
    consultorio: String(clin?.nome || "consultório"),
    unidade: uni?.name ? String(uni.name).trim() : null,
    inicio: String(l.inicio).slice(0, 16).replace(" ", "T"),
    fim: String(l.fim).slice(0, 16).replace(" ", "T"),
  });
  await callEdgeFunction("wa-enviar", {
    ownerId,
    conversationId: `${fone}@s.whatsapp.net`,
    // Sai pelo número da unidade da sala.
    unidade: l.unit_id ?? null,
    content: texto,
    // Mensagem automática do sistema: não tira a conversa da assistente.
    assumir: false,
  });
  await adm
    .from("locacoes")
    .update({ aviso_enviado_em: new Date().toISOString() })
    .eq("id", l.id)
    .eq("owner_id", ownerId);
}

/**
 * Confirma que a locação aconteceu: grava as horas realmente usadas e o valor
 * da hora pago, e lança a receita "Locação" no financeiro — paga, sem
 * paciente, sem evento para a Meta. Mesmo gesto de confirmar um atendimento.
 */
export const concluirLocacao = createServerFn({ method: "POST" })
  .middleware([exigeAgenda])
  .inputValidator(
    (input: {
      id: string;
      cobranca: "hora" | "turno";
      /** Por hora: as horas realmente usadas e o valor da hora. */
      horasReais?: number;
      valorHora?: number;
      /** Por turno: o valor fechado do turno. */
      valorTurno?: number;
    }) => {
      const cobranca = input?.cobranca === "turno" ? "turno" : "hora";
      if (cobranca === "turno") {
        const valor = Number(input?.valorTurno);
        if (!(valor >= 0)) throw new Error("Informe o valor do turno.");
        return {
          id: String(input.id ?? ""),
          cobranca,
          valorTurno: valor,
          horasReais: null,
          valorHora: null,
        } as const;
      }
      const horas = Number(input?.horasReais);
      const valor = Number(input?.valorHora);
      if (!(horas > 0) || horas > 24) throw new Error("Informe as horas que foram usadas.");
      if (!(valor >= 0)) throw new Error("Informe o valor da hora.");
      return {
        id: String(input.id ?? ""),
        cobranca,
        horasReais: horas,
        valorHora: valor,
        valorTurno: null,
      } as const;
    },
  )
  .handler(async ({ data, context }) => {
    const adm = await clienteAdmin();
    const l = await locacaoDaClinica(adm, context, data.id);
    if (l.status === "completed") throw new Error("Esta locação já foi confirmada.");
    if (l.status !== "approved") throw new Error("Só dá para confirmar uma locação aprovada.");
    const total =
      data.cobranca === "turno"
        ? Math.round((data.valorTurno ?? 0) * 100) / 100
        : totalDaLocacao(data.horasReais ?? 0, data.valorHora ?? 0);
    const detalhe =
      data.cobranca === "turno"
        ? `turno ${rotuloDoTurno(l.turno) || ""}`.trim()
        : `${horasEntre(l.inicio.slice(0, 16).replace(" ", "T"), l.fim.slice(0, 16).replace(" ", "T"))}h reservadas, ${data.horasReais}h usadas`;

    // Categoria "Locação" (receita), criada na primeira vez.
    let { data: cat } = await adm
      .from("financial_categories")
      .select("id")
      .eq("owner_id", context.ownerId)
      .eq("type", "income")
      .eq("name", "Locação")
      .maybeSingle();
    if (!cat) {
      const { data: nova, error: ec } = await adm
        .from("financial_categories")
        .insert({ owner_id: context.ownerId, name: "Locação", type: "income" })
        .select("id")
        .single();
      if (ec) throw new Error(ec.message);
      cat = nova;
    }
    const hoje = clinicNowStamp().slice(0, 10);
    let transactionId: string | null = l.transaction_id ?? null;
    if (!transactionId && total > 0) {
      const { data: tx, error: et } = await adm
        .from("financial_transactions")
        .insert({
          owner_id: context.ownerId,
          unit_id: l.unit_id,
          type: "receivable",
          status: "paid",
          description: `Locação · ${l.tenant_nome || "Locatário"} · ${detalhe}`,
          amount: total,
          due_date: hoje,
          paid_date: hoje,
          patient_id: null,
          category_id: cat.id,
          source_type: "locacao",
          source_id: String(l.id),
        })
        .select("id")
        .single();
      if (et) throw new Error(et.message);
      transactionId = String(tx.id);
    }
    const { error } = await adm
      .from("locacoes")
      .update({
        status: "completed",
        cobranca: data.cobranca,
        horas_reais: data.horasReais,
        valor_hora: data.valorHora,
        total,
        transaction_id: transactionId,
        concluido_em: new Date().toISOString(),
      })
      .eq("id", l.id)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true as const, total };
  });

export const cancelarLocacaoDaEquipe = createServerFn({ method: "POST" })
  .middleware([exigeAgenda])
  .inputValidator((input: { id: string }) => ({ id: String(input?.id ?? "") }))
  .handler(async ({ data, context }) => {
    const adm = await clienteAdmin();
    const l = await locacaoDaClinica(adm, context, data.id);
    if (!["pending", "approved"].includes(l.status))
      throw new Error("Esta locação não pode mais ser cancelada.");
    const { error } = await adm
      .from("locacoes")
      .update({ status: "cancelled" })
      .eq("id", l.id)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ── Pacientes do locatário ───────────────────────────────────────────────

export interface PacienteDoLocatario {
  id: string;
  nome: string;
  telefone: string | null;
  email: string | null;
  nascimento: string | null;
  observacao: string | null;
}

const limpa = (v: unknown, max: number) => {
  const t = String(v ?? "")
    .trim()
    .slice(0, max);
  return t || null;
};

/** Só os pacientes DESTE locatário: o filtro é pelo login dele, nunca pelo que
 *  veio da tela. */
export const listarMeusPacientes = createServerFn({ method: "GET" })
  .middleware([exigeLocatario])
  .handler(async ({ context }): Promise<PacienteDoLocatario[]> => {
    const adm = await clienteAdmin();
    const { data, error } = await adm
      .from("locatario_pacientes")
      .select("id, nome, telefone, email, nascimento, observacao")
      .eq("owner_id", context.ownerId)
      .eq("tenant_user_id", context.userId)
      .eq("arquivado", false)
      .order("nome")
      .limit(1000);
    if (error) throw new Error(error.message);
    return ((data ?? []) as any[]).map((p) => ({
      id: String(p.id),
      nome: String(p.nome),
      telefone: p.telefone ?? null,
      email: p.email ?? null,
      nascimento: p.nascimento ?? null,
      observacao: p.observacao ?? null,
    }));
  });

const validaPaciente = (input: {
  id?: string;
  nome: string;
  telefone?: string | null;
  email?: string | null;
  nascimento?: string | null;
  observacao?: string | null;
}) => {
  const nome = limpa(input?.nome, 120);
  if (!nome) throw new Error("Informe o nome do paciente.");
  const nasc = limpa(input?.nascimento, 10);
  if (nasc && !/^\d{4}-\d{2}-\d{2}$/.test(nasc)) throw new Error("Data de nascimento inválida.");
  return {
    id: input?.id ? String(input.id) : null,
    nome,
    telefone: limpa(input?.telefone, 30),
    email: limpa(input?.email, 120),
    nascimento: nasc,
    observacao: limpa(input?.observacao, 500),
  };
};

export const salvarMeuPaciente = createServerFn({ method: "POST" })
  .middleware([exigeLocatario])
  .inputValidator(validaPaciente)
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    const adm = await clienteAdmin();
    const campos = {
      nome: data.nome,
      telefone: data.telefone,
      email: data.email,
      nascimento: data.nascimento,
      observacao: data.observacao,
      updated_at: new Date().toISOString(),
    };
    if (data.id) {
      const { error } = await adm
        .from("locatario_pacientes")
        .update(campos)
        .eq("id", data.id)
        .eq("owner_id", context.ownerId)
        .eq("tenant_user_id", context.userId);
      if (error) throw new Error(error.message);
      return { id: data.id };
    }
    const { data: criado, error } = await adm
      .from("locatario_pacientes")
      .insert({
        ...campos,
        owner_id: context.ownerId,
        unit_id: context.unitId,
        tenant_user_id: context.userId,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: String(criado.id) };
  });

export const arquivarMeuPaciente = createServerFn({ method: "POST" })
  .middleware([exigeLocatario])
  .inputValidator((input: { id: string }) => ({ id: String(input?.id ?? "") }))
  .handler(async ({ data, context }) => {
    const adm = await clienteAdmin();
    const { error } = await adm
      .from("locatario_pacientes")
      .update({ arquivado: true, updated_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("owner_id", context.ownerId)
      .eq("tenant_user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ── A clínica vê os pacientes dos locatários ─────────────────────────────

export interface PacienteDeLocatarioParaEquipe extends PacienteDoLocatario {
  locatario: string;
  /** Mesmo telefone de um paciente da clínica: provável mesma pessoa. */
  tambemDaClinica: boolean;
}

const soDigitos = (t: string | null | undefined) => String(t ?? "").replace(/\D/g, "");

export const listarPacientesDosLocatarios = createServerFn({ method: "GET" })
  .middleware([exigeAgenda])
  .handler(async ({ context }): Promise<PacienteDeLocatarioParaEquipe[]> => {
    const adm = await clienteAdmin();
    let q = adm
      .from("locatario_pacientes")
      .select("id, unit_id, tenant_user_id, nome, telefone, email, nascimento, observacao")
      .eq("owner_id", context.ownerId)
      .eq("arquivado", false)
      .order("nome")
      .limit(1000);
    if (!context.isAdmin && context.unitId) q = q.eq("unit_id", context.unitId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as any[];
    if (linhas.length === 0) return [];

    // Quem é o locatário de cada um.
    const ids = [...new Set(linhas.map((l) => l.tenant_user_id))];
    const { data: membros } = await adm
      .from("clinic_members")
      .select("user_id, name")
      .eq("owner_id", context.ownerId)
      .in("user_id", ids);
    const nomeDe = new Map<string, string>(
      ((membros ?? []) as any[]).map((m) => [String(m.user_id), String(m.name ?? "")]),
    );

    // Provável mesma pessoa: telefone igual ao de um paciente da clínica.
    const fones = new Set(
      linhas.map((l) => soDigitos(l.telefone).slice(-8)).filter((f) => f.length === 8),
    );
    const iguais = new Set<string>();
    if (fones.size > 0) {
      const { data: pac } = await adm
        .from("patients")
        .select("phone")
        .eq("owner_id", context.ownerId)
        .not("phone", "is", null)
        .limit(20000);
      for (const p of (pac ?? []) as any[]) {
        const f = soDigitos(p.phone).slice(-8);
        if (fones.has(f)) iguais.add(f);
      }
    }
    return linhas.map((l) => ({
      id: String(l.id),
      nome: String(l.nome),
      telefone: l.telefone ?? null,
      email: l.email ?? null,
      nascimento: l.nascimento ?? null,
      observacao: l.observacao ?? null,
      locatario: nomeDe.get(String(l.tenant_user_id)) || "Locatário",
      tambemDaClinica: iguais.has(soDigitos(l.telefone).slice(-8)),
    }));
  });

/** A atividade do locatário e o registro profissional (CRO, CRBM, CREFITO…),
 *  ambos opcionais: nem todo locatário é dentista. */
export const salvarMeuPerfil = createServerFn({ method: "POST" })
  .middleware([exigeLocatario])
  .inputValidator(
    (input: { profissao?: string | null; registro?: string | null; avisos?: boolean }) => ({
      avisos: input?.avisos === true,
      profissao: limpa(input?.profissao, 80),
      registro: limpa(input?.registro, 60),
    }),
  )
  .handler(async ({ data, context }) => {
    const adm = await clienteAdmin();
    const { error } = await adm
      .from("clinic_members")
      .update({
        profissao: data.profissao,
        registro_profissional: data.registro,
        avisos_automaticos: data.avisos,
      })
      .eq("user_id", context.userId)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ── Prontuário dos pacientes do locatário ────────────────────────────────

export interface RegistroDeProntuario {
  id: string;
  data: string;
  texto: string;
}

const registrosDe = (rows: any[]): RegistroDeProntuario[] =>
  rows.map((r) => ({ id: String(r.id), data: String(r.data), texto: String(r.texto) }));

export const listarMeuProntuario = createServerFn({ method: "GET" })
  .middleware([exigeLocatario])
  .inputValidator((input: { pacienteId: string }) => ({
    pacienteId: String(input?.pacienteId ?? ""),
  }))
  .handler(async ({ data, context }): Promise<RegistroDeProntuario[]> => {
    const adm = await clienteAdmin();
    const { data: rows, error } = await adm
      .from("locatario_prontuario")
      .select("id, data, texto")
      .eq("owner_id", context.ownerId)
      .eq("tenant_user_id", context.userId)
      .eq("paciente_id", data.pacienteId)
      .order("data", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return registrosDe(rows ?? []);
  });

export const adicionarAoMeuProntuario = createServerFn({ method: "POST" })
  .middleware([exigeLocatario])
  .inputValidator((input: { pacienteId: string; texto: string; data?: string }) => {
    const texto = String(input?.texto ?? "")
      .trim()
      .slice(0, 5000);
    if (!texto) throw new Error("Escreva o registro.");
    const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(input?.data)) ? String(input.data) : null;
    return { pacienteId: String(input?.pacienteId ?? ""), texto, data: dia };
  })
  .handler(async ({ data, context }) => {
    const adm = await clienteAdmin();
    // O paciente tem de ser DESTE locatário.
    const { data: pac } = await adm
      .from("locatario_pacientes")
      .select("id")
      .eq("id", data.pacienteId)
      .eq("owner_id", context.ownerId)
      .eq("tenant_user_id", context.userId)
      .maybeSingle();
    if (!pac) throw new Error("Paciente não encontrado.");
    const { error } = await adm.from("locatario_prontuario").insert({
      owner_id: context.ownerId,
      unit_id: context.unitId,
      tenant_user_id: context.userId,
      paciente_id: data.pacienteId,
      texto: data.texto,
      ...(data.data ? { data: data.data } : {}),
    });
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

/** A clínica lê o prontuário dos pacientes dos locatários. */
export const listarProntuarioParaEquipe = createServerFn({ method: "GET" })
  .middleware([exigeAgenda])
  .inputValidator((input: { pacienteId: string }) => ({
    pacienteId: String(input?.pacienteId ?? ""),
  }))
  .handler(async ({ data, context }): Promise<RegistroDeProntuario[]> => {
    const adm = await clienteAdmin();
    let q = adm
      .from("locatario_prontuario")
      .select("id, data, texto")
      .eq("owner_id", context.ownerId)
      .eq("paciente_id", data.pacienteId)
      .order("data", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500);
    if (!context.isAdmin && context.unitId) q = q.eq("unit_id", context.unitId);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return registrosDe(rows ?? []);
  });
