// Checagens de quando o sistema pode se recarregar sozinho.
//
// Errar para um lado apaga o que a pessoa estava preenchendo; para o outro,
// prende a aba num laço de recarga.
import { estaLivre, podeTentar, temVersaoNova } from "../src/lib/atualizacao/regras.ts";

let ok = 0;
const falhas: string[] = [];
function conferir(nome: string, obtido: unknown, esperado: unknown) {
  if (obtido === esperado) ok++;
  else falhas.push(`${nome} — esperado ${esperado}, veio ${obtido}`);
}

conferir("versão diferente", temVersaoNova("a", "b"), true);
conferir("mesma versão", temVersaoNova("a", "a"), false);
conferir("sem versão na aba (Lovable) nunca recarrega", temVersaoNova(undefined, "b"), false);
conferir("resposta estranha do servidor", temVersaoNova("a", undefined), false);
conferir("resposta vazia", temVersaoNova("a", ""), false);

conferir("primeira tentativa", podeTentar(null, "b", 0), true);
conferir("acabou de tentar", podeTentar({ versao: "b", quando: 0 }, "b", 60_000), false);
conferir("dez minutos depois", podeTentar({ versao: "b", quando: 0 }, "b", 600_000), true);
conferir("saiu outra versão", podeTentar({ versao: "b", quando: 0 }, "c", 1), true);

const nada = { janelaAberta: false, campoPreenchido: false, salvando: false, midia: false };
conferir("nada em andamento", estaLivre(nada), true);
for (const k of Object.keys(nada) as (keyof typeof nada)[])
  conferir(`${k} segura a recarga`, estaLivre({ ...nada, [k]: true }), false);

if (falhas.length) {
  console.error(falhas.join("\n"));
  process.exit(1);
}
console.log(`${ok} checagens ok`);
