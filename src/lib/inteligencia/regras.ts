// Regras puras da aba Inteligência. Nada aqui lê o banco: recebe linhas e
// devolve números, para dar para testar sem servidor.
import { foneCanonico } from "../../../supabase/functions/_shared/inteligencia-do-lead.ts";

const DIA_MS = 86_400_000;
const utc = (dia: string) => Date.parse(`${dia}T00:00:00Z`);
export const somarDias = (dia: string, n: number) =>
  new Date(utc(dia) + n * DIA_MS).toISOString().slice(0, 10);
export const diasEntre = (de: string, ate: string) => Math.round((utc(ate) - utc(de)) / DIA_MS);

// ── Janelas ─────────────────────────────────────────────────────────────

export interface JanelaEmDias {
  /** Primeiro dia (inclusive), "AAAA-MM-DD". */
  de: string;
  /** Último dia (inclusive). */
  ate: string;
}

/**
 * Os últimos N dias COMPLETOS (terminam ontem) e a janela anterior do mesmo
 * tamanho. Com N múltiplo de 7, as duas janelas cobrem os mesmos dias da semana.
 */
export function janelasCompletas(
  hoje: string,
  dias: number,
): { atual: JanelaEmDias; anterior: JanelaEmDias } {
  const ate = somarDias(hoje, -1);
  const de = somarDias(ate, -(dias - 1));
  return {
    atual: { de, ate },
    anterior: { de: somarDias(de, -dias), ate: somarDias(de, -1) },
  };
}

// ── Operação ────────────────────────────────────────────────────────────

export interface ConsultaDaOperacao {
  date: string;
  start_time: string | null;
  end_time: string | null;
  status: string;
  professional_id: string | null;
  professional_name: string | null;
}

export interface ResumoDaOperacao {
  realizados: number;
  faltas: number;
  cancelados: number;
  /** Faltas sobre (realizados + faltas), em %. Nula sem nenhum dos dois. */
  taxaDeFaltas: number | null;
}

const naJanela = (c: { date: string }, j: JanelaEmDias) => c.date >= j.de && c.date <= j.ate;

export function resumoDaOperacao(
  consultas: ConsultaDaOperacao[],
  j: JanelaEmDias,
): ResumoDaOperacao {
  const doPeriodo = consultas.filter((c) => naJanela(c, j));
  const realizados = doPeriodo.filter((c) => c.status === "completed").length;
  const faltas = doPeriodo.filter((c) => c.status === "missed").length;
  const cancelados = doPeriodo.filter((c) => c.status === "cancelled").length;
  const base = realizados + faltas;
  return { realizados, faltas, cancelados, taxaDeFaltas: base ? (faltas / base) * 100 : null };
}

/** Concluídos por dia, um ponto por dia da janela (zero onde não houve). */
export function concluidosPorDia(consultas: ConsultaDaOperacao[], j: JanelaEmDias): number[] {
  const n = diasEntre(j.de, j.ate) + 1;
  const pontos = Array.from({ length: n }, () => 0);
  for (const c of consultas) {
    if (c.status !== "completed" || !naJanela(c, j)) continue;
    pontos[diasEntre(j.de, c.date)]++;
  }
  return pontos;
}

const minutos = (t: string | null) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export interface CargaDoProfissional {
  id: string;
  nome: string;
  consultas: number;
  /** Horas reservadas (não é ocupação: não há horário de trabalho por profissional). */
  horas: number;
}

/** As consultas de hoje em diante (hoje + 6 dias), que não foram canceladas nem faltadas. */
export function reservadasNosProximosDias(
  consultas: ConsultaDaOperacao[],
  hoje: string,
  dias = 7,
): ConsultaDaOperacao[] {
  const ate = somarDias(hoje, dias - 1);
  return consultas.filter(
    (c) => c.date >= hoje && c.date <= ate && c.status !== "cancelled" && c.status !== "missed",
  );
}

export function cargaPorProfissional(reservadas: ConsultaDaOperacao[]): CargaDoProfissional[] {
  const mapa = new Map<string, CargaDoProfissional>();
  for (const c of reservadas) {
    const id = c.professional_id ?? "sem";
    const linha = mapa.get(id) ?? {
      id,
      nome: c.professional_name?.trim() || "Sem profissional",
      consultas: 0,
      horas: 0,
    };
    const a = minutos(c.start_time);
    const b = minutos(c.end_time);
    linha.consultas++;
    if (a != null && b != null && b > a) linha.horas += (b - a) / 60;
    mapa.set(id, linha);
  }
  return [...mapa.values()]
    .map((l) => ({ ...l, horas: Math.round(l.horas * 10) / 10 }))
    .sort((x, y) => y.horas - x.horas);
}

/** Diferença entre duas taxas, em pontos percentuais. Nula se faltar uma delas. */
export function emPontos(atual: number | null, anterior: number | null): number | null {
  if (atual == null || anterior == null) return null;
  return Math.round((atual - anterior) * 10) / 10;
}

// ── Financeiro ──────────────────────────────────────────────────────────

export interface Titulo {
  amount: number;
  due_date: string;
}

export interface FaixaDeAtraso {
  id: "1-7" | "8-30" | "31+";
  rotulo: string;
  quantidade: number;
  valor: number;
}

/** Recebíveis vencidos (antes de hoje), por faixa de dias de atraso. */
export function faixasDeAtraso(vencidos: Titulo[], hoje: string): FaixaDeAtraso[] {
  const faixas: FaixaDeAtraso[] = [
    { id: "1-7", rotulo: "1 a 7 dias", quantidade: 0, valor: 0 },
    { id: "8-30", rotulo: "8 a 30 dias", quantidade: 0, valor: 0 },
    { id: "31+", rotulo: "31 dias ou mais", quantidade: 0, valor: 0 },
  ];
  for (const t of vencidos) {
    const atraso = diasEntre(t.due_date, hoje);
    if (atraso < 1) continue;
    const f = atraso <= 7 ? faixas[0] : atraso <= 30 ? faixas[1] : faixas[2];
    f.quantidade++;
    f.valor = Math.round((f.valor + Number(t.amount)) * 100) / 100;
  }
  return faixas;
}

export interface PontoDaProjecao {
  dias: number;
  /** A receber com vencimento de hoje até o fim da janela. */
  entradas: number;
  /** A pagar com vencimento até o fim da janela (inclui o que já venceu). */
  saidas: number;
  saldo: number;
}

/**
 * Caixa previsto em N dias: saldo de hoje + o que vence a receber − o que vence
 * a pagar. Recebível já vencido fica de FORA (é incerto); pagamento vencido
 * entra, porque ainda vai sair.
 */
export function projecaoDeCaixa(
  saldoHoje: number,
  aReceber: Titulo[],
  aPagar: Titulo[],
  hoje: string,
  janelas: number[] = [7, 15, 30],
): PontoDaProjecao[] {
  const soma = (l: Titulo[]) => Math.round(l.reduce((s, t) => s + Number(t.amount), 0) * 100) / 100;
  return janelas.map((dias) => {
    const fim = somarDias(hoje, dias);
    const entradas = soma(aReceber.filter((t) => t.due_date >= hoje && t.due_date <= fim));
    const saidas = soma(aPagar.filter((t) => t.due_date <= fim));
    return {
      dias,
      entradas,
      saidas,
      saldo: Math.round((saldoHoje + entradas - saidas) * 100) / 100,
    };
  });
}

// ── Comercial ───────────────────────────────────────────────────────────

export interface ContatoNovo {
  conversa: string;
  /** Primeiro contato, em ms. */
  em: number;
  origem: string;
}

export interface ConsultaDoContato {
  fone: string | null;
  contato: string | null;
  criadoEm: number;
  status: string;
  valor: number;
}

export interface EtapaDaJornada {
  id: "contatos" | "agendaram" | "realizaram" | "comValor";
  rotulo: string;
  quantidade: number;
  /** Sobre a etapa anterior, em %. Nula na primeira ou sem base. */
  pct: number | null;
}

interface Passos {
  agendou: boolean;
  realizou: boolean;
  comValor: boolean;
}

function passosDe(
  n: ContatoNovo,
  porFone: Map<string, ConsultaDoContato[]>,
  porContato: Map<string, ConsultaDoContato[]>,
): Passos {
  const fone = foneCanonico(n.conversa.split("@")[0]);
  const lista = [
    ...(fone ? (porFone.get(fone) ?? []) : []),
    ...(porContato.get(n.conversa) ?? []),
  ].filter((c) => c.criadoEm >= n.em && c.status !== "cancelled");
  const feitas = lista.filter((c) => c.status === "completed");
  return {
    agendou: lista.length > 0,
    realizou: feitas.length > 0,
    comValor: feitas.some((c) => c.valor > 0),
  };
}

function indexar(consultas: ConsultaDoContato[]) {
  const porFone = new Map<string, ConsultaDoContato[]>();
  const porContato = new Map<string, ConsultaDoContato[]>();
  for (const c of consultas) {
    const f = c.fone ? foneCanonico(c.fone) : null;
    if (f) porFone.set(f, [...(porFone.get(f) ?? []), c]);
    if (c.contato) porContato.set(c.contato, [...(porContato.get(c.contato) ?? []), c]);
  }
  return { porFone, porContato };
}

const pct = (parte: number, todo: number) => (todo ? (parte / todo) * 100 : null);

/**
 * A jornada da MESMA coorte: de quem chamou pela primeira vez no período,
 * quantos agendaram, quantos foram atendidos e quantos fecharam com valor.
 */
export function jornadaDaCoorte(
  novos: ContatoNovo[],
  consultas: ConsultaDoContato[],
): EtapaDaJornada[] {
  const { porFone, porContato } = indexar(consultas);
  let agendaram = 0;
  let realizaram = 0;
  let comValor = 0;
  for (const n of novos) {
    const p = passosDe(n, porFone, porContato);
    if (p.agendou) agendaram++;
    if (p.realizou) realizaram++;
    if (p.comValor) comValor++;
  }
  return [
    { id: "contatos", rotulo: "Contatos novos", quantidade: novos.length, pct: null },
    {
      id: "agendaram",
      rotulo: "Agendaram",
      quantidade: agendaram,
      pct: pct(agendaram, novos.length),
    },
    {
      id: "realizaram",
      rotulo: "Foram atendidos",
      quantidade: realizaram,
      pct: pct(realizaram, agendaram),
    },
    {
      id: "comValor",
      rotulo: "Fecharam com valor",
      quantidade: comValor,
      pct: pct(comValor, realizaram),
    },
  ];
}

export interface LinhaPorOrigem {
  origem: string;
  contatos: number;
  agendaram: number;
  /** Em %. Nula sem contatos. */
  pct: number | null;
}

export function conversaoPorOrigem(
  novos: ContatoNovo[],
  consultas: ConsultaDoContato[],
): LinhaPorOrigem[] {
  const { porFone, porContato } = indexar(consultas);
  const mapa = new Map<string, LinhaPorOrigem>();
  for (const n of novos) {
    const l = mapa.get(n.origem) ?? { origem: n.origem, contatos: 0, agendaram: 0, pct: null };
    l.contatos++;
    if (passosDe(n, porFone, porContato).agendou) l.agendaram++;
    mapa.set(n.origem, l);
  }
  return [...mapa.values()]
    .map((l) => ({ ...l, pct: pct(l.agendaram, l.contatos) }))
    .sort((a, b) => b.contatos - a.contatos);
}
