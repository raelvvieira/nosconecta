// bun tests/reaviso-da-duvida.ts
import {
  deveReavisar,
  haQuantoTempo,
  noHorarioDeAtendimento,
  textoDoReaviso,
} from "../supabase/functions/_shared/reaviso-da-duvida.ts";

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

// Terça 15/12/2026, 14h em São Paulo (17h UTC).
const agora = new Date("2026-12-15T17:00:00Z");
const ha = (min: number) => new Date(agora.getTime() - min * 60_000).toISOString();
const base = { pendenteEm: ha(31), reavisos: 0, ultimoReavisoEm: null, equipeFalouEm: null };

conferir("passou o tempo, ninguém respondeu: reavisa", deveReavisar(base, agora, 30), true);
conferir("ainda não deu o tempo", deveReavisar({ ...base, pendenteEm: ha(29) }, agora, 30), false);
conferir("desligado não reavisa", deveReavisar(base, agora, null), false);
conferir("zero é desligado", deveReavisar(base, agora, 0), false);
conferir(
  "a equipe falou depois da dúvida: para",
  deveReavisar({ ...base, equipeFalouEm: ha(10) }, agora, 30),
  false,
);
conferir(
  "fala da equipe ANTES da dúvida não conta",
  deveReavisar({ ...base, equipeFalouEm: ha(200) }, agora, 30),
  true,
);
conferir(
  "o segundo conta do primeiro reaviso",
  deveReavisar({ ...base, pendenteEm: ha(50), reavisos: 1, ultimoReavisoEm: ha(19) }, agora, 30),
  false,
);
conferir(
  "o segundo sai depois de mais uma espera",
  deveReavisar({ ...base, pendenteEm: ha(65), reavisos: 1, ultimoReavisoEm: ha(31) }, agora, 30),
  true,
);
conferir(
  "no máximo duas vezes",
  deveReavisar({ ...base, pendenteEm: ha(120), reavisos: 2, ultimoReavisoEm: ha(60) }, agora, 30),
  false,
);
conferir(
  "dúvida de mais de um dia não volta a tocar",
  deveReavisar({ ...base, pendenteEm: ha(25 * 60) }, agora, 30),
  false,
);
conferir(
  "reaviso de uma dúvida anterior não segura a nova",
  deveReavisar({ ...base, ultimoReavisoEm: ha(500) }, agora, 30),
  true,
);

// 23h de terça em São Paulo = 02h UTC de quarta.
const noite = new Date("2026-12-16T02:00:00Z");
conferir("de noite não toca", noHorarioDeAtendimento(noite), false);
conferir(
  "dúvida da noite espera a manhã",
  deveReavisar(
    { ...base, pendenteEm: new Date(noite.getTime() - 40 * 60_000).toISOString() },
    noite,
    30,
  ),
  false,
);
conferir("8h já vale", noHorarioDeAtendimento(new Date("2026-12-15T11:00:00Z")), true);
conferir("20h já não vale", noHorarioDeAtendimento(new Date("2026-12-15T23:00:00Z")), false);
conferir("domingo não toca", noHorarioDeAtendimento(new Date("2026-12-13T17:00:00Z")), false);
conferir("sábado toca", noHorarioDeAtendimento(new Date("2026-12-12T17:00:00Z")), true);

conferir("minutos", haQuantoTempo(ha(31), agora), "31 minutos");
conferir("horas", haQuantoTempo(ha(125), agora), "2 horas");
const texto = textoDoReaviso("Valéria", ha(31), agora, false);
conferir(
  "título com o nome e o tempo",
  texto.title,
  "Valéria está esperando resposta há 31 minutos",
);
conferir("sem nome", textoDoReaviso("", ha(31), agora, true).title.startsWith("Um contato"), true);

if (falhou) {
  console.error(`\n${falhou} de ${total} falharam`);
  process.exit(1);
}
console.log(`ok — ${total} checagens do reaviso da dúvida`);
