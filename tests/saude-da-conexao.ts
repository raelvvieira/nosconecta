import { avaliarConexao } from "../src/lib/atendimentos/saude-da-conexao.ts";

let ok = 0;
const falhas: string[] = [];
function c(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else
    falhas.push(`${nome} — esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
}
const agora = Date.parse("2026-12-01T17:00:00Z");
const h = 3_600_000;
const base = {
  status: "open",
  ultimaRecebida: agora - 10 * 60_000,
  agora,
  hora: 14,
  diaDaSemana: 2,
};

c("tudo normal", avaliarConexao(base), null);
c("nunca conectou não avisa", avaliarConexao({ ...base, status: null }), null);
c("desconectado avisa", avaliarConexao({ ...base, status: "close" })?.tipo, "desconectado");
c(
  "desconectado avisa até de noite",
  avaliarConexao({ ...base, status: "close", hora: 23 })?.tipo,
  "desconectado",
);
c(
  "silêncio de 4h em dia útil",
  avaliarConexao({ ...base, ultimaRecebida: agora - 4 * h })?.tipo,
  "silencio",
);
c("silêncio de 2h ainda não", avaliarConexao({ ...base, ultimaRecebida: agora - 2 * h }), null);
c("sem nenhuma recebida", avaliarConexao({ ...base, ultimaRecebida: null })?.tipo, "silencio");
c(
  "de manhã cedo não avisa",
  avaliarConexao({ ...base, ultimaRecebida: agora - 12 * h, hora: 9 }),
  null,
);
c("à noite não avisa", avaliarConexao({ ...base, ultimaRecebida: agora - 5 * h, hora: 20 }), null);
c(
  "domingo não avisa",
  avaliarConexao({ ...base, ultimaRecebida: agora - 30 * h, diaDaSemana: 0 }),
  null,
);
c(
  "sábado não avisa",
  avaliarConexao({ ...base, ultimaRecebida: agora - 30 * h, diaDaSemana: 6 }),
  null,
);

if (falhas.length) {
  console.error(falhas.join("\n"));
  process.exit(1);
}
console.log(`saude-da-conexao: ${ok} checagens ok`);
