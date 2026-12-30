// Uma anotação pode valer para vários dentes: ordem da boca, rótulo curto,
// leitura das linhas antigas (só `regiao`) e o limite ao corrigir texto longo.
import {
  normalizarRegioes,
  regioesDaLinha,
  rotuloDasRegioes,
} from "../src/lib/patients/odontograma.ts";
import { limiteAoEditar, MAXIMO_DA_ANOTACAO } from "../src/lib/patients/anotacao.ts";

let ok = 0;
const falhas: string[] = [];
function conferir(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else
    falhas.push(`${nome} — esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
}
function recusa(nome: string, f: () => unknown) {
  try {
    f();
    falhas.push(`${nome} — deveria recusar`);
  } catch {
    ok++;
  }
}

conferir("ordem da boca, sem repetir", normalizarRegioes(["26", "14", "46", "14"]), [
  "14",
  "26",
  "46",
]);
conferir("região geral vai para o fim", normalizarRegioes(["maxila", "11"]), ["11", "maxila"]);
conferir("vazio é evolução geral", normalizarRegioes([]), []);
recusa("dente 99", () => normalizarRegioes(["14", "99"]));
recusa("não é texto", () => normalizarRegioes([14]));

conferir("linha antiga", regioesDaLinha({ regiao: "24", regioes: null }), ["24"]);
conferir("linha nova", regioesDaLinha({ regiao: "14", regioes: ["14", "15"] }), ["14", "15"]);
conferir("sem endereço", regioesDaLinha({ regiao: null }), []);

conferir("um dente", rotuloDasRegioes(["24"]), "Dente 24");
conferir("dois vizinhos não são intervalo", rotuloDasRegioes(["14", "15"]), "Dentes 15 e 14");
conferir("separados", rotuloDasRegioes(["14", "26", "46"]), "Dentes 14, 26 e 46");
conferir(
  "intervalo atravessa a linha média",
  rotuloDasRegioes(["13", "12", "11", "21", "22", "23"]),
  "Dentes 13 a 23",
);
conferir(
  "superior não emenda no inferior",
  rotuloDasRegioes(["27", "28", "48", "47"]),
  "Dentes 27, 28, 48 e 47",
);
conferir("dente e região", rotuloDasRegioes(["11", "maxila"]), "Dente 11 · Maxila");
conferir("só região", rotuloDasRegioes(["face"]), "Face");
conferir("nada", rotuloDasRegioes([]), "");

conferir("texto curto mantém o limite", limiteAoEditar("abc"), MAXIMO_DA_ANOTACAO);
conferir("texto longo nunca é cortado", limiteAoEditar("x".repeat(4352)) > 4352, true);

if (falhas.length) {
  console.error(`${falhas.length} falha(s):\n  - ${falhas.join("\n  - ")}`);
  process.exit(1);
}
console.log(`ok — ${ok} checagens da anotação em vários dentes`);
