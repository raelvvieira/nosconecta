// Avisos de atualização dos produtos: quais mensagens vão para a IA e o que é aceito de volta.
import {
  atualizacoesConferidas,
  listaDosProdutos,
  precoDoTexto,
  trechosDaEquipe,
} from "../supabase/functions/_shared/atualizacao-de-produtos.ts";
import type { ProdutoDoCatalogo } from "../supabase/functions/_shared/catalogo-de-produtos.ts";

const falhas: string[] = [];
const ok = (c: boolean, m: string) => c || falhas.push(m);

ok(precoDoTexto("fica R$ 1.250,00 à vista") === 1250, "preço com milhar e centavos");
ok(precoDoTexto("350 reais") === 350, "preço por extenso");
ok(precoDoTexto("sem número") === null, "sem preço");

const longa =
  "O clareamento de consultório é feito em sessões de uma hora, com gel e luz, e a sensibilidade passa em dois dias.";
const trechos = trechosDaEquipe([
  { autor: "cliente", texto: "quanto custa? R$ 100?" },
  { autor: "ia", texto: "Custa R$ 350,00" },
  { autor: "equipe", texto: "oi" },
  { autor: "equipe", texto: "O de consultório sai R$ 399,00" },
  { autor: "equipe", texto: longa + " " + longa },
]);
ok(trechos.length === 2, `só a equipe, com preço ou explicação (veio ${trechos.length})`);

const catalogo: ProdutoDoCatalogo[] = [
  {
    id: "c1",
    nome: "Clareamento de consultório",
    preco: 350,
    variantes: [{ nome: "2 sessões", preco: 599 }],
    descricao: null,
  },
];
const { porCodigo } = listaDosProdutos(catalogo);
const r = atualizacoesConferidas(
  {
    atualizacoes: [
      {
        codigo: "P1",
        campo: "preco",
        valor: "399.00",
        evidencia: "O de consultório sai R$ 399,00",
      },
      { codigo: "P1", campo: "preco", valor: "599", evidencia: "sai R$ 599" },
      {
        codigo: "P1",
        campo: "como_e_feito",
        valor: "Sessões de uma hora com gel e luz; a sensibilidade passa em dois dias.",
        evidencia: "feito em sessões de uma hora, com gel e luz",
      },
      {
        codigo: "P1",
        campo: "descricao",
        valor: "Texto inventado que ninguém escreveu nunca.",
        evidencia: "frase que não existe na conversa",
      },
      { codigo: "P7", campo: "preco", valor: "10", evidencia: "oi" },
    ],
  },
  trechos,
  porCodigo,
);
ok(r.length === 2, `preço novo e explicação passam (veio ${r.length})`);
ok(
  r.some((a) => a.campo === "preco" && a.valorSugerido === "399.00"),
  "preço novo 399",
);
ok(!r.some((a) => a.valorSugerido === "599.00"), "preço igual ao de uma variação não é novo");
ok(
  r.some((a) => a.campo === "como_e_feito"),
  "explicação com trecho real passa",
);
ok(atualizacoesConferidas("lixo", trechos, porCodigo).length === 0, "resposta inválida");

if (falhas.length) {
  console.error(falhas.join("\n"));
  process.exit(1);
}
console.log("ok — avisos de atualização dos produtos");
