import { clienteAdmin } from "@/lib/auth/cliente-admin";
import { profissionalDoFinanceiro } from "./do-profissional";
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { localDateStr } from "@/lib/date";
import { mesCorrente } from "./mes";
import { resolveUnitId } from "@/lib/auth/resolve-unit";
import { exigeFinanceiro } from "@/lib/auth/area.middleware";

export type ReceivableStatus =
  | "all"
  | "received"
  | "pending"
  | "overdue"
  | "installments"
  | "recurring";

export interface ReceivableRow {
  id: string;
  description: string;
  amount: number;
  due_date: string;
  paid_date: string | null;
  status: "paid" | "pending" | "overdue" | "cancelled";
  effective_status: "paid" | "pending" | "overdue" | "cancelled";
  payment_method: string | null;
  category_id: string | null;
  category_name: string | null;
  account_id: string | null;
  account_name: string | null;
  patient_id: string | null;
  patient_name: string | null;
  professional_id: string | null;
  professional_name: string | null;
  installment_number: number | null;
  installment_total: number | null;
  is_recurring: boolean;
  recurrence_type: string | null;
}

export interface ReceivablesOverview {
  range: { from: string; to: string };
  kpis: {
    receivedInPeriod: { current: number; previous: number; deltaPct: number };
    toReceive: { total: number; count: number };
    overdue: { total: number; patients: number };
    averageTicket: number;
  };
  evolution: {
    period: string;
    received: number;
    expected: number;
    overdue: number;
    goal: number;
  }[];
  topProcedures: { id: string; name: string; value: number; pct: number }[];
  topDentists: { id: string; name: string; initials: string; value: number }[];
  defaulters: { id: string; name: string; value: number }[];
  recurringReceivables: {
    id: string;
    description: string;
    amount: number;
    recurrence_type: string | null;
    day_of_month: number | null;
  }[];
  transactions: ReceivableRow[];
  totalCount: number;
  accounts: { id: string; name: string; type: string; last_digits: string | null }[];
  categories: { id: string; name: string }[];
  patients: { id: string; name: string }[];
  professionals: { id: string; name: string }[];
}

function sb() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
  });
}

const todayStr = () => localDateStr();

/**
 * O intervalo da consulta.
 *
 * Sem `from`/`to`, o padrão é o MÊS CORRENTE inteiro. Era "os últimos 30 dias
 * corridos", que no dia 11 somava doze dias de um mês com onze do outro — e
 * nenhuma conta da clínica fecha assim: aluguel, condomínio, fatura do cartão,
 * DAS e pró-labore são todos mensais.
 *
 * As telas já mandam o intervalo resolvido; isto é a rede para quem chamar sem
 * parâmetro, e existe para que o padrão do servidor não contradiga o da tela.
 */
function resolveRange(from?: string, to?: string): { from: string; to: string } {
  if (from && to) return { from, to };
  const mes = mesCorrente(localDateStr());
  return { from: mes.de, to: mes.ate };
}

function previousRange(from: string, to: string): { from: string; to: string } {
  const f = new Date(from + "T00:00:00");
  const t = new Date(to + "T00:00:00");
  const days = Math.round((t.getTime() - f.getTime()) / 86400000) + 1;
  const prevTo = new Date(f);
  prevTo.setDate(prevTo.getDate() - 1);
  const prevFrom = new Date(prevTo);
  prevFrom.setDate(prevFrom.getDate() - (days - 1));
  return { from: localDateStr(prevFrom), to: localDateStr(prevTo) };
}

const variation = (current: number, previous: number) => ({
  current,
  previous,
  deltaPct: previous === 0 ? (current === 0 ? 0 : 100) : ((current - previous) / previous) * 100,
});

const initialsOf = (name: string) =>
  name
    .split(" ")
    .slice(0, 2)
    .map((p) => p[0] ?? "")
    .join("")
    .toUpperCase();

export const getReceivablesOverview = createServerFn({ method: "GET" })
  .inputValidator(
    (input: {
      unitId?: string;
      from?: string;
      to?: string;
      patient?: string;
      professional?: string;
      procedure?: string;
      account?: string;
      method?: string;
      status?: ReceivableStatus;
      q?: string;
    }) => ({
      unitId: input.unitId,
      from: input.from,
      to: input.to,
      patient: input.patient,
      professional: input.professional,
      procedure: input.procedure,
      account: input.account,
      method: input.method,
      status: (input.status ?? "all") as ReceivableStatus,
      q: input.q?.trim() || undefined,
    }),
  )
  .middleware([exigeFinanceiro])
  .handler(async ({ data, context }): Promise<ReceivablesOverview> => {
    // types.ts ainda não conhece unit_id/company_id opcional.
    const supabase: any = context.supabase;
    // Sócia da unidade: os totais são só os dela (ver `do-profissional`).
    const soDoProfissional = await profissionalDoFinanceiro(context);
    const ownerId = context.ownerId;
    // Conta/transação/paciente/profissional são por unidade; categoria não é.
    const unitId = context.isAdmin ? (data.unitId ?? null) : context.unitId;
    const cu = (q: any): any => (unitId ? q.eq("unit_id", unitId) : q);
    const range = resolveRange(data.from, data.to);
    const prev = previousRange(range.from, range.to);
    const today = todayStr();

    // Build evolution: last 12 months ending at range.to
    const toDate = new Date(range.to + "T00:00:00");
    const evoStart = new Date(toDate.getFullYear(), toDate.getMonth() - 11, 1);
    const evoStartStr = localDateStr(evoStart);
    const evoEnd = localDateStr(new Date(toDate.getFullYear(), toDate.getMonth() + 1, 0));

    let listQuery = cu(
      supabase
        .from("financial_transactions")
        .select(
          "id, description, amount, due_date, paid_date, status, payment_method, category_id, account_id, patient_id, professional_id, installment_number, installment_total, is_recurring, recurrence_type, financial_categories(name), financial_accounts(name,type,last_digits), patients(name), professionals(name)",
          { count: "exact" },
        )
        .eq("owner_id", ownerId)
        .eq("type", "receivable")
        .gte("due_date", range.from)
        .lte("due_date", range.to)
        .order("due_date", { ascending: false }),
    );

    if (data.patient) listQuery = listQuery.eq("patient_id", data.patient);
    if (data.professional) listQuery = listQuery.eq("professional_id", data.professional);
    if (data.procedure) listQuery = listQuery.eq("category_id", data.procedure);
    if (data.account) listQuery = listQuery.eq("account_id", data.account);
    if (data.method) listQuery = listQuery.eq("payment_method", data.method);
    if (data.q) listQuery = listQuery.ilike("description", `%${data.q}%`);

    const [
      listRes,
      paidCurRes,
      paidPrevRes,
      pendingFutureRes,
      overdueAllRes,
      evoRes,
      topProcRes,
      topProfRes,
      defaultersRes,
      recurringRes,
      accountsRes,
      categoriesRes,
      patientsRes,
      professionalsRes,
    ] = await Promise.all([
      listQuery.limit(500),
      cu(
        supabase
          .from("financial_transactions")
          .select("amount")
          .eq("owner_id", ownerId)
          .eq("type", "receivable")
          .eq("status", "paid")
          .gte("paid_date", range.from)
          .lte("paid_date", range.to),
      ),
      cu(
        supabase
          .from("financial_transactions")
          .select("amount")
          .eq("owner_id", ownerId)
          .eq("type", "receivable")
          .eq("status", "paid")
          .gte("paid_date", prev.from)
          .lte("paid_date", prev.to),
      ),
      // "A receber" é o que ainda vai vencer — não tem relação com o período
      // escolhido na tela, que termina hoje. Cruzar os dois deixava passar só
      // o que vence no próprio dia.
      cu(
        supabase
          .from("financial_transactions")
          .select("amount,due_date,status")
          .eq("owner_id", ownerId)
          .eq("type", "receivable")
          .in("status", ["pending", "overdue"])
          .gte("due_date", today),
      ),
      // Atraso é derivado (pendente e vencido): nada grava `status: 'overdue'`.
      cu(
        supabase
          .from("financial_transactions")
          .select("amount,patient_id,patients(name)")
          .eq("owner_id", ownerId)
          .eq("type", "receivable")
          .in("status", ["pending", "overdue"])
          .lt("due_date", today),
      ),
      // evolution 12 months: pull paid+pending+overdue with due_date OR paid_date in window
      cu(
        supabase
          .from("financial_transactions")
          .select("amount,due_date,paid_date,status")
          .eq("owner_id", ownerId)
          .eq("type", "receivable")
          .or(
            `and(status.eq.paid,paid_date.gte.${evoStartStr},paid_date.lte.${evoEnd}),and(status.in.(pending,overdue),due_date.gte.${evoStartStr},due_date.lte.${evoEnd})`,
          ),
      ),
      (await clienteAdmin()).rpc("finance_revenue_by_category", {
        p_professional_id: soDoProfissional,
        p_owner_id: ownerId,
        p_unit_id: unitId,
        p_from: range.from,
        p_to: range.to,
      }),
      (await clienteAdmin()).rpc("finance_revenue_by_professional", {
        p_professional_id: soDoProfissional,
        p_owner_id: ownerId,
        p_unit_id: unitId,
        p_from: range.from,
        p_to: range.to,
      }),
      cu(
        supabase
          .from("financial_transactions")
          .select("amount, patient_id, patients(name)")
          .eq("owner_id", ownerId)
          .eq("type", "receivable")
          .in("status", ["pending", "overdue"])
          .lt("due_date", today),
      ),
      cu(
        supabase
          .from("financial_transactions")
          .select("id, description, amount, recurrence_type, due_date")
          .eq("owner_id", ownerId)
          .eq("type", "receivable")
          .eq("is_recurring", true)
          .order("due_date", { ascending: true })
          .limit(8),
      ),
      cu(
        supabase
          .from("financial_accounts")
          .select("id,name,type,last_digits")
          .eq("owner_id", ownerId)
          .order("name"),
      ),
      // Categoria é clínica inteira — sem filtro de unidade.
      supabase
        .from("financial_categories")
        .select("id,name")
        .eq("owner_id", ownerId)
        .eq("type", "income")
        .order("name"),
      cu(supabase.from("patients").select("id,name").eq("owner_id", ownerId).order("name")),
      cu(supabase.from("professionals").select("id,name").eq("owner_id", ownerId).order("name")),
    ]);

    for (const r of [
      listRes,
      paidCurRes,
      paidPrevRes,
      pendingFutureRes,
      overdueAllRes,
      evoRes,
      topProcRes,
      topProfRes,
      defaultersRes,
      recurringRes,
      accountsRes,
      categoriesRes,
      patientsRes,
      professionalsRes,
    ]) {
      if ((r as any).error) throw (r as any).error;
    }

    const paidCurrent = ((paidCurRes.data ?? []) as any[]).reduce(
      (a, r) => a + Number(r.amount),
      0,
    );
    const paidPrevious = ((paidPrevRes.data ?? []) as any[]).reduce(
      (a, r) => a + Number(r.amount),
      0,
    );
    const paidCount = (paidCurRes.data ?? []).length;

    const pendingRows = (pendingFutureRes.data ?? []) as any[];
    const toReceiveTotal = pendingRows.reduce((a, r) => a + Number(r.amount), 0);
    const toReceiveCount = pendingRows.length;

    const allOverdue = (overdueAllRes.data ?? []) as any[];
    const overdueTotal = allOverdue.reduce((a, r) => a + Number(r.amount), 0);
    const overduePatients = new Set(allOverdue.map((r) => r.patient_id).filter(Boolean)).size;

    const averageTicket = paidCount === 0 ? 0 : paidCurrent / paidCount;

    // evolution buckets
    const evoMap = new Map<
      string,
      { period: string; received: number; expected: number; overdue: number; goal: number }
    >();
    for (let i = 0; i < 12; i++) {
      const d = new Date(evoStart.getFullYear(), evoStart.getMonth() + i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      evoMap.set(key, {
        period: d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""),
        received: 0,
        expected: 0,
        overdue: 0,
        goal: 0,
      });
    }
    for (const r of (evoRes.data ?? []) as any[]) {
      const amount = Number(r.amount);
      if (r.status === "paid" && r.paid_date) {
        const k = r.paid_date.slice(0, 7);
        const b = evoMap.get(k);
        if (b) b.received += amount;
      } else if (r.due_date) {
        const k = r.due_date.slice(0, 7);
        const b = evoMap.get(k);
        if (b) {
          if (r.status === "overdue" || (r.status === "pending" && r.due_date < today))
            b.overdue += amount;
          else b.expected += amount;
        }
      }
    }
    const evolution = Array.from(evoMap.values());
    const avgReceived =
      evolution.reduce((a, e) => a + e.received, 0) /
      Math.max(1, evolution.filter((e) => e.received > 0).length || 1);
    const goal = Math.round((avgReceived * 1.1) / 1000) * 1000 || 10000;
    evolution.forEach((e) => (e.goal = goal));

    // top procedures (income categories)
    const procRows = (topProcRes.data ?? []) as {
      category_id: string;
      name: string;
      total: number | string;
    }[];
    const procTotal = procRows.reduce((a, r) => a + Number(r.total), 0) || 1;
    const topProcedures = procRows
      .map((r) => ({
        id: r.category_id,
        name: r.name,
        value: Number(r.total),
        pct: (Number(r.total) / procTotal) * 100,
      }))
      .filter((p) => p.value > 0);

    const profRows = (topProfRes.data ?? []) as {
      professional_id: string;
      name: string;
      total: number | string;
    }[];
    const topDentists = profRows
      .map((r) => ({
        id: r.professional_id,
        name: r.name,
        initials: initialsOf(r.name),
        value: Number(r.total),
      }))
      .filter((p) => p.value > 0);

    // defaulters: group overdue by patient
    const defMap = new Map<string, { id: string; name: string; value: number }>();
    for (const r of (defaultersRes.data ?? []) as any[]) {
      if (!r.patient_id) continue;
      const name = r.patients?.name ?? "Sem nome";
      const cur = defMap.get(r.patient_id) ?? { id: r.patient_id, name, value: 0 };
      cur.value += Number(r.amount);
      defMap.set(r.patient_id, cur);
    }
    const defaulters = Array.from(defMap.values())
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);

    const recurringReceivables = ((recurringRes.data ?? []) as any[]).map((t) => ({
      id: t.id,
      description: t.description,
      amount: Number(t.amount),
      recurrence_type: t.recurrence_type,
      day_of_month: t.due_date ? new Date(t.due_date + "T00:00:00").getDate() : null,
    }));

    const transactions: ReceivableRow[] = ((listRes.data ?? []) as any[]).map((t) => {
      const effective: ReceivableRow["effective_status"] =
        t.status === "pending" && t.due_date < today ? "overdue" : t.status;
      return {
        id: t.id,
        description: t.description,
        amount: Number(t.amount),
        due_date: t.due_date,
        paid_date: t.paid_date,
        status: t.status,
        effective_status: effective,
        payment_method: t.payment_method,
        category_id: t.category_id,
        category_name: t.financial_categories?.name ?? null,
        account_id: t.account_id,
        account_name: t.financial_accounts?.name ?? null,
        patient_id: t.patient_id,
        patient_name: t.patients?.name ?? null,
        professional_id: t.professional_id,
        professional_name: t.professionals?.name ?? null,
        installment_number: t.installment_number,
        installment_total: t.installment_total,
        is_recurring: t.is_recurring,
        recurrence_type: t.recurrence_type,
      };
    });

    const filtered = (() => {
      switch (data.status) {
        case "received":
          return transactions.filter((t) => t.effective_status === "paid");
        case "pending":
          return transactions.filter((t) => t.effective_status === "pending");
        case "overdue":
          return transactions.filter((t) => t.effective_status === "overdue");
        case "installments":
          return transactions.filter((t) => !!t.installment_total);
        case "recurring":
          return transactions.filter((t) => t.is_recurring);
        case "all":
        default:
          return transactions;
      }
    })();

    return {
      range,
      kpis: {
        receivedInPeriod: variation(paidCurrent, paidPrevious),
        toReceive: { total: toReceiveTotal, count: toReceiveCount },
        overdue: { total: overdueTotal, patients: overduePatients },
        averageTicket,
      },
      evolution,
      topProcedures,
      topDentists,
      defaulters,
      recurringReceivables,
      transactions: filtered,
      totalCount: filtered.length,
      accounts: (accountsRes.data ?? []) as any,
      categories: (categoriesRes.data ?? []) as any,
      patients: (patientsRes.data ?? []) as any,
      professionals: (professionalsRes.data ?? []) as any,
    };
  });

// ---------------- mutations ----------------

function addMonths(dateStr: string, months: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setMonth(d.getMonth() + months);
  return localDateStr(d);
}

export const createReceivable = createServerFn({ method: "POST" })
  .inputValidator(
    (input: {
      unitId?: string;
      description: string;
      amount: number;
      due_date: string;
      patient_id?: string | null;
      professional_id?: string | null;
      category_id?: string | null;
      account_id?: string | null;
      payment_method?: string | null;
      notes?: string | null;
      markReceivedNow?: boolean;
      installments?: number;
      isRecurring?: boolean;
      recurrenceType?: "weekly" | "monthly" | "yearly";
    }) => {
      if (!input.description?.trim()) throw new Error("Descrição obrigatória");
      if (!(input.amount > 0)) throw new Error("Valor deve ser maior que zero");
      if (!input.due_date) throw new Error("Vencimento obrigatório");
      return {
        unitId: input.unitId,
        description: input.description.trim(),
        amount: input.amount,
        due_date: input.due_date,
        patient_id: input.patient_id ?? null,
        professional_id: input.professional_id ?? null,
        category_id: input.category_id ?? null,
        account_id: input.account_id ?? null,
        payment_method: input.payment_method ?? null,
        notes: input.notes?.trim() || null,
        markReceivedNow: !!input.markReceivedNow,
        installments: Math.max(1, Math.min(60, input.installments ?? 1)),
        isRecurring: !!input.isRecurring,
        recurrenceType: input.recurrenceType ?? "monthly",
      };
    },
  )
  .middleware([exigeFinanceiro])
  .handler(async ({ data, context }) => {
    // types.ts ainda não conhece unit_id/company_id opcional.
    const supabase: any = context.supabase;
    const today = todayStr();
    const n = data.installments;
    const unitId = await resolveUnitId(context, data.unitId);

    // Se marcado como recebido, cada parcela cujo vencimento já passou (ou é
    // hoje) é registrada como recebida na própria data de vencimento; as
    // futuras ficam pendentes.
    const installmentReceived = (dueDate: string) => data.markReceivedNow && dueDate <= today;

    if (n > 1) {
      const perAmount = Math.floor((data.amount / n) * 100) / 100;
      const lastAmount = Math.round((data.amount - perAmount * (n - 1)) * 100) / 100;
      const firstPaid = installmentReceived(data.due_date);
      const baseRow = {
        owner_id: context.ownerId,
        unit_id: unitId,
        type: "receivable" as const,
        description: `${data.description} (1/${n})`,
        amount: perAmount,
        due_date: data.due_date,
        paid_date: firstPaid ? data.due_date : null,
        status: (firstPaid ? "paid" : "pending") as any,
        patient_id: data.patient_id,
        professional_id: data.professional_id,
        category_id: data.category_id,
        account_id: data.account_id,
        payment_method: data.payment_method,
        notes: data.notes,
        installment_number: 1,
        installment_total: n,
      };
      const { data: parent, error: pErr } = await supabase
        .from("financial_transactions")
        .insert(baseRow)
        .select("id")
        .single();
      if (pErr) throw pErr;

      const rest = Array.from({ length: n - 1 }, (_, i) => {
        const idx = i + 2;
        const isLast = idx === n;
        const dueDate = addMonths(data.due_date, idx - 1);
        const paid = installmentReceived(dueDate);
        return {
          owner_id: context.ownerId,
          unit_id: unitId,
          type: "receivable" as const,
          description: `${data.description} (${idx}/${n})`,
          amount: isLast ? lastAmount : perAmount,
          due_date: dueDate,
          paid_date: paid ? dueDate : null,
          status: (paid ? "paid" : "pending") as any,
          patient_id: data.patient_id,
          professional_id: data.professional_id,
          category_id: data.category_id,
          account_id: data.account_id,
          payment_method: data.payment_method,
          installment_number: idx,
          installment_total: n,
          parent_transaction_id: parent.id,
        };
      });
      const { error: rErr } = await supabase.from("financial_transactions").insert(rest);
      if (rErr) throw rErr;
      return { id: parent.id, count: n };
    }

    const row = {
      owner_id: context.ownerId,
      unit_id: unitId,
      type: "receivable" as const,
      description: data.description,
      amount: data.amount,
      due_date: data.due_date,
      paid_date: data.markReceivedNow ? today : null,
      status: (data.markReceivedNow ? "paid" : "pending") as any,
      patient_id: data.patient_id,
      professional_id: data.professional_id,
      category_id: data.category_id,
      account_id: data.account_id,
      payment_method: data.payment_method,
      notes: data.notes,
      is_recurring: data.isRecurring,
      recurrence_type: data.isRecurring ? data.recurrenceType : null,
    };
    const { data: inserted, error } = await supabase
      .from("financial_transactions")
      .insert(row)
      .select("id")
      .single();
    if (error) throw error;
    return { id: inserted.id, count: 1 };
  });

/**
 * Recebimento gerado ao confirmar que um atendimento aconteceu.
 *
 * Existe porque o interruptor "Gerar cobrança ao concluir" prometia isso desde
 * sempre e não fazia nada: não havia trigger no banco nem escrita no
 * financeiro, e o app ainda avisava "Recebimento previsto gerado". Agora que a
 * confirmação carrega o valor cobrado, dá para cumprir a promessa.
 *
 * Não é uma server function de propósito — é chamada de dentro do handler que
 * conclui o atendimento, reaproveitando o cliente e o dono já autenticados.
 * A forma da linha é a mesma do caminho sem parcelas de `createReceivable`.
 *
 * Cortesia não vira cobrança: valor zero (ou negativo) sai sem inserir nada.
 *
 * `paidOn` marca o lançamento como já recebido naquele dia — é o caminho do
 * "Ganho" do funil, onde o valor combinado já entrou no caixa na data do
 * atendimento (a mesma semântica de `markReceivedNow` em `createReceivable`).
 * Sem ele, fica pendente com vencimento na data — que é o que a Agenda quer
 * quando o "Gerar cobrança ao concluir" abre uma cobrança a receber.
 */
export async function createAppointmentReceivable(
  supabase: any,
  ownerId: string,
  unitId: string,
  params: {
    amount: number;
    description: string;
    dueDate: string;
    patientId: string | null;
    professionalId: string | null;
    paidOn?: string | null;
    /**
     * O agendamento que gerou esta cobrança.
     *
     * Vira `source_type`/`source_id`, e com o índice único em
     * `(owner_id, source_type, source_id)` isso passa a ser a trava de
     * duplicata: o mesmo agendamento não consegue gerar dois recebimentos nem
     * se a guarda de transição da agenda for contornada — status indo para
     * `completed`, voltando e indo de novo, por exemplo.
     *
     * Serve também para responder "de onde veio esta receita", que antes só se
     * respondia conferindo nome e data à mão: agora a linha aponta para o
     * agendamento.
     *
     * Opcional porque há quem chame daqui de outro caminho (item de plano de
     * tratamento), e lá a chave é outra.
     */
    appointmentId?: string | null;
    /**
     * Como foi pago, já traduzido para as colunas do financeiro.
     *
     * Chega pronto de `comoGravar` em vez de ser traduzido aqui: a regra de
     * "parcelado é cartão com installment_total > 1" precisa valer igual na
     * tela, que mostra o rótulo, e aqui, que grava. Duas traduções divergem.
     *
     * Ausente mantém o comportamento antigo — nulo nas duas colunas, que
     * significa "ninguém informou".
     */
    pagamento?: { payment_method: string | null; installment_total: number | null };
    /**
     * Outra origem que não o agendamento — o sinal, por exemplo, que é um
     * recebimento próprio do mesmo atendimento e por isso não pode usar a chave
     * `agendamento` (que é a trava do recebimento do atendimento em si).
     */
    origem?: { source_type: string; source_id: string };
  },
  // Devolve o id do lançamento criado, ou null quando não havia valor.
  //
  // Era `void`. Quem chamava da agenda ignorava o retorno e continua
  // ignorando — mas um item de tratamento precisa GUARDAR esse id, senão não
  // há como saber que ele já foi cobrado, e concluir o mesmo procedimento duas
  // vezes geraria duas cobranças.
): Promise<string | null> {
  if (!(params.amount > 0)) return null;
  const recebido = !!params.paidOn;
  const origem =
    params.origem ??
    (params.appointmentId
      ? { source_type: "agendamento", source_id: String(params.appointmentId) }
      : {});
  const { data: criado, error } = await supabase
    .from("financial_transactions")
    .insert({
      owner_id: ownerId,
      unit_id: unitId,
      type: "receivable" as const,
      description: params.description,
      amount: params.amount,
      due_date: params.dueDate,
      paid_date: recebido ? params.paidOn : null,
      status: (recebido ? "paid" : "pending") as any,
      patient_id: params.patientId,
      professional_id: params.professionalId,
      category_id: null,
      account_id: null,
      payment_method: params.pagamento?.payment_method ?? null,
      installment_total: params.pagamento?.installment_total ?? null,
      notes: null,
      is_recurring: false,
      recurrence_type: null,
      ...origem,
    })
    .select("id")
    .single();

  if (error) {
    // Chave duplicada quer dizer que este agendamento já tem cobrança. Quem
    // concluiu o atendimento de novo não fez nada de errado e não pode ver uma
    // mensagem de falha, então devolvemos o id do que já existe.
    //
    // Qualquer OUTRO erro continua subindo: engoli-lo aqui faria o recebimento
    // desaparecer calado, que é o defeito que esta trava existe para evitar.
    const { ehChaveDuplicada } = await import("./erro-do-banco");
    if (!ehChaveDuplicada(error)) throw new Error(error.message);
    if (!params.appointmentId) return null;
    const { data: jaExiste } = await supabase
      .from("financial_transactions")
      .select("id")
      .eq("owner_id", ownerId)
      .eq("source_type", "agendamento")
      .eq("source_id", String(params.appointmentId))
      .maybeSingle();
    return jaExiste?.id ? String(jaExiste.id) : null;
  }

  return criado?.id ? String(criado.id) : null;
}

export const markReceivableReceived = createServerFn({ method: "POST" })
  .inputValidator(
    (input: {
      id: string;
      paid_date?: string;
      account_id?: string | null;
      payment_method?: string | null;
    }) => ({
      id: input.id,
      paid_date: input.paid_date ?? todayStr(),
      account_id: input.account_id ?? undefined,
      payment_method: input.payment_method ?? undefined,
    }),
  )
  .middleware([exigeFinanceiro])
  .handler(async ({ data, context }) => {
    // types.ts ainda não conhece unit_id/company_id opcional.
    const supabase: any = context.supabase;
    const update: any = { status: "paid", paid_date: data.paid_date };
    if (data.account_id) update.account_id = data.account_id;
    if (data.payment_method) update.payment_method = data.payment_method;
    // owner_id explícito além da RLS, como no resto dos módulos.
    // .select() alimenta o gatilho da Meta com paciente e valor.
    const { data: updated, error } = await supabase
      .from("financial_transactions")
      .update(update)
      .eq("id", data.id)
      .eq("owner_id", context.ownerId)
      .select("patient_id, amount")
      .single();
    if (error) throw error;
    const { dispatchMetaCapiEvent } = await import("@/lib/integrations/meta-capi.server");
    await dispatchMetaCapiEvent(context.ownerId, "receivable.paid", {
      entityId: data.id,
      patientId: updated?.patient_id ?? null,
      amount:
        updated?.amount === null || updated?.amount === undefined ? null : Number(updated.amount),
    });
    const { dispatchAutomationEvent } = await import("@/lib/atendimentos/automations.server");
    await dispatchAutomationEvent(context.ownerId, "receivable.paid", {
      entityId: data.id,
      patientId: updated?.patient_id ?? null,
      amount:
        updated?.amount === null || updated?.amount === undefined ? null : Number(updated.amount),
    });
    const { sendPushToOwner } = await import("@/lib/notifications/push.server");
    await sendPushToOwner(context.ownerId, "deal_result", {
      title: "Pagamento recebido",
      body: updated?.amount
        ? `Entrou ${Number(updated.amount).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.`
        : "Um recebimento foi marcado como recebido.",
      url: "/recebimentos",
    });
    return { ok: true };
  });

export const cancelReceivable = createServerFn({ method: "POST" })
  .inputValidator((input: { id: string }) => input)
  .middleware([exigeFinanceiro])
  .handler(async ({ data, context }) => {
    // types.ts ainda não conhece unit_id/company_id opcional.
    const supabase: any = context.supabase;
    const { error } = await supabase
      .from("financial_transactions")
      .update({ status: "cancelled" })
      .eq("id", data.id)
      .eq("owner_id", context.ownerId);
    if (error) throw error;
    return { ok: true };
  });

export const deleteReceivable = createServerFn({ method: "POST" })
  .inputValidator((input: { id: string }) => input)
  .middleware([exigeFinanceiro])
  .handler(async ({ data, context }) => {
    // types.ts ainda não conhece unit_id/company_id opcional.
    const supabase: any = context.supabase;
    const { error } = await supabase
      .from("financial_transactions")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.ownerId);
    if (error) throw error;
    return { ok: true };
  });
