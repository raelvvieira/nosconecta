/* eslint-disable @typescript-eslint/no-explicit-any --
   Tabelas e colunas novas ainda não estão em types.ts (mesmo escape do resto). */
import { createServerFn } from "@tanstack/react-start";
import { exigeArea, exigeAtendimentos, exigeFinanceiro } from "@/lib/auth/area.middleware";
import { requireClinicMembership } from "@/lib/auth/clinic-context.middleware";
import { clienteAdmin } from "@/lib/auth/cliente-admin";
import { podeVerArea } from "@/lib/auth/niveis-de-acesso";
import { clinicTodayStr } from "@/lib/date";
import { periodosDoFiltro, type FiltroDePeriodo } from "@/lib/atendimentos/painel/metricas";
import {
  resolverOrigem,
  rotuloDaOrigem,
  type OrigemDoLead,
} from "@/lib/atendimentos/origem-do-lead";
import { foneCanonico } from "../../../supabase/functions/_shared/inteligencia-do-lead.ts";
import {
  cargaPorProfissional,
  concluidosPorDia,
  conversaoPorOrigem,
  faixasDeAtraso,
  janelasCompletas,
  jornadaDaCoorte,
  projecaoDeCaixa,
  reservadasNosProximosDias,
  resumoDaOperacao,
  somarDias,
  type CargaDoProfissional,
  type ConsultaDaOperacao,
  type ConsultaDoContato,
  type ContatoNovo,
  type EtapaDaJornada,
  type FaixaDeAtraso,
  type JanelaEmDias,
  type LinhaPorOrigem,
  type PontoDaProjecao,
  type ResumoDaOperacao,
} from "./regras";

const exigeAgenda = exigeArea("agenda");

/** Lê em páginas de mil até acabar (o teto do PostgREST é mil por pedido). */
async function lerTudo(montar: (de: number, ate: number) => any): Promise<any[]> {
  const linhas: any[] = [];
  for (let p = 0; p < 30; p++) {
    const { data, error } = await montar(p * 1000, p * 1000 + 999);
    if (error) throw new Error(error.message);
    linhas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return linhas;
}

// ── Operação ────────────────────────────────────────────────────────────

export interface PainelDaOperacao {
  hoje: string;
  dias: 7 | 30;
  janelas: { atual: JanelaEmDias; anterior: JanelaEmDias };
  atual: ResumoDaOperacao;
  anterior: ResumoDaOperacao;
  porDia: { atual: number[]; anterior: number[] };
  /** Consultas reservadas de hoje até hoje + 6. */
  proximas: number;
  carga: CargaDoProfissional[];
  /** Só a própria agenda (dentista). */
  soMinhaAgenda: boolean;
  /** Dentista sem ficha de profissional ligada: nada é mostrado. */
  semVinculo: boolean;
  unidades: { id: string; nome: string }[];
  unidade: string | null;
}

export const getOperacao = createServerFn({ method: "GET" })
  .middleware([exigeAgenda])
  .inputValidator((input: { dias?: number; unitId?: string | null } | undefined) => ({
    dias: (input?.dias === 30 ? 30 : 7) as 7 | 30,
    unitId: input?.unitId ? String(input.unitId) : null,
  }))
  .handler(async ({ data, context }): Promise<PainelDaOperacao> => {
    const supabase: any = context.supabase;
    const hoje = clinicTodayStr();
    const janelas = janelasCompletas(hoje, data.dias);
    const unidade = context.isAdmin ? data.unitId : context.unitId;

    // O dentista vê a PRÓPRIA agenda: pela ficha de profissional ligada ao
    // acesso dele. Sem ficha ligada, não mostramos a agenda de ninguém.
    let profissional: string | null = null;
    const soMinhaAgenda = context.memberRole === "dentist";
    if (soMinhaAgenda) {
      const { data: m } = await supabase
        .from("clinic_members")
        .select("professional_id")
        .eq("user_id", context.userId)
        .maybeSingle();
      profissional = m?.professional_id ? String(m.professional_id) : null;
    }
    const vazio = { realizados: 0, faltas: 0, cancelados: 0, taxaDeFaltas: null };
    const unidades = context.isAdmin
      ? (
          ((
            await supabase
              .from("clinic_units")
              .select("id, name")
              .eq("owner_id", context.ownerId)
              .eq("active", true)
              .order("name")
          ).data ?? []) as any[]
        ).map((u) => ({ id: String(u.id), nome: String(u.name).trim() }))
      : [];
    if (soMinhaAgenda && !profissional) {
      return {
        hoje,
        dias: data.dias,
        janelas,
        atual: vazio,
        anterior: vazio,
        porDia: { atual: [], anterior: [] },
        proximas: 0,
        carga: [],
        soMinhaAgenda,
        semVinculo: true,
        unidades,
        unidade,
      };
    }

    const consultas = (await lerTudo((de, ate) => {
      let q = supabase
        .from("appointments")
        .select("date, start_time, end_time, status, professional_id, professional_name")
        .eq("owner_id", context.ownerId)
        .gte("date", janelas.anterior.de)
        .lte("date", somarDias(hoje, 6))
        .order("date", { ascending: true })
        .order("id", { ascending: true })
        .range(de, ate);
      if (unidade) q = q.eq("unit_id", unidade);
      if (profissional) q = q.eq("professional_id", profissional);
      return q;
    })) as ConsultaDaOperacao[];

    const proximas = reservadasNosProximosDias(consultas, hoje);
    return {
      hoje,
      dias: data.dias,
      janelas,
      atual: resumoDaOperacao(consultas, janelas.atual),
      anterior: resumoDaOperacao(consultas, janelas.anterior),
      porDia: {
        atual: concluidosPorDia(consultas, janelas.atual),
        anterior: concluidosPorDia(consultas, janelas.anterior),
      },
      proximas: proximas.length,
      carga: cargaPorProfissional(proximas),
      soMinhaAgenda,
      semVinculo: false,
      unidades,
      unidade,
    };
  });

// ── Financeiro: posições de hoje ────────────────────────────────────────

export interface PosicaoFinanceira {
  hoje: string;
  /** Soma dos saldos das contas; nulo sem conta cadastrada. */
  saldoHoje: number | null;
  atraso: FaixaDeAtraso[];
  totalVencido: number;
  projecao: PontoDaProjecao[];
}

export const getPosicaoFinanceira = createServerFn({ method: "GET" })
  .middleware([exigeFinanceiro])
  .handler(async ({ context }): Promise<PosicaoFinanceira> => {
    const adm = await clienteAdmin();
    const hoje = clinicTodayStr();
    const unidade = context.isAdmin ? null : context.unitId;
    const comUnidade = (q: any) => (unidade ? q.eq("unit_id", unidade) : q);
    const abertos = (tipo: "receivable" | "payable") =>
      lerTudo((de, ate) =>
        comUnidade(
          adm
            .from("financial_transactions")
            .select("amount, due_date")
            .eq("owner_id", context.ownerId)
            .eq("type", tipo)
            .in("status", ["pending", "overdue"])
            .lte("due_date", somarDias(hoje, 30))
            .order("due_date", { ascending: true })
            .order("id", { ascending: true }),
        ).range(de, ate),
      );
    const [contas, aReceber, aPagar] = await Promise.all([
      comUnidade(
        adm.from("financial_accounts").select("current_balance").eq("owner_id", context.ownerId),
      ),
      abertos("receivable"),
      abertos("payable"),
    ]);
    if (contas.error) throw new Error(contas.error.message);
    const linhas = (contas.data ?? []) as any[];
    // Sem conta, ou com todas zeradas no cadastro, o saldo não foi informado:
    // mesma regra do cartão "Caixa hoje". Projetar a partir de R$ 0,00 seria
    // afirmar um caixa negativo que ninguém sabe se existe.
    const informado = linhas.some((c) => Number(c.current_balance ?? 0) !== 0);
    const saldoHoje = informado
      ? Math.round(linhas.reduce((s, c) => s + Number(c.current_balance ?? 0), 0) * 100) / 100
      : null;
    const titulos = (l: any[]) =>
      l.map((t) => ({ amount: Number(t.amount ?? 0), due_date: String(t.due_date) }));
    const atraso = faixasDeAtraso(titulos(aReceber), hoje);
    return {
      hoje,
      saldoHoje,
      atraso,
      totalVencido: Math.round(atraso.reduce((s, f) => s + f.valor, 0) * 100) / 100,
      projecao: projecaoDeCaixa(saldoHoje ?? 0, titulos(aReceber), titulos(aPagar), hoje),
    };
  });

// ── Comercial: a jornada da mesma coorte ────────────────────────────────

export interface JornadaComercial {
  etapas: EtapaDaJornada[];
  porOrigem: (LinhaPorOrigem & { rotulo: string })[];
}

const FILTROS: FiltroDePeriodo[] = ["hoje", "ontem", "7d", "30d", "mes", "mes_passado", "90d"];

export const getJornadaComercial = createServerFn({ method: "GET" })
  .middleware([exigeAtendimentos])
  .inputValidator((input: { filtro?: FiltroDePeriodo } | undefined) => ({
    filtro: FILTROS.includes(input?.filtro as FiltroDePeriodo)
      ? (input!.filtro as FiltroDePeriodo)
      : ("30d" as FiltroDePeriodo),
  }))
  .handler(async ({ data, context }): Promise<JornadaComercial> => {
    // O espelho do WhatsApp é lido com a chave de serviço, sempre com o
    // `owner_id` do consultório (mesma razão de `getPainelDoAtendimento`).
    const adm = await clienteAdmin();
    const agora = Date.now();
    const { atual } = periodosDoFiltro(data.filtro, agora);
    const iso = (ms: number) => new Date(ms).toISOString();

    const [entradas, consultasLidas, sinais, manuais] = await Promise.all([
      lerTudo((de, ate) =>
        adm
          .from("wa_primeira_entrada")
          .select("crm_conversation_id, primeira_em")
          .eq("owner_id", context.ownerId)
          .like("crm_conversation_id", "%@s.whatsapp.net")
          .gte("primeira_em", iso(atual.de))
          .lt("primeira_em", iso(Math.min(atual.ate, agora + 1)))
          .order("primeira_em", { ascending: true })
          .range(de, ate),
      ),
      lerTudo((de, ate) =>
        adm
          .from("appointments")
          .select("patient_id, created_at, status, actual_revenue")
          .eq("owner_id", context.ownerId)
          .not("patient_id", "is", null)
          .gte("created_at", iso(atual.de))
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(de, ate),
      ),
      lerTudo((de, ate) =>
        adm
          .from("conversa_origem_automatica")
          .select("conversation_id, origem")
          .eq("owner_id", context.ownerId)
          .range(de, ate),
      ),
      lerTudo((de, ate) =>
        adm
          .from("lead_origem")
          .select("chave, origem")
          .eq("owner_id", context.ownerId)
          .order("chave", { ascending: true })
          .range(de, ate),
      ),
    ]);

    // Telefone e contato de cada paciente agendado.
    const ids = [...new Set(consultasLidas.map((c) => String(c.patient_id)))];
    const pacientes = new Map<string, { fone: string | null; contato: string | null }>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data: lote, error } = await adm
        .from("patients")
        .select("id, phone, crm_contact_id")
        .eq("owner_id", context.ownerId)
        .in("id", ids.slice(i, i + 200));
      if (error) throw new Error(error.message);
      for (const p of (lote ?? []) as any[])
        pacientes.set(String(p.id), { fone: p.phone ?? null, contato: p.crm_contact_id ?? null });
    }
    const consultas: ConsultaDoContato[] = consultasLidas.map((c) => ({
      fone: pacientes.get(String(c.patient_id))?.fone ?? null,
      contato: pacientes.get(String(c.patient_id))?.contato ?? null,
      criadoEm: Date.parse(c.created_at),
      status: String(c.status),
      valor: Number(c.actual_revenue ?? 0),
    }));

    // Origem: a escolha manual da recepção vale mais; senão, os sinais das
    // conversas do mesmo número.
    const sinaisPorFone = new Map<string, string[]>();
    const sinaisPorConversa = new Map<string, string[]>();
    for (const s of sinais) {
      const conv = String(s.conversation_id);
      sinaisPorConversa.set(conv, [...(sinaisPorConversa.get(conv) ?? []), String(s.origem)]);
      const f = foneCanonico(conv.split("@")[0]);
      if (f) sinaisPorFone.set(f, [...(sinaisPorFone.get(f) ?? []), String(s.origem)]);
    }
    const manualPorChave = new Map<string, string>(
      manuais.map((m) => [String(m.chave), String(m.origem)]),
    );
    const novos: ContatoNovo[] = entradas.map((e) => {
      const conversa = String(e.crm_conversation_id);
      const fone = foneCanonico(conversa.split("@")[0]);
      const manual =
        (fone ? manualPorChave.get(fone) : null) ?? manualPorChave.get(`conv:${conversa}`);
      const automaticos = [
        ...(fone ? (sinaisPorFone.get(fone) ?? []) : []),
        ...(sinaisPorConversa.get(conversa) ?? []),
      ];
      return {
        conversa,
        em: Date.parse(e.primeira_em),
        origem: resolverOrigem(manual, automaticos).tipo,
      };
    });

    return {
      etapas: jornadaDaCoorte(novos, consultas),
      porOrigem: conversaoPorOrigem(novos, consultas).map((l) => ({
        ...l,
        rotulo: rotuloDaOrigem(l.origem as OrigemDoLead),
      })),
    };
  });

// ── Onde agir ───────────────────────────────────────────────────────────

export interface AcaoSugerida {
  area: "Agenda" | "Comercial" | "Financeiro" | "Locações";
  texto: string;
  destino: "/agenda" | "/atendimentos/chat" | "/recebimentos" | "/locacoes";
  rotuloDoDestino: string;
}

/** As situações reais que pedem ação, só das áreas que a pessoa alcança. Quem
 *  mostra escolhe quais (por painel) e corta em três. */
export const getOndeAgir = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .handler(async ({ context }): Promise<AcaoSugerida[]> => {
    const supabase: any = context.supabase;
    const pode = (area: "agenda" | "atendimentos" | "financeiro") =>
      podeVerArea(context.memberRole, area, null, context.acessosExtras);
    const hoje = clinicTodayStr();
    const unidade = context.isAdmin ? null : context.unitId;
    const comUnidade = (q: any) => (unidade ? q.eq("unit_id", unidade) : q);
    const acoes: AcaoSugerida[] = [];
    const plural = (n: number, um: string, varios: string) => (n === 1 ? um : varios);

    if (pode("financeiro")) {
      const adm = await clienteAdmin();
      const { data } = await comUnidade(
        adm
          .from("financial_transactions")
          .select("amount")
          .eq("owner_id", context.ownerId)
          .eq("type", "receivable")
          .in("status", ["pending", "overdue"])
          .lt("due_date", hoje)
          .limit(1000),
      );
      const total = ((data ?? []) as any[]).reduce((s, t) => s + Number(t.amount ?? 0), 0);
      if (total > 0)
        acoes.push({
          area: "Financeiro",
          texto: `${total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} em recebíveis vencidos`,
          destino: "/recebimentos",
          rotuloDoDestino: "Abrir Recebimentos em atraso",
        });
    }
    if (pode("atendimentos")) {
      const adm = await clienteAdmin();
      const { count } = await adm
        .from("wa_conversations")
        .select("crm_conversation_id", { count: "exact", head: true })
        .eq("owner_id", context.ownerId)
        .like("crm_conversation_id", "%@s.whatsapp.net")
        .eq("last_message_from_me", false)
        .gte("last_message_at", new Date(Date.now() - 86_400_000).toISOString());
      if (count && count > 0)
        acoes.push({
          area: "Comercial",
          texto: `${count} ${plural(count, "conversa aguarda", "conversas aguardam")} resposta nas últimas 24 horas`,
          destino: "/atendimentos/chat",
          rotuloDoDestino: "Abrir o Chat",
        });
    }
    if (pode("agenda")) {
      const { count } = await comUnidade(
        supabase
          .from("appointments")
          .select("id", { count: "exact", head: true })
          .eq("owner_id", context.ownerId)
          .eq("status", "pending")
          .gte("date", hoje)
          .lte("date", somarDias(hoje, 6)),
      );
      if (count && count > 0)
        acoes.push({
          area: "Agenda",
          texto: `${count} ${plural(count, "consulta", "consultas")} dos próximos 7 dias ainda sem confirmação`,
          destino: "/agenda",
          rotuloDoDestino: "Abrir a Agenda",
        });
      const { count: loc } = await comUnidade(
        supabase
          .from("locacoes")
          .select("id", { count: "exact", head: true })
          .eq("owner_id", context.ownerId)
          .eq("status", "pending"),
      );
      if (loc && loc > 0)
        acoes.push({
          area: "Locações",
          texto: `${loc} ${plural(loc, "pedido de sala aguarda", "pedidos de sala aguardam")} confirmação`,
          destino: "/locacoes",
          rotuloDoDestino: "Abrir Locações",
        });
    }
    return acoes;
  });
