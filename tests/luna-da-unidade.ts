// A Luna no número de outra unidade: preços próprios, preço da principal
// marcado, pergunta da dentista, e o número principal sem mudança nenhuma.
import {
  catalogoDaUnidade,
  equipeFalouHaPouco,
  type PrecoDaUnidade,
  secaoDaLunaNaUnidade,
} from "../supabase/functions/_shared/luna-da-unidade.ts";
import {
  montarInstrucao,
  tabelaDePrecos,
} from "../supabase/functions/_shared/instrucao-do-agente.ts";
import { manualEfetivo } from "../supabase/functions/_shared/instrucao-do-agente.ts";

let ok = 0;
const falhas: string[] = [];
function conferir(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else
    falhas.push(`${nome} — esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
}

const linha = (x: Partial<PrecoDaUnidade>): PrecoDaUnidade => ({
  procedure_id: null,
  nome: null,
  preco: null,
  preco_ate: null,
  a_partir_de: false,
  condicao: null,
  variantes: null,
  oferecido: true,
  ...x,
});
const base = [
  { id: "a", nome: "Produto A", preco: 100, aPartirDe: true, variantes: [] },
  { id: "b", nome: "Produto B", preco: 200, variantes: [{ nome: "Duas", preco: 300 }] },
  { id: "c", nome: "Produto C", preco: 50 },
];
const lista = catalogoDaUnidade(base, [
  linha({ procedure_id: "a", preco: "120", preco_ate: "180" }),
  linha({ procedure_id: "c", oferecido: false }),
  linha({ nome: "Só daqui", preco: 700, condicao: "em 3x" }),
  linha({
    procedure_id: "z",
    preco: 9,
    produto: { name: "Inativo", category: null, active: false },
  }),
  linha({ procedure_id: "y", preco: 80, produto: { name: "Novo", category: null, active: true } }),
]);
conferir(
  "quem entra",
  lista.map((p) => p.nome),
  ["Produto A", "Produto B", "Só daqui", "Novo"],
);
conferir("preço da unidade vence", [lista[0].preco, lista[0].aPartirDe], [120, false]);
conferir("sem preço próprio, o da principal marcado", lista[1].precoDeOutraUnidade, true);
conferir("preço próprio não é marcado", !!lista[0].precoDeOutraUnidade, false);
conferir("catálogo da clínica não muda", base[0].preco, 100);

const t = tabelaDePrecos(lista, "em até 12x");
conferir("faixa", t.includes("Produto A: de R$ 120,00 a R$ 180,00, conforme a avaliação"), true);
conferir("condição", t.includes("Só daqui: R$ 700,00 (em 3x)"), true);
conferir("marca a referência", t.includes("Produto B: R$ 200,00 · valor de referência"), true);
const daPrincipal = tabelaDePrecos(base, "em até 12x");
conferir("principal sem marca", /referência|traz a própria/.test(daPrincipal), false);

const agora = new Date("2027-01-02T12:00:00Z");
conferir("nunca falou", equipeFalouHaPouco({}, 72, agora), false);
conferir(
  "falou ontem",
  equipeFalouHaPouco({ human_took_over_at: "2027-01-01T12:00:00Z" }, 72, agora),
  true,
);
conferir(
  "assumiu há um mês e falou ontem",
  equipeFalouHaPouco(
    { human_took_over_at: "2026-12-01T12:00:00Z", equipe_falou_em: "2027-01-01T12:00:00Z" },
    72,
    agora,
  ),
  true,
);
conferir(
  "falou há um mês",
  equipeFalouHaPouco({ human_took_over_at: "2026-12-01T12:00:00Z" }, 72, agora),
  false,
);

const secao = secaoDaLunaNaUnidade("Unidade Sul", ["Ana", "Bia", "Cris"]);
conferir("oferece as dentistas", secao.includes("Ana, Bia ou Cris"), true);
conferir(
  "responde quem pergunta de horário",
  secao.includes("quem vê os horários é a equipe"),
  true,
);
conferir("não marca horário", secao.includes("NÃO marca"), true);
conferir(
  "sem dentista, não cita nome",
  secaoDaLunaNaUnidade("X", []).includes("preferência"),
  false,
);

const entrada = { clinica: "X", manual: manualEfetivo(null, null), procedimentos: base };
const sem = montarInstrucao(entrada);
const com = montarInstrucao({ ...entrada, daUnidade: secao });
conferir("sem unidade a seção não existe", sem.includes("Como é o atendimento na"), false);
conferir(
  "a seção vem antes das regras",
  com.indexOf("Como é o atendimento na") < com.indexOf("REGRAS QUE VOCÊ NUNCA"),
  true,
);
conferir("e é a única diferença", com.replace(`\n\n${secao}`, ""), sem);

if (falhas.length) {
  console.error(falhas.join("\n"));
  process.exit(1);
}
console.log(`luna-da-unidade: ${ok} ok`);
