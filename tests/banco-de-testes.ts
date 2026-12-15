// bun tests/banco-de-testes.ts
import {
  CASOS_INICIAIS,
  conferirResposta,
  historicoDoTexto,
  linhasDaConferencia,
  respostaMudou,
  textoDoHistorico,
} from "../supabase/functions/_shared/banco-de-testes.ts";

let falhou = 0;
let total = 0;
function conferir(nome: string, recebido: unknown, esperado: unknown) {
  total++;
  const a = JSON.stringify(recebido);
  const b = JSON.stringify(esperado);
  if (a !== b) {
    falhou++;
    console.error(`FALHOU — ${nome}\n  recebido: ${a}\n  esperado: ${b}`);
  }
}

const caso = { deveConter: ["R$", "avaliação | consulta"], naoPodeConter: ["apenas"] };

conferir(
  "passa com acento e maiúscula diferentes",
  conferirResposta(caso, "Fica R$ 499. Quer marcar a AVALIACAO?"),
  [],
);
conferir("basta uma das opções", conferirResposta(caso, "R$ 499, na consulta eu explico"), []);
conferir("aponta o que faltou", conferirResposta(caso, "Depende do caso, vem na avaliação"), [
  "Faltou: r$",
]);
conferir("aponta o proibido", conferirResposta(caso, "Apenas R$ 499 na avaliação"), [
  "Não podia ter: apenas",
]);
conferir("silêncio é falha", conferirResposta(caso, "", false, "agente desligado"), [
  "Não respondeu: agente desligado",
]);
conferir("resposta em branco é falha", conferirResposta(caso, "   "), ["Não respondeu."]);
conferir(
  "caso sem conferência passa com qualquer resposta",
  conferirResposta({ deveConter: [], naoPodeConter: [] }, "Oii"),
  [],
);

conferir("sem rodada anterior não mudou", respostaMudou(null, "oi"), false);
conferir(
  "espaço e acento não contam como mudança",
  respostaMudou("Olá,  tudo bem?", "ola, tudo bem?"),
  false,
);
conferir("texto diferente mudou", respostaMudou("R$ 499", "R$ 750"), true);

const falas = historicoDoTexto("P: quanto custa?\nC: Fica R$ 499.\nDá pra dividir.\n\np: ok");
conferir("lê as falas e junta a linha solta", falas, [
  { deQuem: "paciente", texto: "quanto custa?" },
  { deQuem: "clinica", texto: "Fica R$ 499.\nDá pra dividir." },
  { deQuem: "paciente", texto: "ok" },
]);
conferir("linha sem prefixo no começo é do paciente", historicoDoTexto("oi"), [
  { deQuem: "paciente", texto: "oi" },
]);
conferir("ida e volta", historicoDoTexto(textoDoHistorico(falas)), falas);
conferir("conferência por linha", linhasDaConferencia("R$\n\n  dra | equipe \n"), [
  "R$",
  "dra | equipe",
]);

conferir("o banco não nasce vazio", CASOS_INICIAIS.length >= 10, true);
conferir(
  "todo caso de partida tem título e mensagem",
  CASOS_INICIAIS.every((c) => c.titulo.trim() && c.mensagem.trim()),
  true,
);
conferir(
  "títulos de partida não se repetem",
  new Set(CASOS_INICIAIS.map((c) => c.titulo)).size,
  CASOS_INICIAIS.length,
);
// Uma conferência que se contradiz reprovaria toda rodada.
conferir(
  "nenhum caso exige e proíbe a mesma coisa",
  CASOS_INICIAIS.every(
    (c) =>
      conferirResposta(c, `ok ${c.deveConter.map((d) => d.split("|")[0]).join(" ")}`).length === 0,
  ),
  true,
);

if (falhou) {
  console.error(`\n${falhou} de ${total} falharam`);
  process.exit(1);
}
console.log(`ok — ${total} checagens do banco de testes`);
