/**
 * Os nomes, em português de gente, do que a Leitura da conversa grava.
 *
 * A ficha usa códigos (`PRICE_SILENCE`, `agendamento_declarado`) porque é o
 * que a IA devolve e o que o banco guarda; a tela nunca mostra o código.
 * Ficam num lugar só para o chat, o Pipeline e o painel falarem igual.
 */

export const ESTAGIO: Record<string, string> = {
  descoberta: "Descobrindo",
  informacao: "Pedindo informação",
  preco: "Falando de preço",
  objecao: "Com objeção",
  agenda: "Marcando horário",
  pagamento: "Pagamento",
  pos_venda: "Pós-venda",
  outro: "Outro assunto",
};

export const DESFECHO: Record<string, string> = {
  em_aberto: "Em aberto",
  venda_declarada: "Disse que fechou",
  agendamento_declarado: "Disse que agendou",
  desistiu: "Desistiu",
  resolveu_em_outro_lugar: "Resolveu em outro lugar",
  passou_para_equipe: "Passou para a equipe",
};

export const SENTIMENTO: Record<string, string> = {
  positivo: "Positivo",
  neutro: "Neutro",
  negativo: "Negativo",
  misto: "Misto",
};

export const ENGAJAMENTO: Record<string, string> = {
  alto: "Engajado",
  medio: "Morno",
  baixo: "Frio",
  pausado: "Pediu um tempo",
  parar: "Pediu para parar",
};

export const SILENCIO: Record<string, string> = {
  INITIAL_NO_RESPONSE: "Nunca respondeu",
  ACTIVE_CONVERSATION_DROP: "Sumiu no meio da conversa",
  PRICE_SILENCE: "Sumiu depois do preço",
  OBJECTION_SILENCE: "Sumiu depois de uma objeção",
  SCHEDULE_IGNORED: "Ignorou os horários",
  PHOTO_SENT_THEN_SILENCE: "Mandou foto e sumiu",
  SAID_WILL_THINK: "Disse que ia pensar",
  PROMISED_CALLBACK: "Prometeu voltar",
  AWAITING_DATA: "Esperando dados dele",
  AWAITING_RESERVATION: "Esperando o sinal",
  NO_SHOW: "Faltou",
  POST_INFO_SILENCE: "Sumiu depois da informação",
  UNRESOLVED_SERVICE_FAILURE: "Falha nossa sem resolver",
};

export const FALHA: Record<string, string> = {
  pergunta_sem_resposta: "Pergunta sem resposta",
  pergunta_repetida: "Pergunta repetida",
  promessa_sem_retorno: "Promessa sem retorno",
  informacao_contraditoria: "Informação contraditória",
  demora: "Demora para responder",
  resposta_fora_do_assunto: "Resposta fora do assunto",
};

export const CONFIANCA: Record<string, string> = {
  alta: "Confiança alta",
  media: "Confiança média",
  baixa: "Confiança baixa",
};

export const rotulo = (mapa: Record<string, string>, chave: string | null | undefined) =>
  chave ? (mapa[chave] ?? chave) : "";

/** Os sinais que mudam o que a equipe faz agora, na ordem de gravidade. */
export type SinalDaFicha = "parar" | "humano" | "pendencia" | "pausa";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- ficha é jsonb livre
export function sinaisDaFicha(f: any): SinalDaFicha[] {
  if (!f || typeof f !== "object") return [];
  const s: SinalDaFicha[] = [];
  if (f.pediu_para_parar?.valor === "sim") s.push("parar");
  if (f.pediu_humano?.valor === "sim") s.push("humano");
  if (f.pendencia_aberta?.de_quem === "da_empresa") s.push("pendencia");
  if (f.pediu_pausa) s.push("pausa");
  return s;
}

export const SINAL: Record<SinalDaFicha, string> = {
  parar: "Pediu para parar",
  humano: "Quer falar com alguém",
  pendencia: "Esperando a clínica",
  pausa: "Pediu um tempo",
};

// ── Recovery ────────────────────────────────────────────────────────────────

export const DECISAO_DO_RECOVERY: Record<string, string> = {
  mandar: "Mandaria",
  nao_mandar: "Não mandaria",
  chamar_equipe: "Chamaria a equipe",
  pausar: "Esperaria",
  parar: "Pararia",
};

export const FASE_DO_RECOVERY: Record<string, string> = {
  continuidade: "Continuidade",
  retomada: "Retomada",
  reativacao: "Reativação",
};

export const RITMO_DO_RECOVERY: Record<string, string> = {
  quente: "Quente",
  morno: "Morna",
  frio: "Fria",
  vou_pensar: "Vai pensar",
  combinado: "Marcou um dia",
  data: "Pediu um tempo",
  eu_te_chamo: "Disse que chama",
};

export const ABORDAGEM_DO_RECOVERY: Record<string, string> = {
  terminar_pendencia: "Terminar o que ficou",
  facilitar_decisao: "Facilitar a decisão",
  informacao_util: "Informação útil",
  isolar_objecao: "Tratar a objeção",
  oportunidade_de_horario: "Oferecer horário",
  prova_social: "Prova social",
  lembrete_leve: "Lembrete leve",
  pergunta_simples: "Pergunta simples",
  retomar_o_objetivo: "Lembrar o objetivo",
  duvida_comum: "Dúvida comum",
  opcao_mais_simples: "Opção mais simples",
  perguntar_disponibilidade: "Perguntar disponibilidade",
  oferecer_a_equipe: "Oferecer a equipe",
  novidade: "Novidade",
  chamar_atencao: "Chamar a atenção",
  quebra_de_padrao: "Quebra de padrão",
  lembrar_combinado: "Lembrar o combinado",
  saber_como_esta: "Saber como está",
  como_e_a_experiencia: "Como é a experiência",
  momento_oportuno: "Momento oportuno",
  corrigir_atendimento: "Corrigir o atendimento",
  resolveu_em_outro_lugar: "Resolveu em outro lugar?",
  despedida: "Despedida",
};

/** "3 h", "1 dia", "10 dias" — quanto tempo depois da parada. */
export function depoisDaParada(min: number): string {
  if (min < 60) return `${min} min`;
  if (min < 1440) return `${Math.round(min / 60)} h`;
  const d = Math.round(min / 1440);
  return d === 1 ? "1 dia" : `${d} dias`;
}

/** Como cada ritmo aparece na tela do Recovery: quando vale e o que ele busca. */
export const SOBRE_O_RITMO: Record<string, { quando: string; busca: string }> = {
  quente: {
    quando: "A pessoa estava decidida: falando de horário, pagamento ou pedindo para marcar.",
    busca: "Terminar o que ficou pela metade enquanto o interesse está alto.",
  },
  morno: {
    quando: "Tinha interesse, fez perguntas, mas ainda não chegou a marcar.",
    busca: "Tirar a dúvida que travou e facilitar o próximo passo.",
  },
  frio: {
    quando: "Respondeu pouco ou sumiu logo no começo.",
    busca: "Voltar só com um motivo novo e útil. Sem motivo, não manda.",
  },
  vou_pensar: {
    quando: "Disse que ia pensar ou falar com alguém.",
    busca: "Dar o tempo que ela pediu e voltar com leveza, no máximo duas vezes.",
  },
  combinado: {
    quando: "Deu um dia certo para voltar a falar.",
    busca: "Chamar no dia combinado, de manhã.",
  },
  data: {
    quando: "Pediu um tempo sem dizer o dia (“agora não”, “mais pra frente”).",
    busca: "Voltar cerca de uma semana depois, e mais uma vez se ficar sem resposta.",
  },
  eu_te_chamo: {
    quando: "Disse que ela mesma chama depois, sem prazo.",
    busca: "Um lembrete leve em poucos dias, e mais um depois se ela não responder.",
  },
};
