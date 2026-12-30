// A agenda abre com os últimos meses e busca o antigo só ao navegar até lá.
import { inicioDaJanela, lerEmPaginas, trechoAntigo } from "../src/lib/agenda/janela.ts";

let ok = 0;
const falhas: string[] = [];
function conferir(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else
    falhas.push(`${nome} — esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
}
const hoje = "2026-12-30";
conferir("120 dias para trás", inicioDaJanela(hoje), "2026-09-01");
conferir("hoje não busca nada", trechoAntigo(hoje, hoje), null);
conferir("futuro não busca nada", trechoAntigo("2027-05-10", hoje), null);
conferir("outubro ainda cabe", trechoAntigo("2026-10-05", hoje), null);
conferir("setembro precisa de agosto, sem repetir a janela", trechoAntigo("2026-09-10", hoje), {
  de: "2026-08-01",
  ate: "2026-08-31",
});
conferir("mês antigo vem com os vizinhos", trechoAntigo("2025-03-15", hoje), {
  de: "2025-02-01",
  ate: "2025-04-30",
});
conferir("vira o ano", trechoAntigo("2025-01-02", hoje), { de: "2024-12-01", ate: "2025-02-28" });

const base = Array.from({ length: 2300 }, (_, i) => i);
const pedidos: number[] = [];
const lidas = await lerEmPaginas<number>(async (de, ate) => {
  pedidos.push(de);
  return { data: base.slice(de, ate + 1), error: null };
});
conferir("junta todas as páginas", lidas.length, 2300);
conferir("para na página incompleta", pedidos, [0, 1000, 2000]);
let estourou = false;
await lerEmPaginas(async () => ({ data: null, error: { message: "x" } })).catch(
  () => (estourou = true),
);
conferir("erro não vira lista vazia", estourou, true);

if (falhas.length) {
  console.error(`${falhas.length} falha(s):\n  - ${falhas.join("\n  - ")}`);
  process.exit(1);
}
console.log(`ok — ${ok} checagens da janela da agenda`);
