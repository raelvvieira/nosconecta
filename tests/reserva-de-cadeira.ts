import {
  periodoDaReserva,
  reservaDeOutraPessoa,
  rotuloDoPeriodo,
} from "../src/lib/agenda/reservas";
import { acharSobreposicoes } from "../src/lib/agenda/conflicts";
import type { BlockedTime } from "../src/components/agenda/types";

let falhas = 0;
function confere(nome: string, obtido: unknown, esperado: unknown) {
  if (obtido === esperado) return;
  falhas++;
  console.error(`✗ ${nome}: esperava ${String(esperado)}, veio ${String(obtido)}`);
}

const reserva: BlockedTime = {
  id: "r1",
  professionalId: "lays",
  roomId: "odonto",
  date: "2027-01-05",
  startTime: "00:00",
  endTime: "23:59",
  reason: "",
  tipo: "reserva",
};
const alvo = {
  date: "2027-01-05",
  startTime: "10:00",
  endTime: "11:00",
  roomId: "odonto",
  professionalId: "ana",
};
const barra = (a: object, b: BlockedTime = reserva) =>
  reservaDeOutraPessoa({ ...alvo, ...a }, [b]) !== null;

confere("outra pessoa não marca", barra({}), true);
confere("a dona da reserva marca", barra({ professionalId: "lays" }), false);
confere("outra cadeira está livre", barra({ roomId: "maca" }), false);
confere("outro dia está livre", barra({ date: "2027-01-11" }), false);
confere("sem cadeira não barra", barra({ roomId: "" }), false);
confere("sem profissional barra", barra({ professionalId: null }), true);
confere("compromisso não é reserva", barra({}, { ...reserva, tipo: "compromisso" }), false);

const manha = { ...reserva, startTime: "07:00", endTime: "12:00" };
confere(
  "encostar no fim da manhã pode",
  barra({ startTime: "12:00", endTime: "13:00" }, manha),
  false,
);
confere(
  "atravessar o meio-dia não pode",
  barra({ startTime: "11:30", endTime: "12:30" }, manha),
  true,
);

confere("período dia", periodoDaReserva("00:00", "23:59"), "dia");
confere("rótulo manhã", rotuloDoPeriodo("07:00", "12:00"), "manhã");
confere("rótulo horário", rotuloDoPeriodo("14:00", "16:00"), "14:00 – 16:00");
confere("reserva não vira sobreposição", acharSobreposicoes(alvo, [], [reserva]).length, 0);

if (falhas) process.exit(1);
console.log("✓ reserva de cadeira");
