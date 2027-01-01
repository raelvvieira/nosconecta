/* eslint-disable @typescript-eslint/no-explicit-any */
import { sinaisDaFicha, type SinalDaFicha } from "@/lib/atendimentos/rotulosDaLeitura";
import { createServerFn } from "@tanstack/react-start";
import { clinicTodayStr } from "@/lib/date";
import { requireClinicMembership } from "@/lib/auth/clinic-context.middleware";
import {
  REGRAS_CLIENTES_PADRAO,
  REGRAS_LEADS_PADRAO,
  REGRAS_PERDIDOS_PADRAO,
  classificar,
  colunasDosLeads,
  regrasOuPadrao,
  type RegraDeFunil,
} from "@/lib/atendimentos/funnelRules";
import { ehPublico, publicoDoContato, type Publico } from "@/lib/atendimentos/publico";
import {
  DIAS_PARA_PARADO,
  faixaDaNota,
  foneCanonico,
  leituraGuardada,
  notaDoLead,
  riscoDoLead,
  type Faixa,
  type Ritmo,
  type SituacaoNaAgenda,
} from "../../../supabase/functions/_shared/inteligencia-do-lead.ts";

// O funil de Clientes.
//
// A etapa é calculada, e a regra do cálculo é configurável — por isso a
// classificação acontece AQUI e não no banco. A view devolve os sinais de cada
// paciente (a parte cara: os joins sobre consultas, planos e itens); a
// sequência de "primeira regra que casar vence" é barata e precisa ler a
// configuração da clínica.

const TABELA_AUSENTE = "42P01";

function ausente(error: any): boolean {
  return (
    !!error &&
    (error.code === TABELA_AUSENTE || /does not exist/i.test(String(error.message ?? "")))
  );
}

// ── O público: qual dos três funis ──────────────────────────────────────────

/** Mensagens da pessoa que denunciam o público, sem ler a conversa inteira. */
const PALAVRAS_DO_PUBLICO =
  "body.ilike.%mentoria%,body.ilike.%paciente modelo%,body.ilike.%pacientes modelo%";

/**
 * O público de cada telefone (forma canônica), pelo anúncio que trouxe a
 * pessoa (`ai_agent_sessions.anuncio`) e pelo que ela escreveu. Quem não
 * aparece no mapa é atendimento.
 */
async function mapaDePublicos(supabase: any, ownerId: string): Promise<Map<string, Publico>> {
  // As sessões da Luna e as mensagens do espelho são lidas com a chave de
  // serviço, sempre com o `owner_id` na consulta. A regra de acesso por linha
  // deixa a leitura das mensagens lenta (≈6 s com o teto de 8 s da sessão), e
  // quando estourava o painel inteiro falhava. Ambas as tabelas são da clínica
  // toda (a regra delas é só `owner_id`), então o resultado é o mesmo.
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const leitor: any = supabaseAdmin;
  const anuncios = new Map<string, { titulo: string | null; copy: string | null }>();
  const gravados = new Map<string, Publico>();
  for (let pagina = 0; ; pagina++) {
    let { data, error } = await leitor
      .from("ai_agent_sessions")
      .select("contact_id, anuncio, publico")
      .eq("owner_id", ownerId)
      .range(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA - 1);
    // Antes da migration dos módulos a coluna `publico` não existe.
    if (error && /publico/.test(String(error.message ?? ""))) {
      ({ data, error } = await leitor
        .from("ai_agent_sessions")
        .select("contact_id, anuncio")
        .eq("owner_id", ownerId)
        .range(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA - 1));
    }
    if (error) {
      if (ausente(error)) break;
      throw new Error(error.message);
    }
    for (const s of data ?? []) {
      const fone = foneCanonico(String(s.contact_id ?? ""));
      if (!fone) continue;
      // O público gravado pela Luna vence o cálculo: é o mesmo rótulo que
      // decidiu a instrução daquela conversa.
      if (ehPublico(s.publico) && s.publico !== "atendimento") gravados.set(fone, s.publico);
      const a = s.anuncio && typeof s.anuncio === "object" ? s.anuncio : {};
      const atual = anuncios.get(fone);
      // Um anúncio com texto vence um vazio: a sessão mais antiga pode ter
      // vindo sem nada e a nova, do anúncio.
      if (!atual || (!atual.titulo && !atual.copy)) {
        anuncios.set(fone, { titulo: a.titulo ?? null, copy: a.copy ?? null });
      }
    }
    if (!data || data.length < POR_PAGINA) break;
  }

  const mensagens = new Map<string, string[]>();
  for (let pagina = 0; ; pagina++) {
    const { data, error } = await leitor
      .from("wa_messages")
      .select("crm_conversation_id, body")
      .eq("owner_id", ownerId)
      .eq("from_me", false)
      .or(PALAVRAS_DO_PUBLICO)
      .range(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA - 1);
    if (error) {
      if (ausente(error)) break;
      throw new Error(error.message);
    }
    for (const m of data ?? []) {
      const fone = foneCanonico(String(m.crm_conversation_id ?? ""));
      if (!fone) continue;
      mensagens.set(fone, [...(mensagens.get(fone) ?? []), String(m.body ?? "")]);
    }
    if (!data || data.length < POR_PAGINA) break;
  }

  const mapa = new Map<string, Publico>(gravados);
  for (const fone of new Set([...anuncios.keys(), ...mensagens.keys()])) {
    if (mapa.has(fone)) continue;
    const a = anuncios.get(fone);
    const publico = publicoDoContato({
      anuncioTitulo: a?.titulo,
      anuncioCopy: a?.copy,
      mensagens: mensagens.get(fone) ?? [],
    });
    if (publico !== "atendimento") mapa.set(fone, publico);
  }
  // A escolha da equipe por último: vence o anúncio, a conversa e a Luna.
  for (const [fone, p] of await posicoesManuais(supabase, ownerId)) {
    if (!p.publico) continue;
    if (p.publico === "atendimento") mapa.delete(fone);
    else mapa.set(fone, p.publico);
  }
  return mapa;
}

// ── O que a equipe mudou à mão ──────────────────────────────────────────────

interface PosicaoManual {
  publico: Publico | null;
  etapa: string | null;
}

/**
 * Funil e etapa escolhidos à mão no quadro, por telefone canônico. Vencem o
 * cálculo: a equipe viu na conversa o que a leitura automática não viu.
 * Sem a migration, nada muda.
 */
async function posicoesManuais(
  supabase: any,
  ownerId: string,
): Promise<Map<string, PosicaoManual>> {
  const mapa = new Map<string, PosicaoManual>();
  for (let pagina = 0; ; pagina++) {
    const { data, error } = await supabase
      .from("lead_posicao_manual")
      .select("fone, publico, etapa")
      .eq("owner_id", ownerId)
      .range(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA - 1);
    if (error) {
      if (ausente(error)) break;
      throw new Error(error.message);
    }
    for (const l of data ?? []) {
      mapa.set(String(l.fone), {
        publico: ehPublico(l.publico) ? l.publico : null,
        etapa: l.etapa ? String(l.etapa) : null,
      });
    }
    if (!data || data.length < POR_PAGINA) break;
  }
  return mapa;
}

function publicoDoFone(mapa: Map<string, Publico>, fone: string | null | undefined): Publico {
  const chave = foneCanonico(fone);
  return (chave && mapa.get(chave)) || "atendimento";
}

/** O público de cada telefone que NÃO é atendimento. A tela de Perdidos
 *  filtra no cliente com isto; Leads e Clientes filtram no servidor. */
export const getPublicosDosContatos = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .handler(async ({ context }): Promise<Record<string, Publico>> => {
    const mapa = await mapaDePublicos(context.supabase, context.ownerId);
    return Object.fromEntries(mapa);
  });

function validarPublico(input: { publico?: Publico } | undefined): { publico: Publico } {
  return { publico: ehPublico(input?.publico) ? input.publico : "atendimento" };
}

export interface ClienteNoFunil {
  patientId: string;
  /** As unidades que atendem a pessoa. */
  unidades: string[];
  name: string;
  phone: string | null;
  crmContactId: string | null;
  ultimaConsulta: string | null;
  stage: string;
  /** Consultas concluídas — a partir de 3, "cliente fiel" (etiqueta no cartão). */
  consultas: number;
  /** Tem orçamento ou tratamento em aberto (etiqueta no cartão, não coluna). */
  planoEmAberto: boolean;
}

export interface FunilDeClientes {
  regras: RegraDeFunil[];
  clientes: ClienteNoFunil[];
  contagem: Record<string, number>;
  /** View ainda não criada no banco. A tela avisa em vez de quebrar. */
  indisponivel: boolean;
}

/** Quantas linhas por ida ao PostgREST. O padrão dele é devolver no máximo
 *  1000 — pedir mais numa tacada não adianta, então o jeito de ver a base
 *  inteira é paginar até esgotar. */
const POR_PAGINA = 1000;

export const POR_COLUNA = 20;

function comEscopo(query: any, context: any) {
  const q = query.eq("owner_id", context.ownerId);
  return context.unitId ? q.eq("unit_id", context.unitId) : q;
}

/**
 * Todos os pacientes já classificados, com a contagem por coluna.
 *
 * Traz a base inteira de propósito: a contagem por coluna tem que ser exata, e
 * sem um CASE no banco não há como agrupar lá. São seis colunas pequenas por
 * paciente — o custo está nos joins, que continuam no SQL.
 *
 * O teto disso é da ordem de alguns milhares de pacientes. Passando muito
 * disso, volta a pedir solução no banco — e aí, com as regras já estabilizadas,
 * gerar o CASE a partir da configuração vira uma opção razoável.
 */
export const getFunilDeClientes = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator(validarPublico)
  .handler(async ({ data: entrada, context }): Promise<FunilDeClientes> => {
    const supabase: any = context.supabase;
    const publicos = await mapaDePublicos(supabase, context.ownerId);

    const { data: config, error: erroConfig } = await supabase
      .from("clinic_funnel_rules")
      .select("clientes")
      .eq("owner_id", context.ownerId)
      .maybeSingle();
    // Configuração ausente não é erro: significa "usar as regras de fábrica".
    const regrasBase = regrasOuPadrao(erroConfig ? null : config?.clientes, REGRAS_CLIENTES_PADRAO);
    // "Não Compareceu" não existe aqui desde 26/11: é do funil de Leads. Quem já
    // é cliente e faltou num horário novo continua cliente, pelo tempo desde a
    // última consulta concluída.
    const regras = regrasBase;

    // Quem é atendido em mais de uma unidade aparece no funil das duas.
    const { data: deVarias, error: erroExtras } = await supabase
      .from("patients")
      .select("id, unidades_extras")
      .eq("owner_id", context.ownerId)
      .neq("unidades_extras", "{}")
      .limit(1000);
    if (erroExtras) throw new Error(erroExtras.message);
    const extrasDe = new Map<string, string[]>(
      ((deVarias ?? []) as any[]).map((p) => [String(p.id), p.unidades_extras ?? []]),
    );

    const linhas: any[] = [];
    for (let pagina = 0; ; pagina++) {
      const { data, error } = await comEscopo(
        supabase
          .from("patient_funnel_signals")
          .select(
            "patient_id, unit_id, name, phone, crm_contact_id, ultima_concluida, teve_consulta, consultas_concluidas, tem_orcamento_aberto, tem_tratamento_pendente, dias_sem_consulta, tem_consulta_futura",
          ),
        context,
      )
        // Só quem tem atendimento CONFIRMADO. A clínica redefiniu a fronteira
        // em 14/10: confirmar o atendimento é o que transforma lead em
        // cliente, e antes disso a pessoa vive no funil de Leads.
        //
        // Sem este filtro o quadro trazia as 3.268 fichas, das quais 3.227
        // nunca se consultaram — a importação antiga inteira, numa coluna
        // chamada "Novo" que ninguém abriria.
        .eq("teve_consulta", true)
        .order("name", { ascending: true })
        .range(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA - 1);
      if (error) {
        if (ausente(error)) {
          return { regras, clientes: [], contagem: {}, indisponivel: true };
        }
        throw new Error(error.message);
      }
      linhas.push(...(data ?? []));
      // Página incompleta = acabou. Evita uma ida a mais só para descobrir que
      // não há nada, que é o custo de olhar só o total.
      if (!data || data.length < POR_PAGINA) break;
    }

    const contagem: Record<string, number> = {};
    for (const regra of regras) contagem[regra.id] = 0;

    const clientes: ClienteNoFunil[] = linhas
      .filter((row) => publicoDoFone(publicos, row.phone) === entrada.publico)
      .map((row) => {
        const stage = classificar(regrasBase, {
          teveConsulta: !!row.teve_consulta,
          consultasConcluidas: Number(row.consultas_concluidas ?? 0),
          temOrcamentoAberto: !!row.tem_orcamento_aberto,
          temTratamentoPendente: !!row.tem_tratamento_pendente,
          diasSemConsulta: row.dias_sem_consulta ?? null,
          temConsultaFutura: !!row.tem_consulta_futura,
        });
        contagem[stage] = (contagem[stage] ?? 0) + 1;
        return {
          patientId: String(row.patient_id),
          unidades: [row.unit_id, ...(extrasDe.get(String(row.patient_id)) ?? [])].filter(Boolean),
          name: row.name ?? "",
          phone: row.phone ?? null,
          crmContactId: row.crm_contact_id ?? null,
          ultimaConsulta: row.ultima_concluida ?? null,
          stage,
          consultas: Number(row.consultas_concluidas ?? 0),
          planoEmAberto: !!row.tem_orcamento_aberto || !!row.tem_tratamento_pendente,
        };
      });

    return { regras, clientes, contagem, indisponivel: false };
  });

/** As regras dos dois funis, para a tela de edição e para o quadro de
 *  Perdidos — que classifica no cliente, com os sinais que já tem em mãos. */
export const getRegrasDosFunis = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .handler(
    async ({
      context,
    }): Promise<{ clientes: RegraDeFunil[]; perdidos: RegraDeFunil[]; leads: RegraDeFunil[] }> => {
      const supabase: any = context.supabase;
      const { data, error } = await supabase
        .from("clinic_funnel_rules")
        .select("clientes, perdidos, leads")
        .eq("owner_id", context.ownerId)
        .maybeSingle();
      if (error && !ausente(error)) throw new Error(error.message);
      return {
        clientes: regrasOuPadrao(data?.clientes, REGRAS_CLIENTES_PADRAO),
        perdidos: regrasOuPadrao(data?.perdidos, REGRAS_PERDIDOS_PADRAO),
        leads: regrasOuPadrao(data?.leads, REGRAS_LEADS_PADRAO),
      };
    },
  );

export const salvarRegrasDoFunil = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { funil: "clientes" | "perdidos" | "leads"; regras: RegraDeFunil[] }) => {
    if (!input.regras?.length) throw new Error("O funil precisa de ao menos uma etapa.");
    if (!input.regras.some((r) => r.ativa)) {
      throw new Error("Ao menos uma etapa precisa estar ligada — senão nenhum card teria coluna.");
    }
    for (const r of input.regras) {
      if (!r.nome?.trim()) throw new Error("Toda etapa precisa de um nome.");
      if (r.valor !== undefined && (!Number.isFinite(r.valor) || r.valor < 0)) {
        throw new Error(`O prazo de "${r.nome}" precisa ser um número de dias.`);
      }
    }
    return input;
  })
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    const supabase: any = context.supabase;
    const { error } = await supabase.from("clinic_funnel_rules").upsert(
      {
        owner_id: context.ownerId,
        [data.funil]: data.regras,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "owner_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ── O funil de Leads ────────────────────────────────────────────────────────

export interface LeadNoFunil {
  /** A forma canônica do telefone — a identidade de uma pessoa aqui. */
  fone: string;
  crmContactId: string | null;
  name: string;
  ultimaMensagem: string | null;
  diasEmSilencio: number | null;
  temAgendamento: boolean;
  stage: string;
  /** Calado há mais de `DIAS_PARA_PARADO` dias, sem horário à frente. Fica na
   *  coluna onde parou; o quadro esconde até alguém pedir. */
  parado: boolean;
  /** A nota de 0 a 100. `null` enquanto a conversa não foi lida. */
  nota: number | null;
  faixa: Faixa | null;
  /** Os motivos que mais pesaram na nota. */
  motivos: string[];
  procedimento: string | null;
  /** Em reais. */
  valor: number | null;
  valorFonte: "conversa" | "tabela" | null;
  valorAPartirDe: boolean;
  porque: string | null;
  proximaAcao: string | null;
  risco: { nivel: "alto" | "medio" | "baixo"; motivo: string | null; curto: string | null };
  /** A conversa mais recente, para abrir no chat. */
  conversationId: string | null;
  /** No funil de Paciente modelo: em que pé está a reserva da pessoa. */
  reserva?: string | null;
  /** A etapa foi escolhida à mão pela equipe, e não calculada. */
  etapaManual?: boolean;
  /** O anúncio que trouxe a pessoa (título que o WhatsApp manda), se veio de um. */
  anuncio?: string | null;
  /** O que a Leitura da conversa viu e muda o que se faz agora. */
  sinais?: SinalDaFicha[];
}

export interface ResumoDaColuna {
  ativos: number;
  parados: number;
  /** A soma dos valores de todos (ativos e parados), em reais. */
  valor: number;
}

export interface FunilDeLeads {
  /** Na ordem do quadro (o caminho), já só as ativas. */
  colunas: RegraDeFunil[];
  regras: RegraDeFunil[];
  leads: LeadNoFunil[];
  contagem: Record<string, number>;
  resumo: Record<string, ResumoDaColuna>;
  /** Quantos leads já têm leitura da conversa. */
  lidos: number;
  /** `true` quando a view ainda não existe — migration pendente. */
  indisponivel: boolean;
  /** Só na consulta de UMA pessoa (`fone`): o funil dela, ou por que ela
   *  não está em nenhum (já é cliente, foi desqualificada ou perdida). */
  publicoDaPessoa?: Publico;
  foraDoFunil?: "cliente" | "desqualificado" | "perdido" | "sem_conversa" | null;
}

/**
 * Todos os leads já classificados, com a contagem e o valor por coluna.
 *
 * ── O que mudou em 30/10 ────────────────────────────────────────────────
 *
 * Até aqui a coluna saía só da agenda e do tempo de silêncio. Agora sai do
 * ponto da conversa (lido pela rotina `inteligencia-do-lead`) e da agenda,
 * que vence sempre: Novo Contato → Interessado → Proposta → Horário
 * Oferecido → Agendado → Não Compareceu.
 *
 * Quem sumiu não muda de coluna: fica onde parou, marcado como parado. A
 * coluna "Esfriando" escondia em que ponto a pessoa tinha parado, que é
 * justamente o que diz quanto ela valia.
 *
 * Quem sai daqui continua saindo pelos dois caminhos explícitos: confirmar o
 * atendimento na agenda (vira cliente) ou ser desqualificado (vira perdido).
 */
export const getFunilDeLeads = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { publico?: Publico; fone?: string | null } | undefined) => ({
    ...validarPublico(input),
    // Com `fone`: só esta pessoa, em qualquer funil (é o que o chat usa).
    fone: input?.fone ? foneCanonico(String(input.fone)) : null,
  }))
  .handler(async ({ data: entrada, context }): Promise<FunilDeLeads> => {
    const supabase: any = context.supabase;
    const publicos = await mapaDePublicos(supabase, context.ownerId);

    const { data: config, error: erroConfig } = await supabase
      .from("clinic_funnel_rules")
      .select("leads")
      .eq("owner_id", context.ownerId)
      .maybeSingle();
    const regras = regrasOuPadrao(erroConfig ? null : config?.leads, REGRAS_LEADS_PADRAO);
    const colunas = colunasDosLeads(regras);
    const vazio = (indisponivel: boolean): FunilDeLeads => ({
      colunas,
      regras,
      leads: [],
      contagem: {},
      resumo: {},
      lidos: 0,
      indisponivel,
    });

    const linhas: any[] = [];
    for (let pagina = 0; ; pagina++) {
      // Sem filtro de unidade: lead do WhatsApp não tem unidade (a view nem
      // tem a coluna), e filtrar por ela derrubava o quadro de quem é de uma
      // unidade só — a recepção.
      let consulta = supabase
        .from("lead_funnel_signals")
        .select(
          "fone, crm_contact_id, name, ultima_mensagem, dias_em_silencio, tem_agendamento, teve_consulta, desqualificado, proximo_agendamento, faltou_em",
        )
        .eq("owner_id", context.ownerId);
      // As duas saídas do funil, aplicadas no banco: quem confirmou
      // atendimento é cliente, quem foi desqualificado é perdido. Para UMA
      // pessoa elas não filtram: a resposta diz por que ela está fora.
      consulta = entrada.fone
        ? consulta.eq("fone", entrada.fone)
        : consulta.eq("teve_consulta", false).eq("desqualificado", false);
      const { data, error } = await consulta
        .order("ultima_mensagem", { ascending: false, nullsFirst: false })
        .range(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA - 1);
      if (error) {
        if (ausente(error)) return vazio(true);
        throw new Error(error.message);
      }
      if (entrada.fone) {
        const row = (data ?? [])[0];
        if (!row) return { ...vazio(false), foraDoFunil: "sem_conversa" };
        if (row.teve_consulta) return { ...vazio(false), foraDoFunil: "cliente" };
        if (row.desqualificado) return { ...vazio(false), foraDoFunil: "desqualificado" };
        entrada.publico = publicoDoFone(publicos, row.fone);
        linhas.push(row);
        break;
      }
      linhas.push(
        ...(data ?? []).filter((row: any) => publicoDoFone(publicos, row.fone) === entrada.publico),
      );
      if (!data || data.length < POR_PAGINA) break;
    }

    // Quem foi marcado como perdido (com motivo) sai do funil de Leads e passa
    // a viver no de Perdidos. Reabrir apaga a marca e o lead volta sozinho.
    {
      const { data: perdidos, error: erroPerdidos } = await supabase
        .from("leads_perdidos")
        .select("fone")
        .eq("owner_id", context.ownerId);
      if (erroPerdidos && !ausente(erroPerdidos)) throw new Error(erroPerdidos.message);
      const fonesPerdidos = new Set(
        (perdidos ?? []).map((p: any) => foneCanonico(String(p.fone ?? ""))),
      );
      if (entrada.fone && fonesPerdidos.has(entrada.fone))
        return { ...vazio(false), foraDoFunil: "perdido" };
      if (fonesPerdidos.size) {
        for (let i = linhas.length - 1; i >= 0; i--)
          if (fonesPerdidos.has(foneCanonico(String(linhas[i].fone)))) linhas.splice(i, 1);
      }
    }

    // A leitura de cada conversa. Sem ela (plano sem IA, ou ainda não lida)
    // o lead fica em Novo Contato, ou onde a agenda disser.
    const lidas = new Map<string, any>();
    for (let pagina = 0; ; pagina++) {
      let leituras = supabase
        .from("lead_inteligencia")
        .select("fone, conversation_id, leitura, ritmo")
        .eq("owner_id", context.ownerId);
      if (entrada.fone) leituras = leituras.eq("fone", entrada.fone);
      const { data, error } = await leituras.range(
        pagina * POR_PAGINA,
        (pagina + 1) * POR_PAGINA - 1,
      );
      if (error) {
        if (ausente(error)) break;
        throw new Error(error.message);
      }
      for (const l of data ?? []) lidas.set(String(l.fone), l);
      if (!data || data.length < POR_PAGINA) break;
    }

    const manuais = await posicoesManuais(supabase, context.ownerId);

    // O nome no card é o do CADASTRO (11/12): o paciente, ou o nome que a
    // clínica deu no chat. O do perfil do WhatsApp ("Dypis") só sobra quando
    // não há nenhum dos dois.
    const [nomeCerto, anuncioDe, sinaisDe] = await Promise.all([
      nomesUnificados(context.ownerId),
      anunciosPorFone(context.ownerId),
      sinaisPorFone(context.ownerId),
    ]);
    const agora = new Date();
    const contagem: Record<string, number> = {};
    const resumo: Record<string, ResumoDaColuna> = {};
    for (const regra of regras) {
      contagem[regra.id] = 0;
      resumo[regra.id] = { ativos: 0, parados: 0, valor: 0 };
    }

    // No funil de Paciente modelo, a reserva manda na coluna: quem escolheu o
    // dia e falta o sinal está em "Horário Oferecido", quem pagou está em
    // "Agendado", quem faltou em "Não Compareceu". A conversa só decide antes
    // de existir reserva.
    const reservas = new Map<
      string,
      { status: string; valor: number | null; oferta: string | null }
    >();
    if (entrada.publico === "paciente_modelo") {
      const { data: rs, error: erroReservas } = await supabase
        .from("mentoria_reservas")
        .select("fone, status, updated_at, mentoria_ofertas(nome, preco_vista)")
        .eq("owner_id", context.ownerId)
        .order("updated_at", { ascending: true });
      if (erroReservas && !ausente(erroReservas)) throw new Error(erroReservas.message);
      for (const r of rs ?? []) {
        const fone = foneCanonico(String(r.fone ?? ""));
        if (!fone) continue;
        reservas.set(fone, {
          status: String(r.status),
          valor:
            r.mentoria_ofertas?.preco_vista == null ? null : Number(r.mentoria_ofertas.preco_vista),
          oferta: r.mentoria_ofertas?.nome ?? null,
        });
      }
    }
    const COLUNA_DA_RESERVA: Record<string, string> = {
      dia_escolhido: "horario_oferecido",
      sinal_pendente: "horario_oferecido",
      confirmada: "agendado",
      faltou: "nao_compareceu",
    };
    const ROTULO_DA_RESERVA: Record<string, string> = {
      interesse: "Interesse",
      dia_escolhido: "Dia escolhido",
      sinal_pendente: "Sinal pendente",
      confirmada: "Reserva confirmada",
      compareceu: "Compareceu",
      faltou: "Faltou",
      cancelada: "Reserva cancelada",
    };

    let lidos = 0;
    const leads: LeadNoFunil[] = linhas.map((row) => {
      const lida = lidas.get(String(row.fone));
      const leitura = leituraGuardada(lida?.leitura);
      const ritmo = (lida?.ritmo ?? null) as Ritmo | null;
      if (leitura) lidos++;

      const situacao: SituacaoNaAgenda = row.proximo_agendamento
        ? "agendado"
        : row.faltou_em
          ? "nao_compareceu"
          : null;
      const reserva = reservas.get(foneCanonico(String(row.fone)) ?? "");
      const colunaDaReserva = reserva ? COLUNA_DA_RESERVA[reserva.status] : undefined;
      const etapaManual = manuais.get(foneCanonico(String(row.fone)) ?? "")?.etapa ?? null;
      // "Não compareceu" marcado à mão vale só até haver um horário futuro:
      // quem voltou a agendar está em "Agendado", como a recepção espera.
      const manual =
        !!etapaManual &&
        colunas.some((c) => c.id === etapaManual) &&
        !(etapaManual === "nao_compareceu" && situacao === "agendado");
      const stage = manual
        ? (etapaManual as string)
        : colunaDaReserva && regras.some((r) => r.id === colunaDaReserva)
          ? colunaDaReserva
          : classificar(regras, {
              temAgendamento: !!row.tem_agendamento,
              diasEmSilencio: row.dias_em_silencio ?? null,
              situacaoNaAgenda: situacao,
              etapaDaConversa: leitura?.etapa ?? null,
            });
      // Quem faltou é justamente quem a recepção precisa chamar para remarcar:
      // nunca fica escondido em "parados", por mais tempo que a conversa esteja
      // calada.
      const parado =
        situacao !== "agendado" &&
        situacao !== "nao_compareceu" &&
        row.dias_em_silencio !== null &&
        row.dias_em_silencio !== undefined &&
        row.dias_em_silencio > DIAS_PARA_PARADO;
      const nota = leitura || ritmo ? notaDoLead(leitura, ritmo, situacao) : null;
      const valor = reserva?.valor ?? leitura?.valor ?? null;

      contagem[stage] = (contagem[stage] ?? 0) + 1;
      const r = (resumo[stage] ??= { ativos: 0, parados: 0, valor: 0 });
      if (parado) r.parados++;
      else r.ativos++;
      r.valor += valor ?? 0;

      return {
        fone: String(row.fone),
        crmContactId: row.crm_contact_id ?? null,
        name: nomeCerto.get(foneCanonico(String(row.fone)) ?? "") || row.name || "Sem nome",
        anuncio: anuncioDe.get(foneCanonico(String(row.fone)) ?? "") ?? null,
        sinais: sinaisDe.get(foneCanonico(String(row.fone)) ?? "") ?? [],
        ultimaMensagem: row.ultima_mensagem ?? null,
        diasEmSilencio: row.dias_em_silencio ?? null,
        temAgendamento: !!row.tem_agendamento,
        stage,
        parado,
        nota: nota?.total ?? null,
        faixa: nota ? faixaDaNota(nota.total) : null,
        motivos: nota?.motivos ?? [],
        procedimento: reserva?.oferta ?? leitura?.procedimentoNome ?? null,
        valor,
        valorFonte: leitura?.valorFonte ?? null,
        valorAPartirDe: leitura?.valorAPartirDe ?? false,
        porque: leitura?.porque || null,
        proximaAcao: leitura?.proximaAcao || null,
        risco: parado
          ? { nivel: "baixo", motivo: null, curto: null }
          : riscoDoLead(leitura, ritmo, situacao, agora),
        conversationId: lida?.conversation_id ?? null,
        reserva: reserva ? (ROTULO_DA_RESERVA[reserva.status] ?? null) : null,
        etapaManual: manual,
      };
    });

    // A melhor oportunidade primeiro; sem nota, pela mensagem mais recente
    // (a ordem que já veio do banco).
    leads.sort((a, b) => (b.nota ?? -1) - (a.nota ?? -1));

    for (const r of Object.values(resumo)) r.valor = Math.round(r.valor * 100) / 100;
    return {
      colunas,
      regras,
      leads,
      contagem,
      resumo,
      lidos,
      indisponivel: false,
      ...(entrada.fone ? { publicoDaPessoa: entrada.publico, foraDoFunil: null } : {}),
    };
  });

/**
 * Muda o card de lugar à mão: outro funil, outra etapa, ou os dois.
 *
 * `undefined` não mexe; `null` devolve aquele ao cálculo automático. Trocar o
 * funil também muda o público gravado na conversa com a assistente, para ela
 * atender pelo módulo certo daqui em diante (paciente modelo, mentoria).
 */
export const moverLead = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { fone: string; publico?: Publico | null; etapa?: string | null }) => {
    const fone = foneCanonico(input?.fone);
    if (!fone) throw new Error("Telefone inválido.");
    if (input.publico !== undefined && input.publico !== null && !ehPublico(input.publico))
      throw new Error("Funil inválido.");
    if (input.etapa !== undefined && input.etapa !== null && !/^[a-z0-9_]{1,60}$/.test(input.etapa))
      throw new Error("Etapa inválida.");
    return { fone, publico: input.publico, etapa: input.etapa };
  })
  .handler(async ({ data, context }) => {
    const supabase: any = context.supabase;
    const { data: atual, error: erroAtual } = await supabase
      .from("lead_posicao_manual")
      .select("publico, etapa")
      .eq("owner_id", context.ownerId)
      .eq("fone", data.fone)
      .maybeSingle();
    if (erroAtual) {
      if (ausente(erroAtual))
        throw new Error("Falta aplicar a atualização do banco para mover cards.");
      throw new Error(erroAtual.message);
    }
    const publico = data.publico === undefined ? (atual?.publico ?? null) : data.publico;
    const etapa = data.etapa === undefined ? (atual?.etapa ?? null) : data.etapa;

    if (!publico && !etapa) {
      const { error } = await supabase
        .from("lead_posicao_manual")
        .delete()
        .eq("owner_id", context.ownerId)
        .eq("fone", data.fone);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase.from("lead_posicao_manual").upsert(
        {
          owner_id: context.ownerId,
          fone: data.fone,
          publico,
          etapa,
          definido_por: context.userId,
          definido_em: new Date().toISOString(),
        },
        { onConflict: "owner_id,fone" },
      );
      if (error) throw new Error(error.message);
    }

    if (data.publico) {
      const { data: sessoes } = await supabase
        .from("ai_agent_sessions")
        .select("id, contact_id, conversation_id")
        .eq("owner_id", context.ownerId);
      const ids = (sessoes ?? [])
        .filter(
          (s: any) =>
            foneCanonico(String(s.contact_id ?? "")) === data.fone ||
            foneCanonico(String(s.conversation_id ?? "").split("@")[0]) === data.fone,
        )
        .map((s: any) => s.id);
      if (ids.length) {
        await supabase
          .from("ai_agent_sessions")
          .update({ publico: data.publico, updated_at: new Date().toISOString() })
          .in("id", ids);
      }
    }
    return { ok: true };
  });

export interface EvidenciaDoLead {
  fato: string;
  texto: string | null;
  em: string | null;
  daClinica: boolean;
}

/**
 * As provas de uma leitura: cada fato com a mensagem que o comprova. Fica
 * fora da lista do quadro para ela não carregar o texto de mil conversas.
 */
export const getEvidenciasDoLead = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { fone: string }) => {
    if (!/^\d{10,13}$/.test(String(input?.fone ?? ""))) throw new Error("Telefone inválido.");
    return input;
  })
  .handler(async ({ data, context }): Promise<EvidenciaDoLead[]> => {
    const supabase: any = context.supabase;
    const { data: lida, error } = await supabase
      .from("lead_inteligencia")
      .select("leitura")
      .eq("owner_id", context.ownerId)
      .eq("fone", data.fone)
      .maybeSingle();
    if (error) {
      if (ausente(error)) return [];
      throw new Error(error.message);
    }
    const leitura = leituraGuardada(lida?.leitura);
    if (!leitura?.evidencias.length) return [];
    const ids = leitura.evidencias.map((e) => e.mensagemId);
    const { data: msgs } = await supabase
      .from("wa_messages")
      .select("id, body, sent_at, from_me")
      .eq("owner_id", context.ownerId)
      .in("id", ids);
    const porId = new Map<string, any>((msgs ?? []).map((m: any) => [String(m.id), m]));
    return leitura.evidencias.map((e) => {
      const m = porId.get(e.mensagemId);
      return {
        fato: e.fato,
        texto: m ? String(m.body ?? "").slice(0, 400) : null,
        em: m?.sent_at ?? null,
        daClinica: !!m?.from_me,
      };
    });
  });

/**
 * O nome de cada pessoa, por telefone, como a clínica o conhece (11/12):
 * o do cadastro do paciente; sem cadastro, o que a clínica deu no chat. É a
 * mesma regra do chat — o Pipeline e a conversa mostram sempre o mesmo nome.
 *
 * Lê em páginas: o banco devolve no máximo mil linhas por vez, e com uma
 * consulta só os pacientes depois do milésimo ficavam com o nome do WhatsApp
 * (foi assim que o Felipe seguiu "Dypis" no Pipeline).
 */
// Guardados por 5 minutos neste servidor: nome e anúncio mudam pouco, e ler
// tudo de novo a cada atualização do Pipeline sobrecarregou o banco (15/12).
const CINCO_MIN = 5 * 60_000;
const memoNomes = new Map<string, { em: number; valor: Promise<Map<string, string>> }>();
const memoAnuncios = new Map<string, { em: number; valor: Promise<Map<string, string>> }>();
function lembrado(
  memo: Map<string, { em: number; valor: Promise<Map<string, string>> }>,
  chave: string,
  ler: () => Promise<Map<string, string>>,
): Promise<Map<string, string>> {
  const tem = memo.get(chave);
  if (tem && Date.now() - tem.em < CINCO_MIN) return tem.valor;
  const valor = ler().catch((e) => {
    memo.delete(chave);
    throw e;
  });
  memo.set(chave, { em: Date.now(), valor });
  return valor;
}

export function nomesUnificados(ownerId: string): Promise<Map<string, string>> {
  return lembrado(memoNomes, ownerId, () => lerNomesUnificados(ownerId));
}

async function lerNomesUnificados(ownerId: string): Promise<Map<string, string>> {
  const { clienteAdmin } = await import("@/lib/auth/cliente-admin");
  const admin = await clienteAdmin();
  const nomes = new Map<string, string>();
  const PAGINA = 1000;
  for (let i = 0; ; i++) {
    const { data, error } = await admin
      .from("wa_contacts")
      .select("nome_definido, phone_e164, crm_contact_id")
      .eq("owner_id", ownerId)
      .not("nome_definido", "is", null)
      .range(i * PAGINA, (i + 1) * PAGINA - 1);
    if (error) break;
    for (const d of (data ?? []) as any[]) {
      const f = foneCanonico(String(d.phone_e164 ?? String(d.crm_contact_id ?? "").split("@")[0]));
      if (f && d.nome_definido?.trim()) nomes.set(f, d.nome_definido.trim());
    }
    if (!data || data.length < PAGINA) break;
  }
  // O paciente vem depois e vence: o cadastro é o nome oficial.
  for (let i = 0; ; i++) {
    const { data, error } = await admin
      .from("patients")
      .select("name, phone")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: true })
      .range(i * PAGINA, (i + 1) * PAGINA - 1);
    if (error) break;
    for (const p of (data ?? []) as any[]) {
      const f = foneCanonico(String(p.phone ?? ""));
      if (f && p.name?.trim()) nomes.set(f, p.name.trim());
    }
    if (!data || data.length < PAGINA) break;
  }
  return nomes;
}

/** Os sinais da ficha mais recente de cada telefone (Leitura da conversa).
 *  Só os sinais saem daqui — a ficha inteira fica para quem pode vê-la. */
const memoSinais = new Map<string, { em: number; valor: Promise<Map<string, SinalDaFicha[]>> }>();
export function sinaisPorFone(ownerId: string): Promise<Map<string, SinalDaFicha[]>> {
  const tem = memoSinais.get(ownerId);
  if (tem && Date.now() - tem.em < CINCO_MIN) return tem.valor;
  const valor = (async () => {
    const mapa = new Map<string, SinalDaFicha[]>();
    const { clienteAdmin } = await import("@/lib/auth/cliente-admin");
    const admin = await clienteAdmin();
    const { data, error } = await (admin as any).rpc("fichas_atuais", { p_owner: ownerId });
    if (error) {
      console.error("[funil] sinais da leitura:", error.message);
      return mapa;
    }
    for (const r of (data ?? []) as any[]) {
      const s = sinaisDaFicha(r.ficha);
      if (s.length) mapa.set(String(r.fone), s);
    }
    return mapa;
  })();
  memoSinais.set(ownerId, { em: Date.now(), valor });
  return valor;
}

/** O anúncio que trouxe cada telefone (o mais recente). Falha = mapa vazio:
 *  o funil não pode deixar de abrir por causa de um filtro. */
export function anunciosPorFone(ownerId: string): Promise<Map<string, string>> {
  return lembrado(memoAnuncios, ownerId, () => lerAnunciosPorFone(ownerId));
}

async function lerAnunciosPorFone(ownerId: string): Promise<Map<string, string>> {
  const { clienteAdmin } = await import("@/lib/auth/cliente-admin");
  const admin = await clienteAdmin();
  const { data, error } = await admin.rpc("anuncios_por_fone", { p_owner: ownerId });
  const mapa = new Map<string, string>();
  if (error) {
    console.error("[funil] anúncios de origem:", error.message);
    return mapa;
  }
  for (const r of (data ?? []) as any[])
    if (r.fone && r.titulo) mapa.set(String(r.fone), String(r.titulo));
  return mapa;
}
