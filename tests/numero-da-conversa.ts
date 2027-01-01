// Cada número da clínica tem a própria lista de conversas.
import { idDaConversa } from "../supabase/functions/_shared/conversa-por-numero.ts";
import { montarAlvo } from "../supabase/functions/_shared/alvo-de-envio.ts";
import {
  ehDoNumero,
  numeroDaConversa,
  numerosDaCaixa,
} from "../src/lib/atendimentos/numero-da-conversa.ts";

let ok = 0;
const falhas: string[] = [];
function conferir(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else
    falhas.push(`${nome} — esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
}

const FLORIPA = "1165e982-616f-4ecd-a555-27f9b64e9134";
const POA = "11c590d5-ba8a-43f0-812c-965b5ed7ad6c";
const unidades = [
  { id: POA, name: "NÓS Porto Alegre", isDefault: false },
  { id: FLORIPA, name: "NÓS Florianópolis ", isDefault: true },
];
const floripa = "5548999990000@s.whatsapp.net";
const poa = idDaConversa(floripa, POA, FLORIPA);

conferir("sem marca é do principal", ehDoNumero(floripa, null), true);
conferir("a de Porto Alegre não é do principal", ehDoNumero(poa, null), false);
conferir("a de Porto Alegre é de lá", ehDoNumero(poa, POA), true);
conferir("a do principal não é de Porto Alegre", ehDoNumero(floripa, POA), false);
conferir("o número da conversa", numeroDaConversa(poa, unidades), POA);
conferir("o número da conversa principal", numeroDaConversa(floripa, unidades), null);

conferir(
  "a mesma pessoa nos dois números aparece nas duas listas, principal primeiro",
  numerosDaCaixa(
    [
      { id: poa, unreadCount: 2 },
      { id: floripa, unreadCount: 1 },
    ],
    unidades,
  ),
  [
    { unidade: null, nome: "Florianópolis", naoLidas: 1 },
    { unidade: POA, nome: "Porto Alegre", naoLidas: 2 },
  ],
);
conferir(
  "quem só recebe as de Porto Alegre tem um número só",
  numerosDaCaixa([{ id: poa, unreadCount: 0 }], unidades).map((n) => n.unidade),
  [POA],
);

// A confirmação leva a unidade do agendamento: é ela que escolhe o número.
conferir(
  "o alvo leva a unidade",
  montarAlvo({ telefone: "5551999990000", unidade: POA })?.unidade,
  POA,
);
conferir("sem unidade, o alvo fica como antes", montarAlvo({ telefone: "5551999990000" }), {
  contact_id: null,
  conversation_id: null,
  phone: "5551999990000",
});

if (falhas.length) {
  console.error(falhas.join("\n"));
  process.exit(1);
}
console.log(`numero-da-conversa: ${ok} ok`);
