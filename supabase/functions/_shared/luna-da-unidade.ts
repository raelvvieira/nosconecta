/**
 * A Luna no número de uma unidade (02/01).
 *
 * O número principal segue como sempre. O de outra unidade tem preços, equipe
 * e jeito próprios: em Porto Alegre atendem várias dentistas, a assistente não
 * marca horário e passa o pedido para a equipe.
 */
import type { ProdutoDoCatalogo } from "./catalogo-de-produtos.ts";

export interface LunaDaUnidade {
  unidadeId: string;
  /** Ids das dentistas que ela pode oferecer. */
  dentistas: string[];
  soDeAnuncio: boolean;
  soParaNaoPaciente: boolean;
  soParaConversaNova: boolean;
  horasDaEquipe: number;
}

/**
 * O jeito de atender da unidade, ou `null` quando não há (ou não deu para
 * ler). Quem chama trata `null` como "não atenda": responder pelo número da
 * unidade com os preços da outra é o que isto existe para impedir.
 */
export async function lunaDaUnidade(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  ownerId: string,
  unidadeId: string,
): Promise<LunaDaUnidade | null> {
  const { data, error } = await supabase
    .from("luna_da_unidade")
    .select("*")
    .eq("owner_id", ownerId)
    .eq("unit_id", unidadeId)
    .maybeSingle();
  if (error) console.warn("[luna] não deu para ler a configuração da unidade:", error.message);
  if (error || !data) return null;
  return {
    unidadeId: String(data.unit_id),
    dentistas: (data.dentistas ?? []).map(String),
    soDeAnuncio: data.so_de_anuncio === true,
    soParaNaoPaciente: data.so_para_nao_paciente === true,
    soParaConversaNova: data.so_para_conversa_nova === true,
    horasDaEquipe: Number(data.horas_da_equipe ?? 72),
  };
}

/** A equipe falou aqui há pouco? Passado o prazo, a conversa volta para ela. */
export function equipeFalouHaPouco(
  sessao: { human_took_over_at?: string | null; equipe_falou_em?: string | null },
  horas: number,
  agora: Date,
): boolean {
  const ultima = Math.max(
    Date.parse(String(sessao.human_took_over_at ?? "")) || 0,
    Date.parse(String(sessao.equipe_falou_em ?? "")) || 0,
  );
  return ultima > 0 && agora.getTime() - ultima < horas * 3_600_000;
}

/** Uma linha de `precos_da_unidade`, com o produto junto quando há. */
export interface PrecoDaUnidade {
  procedure_id: string | null;
  nome: string | null;
  preco: number | string | null;
  preco_ate: number | string | null;
  a_partir_de: boolean;
  condicao: string | null;
  variantes: { nome: string; preco: number }[] | null;
  oferecido: boolean;
  produto?: { name: string; category: string | null; active: boolean } | null;
}

const numero = (v: unknown): number | null => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * O catálogo da unidade: o da clínica com os preços dela por cima.
 *
 * Produto sem preço próprio entra com o da principal e `precoDeOutraUnidade`.
 */
export function catalogoDaUnidade(
  base: ProdutoDoCatalogo[],
  linhas: PrecoDaUnidade[],
): ProdutoDoCatalogo[] {
  const porProduto = new Map(
    linhas.filter((l) => l.procedure_id).map((l) => [String(l.procedure_id), l]),
  );
  const comPreco = (p: ProdutoDoCatalogo, l: PrecoDaUnidade): ProdutoDoCatalogo => ({
    ...p,
    preco: numero(l.preco),
    precoAte: numero(l.preco_ate),
    aPartirDe: l.a_partir_de === true,
    condicao: l.condicao?.trim() || null,
    variantes: Array.isArray(l.variantes)
      ? l.variantes
          .filter((v) => String(v?.nome ?? "").trim() && numero(v?.preco))
          .map((v) => ({ nome: String(v.nome).trim(), preco: Number(v.preco) }))
      : p.variantes,
  });

  const lista: ProdutoDoCatalogo[] = [];
  const usados = new Set<string>();
  for (const p of base) {
    const l = porProduto.get(p.id);
    if (!l) {
      lista.push({ ...p, precoDeOutraUnidade: true });
      continue;
    }
    usados.add(p.id);
    if (l.oferecido) lista.push(comPreco(p, l));
  }
  // O que só existe aqui: item próprio, ou produto que a principal tem sem preço.
  for (const l of linhas) {
    if (!l.oferecido || (l.procedure_id && usados.has(String(l.procedure_id)))) continue;
    if (l.procedure_id && l.produto?.active !== true) continue;
    const nome = String(l.nome ?? l.produto?.name ?? "").trim();
    if (!nome) continue;
    const novo = comPreco(
      {
        id: String(l.procedure_id ?? ""),
        nome,
        preco: null,
        categoria: l.produto?.category ?? null,
        variantes: [],
      },
      l,
    );
    if (novo.preco || novo.variantes?.length) lista.push(novo);
  }
  return lista;
}

/** Falha de leitura ESTOURA: sem os preços da unidade, ela não pode responder. */
export async function precosDaUnidade(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  ownerId: string,
  unidadeId: string,
): Promise<PrecoDaUnidade[]> {
  const { data, error } = await supabase
    .from("precos_da_unidade")
    .select("*, produto:clinic_procedures(name, category, active)")
    .eq("owner_id", ownerId)
    .eq("unit_id", unidadeId)
    .order("created_at");
  if (error) throw new Error(`preços da unidade: ${error.message}`);
  return data ?? [];
}

const emLista = (nomes: string[]) =>
  nomes.length < 2
    ? (nomes[0] ?? "")
    : `${nomes.slice(0, -1).join(", ")} ou ${nomes[nomes.length - 1]}`;

/**
 * O que muda no atendimento desta unidade. Vem perto do fim da instrução
 * porque vence o manual, que foi escrito para a unidade principal.
 */
export function secaoDaLunaNaUnidade(unidade: string, dentistas: string[]): string {
  const nomes = dentistas.map((n) => n.trim()).filter(Boolean);
  const passoDaDentista = nomes.length
    ? [
        "2. Pergunte se ela já foi atendida por alguma dentista desta unidade.",
        "   - Já foi: pergunte com quem e se quer continuar com a mesma.",
        `   - Nunca foi: diga quem atende (${emLista(nomes)}) e pergunte se tem`,
        "     preferência.",
        '   - Sem preferência, ou "tanto faz": tudo bem. NÃO escolha nem indique',
        '     uma por conta própria; anote "sem preferência".',
        "   - Pediu alguém que não está nessa lista: não diga que atende nem que não",
        "     atende. Anote o nome e diga que a equipe confirma.",
        "   Se ela já disse com quem quer, não pergunte de novo. É uma pergunta por",
        "   mensagem, em tom de conversa, nunca um formulário.",
      ]
    : ["2. Não diga nome de dentista: a equipe confirma quem atende."];
  return [
    `## Como é o atendimento na ${unidade}`,
    "",
    `Esta conversa chegou pelo número da ${unidade}. O que está nesta seção VENCE o`,
    "manual acima sempre que os dois disserem coisas diferentes.",
    "",
    `- A unidade é esta e não muda. Não pergunte a cidade da pessoa. Se ELA disser`,
    "  que quer ser atendida em outra cidade, encaminhe para a equipe.",
    "- A pessoa pode já ser paciente. Não presuma que é o primeiro contato, e não",
    "  presuma que você conhece o histórico dela.",
    "- Você NÃO marca, não sugere dia nem hora e não diz se há vaga. Quem combina o",
    "  horário é a equipe desta unidade.",
    "- Perguntou se tem horário, ou pediu um dia: responda ISSO primeiro, na mesma",
    "  mensagem: quem vê os horários é a equipe, e você já anota o dia que ela quer.",
    "  Só depois faça a próxima pergunta. Nunca passe por cima da pergunta.",
    "- Pedido de remarcar, cancelar, retorno, resultado, pagamento ou dúvida de",
    "  tratamento em andamento: acolha e encaminhe para a equipe na hora, sem as",
    "  perguntas abaixo.",
    "- Combo ou campanha só vale aqui se estiver na tabela de preços acima. O clube",
    "  da clínica não existe nesta unidade: não ofereça.",
    "",
    "Quando a pessoa quer agendar ou ser atendida:",
    "",
    "1. Entenda o que ela quer fazer, se ainda não disse. O valor vem antes, quando",
    "   ela perguntar ou quando fizer parte da conversa.",
    ...passoDaDentista,
    "3. Pergunte o nome dela, se ainda não apareceu na conversa.",
    "4. Com isso em mãos, diga que já passou para a equipe e que logo respondem por",
    "   aqui com os horários. Na MESMA resposta, preencha `duvidaEncaminhada` assim:",
    ...(nomes.length
      ? [
          '   "Agendar: NOME quer O QUE ELA QUER. Dentista: NOME ou sem preferência. Já',
          '   atendida aqui: sim, não ou não disse." Acrescente o dia ou período que ela',
          "   tenha pedido.",
        ]
      : [
          '   "Agendar: NOME quer O QUE ELA QUER." Acrescente o dia ou período que ela',
          "   tenha pedido.",
        ]),
    "   Sem esse campo a equipe não fica sabendo. Nunca diga que já passou o pedido",
    nomes.length
      ? "   sem preenchê-lo, e não o preencha antes de saber a resposta sobre a dentista."
      : "   sem preenchê-lo.",
  ].join("\n");
}
