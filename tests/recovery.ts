// O Recovery unificado: ritmo, momentos, travas e a conferência da decisão.
import {
  decisaoConferida,
  faseDoMomento,
  MOMENTOS,
  momentoQueVenceu,
  prioridade,
  ritmoDaFicha,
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
conferir("eu te chamo não tem momento", MOMENTOS.eu_te_chamo.length, 0);

// ── Momentos ──
conferir(
  "nada antes do primeiro",
  momentoQueVenceu({ ritmo: "morno", minutosParada: 60, jaAvaliados: [] }),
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
  4320,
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
  enviadasRecentes: 0,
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
conferir("limite por pessoa", travaDoRecovery(sit({ enviadasRecentes: 1 }))?.decisao, "nao_mandar");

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

if (falhas.length) {
  console.error(`${falhas.length} falha(s):`);
  for (const f of falhas) console.error("  - " + f);
  process.exit(1);
}
console.log(`ok — ${ok} checagens do Recovery`);
