import {
  cargaPorProfissional,
  concluidosPorDia,
  conversaoPorOrigem,
  emPontos,
  faixasDeAtraso,
  janelasCompletas,
  jornadaDaCoorte,
  projecaoDeCaixa,
  reservadasNosProximosDias,
  resumoDaOperacao,
} from "../src/lib/inteligencia/regras.ts";

let ok = 0;
const falhas: string[] = [];
function c(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else
    falhas.push(`${nome} — esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
}

// Janelas: 7 dias completos terminam ontem; a anterior é a semana antes.
const j = janelasCompletas("2026-11-29", 7);
c("janela atual", j.atual, { de: "2026-11-22", ate: "2026-11-28" });
c("janela anterior", j.anterior, { de: "2026-11-15", ate: "2026-11-21" });

const consulta = (date: string, status: string, prof = "p1", ini = "09:00", fim = "10:00") => ({
  date,
  status,
  professional_id: prof,
  professional_name: prof === "p1" ? "Dra. Ana" : "Dr. Beto",
  start_time: ini,
  end_time: fim,
});
const consultas = [
  consulta("2026-11-22", "completed"),
  consulta("2026-11-22", "completed"),
  consulta("2026-11-24", "missed"),
  consulta("2026-11-25", "cancelled"),
  consulta("2026-11-28", "completed"),
  consulta("2026-11-21", "completed"), // fora da janela atual
  consulta("2026-11-29", "confirmed", "p1", "09:00", "10:30"),
  consulta("2026-12-01", "pending", "p2", "14:00", "15:00"),
  consulta("2026-12-02", "cancelled", "p2"),
  consulta("2026-12-08", "confirmed", "p2"), // fora dos 7 dias
];
c("resumo", resumoDaOperacao(consultas, j.atual), {
  realizados: 3,
  faltas: 1,
  cancelados: 1,
  taxaDeFaltas: 25,
});
c("sem base, taxa nula", resumoDaOperacao([], j.atual).taxaDeFaltas, null);
c("por dia", concluidosPorDia(consultas, j.atual), [2, 0, 0, 0, 0, 0, 1]);
const prox = reservadasNosProximosDias(consultas, "2026-11-29");
c("reservadas próximos 7", prox.length, 2);
c("carga", cargaPorProfissional(prox), [
  { id: "p1", nome: "Dra. Ana", consultas: 1, horas: 1.5 },
  { id: "p2", nome: "Dr. Beto", consultas: 1, horas: 1 },
]);
c("pontos percentuais", emPontos(76, 70), 6);
c("pontos sem base", emPontos(null, 70), null);

// Financeiro
const hoje = "2026-11-29";
c(
  "faixas de atraso",
  faixasDeAtraso(
    [
      { amount: 100, due_date: "2026-11-28" },
      { amount: 50, due_date: "2026-11-22" },
      { amount: 200, due_date: "2026-11-10" },
      { amount: 300, due_date: "2026-10-01" },
      { amount: 999, due_date: "2026-11-29" }, // vence hoje: não está atrasado
    ],
    hoje,
  ).map((f) => [f.id, f.quantidade, f.valor]),
  [
    ["1-7", 2, 150],
    ["8-30", 1, 200],
    ["31+", 1, 300],
  ],
);
const proj = projecaoDeCaixa(
  1000,
  [
    { amount: 400, due_date: "2026-12-03" },
    { amount: 100, due_date: "2026-12-20" },
    { amount: 70, due_date: "2026-11-01" },
  ],
  [
    { amount: 250, due_date: "2026-11-20" },
    { amount: 300, due_date: "2026-12-10" },
  ],
  hoje,
);
c("projeção 7 dias", proj[0], { dias: 7, entradas: 400, saidas: 250, saldo: 1150 });
c("projeção 15 dias", proj[1], { dias: 15, entradas: 400, saidas: 550, saldo: 850 });
c("projeção 30 dias", proj[2], { dias: 30, entradas: 500, saidas: 550, saldo: 950 });

// Comercial: a jornada da mesma coorte
const t0 = Date.parse("2026-11-20T12:00:00Z");
const novos = [
  { conversa: "5548999990001@s.whatsapp.net", em: t0, origem: "meta_ads" },
  { conversa: "5548999990002@s.whatsapp.net", em: t0, origem: "meta_ads" },
  { conversa: "5548999990003@s.whatsapp.net", em: t0, origem: "indicacao" },
  { conversa: "5548999990004@s.whatsapp.net", em: t0, origem: "organico" },
];
const cs = [
  { fone: "48999990001", contato: null, criadoEm: t0 + 1000, status: "completed", valor: 500 },
  { fone: "48999990002", contato: null, criadoEm: t0 + 1000, status: "completed", valor: 0 },
  { fone: "48999990003", contato: null, criadoEm: t0 + 1000, status: "confirmed", valor: 0 },
  { fone: "48999990004", contato: null, criadoEm: t0 - 1000, status: "completed", valor: 900 }, // antes do contato
  { fone: "48999990004", contato: null, criadoEm: t0 + 1000, status: "cancelled", valor: 0 }, // cancelado não conta
];
c(
  "jornada",
  jornadaDaCoorte(novos, cs).map((e) => [
    e.id,
    e.quantidade,
    e.pct == null ? null : Math.round(e.pct),
  ]),
  [
    ["contatos", 4, null],
    ["agendaram", 3, 75],
    ["realizaram", 2, 67],
    ["comValor", 1, 50],
  ],
);
c(
  "por origem",
  conversaoPorOrigem(novos, cs).map((l) => [l.origem, l.contatos, l.agendaram]),
  [
    ["meta_ads", 2, 2],
    ["indicacao", 1, 1],
    ["organico", 1, 0],
  ],
);
c(
  "jornada vazia",
  jornadaDaCoorte([], []).map((e) => e.pct),
  [null, null, null, null],
);

if (falhas.length) {
  console.error(falhas.join("\n"));
  process.exit(1);
}
console.log(`inteligencia: ${ok} checagens ok`);
