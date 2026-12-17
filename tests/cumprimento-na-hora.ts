import {
  cumprimentoDaHora,
  cumprimentoNaHora,
} from "../supabase/functions/_shared/cumprimento-na-hora.ts";

let ok = 0;
const falhas: string[] = [];
function conferir(nome: string, veio: unknown, esperado: unknown) {
  if (veio === esperado) ok++;
  else falhas.push(`${nome}: veio ${JSON.stringify(veio)}, esperado ${JSON.stringify(esperado)}`);
}
// 9h47 UTC = 6h47 em São Paulo
const manha = new Date("2026-12-17T09:47:00Z");
const tarde = new Date("2026-12-17T17:00:00Z");
const noite = new Date("2026-12-17T22:30:00Z");

conferir("5h", cumprimentoDaHora(5), "bom dia");
conferir("11h", cumprimentoDaHora(11), "bom dia");
conferir("12h", cumprimentoDaHora(12), "boa tarde");
conferir("17h", cumprimentoDaHora(17), "boa tarde");
conferir("18h", cumprimentoDaHora(18), "boa noite");
conferir("2h", cumprimentoDaHora(2), "boa noite");
conferir(
  "o caso real das 6h47",
  cumprimentoNaHora("Oii, boa tarde! Tudo bem? 😊", manha),
  "Oii, bom dia! Tudo bem? 😊",
);
conferir("já certo fica igual", cumprimentoNaHora("Oii, boa tarde!", tarde), "Oii, boa tarde!");
conferir("à noite", cumprimentoNaHora("Oii, boa tarde!", noite), "Oii, boa noite!");
conferir(
  "maiúscula",
  cumprimentoNaHora("Boa tarde! Ahh, entendi.", manha),
  "Bom dia! Ahh, entendi.",
);
conferir("olá", cumprimentoNaHora("Olá, boa noite!", manha), "Olá, bom dia!");
conferir("sem cumprimento", cumprimentoNaHora("Oii, tudo bem? 😊", manha), "Oii, tudo bem? 😊");
conferir(
  "no meio da frase não mexe",
  cumprimentoNaHora("Te chamo amanhã, boa noite!", manha),
  "Te chamo amanhã, boa noite!",
);
conferir(
  "assunto não é cumprimento",
  cumprimentoNaHora("Tenho horário de manhã ou à tarde.", noite),
  "Tenho horário de manhã ou à tarde.",
);

if (falhas.length) {
  console.error(`${falhas.length} falha(s):`);
  for (const f of falhas) console.error("  - " + f);
  process.exit(1);
}
console.log(`ok — ${ok} checagens do cumprimento na hora`);
