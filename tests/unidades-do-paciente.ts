// Paciente de duas unidades: a ficha aparece nas duas, o dinheiro não.
import { fichasDaUnidade, valoresVisiveis } from "../src/lib/patients/unidades.ts";

let ok = 0;
const falhas: string[] = [];
function conferir(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else
    falhas.push(`${nome} — esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
}
const v = [{ unit_id: "F" }, { unit_id: "P" }, { unit_id: null }];
conferir("filtro", fichasDaUnidade("P"), "unit_id.eq.P,unidades_extras.cs.{P}");
conferir("admin vê tudo", valoresVisiveis(v, { isAdmin: true, unitId: null }, "F"), v);
conferir(
  "unidade principal como antes",
  valoresVisiveis(v, { isAdmin: false, unitId: "F" }, "F"),
  v,
);
conferir("unidade extra só vê o seu", valoresVisiveis(v, { isAdmin: false, unitId: "P" }, "F"), [
  { unit_id: "P" },
]);
if (falhas.length) {
  console.error(`${falhas.length} falha(s):\n  - ${falhas.join("\n  - ")}`);
  process.exit(1);
}
console.log(`ok — ${ok} checagens das unidades do paciente`);
