// O Recovery unificado: ritmo, momentos, travas e a conferência da decisão.
import {
  equipeFalou,
  bolhasDaMensagem,
  decisaoConferida,
  ehDiaSeguinte,
  faseDoMomento,
  MOMENTOS,
  momentoQueVenceu,
  momentosDe,
  prioridade,
  olharDeNovoConferido,
  ritmoDaFicha,
  semFolgaNaCadencia,
  travaDoRecovery,
  type Situacao,
} from "../supabase/functions/_shared/recovery.ts";
import type { Ficha } from "../supabase/functions/_shared/leitura-da-conversa.ts";

let ok = 0;
const falhas: string[] = [];
function conferir(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else
    falhas.push(`${nome} — esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
}

const base: Ficha = {
  intencao: null,
  produto_de_interesse: null,
  pediu_algo_que_nao_temos: null,
  estagio: "preco",
  desfecho: { valor: "em_aberto", evidencia: null },
  sentimento: { valor: "neutro", evidencia: null },
  pediu_humano: { valor: "nao", evidencia: null },
  pediu_para_parar: { valor: "nao", evidencia: null },
  pediu_pausa: null,
  objecao_declarada: null,
  nivel_de_compromisso: 2,
  engajamento: "medio",
  pendencia_aberta: null,
  tipo_de_silencio: "PRICE_SILENCE",
  falha_do_atendimento: [],
  fatos_novos: [],
  resumo: "Pediu preço do clareamento e sumiu.",
  perguntas_do_dono: [],
  confianca: { valor: "alta", motivo: null },
} as unknown as Ficha;
const ficha = (x: Partial<Ficha>): Ficha => ({ ...base, ...x }) as Ficha;

// ── Ritmo ──
conferir("morno por padrão", ritmoDaFicha(base), "morno");
conferir("quente com compromisso 4", ritmoDaFicha(ficha({ nivel_de_compromisso: 4 })), "quente");
conferir("quente marcando horário", ritmoDaFicha(ficha({ estagio: "agenda" })), "quente");
conferir(
  "frio sem compromisso",
  ritmoDaFicha(ficha({ nivel_de_compromisso: 0, engajamento: "baixo" })),
  "frio",
);
conferir(
  "vou pensar",
  ritmoDaFicha(ficha({ tipo_de_silencio: "SAID_WILL_THINK", nivel_de_compromisso: 4 })),
  "vou_pensar",
);
conferir(
  "eu te chamo",
  ritmoDaFicha(ficha({ tipo_de_silencio: "PROMISED_CALLBACK" })),
  "eu_te_chamo",
);
conferir(
  "pausa vence tudo",
  ritmoDaFicha(
    ficha({ pediu_pausa: { prazo: "semana que vem", evidencia: "x" }, nivel_de_compromisso: 5 }),
  ),
  "data",
);
conferir("eu te chamo volta em 4 dias", MOMENTOS.eu_te_chamo[0], 4 * 24 * 60);

// ── Prazo combinado ──
const comData = ficha({
  pediu_pausa: { prazo: "depois do Natal", evidencia: "x", retorno_em: "2026-12-26" },
  tipo_de_silencio: "PROMISED_CALLBACK",
  nivel_de_compromisso: 5,
});
conferir("data combinada vence tudo", ritmoDaFicha(comData), "combinado");
// Parou em 15/12 às 18h de Brasília (21h UTC); 26/12 às 9h de Brasília = 12h UTC.
const parada = "2026-12-15T21:00:00Z";
const ate26 = (Date.parse("2026-12-26T12:00:00Z") - Date.parse(parada)) / 60_000;
conferir(
  "momento é o dia combinado",
  momentosDe("combinado", { ficha: comData, paradaEm: parada }),
  [ate26],
);
conferir(
  "não vence antes do dia",
  momentoQueVenceu({
    ritmo: "combinado",
    minutosParada: ate26 - 60,
    jaAvaliados: [],
    momentos: momentosDe("combinado", { ficha: comData, paradaEm: parada }),
  }),
  null,
);
conferir(
  "vence no dia",
  momentoQueVenceu({
    ritmo: "combinado",
    minutosParada: ate26 + 5,
    jaAvaliados: [],
    momentos: momentosDe("combinado", { ficha: comData, paradaEm: parada }),
  }),
  ate26,
);
conferir(
  "data inválida cai no prazo sem data",
  ritmoDaFicha(
    ficha({ pediu_pausa: { prazo: "mês que vem", evidencia: "x", retorno_em: "amanhã" } }),
  ),
  "data",
);
conferir(
  "eu te chamo sem prazo, com pausa registrada",
  ritmoDaFicha(
    ficha({
      pediu_pausa: { prazo: "sem prazo", evidencia: "x" },
      tipo_de_silencio: "PROMISED_CALLBACK",
    }),
  ),
  "eu_te_chamo",
);
conferir(
  "agora não sem prazo: uma semana",
  ritmoDaFicha(ficha({ pediu_pausa: { prazo: "sem prazo", evidencia: "x" } })),
  "data",
);

// ── Momentos ──
conferir(
  "nada antes do primeiro",
  momentoQueVenceu({ ritmo: "morno", minutosParada: 30, jaAvaliados: [] }),
  null,
);
conferir(
  "o primeiro",
  momentoQueVenceu({ ritmo: "morno", minutosParada: 200, jaAvaliados: [] }),
  180,
);
conferir(
  "já avaliado não repete",
  momentoQueVenceu({ ritmo: "morno", minutosParada: 200, jaAvaliados: [180] }),
  null,
);
conferir(
  "servidor parado: só o mais recente",
  momentoQueVenceu({ ritmo: "quente", minutosParada: 5000, jaAvaliados: [] }),
  2880,
);
conferir("30 min é continuidade", faseDoMomento(30), "continuidade");
conferir("1 dia é continuidade", faseDoMomento(1440), "continuidade");
conferir("3 dias é retomada", faseDoMomento(4320), "retomada");
conferir("31 dias é reativação", faseDoMomento(31 * 1440), "reativacao");

// ── Travas ──
const sit = (x: Partial<Situacao>): Situacao => ({
  ficha: base,
  perguntaSemResposta: false,
  naoContatar: false,
  temAgendamentoFuturo: false,
  cadencia: {
    ritmo: "quente",
    fase: "continuidade",
    enviadasNoSilencio: 0,
    enviadasEm24h: 0,
    minutosDesdeAUltima: null,
  },
  equipeJaAvisada: false,
  ...x,
});
conferir("sem trava a IA decide", travaDoRecovery(sit({})), null);
conferir(
  "pediu para parar",
  travaDoRecovery(sit({ ficha: ficha({ pediu_para_parar: { valor: "sim", evidencia: "x" } }) }))
    ?.decisao,
  "parar",
);
conferir("não contatar", travaDoRecovery(sit({ naoContatar: true }))?.decisao, "parar");
conferir(
  "tem horário",
  travaDoRecovery(sit({ temAgendamentoFuturo: true }))?.decisao,
  "nao_mandar",
);
conferir(
  "pendência da clínica chama a equipe",
  travaDoRecovery(
    sit({
      ficha: ficha({
        pendencia_aberta: { texto: "orçamento", de_quem: "da_empresa", evidencia: "x" },
      }),
    }),
  )?.decisao,
  "chamar_equipe",
);
conferir(
  "pergunta sem resposta chama a equipe",
  travaDoRecovery(sit({ perguntaSemResposta: true }))?.decisao,
  "chamar_equipe",
);
conferir(
  "equipe já avisada não repete",
  travaDoRecovery(sit({ perguntaSemResposta: true, equipeJaAvisada: true }))?.decisao,
  "nao_mandar",
);
conferir(
  "disse que agendou: equipe confirma",
  travaDoRecovery(
    sit({ ficha: ficha({ desfecho: { valor: "agendamento_declarado", evidencia: "x" } }) }),
  )?.decisao,
  "chamar_equipe",
);
const cad = (c: Partial<Situacao["cadencia"]>) => ({
  ritmo: "quente" as const,
  fase: "continuidade" as const,
  enviadasNoSilencio: 0,
  enviadasEm24h: 0,
  minutosDesdeAUltima: null,
  ...c,
});
conferir(
  "quente: segunda no mesmo dia cabe depois de 2 h",
  semFolgaNaCadencia(cad({ enviadasNoSilencio: 1, enviadasEm24h: 1, minutosDesdeAUltima: 150 })),
  null,
);
conferir(
  "quente: antes de 2 h é cedo",
  travaDoRecovery(
    sit({ cadencia: cad({ enviadasNoSilencio: 1, enviadasEm24h: 1, minutosDesdeAUltima: 60 }) }),
  )?.decisao,
  "nao_mandar",
);
conferir(
  "no máximo duas em 24 h",
  !!semFolgaNaCadencia(cad({ enviadasNoSilencio: 2, enviadasEm24h: 2, minutosDesdeAUltima: 300 })),
  true,
);
conferir(
  "quente: cinco por silêncio é o limite",
  !!semFolgaNaCadencia(cad({ enviadasNoSilencio: 5, minutosDesdeAUltima: 9000 })),
  true,
);
conferir(
  "vou pensar: duas no máximo",
  !!semFolgaNaCadencia(
    cad({
      ritmo: "vou_pensar",
      fase: "retomada",
      enviadasNoSilencio: 2,
      minutosDesdeAUltima: 9000,
    }),
  ),
  true,
);
conferir(
  "retomada: menos de 20 h é cedo",
  !!semFolgaNaCadencia(
    cad({ ritmo: "morno", fase: "retomada", enviadasNoSilencio: 1, minutosDesdeAUltima: 600 }),
  ),
  true,
);
conferir(
  "dia seguinte cabe: morna, 21 h depois da última",
  semFolgaNaCadencia(
    cad({ ritmo: "morno", fase: "retomada", enviadasNoSilencio: 1, minutosDesdeAUltima: 1260 }),
  ),
  null,
);
conferir("dia seguinte: morna em 1 dia", ehDiaSeguinte("morno", 1440), true);
conferir("dia seguinte: fria não", ehDiaSeguinte("frio", 1440), false);
conferir("dia seguinte: 3 h não", ehDiaSeguinte("quente", 180), false);
conferir(
  "bolhas: cumprimento separado do assunto",
  bolhasDaMensagem(
    decisaoConferida(
      {
        decisao: "mandar",
        motivo: "m",
        abordagem: "lembrete_leve",
        bolhas: ["Oii, bom dia!", " Conseguiu pensar com calma? ", ""],
      },
      { abordagensUsadas: [], ultimoMomento: false },
    ).mensagem,
  ),
  ["Oii, bom dia!", "Conseguiu pensar com calma?"],
);
conferir(
  "bolhas: no máximo três",
  bolhasDaMensagem(
    decisaoConferida(
      { decisao: "mandar", motivo: "m", abordagem: "lembrete_leve", bolhas: ["a", "b", "c", "d"] },
      { abordagensUsadas: [], ultimoMomento: false },
    ).mensagem,
  ).length,
  3,
);
conferir("olhar de novo: 0 segue a tabela", olharDeNovoConferido(0), null);
conferir("olhar de novo: 5 h", olharDeNovoConferido(5), 300);
conferir("olhar de novo: teto de 7 dias", olharDeNovoConferido(999), 7 * 24 * 60);

// ── Conferência da decisão da IA ──
const d = (b: unknown, usadas: string[] = [], ultimo = false) =>
  decisaoConferida(b, { abordagensUsadas: usadas, ultimoMomento: ultimo });
conferir(
  "mandar normal",
  d({ decisao: "mandar", motivo: "m", abordagem: "informacao_util", mensagem: "Oi!" }).decisao,
  "mandar",
);
conferir("lixo vira não mandar", d({ decisao: "xpto" }).decisao, "nao_mandar");
conferir(
  "mandar sem texto vira não mandar",
  d({ decisao: "mandar", motivo: "", abordagem: "informacao_util", mensagem: " " }).decisao,
  "nao_mandar",
);
conferir(
  "não repete abordagem",
  d({ decisao: "mandar", motivo: "", abordagem: "informacao_util", mensagem: "Oi" }, [
    "informacao_util",
  ]).decisao,
  "nao_mandar",
);
conferir(
  "despedida só no fim",
  d({ decisao: "mandar", motivo: "", abordagem: "despedida", mensagem: "Tchau" }).decisao,
  "nao_mandar",
);
conferir(
  "despedida no fim pode",
  d({ decisao: "mandar", motivo: "", abordagem: "despedida", mensagem: "Tchau" }, [], true).decisao,
  "mandar",
);
conferir(
  "não manda telefone",
  d({ decisao: "mandar", motivo: "", abordagem: "informacao_util", mensagem: "Liga 11 98765-4321" })
    .decisao,
  "nao_mandar",
);
conferir(
  "fora de mandar, mensagem vazia",
  d({ decisao: "nao_mandar", motivo: "x", abordagem: "informacao_util", mensagem: "Oi" }).mensagem,
  "",
);

// ── Prioridade ──
conferir(
  "quente antes de frio",
  prioridade(ficha({ nivel_de_compromisso: 4 }), 60) >
    prioridade(ficha({ nivel_de_compromisso: 1 }), 60),
  true,
);
conferir("recente antes de antiga", prioridade(base, 60) > prioridade(base, 20 * 1440), true);

// ── Onde a equipe falou, ele não envia ──
const daIa = new Set(["Oii, tudo bem?", "Me conta, já fez clareamento?"]);
conferir(
  "só a IA falou",
  equipeFalou(
    [
      { from_me: false, body: "Olá" },
      { from_me: true, body: "Oii, tudo bem? " },
      { from_me: true, body: "" },
    ],
    daIa,
  ),
  false,
);
conferir(
  "a equipe escreveu",
  equipeFalou(
    [
      { from_me: true, body: "Oii, tudo bem?" },
      { from_me: true, body: "Nosso consultório fica em Florianópolis" },
    ],
    daIa,
  ),
  true,
);
conferir("só o cliente", equipeFalou([{ from_me: false, body: "Oi" }], daIa), false);

if (falhas.length) {
  console.error(`${falhas.length} falha(s):`);
  for (const f of falhas) console.error("  - " + f);
  process.exit(1);
}
console.log(`ok — ${ok} checagens do Recovery`);
