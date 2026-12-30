import { clubParaAsUnidades } from "../src/lib/club/unidades-do-club";

let falhas = 0;
function confere(nome: string, obtido: boolean, esperado: boolean) {
  if (obtido === esperado) return;
  falhas++;
  console.error(`✗ ${nome}: esperava ${esperado}, veio ${obtido}`);
}

const semClub = new Set(["poa"]);
confere("só Porto Alegre não vê", clubParaAsUnidades(["poa"], semClub), false);
confere("só Florianópolis vê", clubParaAsUnidades(["floripa"], semClub), true);
confere("as duas veem", clubParaAsUnidades(["poa", "floripa"], semClub), true);
confere("sem unidade conhecida vale o plano", clubParaAsUnidades([], semClub), true);
confere("nenhuma unidade de fora", clubParaAsUnidades(["poa"], new Set()), true);

if (falhas) process.exit(1);
console.log("✓ club por unidade");
