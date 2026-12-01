/* eslint-disable @typescript-eslint/no-explicit-any --
   escreve em financial_transactions com o cliente de serviço (ver abaixo). */
import { createServerFn } from "@tanstack/react-start";
import { exigeArea } from "@/lib/auth/area.middleware";
import { clienteAdmin } from "@/lib/auth/cliente-admin";
import { comoGravar, ehForma, recusaDoPagamento } from "@/lib/agenda/forma-de-pagamento";

/**
 * Receber de um paciente sem entrar no Financeiro.
 *
 * ── Por que existe ──────────────────────────────────────────────────────
 *
 * A recepção recebe dinheiro todo dia e não tem a área financeira. Os botões
 * "Receber" (ficha do paciente) e "Registrar recebimento" (Início) levavam para
 * `/recebimentos`, que ela não abre: o pagamento ficava sem registro.
 *
 * ── O que ela enxerga ───────────────────────────────────────────────────
 *
 * Só o que precisa para dar baixa: as cobranças EM ABERTO daquele paciente
 * (descrição, valor, vencimento). Nada de caixa, contas, despesas ou o que já
 * foi pago. Por isso a leitura e a escrita passam pelo cliente de serviço, com
 * `owner_id` explícito — a trava do banco na área financeira continua valendo
 * para todo o resto.
 */
const exigeAgenda = exigeArea("agenda");

export interface CobrancaEmAberto {
  id: string;
  descricao: string;
  valor: number;
  vencimento: string;
  atrasada: boolean;
}

export interface PacienteParaReceber {
  id: string;
  nome: string;
  telefone: string | null;
}

const hojeNoBrasil = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

const ehData = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ""));

/** Busca de paciente pelo nome, para o botão do Início. */
export const buscarPacientesParaReceber = createServerFn({ method: "GET" })
  .middleware([exigeAgenda])
  .inputValidator((input: { termo: string }) => ({
    termo: String(input?.termo ?? "")
      .trim()
      .slice(0, 80),
  }))
  .handler(async ({ data, context }): Promise<PacienteParaReceber[]> => {
    if (data.termo.length < 2) return [];
    // Pela sessão: quem vê quais pacientes continua sendo regra do banco.
    const supabase: any = context.supabase;
    const { data: linhas, error } = await supabase
      .from("patients")
      .select("id, name, phone")
      .eq("owner_id", context.ownerId)
      .ilike("name", `%${data.termo.replace(/[%_]/g, " ")}%`)
      .order("name")
      .limit(8);
    if (error) throw new Error(error.message);
    return (linhas ?? []).map((p: any) => ({
      id: String(p.id),
      nome: String(p.name ?? ""),
      telefone: p.phone ?? null,
    }));
  });

/** As cobranças em aberto de UM paciente. */
export const cobrancasEmAbertoDoPaciente = createServerFn({ method: "GET" })
  .middleware([exigeAgenda])
  .inputValidator((input: { patientId: string }) => {
    if (!input?.patientId) throw new Error("Paciente inválido.");
    return { patientId: String(input.patientId) };
  })
  .handler(async ({ data, context }): Promise<CobrancaEmAberto[]> => {
    const supabase = await clienteAdmin();
    const { data: linhas, error } = await supabase
      .from("financial_transactions")
      .select("id, description, amount, due_date, status")
      .eq("owner_id", context.ownerId)
      .eq("patient_id", data.patientId)
      .eq("type", "receivable")
      .in("status", ["pending", "overdue"])
      .order("due_date", { ascending: true })
      .limit(30);
    if (error) throw new Error(error.message);
    const hoje = hojeNoBrasil();
    return (linhas ?? []).map((t: any) => ({
      id: String(t.id),
      descricao: String(t.description ?? "Cobrança"),
      valor: Number(t.amount ?? 0),
      vencimento: String(t.due_date),
      atrasada: String(t.due_date) < hoje,
    }));
  });

/**
 * Registra que o paciente pagou.
 *
 * Com `cobrancaId`: dá baixa naquela cobrança em aberto (valor cheio).
 * Sem: cria um recebimento novo, já recebido, no valor informado.
 */
export const receberDoPaciente = createServerFn({ method: "POST" })
  .middleware([exigeAgenda])
  .inputValidator(
    (input: {
      patientId: string;
      cobrancaId?: string | null;
      valor?: number | null;
      descricao?: string | null;
      pagoEm: string;
      forma?: string | null;
      parcelas?: number | null;
    }) => {
      if (!input?.patientId) throw new Error("Paciente inválido.");
      if (!ehData(input.pagoEm)) throw new Error("Informe a data do pagamento.");
      if (input.pagoEm > hojeNoBrasil())
        throw new Error("A data do pagamento não pode ser futura.");
      const recusa = recusaDoPagamento(input.forma ?? null, input.parcelas ?? null);
      if (recusa) throw new Error(recusa.mensagem);
      const valor = Math.round(Number(input.valor ?? 0) * 100) / 100;
      if (!input.cobrancaId && !(valor > 0)) throw new Error("Informe o valor recebido.");
      return {
        patientId: String(input.patientId),
        cobrancaId: input.cobrancaId ? String(input.cobrancaId) : null,
        valor,
        descricao: String(input.descricao ?? "")
          .trim()
          .slice(0, 160),
        pagoEm: input.pagoEm,
        forma: ehForma(input.forma) ? input.forma : null,
        parcelas: input.parcelas ?? null,
      };
    },
  )
  .handler(async ({ data, context }): Promise<{ ok: true; id: string; valor: number }> => {
    const supabase = await clienteAdmin();
    const { data: paciente, error: erroPaciente } = await supabase
      .from("patients")
      .select("id, name, unit_id")
      .eq("id", data.patientId)
      .eq("owner_id", context.ownerId)
      .maybeSingle();
    if (erroPaciente) throw new Error(erroPaciente.message);
    if (!paciente) throw new Error("Paciente não encontrado.");
    const pagamento = comoGravar(data.forma, data.parcelas);

    let id: string;
    let valor: number;
    if (data.cobrancaId) {
      // A baixa só anda se a cobrança for deste paciente e ainda estiver em
      // aberto: dois cliques (ou duas pessoas) não recebem a mesma duas vezes.
      const patch: Record<string, unknown> = { status: "paid", paid_date: data.pagoEm };
      if (pagamento.payment_method) patch.payment_method = pagamento.payment_method;
      if (pagamento.installment_total) patch.installment_total = pagamento.installment_total;
      const { data: baixada, error } = await supabase
        .from("financial_transactions")
        .update(patch)
        .eq("id", data.cobrancaId)
        .eq("owner_id", context.ownerId)
        .eq("patient_id", data.patientId)
        .eq("type", "receivable")
        .in("status", ["pending", "overdue"])
        .select("id, amount");
      if (error) throw new Error(error.message);
      if (!baixada?.length) throw new Error("Esta cobrança já foi recebida ou não existe mais.");
      id = String(baixada[0].id);
      valor = Number(baixada[0].amount ?? 0);
    } else {
      let unitId: string | null = context.unitId ?? paciente.unit_id ?? null;
      if (!unitId) {
        const { data: unidade } = await supabase
          .from("clinic_units")
          .select("id")
          .eq("owner_id", context.ownerId)
          .eq("active", true)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();
        unitId = unidade?.id ?? null;
      }
      if (!unitId) throw new Error("Cadastre uma unidade antes de registrar recebimentos.");
      const { createAppointmentReceivable } = await import("@/lib/finance/receivables.functions");
      const criado = await createAppointmentReceivable(supabase, context.ownerId, unitId, {
        amount: data.valor,
        description: data.descricao || `Recebimento · ${paciente.name}`,
        dueDate: data.pagoEm,
        patientId: paciente.id,
        professionalId: null,
        paidOn: data.pagoEm,
        pagamento,
      });
      if (!criado) throw new Error("Não foi possível registrar o recebimento.");
      id = criado;
      valor = data.valor;
    }

    // Os mesmos avisos de quando o financeiro marca como recebido. Nenhum deles
    // pode desfazer um pagamento que já foi gravado.
    try {
      const evento = { entityId: id, patientId: String(paciente.id), amount: valor };
      const { dispatchMetaCapiEvent } = await import("@/lib/integrations/meta-capi.server");
      await dispatchMetaCapiEvent(context.ownerId, "receivable.paid", evento);
      const { dispatchAutomationEvent } = await import("@/lib/atendimentos/automations.server");
      await dispatchAutomationEvent(context.ownerId, "receivable.paid", evento);
    } catch (e) {
      console.warn("[recebimento rápido] aviso não enviado:", e instanceof Error ? e.message : e);
    }
    return { ok: true, id, valor };
  });
