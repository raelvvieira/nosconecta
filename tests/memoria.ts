// A Memória do cliente na instrução da Luna: só fatos não sensíveis.
import { secaoDaMemoria } from "../supabase/functions/_shared/memoria.ts";
import type { Ficha } from "../supabase/functions/_shared/leitura-da-conversa.ts";

const falhas: string[] = [];
const f = {
  resumo: "Quer clareamento, achou caro.",
  intencao: { texto: "clarear os dentes", evidencia: "x" },
  produto_de_interesse: "Clareamento",
  objecao_declarada: { texto: "preço", evidencia: "x" },
  pendencia_aberta: { texto: "mandar o parcelamento", de_quem: "da_empresa", evidencia: "x" },
  pediu_pausa: null,
  fatos_novos: [
    { texto: "Casa em junho", evidencia: "x", sensivel: false },
    { texto: "Está desempregada", evidencia: "x", sensivel: true },
  ],
} as unknown as Ficha;
const s = secaoDaMemoria(f);
if (!s.includes("Casa em junho")) falhas.push("fato comum devia entrar");
if (s.includes("desempregada")) falhas.push("fato sensível não pode entrar");
if (!s.includes("da clínica")) falhas.push("pendência devia dizer de quem é");
if (secaoDaMemoria(null) !== "") falhas.push("sem ficha, sem bloco");
if (falhas.length) {
  console.error(falhas.join("\n"));
  process.exit(1);
}
console.log("ok — 4 checagens da Memória");
