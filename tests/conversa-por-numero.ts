import {
  idDaConversa,
  marcaDaConversa,
  marcaDaUnidade,
  semMarca,
  unidadeDaConversa,
} from "../supabase/functions/_shared/conversa-por-numero.ts";
import { foneCanonico } from "../supabase/functions/_shared/inteligencia-do-lead.ts";
import { destinoDaMensagem } from "../supabase/functions/_shared/evolution-enviar.ts";

let ok = 0;
const falhas: string[] = [];
function conferir(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else
    falhas.push(`${nome} — esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
}

const FLORIPA = "1165e982-616f-4ecd-a555-27f9b64e9134";
const POA = "11c590d5-ba8a-43f0-812c-965b5ed7ad6c";
const JID = "5551999990000@s.whatsapp.net";

conferir("marca só de letras", /^u[a-p]{8}$/.test(marcaDaUnidade(POA)), true);
conferir("marcas diferentes por unidade", marcaDaUnidade(POA) !== marcaDaUnidade(FLORIPA), true);

conferir("principal não muda o id", idDaConversa(JID, FLORIPA, FLORIPA), JID);
conferir("sem unidade não muda o id", idDaConversa(JID, null, FLORIPA), JID);
const poa = idDaConversa(JID, POA, FLORIPA);
conferir("Porto Alegre ganha marca", poa, `5551999990000:${marcaDaUnidade(POA)}@s.whatsapp.net`);
conferir("marca não duplica", idDaConversa(poa, POA, FLORIPA), poa);
conferir("continua conversa de pessoa", poa.endsWith("@s.whatsapp.net"), true);
conferir("tirar a marca devolve o jid", semMarca(poa), JID);
conferir("jid sem marca fica igual", semMarca(JID), JID);
conferir(
  "id de aparelho não é marca",
  semMarca("5548999:12@s.whatsapp.net"),
  "5548999:12@s.whatsapp.net",
);
conferir("marca da conversa", marcaDaConversa(poa), marcaDaUnidade(POA));
conferir("sem marca, nulo", marcaDaConversa(JID), null);

conferir(
  "telefone pelos dígitos não muda",
  foneCanonico(poa.split("@")[0]),
  foneCanonico(JID.split("@")[0]),
);
conferir("destino do envio é o número", destinoDaMensagem(poa), destinoDaMensagem(JID));

const grupo = idDaConversa("120363000000000000@g.us", POA, FLORIPA);
conferir("grupo continua grupo", grupo.endsWith("@g.us"), true);

conferir(
  "unidade de conversa sem marca é a principal",
  unidadeDaConversa(JID, [FLORIPA, POA], FLORIPA),
  FLORIPA,
);
conferir("unidade da conversa marcada", unidadeDaConversa(poa, [FLORIPA, POA], FLORIPA), POA);
conferir(
  "marca desconhecida não vira a principal",
  unidadeDaConversa(poa, [FLORIPA], FLORIPA),
  null,
);

if (falhas.length) {
  console.error(falhas.join("\n"));
  process.exit(1);
}
console.log(`ok — ${ok} checagens da conversa por número`);
