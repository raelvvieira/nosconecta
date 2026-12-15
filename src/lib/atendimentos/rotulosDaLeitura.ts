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
