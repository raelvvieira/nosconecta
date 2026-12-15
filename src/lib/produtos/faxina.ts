/**
 * A faxina dos produtos (16/12) — as regras puras, sem banco.
 *
 * Três tipos de sugestão:
 *  - `sem_preco`: produto ativo com preço zero e sem variação. A IA não fala
 *    dele, e a agenda lança R$ 0. Sugestão: desativar (ou dar preço).
 *  - `repetido`: o mesmo nome mais de uma vez. Sugestão: manter um.
 *  - `juntar`: produtos que são o mesmo procedimento em opções diferentes
 *    (ex.: limpeza + 1, 2, 3 sessões de clareamento). Vem da IA. Sugestão: um
 *    produto só, com as opções como variações.
 *
 * Aplicar nunca apaga: o que sai é desativado, e o histórico continua
 * apontando para ele.
 */

export interface ProdutoDaFaxina {
  id: string;
  nome: string;
  preco: number;
  duracaoMinutos: number | null;
  categoria: string | null;
  /** Quantas vezes já foi usado em agendamentos e tratamentos. */
  usos: number;
  temVariacoes: boolean;
}

export interface ItemDoGrupo {
  id: string;
  /** O nome que vira a variação. */
  variacao: string;
}

export interface SugestaoNova {
  tipo: "juntar" | "sem_preco" | "repetido";
  titulo: string;
  motivo: string;
  quemSugeriu: "regra" | "ia";
  dados: {
    /** O produto que fica. */
    manterId?: string;
    /** O nome do produto que fica, depois de juntar. */
    nome?: string;
    /** Juntar: cada produto que vira variação. */
    itens?: ItemDoGrupo[];
    /** Os que são desativados. */
    desativar?: string[];
  };
}

export const normalizar = (t: string): string =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, " ")
    .trim();

/** O que fica num grupo de repetidos: o mais usado, depois o que tem preço. */
function oQueFica(lista: ProdutoDaFaxina[]): ProdutoDaFaxina {
  return [...lista].sort(
    (a, b) => b.usos - a.usos || b.preco - a.preco || a.nome.localeCompare(b.nome),
  )[0];
}

export function sugestoesPorRegra(produtos: ProdutoDaFaxina[]): SugestaoNova[] {
  const saida: SugestaoNova[] = [];
  const grupos = new Map<string, ProdutoDaFaxina[]>();
  for (const p of produtos) {
    const k = normalizar(p.nome);
    if (!k) continue;
    grupos.set(k, [...(grupos.get(k) ?? []), p]);
  }
  const emRepetido = new Set<string>();
  for (const lista of grupos.values()) {
    if (lista.length < 2) continue;
    const fica = oQueFica(lista);
    const saem = lista.filter((p) => p.id !== fica.id);
    for (const p of lista) emRepetido.add(p.id);
    saida.push({
      tipo: "repetido",
      titulo: `"${fica.nome}" aparece ${lista.length} vezes`,
      motivo: `Fica o cadastro ${fica.preco > 0 ? `de R$ ${fica.preco.toFixed(2).replace(".", ",")}` : "mais usado"}; os outros são desativados.`,
      quemSugeriu: "regra",
      dados: { manterId: fica.id, desativar: saem.map((p) => p.id) },
    });
  }
  for (const p of produtos) {
    if (emRepetido.has(p.id)) continue;
    if (p.preco > 0 || p.temVariacoes) continue;
    saida.push({
      tipo: "sem_preco",
      titulo: `"${p.nome}" está sem preço`,
      motivo:
        "A assistente não fala de produto sem preço, e a agenda lança R$ 0. Desative, ou abra o produto e dê o preço.",
      quemSugeriu: "regra",
      dados: { desativar: [p.id] },
    });
  }
  return saida;
}

/** A lista que a IA lê, com códigos no lugar dos ids. */
export function listaParaIa(produtos: ProdutoDaFaxina[]): {
  texto: string;
  porCodigo: Map<string, ProdutoDaFaxina>;
} {
  const porCodigo = new Map<string, ProdutoDaFaxina>();
  const linhas = produtos.map((p, i) => {
    const codigo = `P${i + 1}`;
    porCodigo.set(codigo, p);
    const preco = p.preco > 0 ? `R$ ${p.preco.toFixed(2)}` : "sem preço";
    return `${codigo} · ${p.nome} · ${preco} · ${p.categoria ?? "sem categoria"}`;
  });
  return { texto: linhas.join("\n"), porCodigo };
}

export const INSTRUCAO_DA_FAXINA = `Você organiza a lista de procedimentos de uma clínica odontológica.

Ache grupos de itens que são o MESMO procedimento em opções diferentes e deveriam ser UM produto com variações. Exemplos:
- "Limpeza + 1 sessão de clareamento", "Limpeza + 2 sessões de clareamento" → um produto "Limpeza + clareamento de consultório" com as variações "1 sessão", "2 sessões".
- "Toxina botulínica 1 região", "Toxina botulínica 3 regiões" → "Toxina botulínica" com "1 região", "3 regiões".
- Itens com nomes quase iguais que são claramente a mesma coisa.

Não junte procedimentos diferentes só porque são da mesma área (ex.: "Extração simples" e "Extração de siso" são diferentes). Na dúvida, não junte. Não junte itens de categorias diferentes, a não ser que sejam óbvios.

Para cada grupo: use os códigos da lista, dê o nome do produto que fica (curto, claro para paciente), o nome de cada variação (curto, sem repetir o nome do produto) e o motivo em uma frase. Um item só pode estar em um grupo. Cada grupo tem pelo menos 2 itens.`;

export const FORMATO_DA_FAXINA = {
  type: "object",
  additionalProperties: false,
  required: ["grupos"],
  properties: {
    grupos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["produto", "motivo", "itens"],
        properties: {
          produto: { type: "string" },
          motivo: { type: "string" },
          itens: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["codigo", "variacao"],
              properties: {
                codigo: { type: "string" },
                variacao: { type: "string" },
              },
            },
          },
        },
      },
    },
  },
} as const;

/** Confere o que a IA devolveu: códigos que existem, sem item em dois grupos. */
export function gruposDaIa(
  bruto: unknown,
  porCodigo: Map<string, ProdutoDaFaxina>,
  jaSugeridos: Set<string>,
): SugestaoNova[] {
  const grupos = (bruto as { grupos?: unknown })?.grupos;
  if (!Array.isArray(grupos)) return [];
  const usados = new Set<string>(jaSugeridos);
  const saida: SugestaoNova[] = [];
  for (const g of grupos as { produto?: unknown; motivo?: unknown; itens?: unknown }[]) {
    const itens = Array.isArray(g?.itens)
      ? (g.itens as { codigo?: unknown; variacao?: unknown }[])
      : [];
    const validos: { p: ProdutoDaFaxina; variacao: string }[] = [];
    for (const i of itens) {
      const p = porCodigo.get(
        String(i?.codigo ?? "")
          .trim()
          .toUpperCase(),
      );
      if (!p || usados.has(p.id) || validos.some((v) => v.p.id === p.id)) continue;
      const variacao =
        String(i?.variacao ?? "")
          .trim()
          .slice(0, 120) || p.nome;
      validos.push({ p, variacao });
    }
    if (validos.length < 2) continue;
    const nome = String(g?.produto ?? "")
      .trim()
      .slice(0, 120);
    if (!nome) continue;
    for (const v of validos) usados.add(v.p.id);
    const fica = oQueFica(validos.map((v) => v.p));
    saida.push({
      tipo: "juntar",
      titulo: `Juntar ${validos.length} itens em "${nome}"`,
      motivo: String(g?.motivo ?? "")
        .trim()
        .slice(0, 300),
      quemSugeriu: "ia",
      dados: {
        manterId: fica.id,
        nome,
        itens: validos.map((v) => ({ id: v.p.id, variacao: v.variacao })),
        desativar: validos.filter((v) => v.p.id !== fica.id).map((v) => v.p.id),
      },
    });
  }
  return saida;
}
