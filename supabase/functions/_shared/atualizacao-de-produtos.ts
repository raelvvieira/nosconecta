/**
 * Avisos de atualização dos produtos (16/12).
 *
 * Depois da ficha, a Leitura olha as mensagens NOVAS da equipe (pessoas, não a
 * IA — o que a IA diz já sai da base). Quando alguém explicou um procedimento
 * ou deu um preço, e isso não está no cadastro, vira uma sugestão para o
 * administrador: aceitar, editar e aceitar, ou descartar. Nada muda sozinho.
 *
 * As regras deste arquivo são puras (testadas em `tests/atualizacao-de-produtos.ts`);
 * a gravação fica em `procurarAtualizacoes`.
 */
import type { ProdutoDoCatalogo } from "./catalogo-de-produtos.ts";

export type CampoDoProduto =
  | "preco"
  | "descricao"
  | "como_e_feito"
  | "cuidados"
  | "perguntas_frequentes";

export const CAMPOS: CampoDoProduto[] = [
  "preco",
  "descricao",
  "como_e_feito",
  "cuidados",
  "perguntas_frequentes",
];

export interface MensagemDaEquipe {
  autor: string;
  texto: string;
}

export interface AtualizacaoSugerida {
  produtoId: string;
  produto: string;
  campo: CampoDoProduto;
  valorAtual: string | null;
  valorSugerido: string;
  evidencia: string;
}

const PRECO = /R\$\s*\d|\d+[.,]?\d*\s*reais/i;
/** Explicação: mensagem longa o bastante para descrever alguma coisa. */
const EXPLICACAO = 160;

export const normalizar = (t: string): string =>
  String(t ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** As mensagens da equipe que podem trazer preço ou explicação. */
export function trechosDaEquipe(msgs: MensagemDaEquipe[]): string[] {
  return msgs
    .filter((m) => m.autor === "equipe")
    .map((m) => String(m.texto ?? "").trim())
    .filter((t) => PRECO.test(t) || t.length >= EXPLICACAO)
    .slice(-12);
}

/** O preço em número, de "R$ 1.250,00", "1250" ou "350 reais". */
export function precoDoTexto(t: string): number | null {
  const m = String(t ?? "").match(/(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/);
  if (!m) return null;
  const n = Number(`${m[1].replace(/\./g, "")}.${m[2] ?? "0"}`);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function listaDosProdutos(catalogo: ProdutoDoCatalogo[]): {
  texto: string;
  porCodigo: Map<string, ProdutoDoCatalogo>;
} {
  const porCodigo = new Map<string, ProdutoDoCatalogo>();
  const linhas = catalogo.map((p, i) => {
    const codigo = `P${i + 1}`;
    porCodigo.set(codigo, p);
    const precos = [
      p.preco ? `R$ ${p.preco.toFixed(2)}` : null,
      ...(p.variantes ?? []).map((v) => `${v.nome}: R$ ${v.preco.toFixed(2)}`),
    ].filter(Boolean);
    const tem = [
      p.descricao ? "descrição" : null,
      p.comoEFeito ? "como é feito" : null,
      p.cuidados ? "cuidados" : null,
      p.perguntasFrequentes ? "perguntas" : null,
    ].filter(Boolean);
    return `${codigo} · ${p.nome} · ${precos.join(" | ") || "sem preço"} · já tem: ${tem.join(", ") || "nada escrito"}`;
  });
  return { texto: linhas.join("\n"), porCodigo };
}

export const INSTRUCAO_DAS_ATUALIZACOES = `Você ajuda uma clínica a manter o cadastro de procedimentos atualizado.

Você recebe a lista de PRODUTOS (com preço e o que já está escrito sobre cada um) e MENSAGENS que a equipe da clínica mandou a pacientes.

Encontre só duas coisas:
1. A equipe disse um PREÇO de um produto da lista que é diferente do cadastrado (nem o preço do produto nem o de nenhuma opção dele).
2. A equipe EXPLICOU um produto da lista (o que é, como é feito, cuidados, ou respondeu uma dúvida comum) e essa explicação traz informação que o cadastro ainda não tem.

Regras:
- Só produtos da lista, pelo código.
- "evidencia" é um trecho copiado EXATAMENTE da mensagem, sem mudar uma letra.
- "valor": para preço, só o número (ex.: "1250.00"). Para texto, reescreva a explicação de forma clara e geral, para servir a qualquer paciente: sem nome de pessoa, sem data, sem condição combinada só com aquele paciente (desconto pessoal, parcelamento combinado).
- Promoção, desconto pessoal ou "pra você faço por" NÃO é preço novo.
- Na dúvida, não sugira. Lista vazia é uma resposta normal.`;

export const FORMATO_DAS_ATUALIZACOES = {
  type: "object",
  additionalProperties: false,
  required: ["atualizacoes"],
  properties: {
    atualizacoes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["codigo", "campo", "valor", "evidencia"],
        properties: {
          codigo: { type: "string" },
          campo: { type: "string", enum: CAMPOS },
          valor: { type: "string" },
          evidencia: { type: "string" },
        },
      },
    },
  },
} as const;

function valorAtual(p: ProdutoDoCatalogo, campo: CampoDoProduto): string | null {
  switch (campo) {
    case "preco":
      return p.preco ? String(p.preco) : null;
    case "descricao":
      return p.descricao ?? null;
    case "como_e_feito":
      return p.comoEFeito ?? null;
    case "cuidados":
      return p.cuidados ?? null;
    case "perguntas_frequentes":
      return p.perguntasFrequentes ?? null;
  }
}

/**
 * Confere o que a IA devolveu. Fica de fora: código que não existe, trecho
 * que não está nas mensagens da equipe, preço que já é o cadastrado (ou o de
 * uma variação), ou que não aparece no trecho, e texto que o cadastro já tem.
 */
export function atualizacoesConferidas(
  bruto: unknown,
  trechos: string[],
  porCodigo: Map<string, ProdutoDoCatalogo>,
): AtualizacaoSugerida[] {
  const lista = (bruto as { atualizacoes?: unknown })?.atualizacoes;
  if (!Array.isArray(lista)) return [];
  const juntos = normalizar(trechos.join("\n"));
  const vistos = new Set<string>();
  const saida: AtualizacaoSugerida[] = [];
  for (const a of lista as Record<string, unknown>[]) {
    const p = porCodigo.get(
      String(a?.codigo ?? "")
        .trim()
        .toUpperCase(),
    );
    const campo = String(a?.campo ?? "") as CampoDoProduto;
    if (!p || !CAMPOS.includes(campo)) continue;
    const evidencia = String(a?.evidencia ?? "").trim();
    if (evidencia.length < 4 || !juntos.includes(normalizar(evidencia))) continue;
    const chave = `${p.id}:${campo}`;
    if (vistos.has(chave)) continue;

    const atual = valorAtual(p, campo);
    let sugerido = String(a?.valor ?? "").trim();
    if (campo === "preco") {
      const n = precoDoTexto(sugerido.replace(".", ","));
      const noTrecho = precoDoTexto(evidencia);
      if (!n || !noTrecho || Math.abs(n - noTrecho) > 0.01) continue;
      const conhecidos = [p.preco ?? 0, ...(p.variantes ?? []).map((v) => v.preco)];
      if (conhecidos.some((c) => Math.abs(c - n) < 0.01)) continue;
      sugerido = n.toFixed(2);
    } else {
      sugerido = sugerido.slice(0, 1500);
      if (sugerido.length < 20) continue;
      if (atual && normalizar(atual).includes(normalizar(sugerido))) continue;
    }
    vistos.add(chave);
    saida.push({
      produtoId: p.id,
      produto: p.nome,
      campo,
      valorAtual: atual,
      valorSugerido: sugerido,
      evidencia: evidencia.slice(0, 600),
    });
  }
  return saida;
}

export const ROTULO_DO_CAMPO: Record<CampoDoProduto, string> = {
  preco: "preço",
  descricao: "o que é",
  como_e_feito: "como é feito",
  cuidados: "cuidados",
  perguntas_frequentes: "perguntas comuns",
};
