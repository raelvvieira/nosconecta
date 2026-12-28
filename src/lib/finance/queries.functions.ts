import { clienteAdmin } from "@/lib/auth/cliente-admin";
import { profissionalDoFinanceiro } from "./do-profissional";
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireClinicMembership } from "@/lib/auth/clinic-context.middleware";
import { podeVerArea } from "@/lib/auth/niveis-de-acesso";
import { soCaixa, temColunasDeCartao } from "./schema-cartao";
import { localDateStr } from "@/lib/date";
import { mesCorrente } from "./mes";

export type Period = "today" | "7d" | "30d" | "90d";
export type Granularity = "daily" | "weekly" | "monthly";

export interface KpiVariation {
  current: number;
  previous: number;
  deltaPct: number;
}

export interface CashFlowPoint {
  key: string;
  label: string;
  entradas: number;
  saidas: number;
  receb_futuro: number;
  /** Pagamento pendente por vencimento — a fatura do cartão entra aqui.
   *  Chega indefinido enquanto a migration da RPC não roda, e vira zero. */
  saida_futura: number;
  saldo: number;
}

export interface Insight {
  id: string;
  icon: "trend" | "alert" | "tooth" | "calendar";
  tone: "info" | "warning" | "success" | "violet";
  text: string;
}

export interface OverviewData {
  range: { from: string; to: string };
  kpis: {
    revenue: KpiVariation;
    expenses: KpiVariation;
    profit: KpiVariation;
    margin: number;
    overdue: { total: number; patients: number };
  };
  cashFlow: CashFlowPoint[];
  accounts: {
    id: string;
    name: string;
    type: string;
    last_digits: string | null;
    current_balance: number;
  }[];
  totalAvailable: number;
  /**
   * O que está em aberto DENTRO do mês escolhido.
   *
   * Não é "os próximos 30 dias": é o que vence neste mês e ainda não foi
   * pago nem recebido. Num mês passado, isso é o que ficou para trás; no mês
   * corrente, é o que ainda vai acontecer; num mês futuro, é o mês inteiro.
   * Nos três casos responde a mesma pergunta, que é a que falta ao lado de
   * "entrou" e "saiu": e o resto?
   */
  emAberto: { receber: number; pagar: number };
  upcomingReceivables: {
    id: string;
    description: string;
    amount: number;
    due_date: string;
    patient_name: string | null;
  }[];
  upcomingPayables: {
    id: string;
    description: string;
    amount: number;
    due_date: string;
    category_name: string | null;
  }[];
  procedures: { id: string; name: string; value: number; pct: number }[];
  dentists: { id: string; name: string; value: number; pct: number }[];
  commissions: { id: string; name: string; value: number; pct: number }[];
  insights: Insight[];
}

/**
 * O mesmo formato, sem nenhum número.
 *
 * Zeros e listas vazias, e não `null`: quem consome espera `OverviewData`
 * inteiro, e um campo faltando viraria tela branca no meio do Início. O que
 * decide se isso aparece é a tela, pelo nível — ver o comentário em
 * `getFinanceOverview`.
 */
function semFinanceiro(range: { from: Date; to: Date }): OverviewData {
  const zero = { current: 0, previous: 0, deltaPct: 0 };
  return {
    range: { from: toDateStr(range.from), to: toDateStr(range.to) },
    kpis: {
      revenue: zero,
      expenses: zero,
      profit: zero,
      margin: 0,
      overdue: { total: 0, patients: 0 },
    },
    cashFlow: [],
    accounts: [],
    totalAvailable: 0,
    emAberto: { receber: 0, pagar: 0 },
    upcomingReceivables: [],
    upcomingPayables: [],
    procedures: [],
    dentists: [],
    commissions: [],
    insights: [],
  };
}

function getServerSupabase() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
  });
}

function periodToRange(
  period: Period,
  customFrom?: string,
  customTo?: string,
): { from: Date; to: Date } {
  if (customFrom && customTo) {
    const f = new Date(customFrom + "T00:00:00");
    const t = new Date(customTo + "T23:59:59");
    return { from: f, to: t };
  }
  if (period === "today") {
    const d = new Date();
    const from = new Date(d);
    from.setHours(0, 0, 0, 0);
    const to = new Date(d);
    to.setHours(23, 59, 59, 999);
    return { from, to };
  }
  // Sem intervalo explícito, o padrão é o MÊS CORRENTE — não os últimos 30,
  // 7 ou 90 dias corridos. Ver o comentário longo em `src/lib/finance/mes.ts`.
  const mes = mesCorrente(localDateStr());
  return {
    from: new Date(mes.de + "T00:00:00"),
    to: new Date(mes.ate + "T23:59:59"),
  };
}

const toDateStr = (d: Date) => localDateStr(d);

function previousRange({ from, to }: { from: Date; to: Date }) {
  const span = to.getTime() - from.getTime();
  return { from: new Date(from.getTime() - span - 1), to: new Date(from.getTime() - 1) };
}

const variation = (current: number, previous: number): KpiVariation => ({
  current,
  previous,
  deltaPct: previous === 0 ? (current === 0 ? 0 : 100) : ((current - previous) / previous) * 100,
});

function bucketKey(d: Date, g: Granularity): string {
  if (g === "monthly") return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  if (g === "weekly") {
    const x = new Date(d);
    const day = x.getDay();
    x.setDate(x.getDate() - ((day + 6) % 7));
    return x.toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}
function bucketLabel(key: string, g: Granularity): string {
  if (g === "monthly") {
    const [y, m] = key.split("-");
    return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString("pt-BR", { month: "short" });
  }
  const d = new Date(key + "T00:00:00");
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

async function sumAmount(
  // types.ts ainda não conhece unit_id (Lovable regenera depois da migration).
  supabase: any,
  ownerId: string,
  unitId: string | null,
  type: "receivable" | "payable",
  status: "paid",
  fromCol: "paid_date",
  from: string,
  to: string,
): Promise<number> {
  let query = supabase
    .from("financial_transactions")
    .select("amount")
    .eq("owner_id", ownerId)
    .eq("type", type)
    .eq("status", status)
    .gte(fromCol, from)
    .lte(fromCol, to);
  if (unitId) query = query.eq("unit_id", unitId);
  // Aqui dentro, e não em cada chamada: este helper alimenta receita e despesa
  // do período atual e do anterior — quatro usos, e esquecer de um faria a
  // margem de lucro mentir sem nenhum sinal na tela.
  query = soCaixa(query, await temColunasDeCartao(supabase));
  const { data, error } = await query;
  if (error) throw error;
  return ((data ?? []) as any[]).reduce((acc, r) => acc + Number(r.amount), 0);
}

export const getFinanceOverview = createServerFn({ method: "GET" })
  .inputValidator(
    (input: {
      unitId?: string;
      period?: Period;
      granularity?: Granularity;
      from?: string;
      to?: string;
    }) => ({
      unitId: input.unitId,
      period: input.period ?? "30d",
      granularity: input.granularity ?? "daily",
      from: input.from,
      to: input.to,
    }),
  )
  .middleware([requireClinicMembership])
  .handler(async ({ data, context }): Promise<OverviewData> => {
    const supabase: any = context.supabase;
    const ownerId = context.ownerId;
    // Conta/transação e profissional são por unidade; categoria não é.
    const unitId = context.isAdmin ? (data.unitId ?? null) : context.unitId;
    const { period, granularity, from, to } = data;
    const range = periodToRange(period, from, to);

    // ── Quem não vê o financeiro não recebe os números ────────────────────
    //
    // Esta é a única função financeira que NÃO usa `exigeFinanceiro`, e por um
    // motivo: a tela de Início a carrega no `loader` da rota, para todo mundo.
    // Recusar aqui faria o Início quebrar com tela de erro para a recepção e
    // para a dentista — que têm todo direito de abrir o Início.
    //
    // Então ela devolve o esqueleto vazio. A tela, do lado de lá, esconde os
    // blocos de dinheiro pelo mesmo nível (ver `inicio.tsx`): o número não
    // chega, e o espaço dele também não fica aparecendo zerado, que seria uma
    // informação errada em vez de nenhuma.
    if (!podeVerArea(context.memberRole, "financeiro", null, context.acessosExtras)) {
      return semFinanceiro(range);
    }
    // Sócia da unidade: os totais são só os dela (ver `do-profissional`).
    const soDoProfissional = await profissionalDoFinanceiro(context);
    const prev = previousRange(range);
    const fromStr = toDateStr(range.from);
    const toStr = toDateStr(range.to);
    const prevFromStr = toDateStr(prev.from);
    const prevToStr = toDateStr(prev.to);

    const cu = (q: any): any => (unitId ? q.eq("unit_id", unitId) : q);
    // Ver `schema-cartao`: compra no cartão não é caixa; quem é caixa é a fatura.
    const cartao = await temColunasDeCartao(supabase);
    const caixa = (q: any): any => soCaixa(q, cartao);

    // --- KPIs (parallel) ---
    const [
      revCur,
      revPrev,
      expCur,
      expPrev,
      overdueRes,
      accountsRes,
      procRes,
      profRes,
      upRecRes,
      upPayRes,
      abertoRecRes,
      abertoPagRes,
      cashRes,
      paidByDayRes,
    ] = await Promise.all([
      sumAmount(supabase, ownerId, unitId, "receivable", "paid", "paid_date", fromStr, toStr),
      sumAmount(
        supabase,
        ownerId,
        unitId,
        "receivable",
        "paid",
        "paid_date",
        prevFromStr,
        prevToStr,
      ),
      sumAmount(supabase, ownerId, unitId, "payable", "paid", "paid_date", fromStr, toStr),
      sumAmount(supabase, ownerId, unitId, "payable", "paid", "paid_date", prevFromStr, prevToStr),
      // Atraso é DERIVADO, nunca gravado: nada no sistema escreve
      // `status: 'overdue'` (o valor só existe no enum). Filtrar por ele
      // zerava a inadimplência em toda tela que lê esta overview. A regra
      // aqui é a mesma de receivables/payables: pendente e já vencido.
      cu(
        supabase
          .from("financial_transactions")
          .select("amount, patient_id")
          .eq("owner_id", ownerId)
          .eq("type", "receivable")
          .eq("status", "pending")
          .lt("due_date", toDateStr(new Date())),
      ),
      cu(
        supabase
          .from("financial_accounts")
          .select("id,name,type,last_digits,current_balance")
          .eq("owner_id", ownerId)
          .order("name"),
      ),
      (await clienteAdmin()).rpc("finance_revenue_by_category", {
        p_professional_id: soDoProfissional,
        p_owner_id: ownerId,
        p_unit_id: unitId,
        p_from: fromStr,
        p_to: toStr,
      }),
      (await clienteAdmin()).rpc("finance_revenue_by_professional", {
        p_professional_id: soDoProfissional,
        p_owner_id: ownerId,
        p_unit_id: unitId,
        p_from: fromStr,
        p_to: toStr,
      }),
      cu(
        supabase
          .from("financial_transactions")
          .select("id, description, amount, due_date, patient_id, patients(name)")
          .eq("owner_id", ownerId)
          .eq("type", "receivable")
          .eq("status", "pending")
          .gte("due_date", toDateStr(new Date()))
          .order("due_date", { ascending: true })
          .limit(5),
      ),
      caixa(
        cu(
          supabase
            .from("financial_transactions")
            .select("id, description, amount, due_date, category_id, financial_categories(name)")
            .eq("owner_id", ownerId)
            .eq("type", "payable")
            .eq("status", "pending")
            .gte("due_date", toDateStr(new Date()))
            .order("due_date", { ascending: true })
            .limit(5),
        ),
      ),
      // O que vence DENTRO do intervalo e ainda não saiu nem entrou. `overdue`
      // entra junto com `pending`: uma conta vencida e não paga continua em
      // aberto, e somá-la só em "atrasado" a tiraria da conta do mês.
      cu(
        supabase
          .from("financial_transactions")
          .select("amount")
          .eq("owner_id", ownerId)
          .eq("type", "receivable")
          .in("status", ["pending", "overdue"])
          .gte("due_date", fromStr)
          .lte("due_date", toStr),
      ),
      caixa(
        cu(
          supabase
            .from("financial_transactions")
            .select("amount")
            .eq("owner_id", ownerId)
            .eq("type", "payable")
            .in("status", ["pending", "overdue"])
            .gte("due_date", fromStr)
            .lte("due_date", toStr),
        ),
      ),
      (await clienteAdmin()).rpc("finance_cash_flow_series", {
        p_professional_id: soDoProfissional,
        p_owner_id: ownerId,
        p_unit_id: unitId,
        p_from: fromStr,
        p_to: toStr,
        p_granularity: granularity,
      }),
      // Day-of-week revenue for insight
      cu(
        supabase
          .from("financial_transactions")
          .select("amount, paid_date")
          .eq("owner_id", ownerId)
          .eq("type", "receivable")
          .eq("status", "paid")
          .gte("paid_date", fromStr)
          .lte("paid_date", toStr),
      ),
    ]);

    if (overdueRes.error) throw overdueRes.error;
    if (accountsRes.error) throw accountsRes.error;
    if (procRes.error) throw procRes.error;
    if (profRes.error) throw profRes.error;
    if (upRecRes.error) throw upRecRes.error;
    if (upPayRes.error) throw upPayRes.error;
    if (cashRes.error) throw cashRes.error;
    if (paidByDayRes.error) throw paidByDayRes.error;

    const revenue = variation(revCur, revPrev);
    const expenses = variation(expCur, expPrev);
    const profit = variation(revCur - expCur, revPrev - expPrev);
    const margin = revCur === 0 ? 0 : (profit.current / revCur) * 100;

    const overdueRows = (overdueRes.data ?? []) as any[];
    const overdueTotal = overdueRows.reduce((a, r) => a + Number(r.amount), 0);
    const overduePatients = new Set(overdueRows.map((r) => r.patient_id).filter(Boolean)).size;

    const accounts = ((accountsRes.data ?? []) as any[]).map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      last_digits: a.last_digits,
      current_balance: Number(a.current_balance),
    }));
    const totalAvailable = accounts.reduce((a, b) => a + b.current_balance, 0);

    const somar = (res: { data?: unknown } | null) =>
      ((res?.data ?? []) as { amount: unknown }[]).reduce((a, r) => a + Number(r.amount ?? 0), 0);
    const emAberto = {
      receber: somar(abertoRecRes as { data?: unknown }),
      pagar: somar(abertoPagRes as { data?: unknown }),
    };

    const procRows = (procRes.data ?? []) as {
      category_id: string;
      name: string;
      total: number | string;
    }[];
    const procTotal = procRows.reduce((a, r) => a + Number(r.total), 0) || 1;
    const procedures = procRows
      .map((r) => ({
        id: r.category_id,
        name: r.name,
        value: Number(r.total),
        pct: (Number(r.total) / procTotal) * 100,
      }))
      .filter((p) => p.value > 0);

    const profRows = (profRes.data ?? []) as {
      professional_id: string;
      name: string;
      total: number | string;
      commission_pct: number | string;
    }[];
    const profMax = Math.max(1, ...profRows.map((r) => Number(r.total)));
    const dentists = profRows.map((r) => ({
      id: r.professional_id,
      name: r.name,
      value: Number(r.total),
      pct: (Number(r.total) / profMax) * 100,
    }));
    const commissions = profRows.map((r) => ({
      id: r.professional_id,
      name: r.name,
      value: (Number(r.total) * Number(r.commission_pct)) / 100,
      pct: Number(r.commission_pct),
    }));

    const upcomingReceivables = (upRecRes.data ?? []).map((t: any) => ({
      id: t.id,
      description: t.description,
      amount: Number(t.amount),
      due_date: t.due_date,
      patient_name: t.patients?.name ?? null,
    }));
    const upcomingPayables = (upPayRes.data ?? []).map((t: any) => ({
      id: t.id,
      description: t.description,
      amount: Number(t.amount),
      due_date: t.due_date,
      category_name: t.financial_categories?.name ?? null,
    }));

    // Cash flow series — re-bucket if weekly/monthly because RPC returns daily-aligned buckets per row.
    const cashRows = (cashRes.data ?? []) as {
      bucket: string;
      income: number | string;
      expense: number | string;
      future_receivable: number | string;
      // Opcional: a RPC só devolve esta coluna depois da migration
      // 20260910140000. Antes dela o campo chega indefinido e vira zero.
      future_payable?: number | string;
    }[];
    const buckets = new Map<string, CashFlowPoint>();
    for (const r of cashRows) {
      const d = new Date(r.bucket + "T00:00:00");
      const key = bucketKey(d, granularity);
      const existing = buckets.get(key) ?? {
        key,
        label: bucketLabel(key, granularity),
        entradas: 0,
        saidas: 0,
        receb_futuro: 0,
        saida_futura: 0,
        saldo: 0,
      };
      existing.entradas += Number(r.income);
      existing.saidas += Number(r.expense);
      existing.receb_futuro += Number(r.future_receivable);
      existing.saida_futura += Number(r.future_payable ?? 0);
      buckets.set(key, existing);
    }
    const series = Array.from(buckets.values()).sort((a, b) => (a.key < b.key ? -1 : 1));
    let running = 0;
    for (const p of series) {
      running += p.entradas - p.saidas;
      p.saldo = running;
    }

    // Insights
    const dayMap = new Map<number, number>();
    for (const r of paidByDayRes.data ?? []) {
      if (!r.paid_date) continue;
      const d = new Date(r.paid_date + "T00:00:00").getDay();
      dayMap.set(d, (dayMap.get(d) ?? 0) + Number(r.amount));
    }
    const bestDay = Array.from(dayMap.entries()).sort((a, b) => b[1] - a[1])[0];
    const dayNames = [
      "Domingo",
      "Segunda-feira",
      "Terça-feira",
      "Quarta-feira",
      "Quinta-feira",
      "Sexta-feira",
      "Sábado",
    ];
    const topProc = procedures[0];

    const insights: Insight[] = [
      {
        id: "rev",
        icon: "trend",
        tone: revenue.deltaPct >= 0 ? "success" : "warning",
        text: `Receita ${revenue.deltaPct >= 0 ? "aumentou" : "caiu"} ${Math.abs(revenue.deltaPct).toFixed(0)}% em comparação ao período anterior.`,
      },
      {
        id: "over",
        icon: "alert",
        tone: "warning",
        text: `${overduePatients} pacientes estão inadimplentes com parcelas em atraso.`,
      },
    ];
    if (topProc) {
      insights.push({
        id: "proc",
        icon: "tooth",
        tone: "violet",
        text: `${topProc.name} representam ${topProc.pct.toFixed(0)}% do faturamento total do período.`,
      });
    }
    if (bestDay) {
      insights.push({
        id: "day",
        icon: "calendar",
        tone: "info",
        text: `${dayNames[bestDay[0]]} é o dia mais lucrativo da semana em média.`,
      });
    }

    return {
      range: { from: range.from.toISOString(), to: range.to.toISOString() },
      kpis: {
        revenue,
        expenses,
        profit,
        margin,
        overdue: { total: overdueTotal, patients: overduePatients },
      },
      cashFlow: series,
      accounts,
      totalAvailable,
      emAberto,
      upcomingReceivables,
      upcomingPayables,
      procedures,
      dentists,
      commissions,
      insights,
    };
  });
