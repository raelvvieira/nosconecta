// A faxina dos produtos: regras de repetido e sem preço, e a conferência dos grupos da IA.
import {
  gruposDaIa,
  listaParaIa,
  normalizar,
  sugestoesPorRegra,
  type ProdutoDaFaxina,
} from "../src/lib/produtos/faxina";

const falhas: string[] = [];
const p = (id: string, nome: string, preco: number, usos = 0): ProdutoDaFaxina => ({
  id,
  nome,
  preco,
  duracaoMinutos: 60,
  categoria: "Prevenção",
  usos,
  temVariacoes: false,
});

if (normalizar("Clareamento  de Consultório!") !== "clareamento de consultorio")
  falhas.push("normalizar tira acento, maiúscula e pontuação");

const base = [
  p("a", "Clareamento", 0),
  p("b", "clareamento", 50, 3),
  p("c", "Clareamento ", 0),
  p("d", "Placa de clareamento", 0),
  p("e", "Limpeza + 1 sessão", 300),
  p("f", "Limpeza + 2 sessões", 450),
];
const regras = sugestoesPorRegra(base);
const rep = regras.find((s) => s.tipo === "repetido");
if (!rep) falhas.push("devia achar o repetido");
else {
  if (rep.dados.manterId !== "b") falhas.push("fica o mais usado");
  if ((rep.dados.desativar ?? []).sort().join() !== "a,c") falhas.push("desativa os outros dois");
}
const semPreco = regras.filter((s) => s.tipo === "sem_preco");
if (semPreco.length !== 1 || semPreco[0].dados.desativar?.[0] !== "d")
  falhas.push("só a placa é sem preço (os repetidos já estão no grupo)");

const { porCodigo } = listaParaIa([base[4], base[5], base[1]]);
const ia = gruposDaIa(
  {
    grupos: [
      {
        produto: "Limpeza + clareamento",
        motivo: "mesmo procedimento",
        itens: [
          { codigo: "P1", variacao: "1 sessão" },
          { codigo: "p2", variacao: "2 sessões" },
          { codigo: "P9", variacao: "inventado" },
        ],
      },
      { produto: "Sozinho", motivo: "x", itens: [{ codigo: "P3", variacao: "y" }] },
      {
        produto: "Repete",
        motivo: "x",
        itens: [
          { codigo: "P1", variacao: "z" },
          { codigo: "P3", variacao: "w" },
        ],
      },
    ],
  },
  porCodigo,
  new Set(["b"]),
);
if (ia.length !== 1) falhas.push(`devia sobrar um grupo, veio ${ia.length}`);
else {
  if (ia[0].dados.itens?.length !== 2) falhas.push("código inexistente fica de fora");
  if (ia[0].dados.desativar?.length !== 1) falhas.push("um fica, o outro desativa");
}
if (gruposDaIa("lixo", porCodigo, new Set()).length)
  falhas.push("resposta inválida não sugere nada");

if (falhas.length) {
  console.error(falhas.join("\n"));
  process.exit(1);
}
console.log("ok — faxina dos produtos");
