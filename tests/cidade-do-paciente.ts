// De que cidade a pessoa é — e o que acontece quando a resposta vem errada.
//
// O erro que estas checagens existem para impedir não é uma mensagem feia: é
// uma paciente marcada em Porto Alegre por causa de um código inventado, ou
// uma paciente de Porto Alegre recebendo horário em Florianópolis porque o
// palpite do DDD foi tratado como resposta. Nos dois casos alguém viaja — ou
// chega a uma sala vazia.
import {
  catalogoDeUnidades,
  CORRECAO_FECHOU_SEM_CIDADE,
  dddDoTelefone,
  fechaSemCidade,
  secaoDaCidade,
  unidadeEscolhida,
  unidadePeloDdd,
} from "../supabase/functions/_shared/cidade-do-paciente.ts";
import { lerRespostaAoPaciente } from "../supabase/functions/_shared/modelo-de-atendimento.ts";

let feitas = 0;
function conferir(oQue: string, real: unknown, esperado: unknown) {
  feitas++;
  if (real !== esperado) {
    console.error(`FALHOU ${oQue}: esperava ${String(esperado)}, veio ${String(real)}`);
    process.exit(1);
  }
}

const UNIDADES = [
  {
    id: "1165e982-616f-4ecd-a555-27f9b64e9134",
    nome: "NÓS Florianópolis",
    endereco: "R. José Brognoli, 117 - Saco dos Limões, Florianópolis - Sala 612",
  },
  {
    id: "11c590d5-ba8a-43f0-812c-965b5ed7ad6c",
    nome: "NÓS Porto Alegre",
    endereco: "Av. Osvaldo Aranha, 1022 - Sl 504 - Bom Fim, Porto Alegre - RS, 90035-191",
  },
];

const cat = catalogoDeUnidades(UNIDADES);
const enderecos = Object.fromEntries(UNIDADES.map((u) => [u.id, u.endereco]));

// ── O catálogo ──────────────────────────────────────────────────────────────

conferir("duas unidades, dois códigos", cat.length, 2);
conferir("a primeira é U1", cat[0].codigo, "U1");
conferir("a segunda é U2", cat[1].codigo, "U2");
conferir("o id viaja junto", cat[1].id, UNIDADES[1].id);

// Unidade sem nome não entra: a Luna não teria como perguntar pela cidade, e o
// código apontaria para uma linha que ninguém reconhece.
{
  const comBuraco = catalogoDeUnidades([
    { id: "a", nome: "   " },
    { id: "", nome: "NÓS Curitiba" },
    { id: "c", nome: "NÓS Porto Alegre" },
  ]);
  conferir("sobra só a que tem id e nome", comBuraco.length, 1);
  conferir("e ela é a U1", comBuraco[0].nome, "NÓS Porto Alegre");
}

// ── O código que o modelo devolve ───────────────────────────────────────────

conferir("U2 é Porto Alegre", unidadeEscolhida({ codigo: "U2" }, cat)?.id, UNIDADES[1].id);
conferir("caixa baixa vale", unidadeEscolhida({ codigo: "u2" }, cat)?.codigo, "U2");
conferir("espaço sobrando vale", unidadeEscolhida({ codigo: " U1 " }, cat)?.codigo, "U1");

// E aqui é onde o código tem de ser duro. Qualquer coisa que não esteja no
// catálogo não confirma cidade nenhuma — a Luna pergunta de novo.
conferir("código inventado não confirma", unidadeEscolhida({ codigo: "U9" }, cat), null);
conferir("nome da cidade não é código", unidadeEscolhida({ codigo: "Porto Alegre" }, cat), null);
conferir("vazio não confirma", unidadeEscolhida({ codigo: "" }, cat), null);
conferir("nulo não confirma", unidadeEscolhida({ codigo: null }, cat), null);
conferir("resposta ausente não confirma", unidadeEscolhida(null, cat), null);
conferir("catálogo vazio não confirma nada", unidadeEscolhida({ codigo: "U1" }, []), null);

// ── O DDD ───────────────────────────────────────────────────────────────────

conferir("número do WhatsApp com 55", dddDoTelefone("5551999887766"), "51");
conferir("fixo, com o 55", dddDoTelefone("554833334444"), "48");
conferir("com máscara", dddDoTelefone("+55 (48) 99988-7766"), "48");
// Onze dígitos sem o código do país é ambíguo: este é um telefone de São
// Francisco, e lido como brasileiro teria DDD 14 (Bauru). Melhor sem palpite.
conferir("estrangeiro não tem DDD", dddDoTelefone("14155550123"), null);
conferir("número nacional sem o 55 não vale", dddDoTelefone("48999887766"), null);
conferir("curto demais", dddDoTelefone("99887766"), null);
conferir("vazio", dddDoTelefone(""), null);
conferir("nulo", dddDoTelefone(null), null);
// 20 não é DDD de ninguém. Devolver "20" faria a busca por unidade rodar com um
// estado que não existe, e o palpite sairia nulo por acidente em vez de por
// decisão.
conferir("DDD que não existe", dddDoTelefone("5520999887766"), null);

// ── O palpite ───────────────────────────────────────────────────────────────

conferir("51 aponta Porto Alegre", unidadePeloDdd("5551999887766", cat, enderecos)?.codigo, "U2");
conferir("48 aponta Florianópolis", unidadePeloDdd("5548999887766", cat, enderecos)?.codigo, "U1");
// 54 é Caxias do Sul: mesmo estado de Porto Alegre, cidade diferente. A sigla
// RS está no endereço de uma unidade só, então o palpite é dela.
conferir("54 também é RS", unidadePeloDdd("5554999887766", cat, enderecos)?.codigo, "U2");
// 11 é São Paulo: nenhuma unidade na cidade, nenhuma no estado. Sem palpite —
// e é aqui que a pergunta da Luna deixa de ter viés.
conferir("11 não aponta nada", unidadePeloDdd("5511999887766", cat, enderecos), null);
conferir("sem telefone não há palpite", unidadePeloDdd(null, cat, enderecos), null);
// Sem o endereço em mãos, o nome da unidade ainda carrega a cidade — é assim
// que estão cadastradas. Mas um nome que não diz a cidade não inventa palpite.
conferir("o nome basta", unidadePeloDdd("5551999887766", cat)?.codigo, "U2");
{
  const anonimas = catalogoDeUnidades([
    { id: "a", nome: "Unidade 1" },
    { id: "b", nome: "Unidade 2" },
  ]);
  conferir("nome sem cidade não chuta", unidadePeloDdd("5551999887766", anonimas), null);
}
// Duas unidades na mesma cidade: o palpite é ambíguo, e ambíguo entraria na
// instrução como se fosse informação.
{
  const duasEmPoa = catalogoDeUnidades([
    { id: "a", nome: "NÓS Porto Alegre Centro" },
    { id: "b", nome: "NÓS Porto Alegre Zona Sul" },
  ]);
  conferir("empate não gera palpite", unidadePeloDdd("5551999887766", duasEmPoa), null);
}

// ── A seção da instrução ────────────────────────────────────────────────────

// Uma unidade só: a pergunta não existe. Uma seção pedindo para confirmar a
// cidade de quem tem uma opção só é ruído que o modelo tenta obedecer.
{
  const uma = catalogoDeUnidades([UNIDADES[0]]);
  conferir("clínica de uma cidade não ganha seção", secaoDaCidade(uma, null, null), "");
}

// Sem confirmação e sem palpite: ela oferece os horários que tem e pergunta a
// cidade no caminho. NÃO cala — calar faria quem perguntou de horário receber
// uma pergunta de volta, e a clínica foi explícita: "não precisamos travar".
{
  const texto = secaoDaCidade(cat, null, null, { id: UNIDADES[0].id, nome: "NÓS Florianópolis" });
  conferir("lista os códigos", texto.includes("U2 = NÓS Porto Alegre"), true);
  conferir("diz de onde são os horários", texto.includes("são da NÓS Florianópolis"), true);
  conferir("manda perguntar a cidade", texto.includes("Pergunte de onde ela fala"), true);
  conferir("ensina o campo", texto.includes("cidadeConfirmada"), true);
  // A trava que saiu. Se esta frase voltar, a Luna emudece diante de "tem
  // horário amanhã?" até a pessoa dizer onde mora.
  conferir("não proíbe oferecer", texto.includes("NÃO ofereça horário"), false);
  conferir("nem proíbe fechar", texto.includes("NÃO preencha `horarioFechado`"), false);
  conferir("sem palpite, não cita DDD", texto.includes("DDD"), false);
}

// Com palpite: o DDD escolheu os horários, e ela pode seguir por eles. A
// confirmação continua pedida, só não é mais condição para falar.
{
  const texto = secaoDaCidade(cat, null, cat[1], { id: UNIDADES[1].id, nome: "NÓS Porto Alegre" });
  conferir(
    "diz de que cidade é o DDD",
    texto.includes("O DDD do número dela é de Porto Alegre"),
    true,
  );
  conferir("libera oferecer por ele", texto.includes("sem esperar ela"), true);
  conferir("tira o NÓS da pergunta", texto.includes('"você é de Porto Alegre, né?"'), true);
  conferir("lembra que o DDD é do número", texto.includes("onde o NÚMERO foi feito"), true);
  conferir("não proíbe oferecer", texto.includes("NÃO ofereça horário"), false);
}

// Já confirmada: não pergunta de novo, e abre a porta para a correção.
{
  const texto = secaoDaCidade(cat, cat[1], cat[1], {
    id: UNIDADES[1].id,
    nome: "NÓS Porto Alegre",
  });
  conferir("diz que já sabe", texto.includes("já disse que é de NÓS Porto Alegre"), true);
  conferir("proíbe perguntar de novo", texto.includes("NÃO pergunte"), true);
  conferir("não manda perguntar a cidade", texto.includes("Pergunte de onde ela fala"), false);
}

// A correção vale nos três casos: é a única frase que impede o horário da
// cidade errada agora que nada mais impede.
for (const [nome, texto] of [
  ["sem pista", secaoDaCidade(cat, null, null, { id: UNIDADES[0].id, nome: "NÓS Florianópolis" })],
  [
    "com palpite",
    secaoDaCidade(cat, null, cat[1], { id: UNIDADES[1].id, nome: "NÓS Porto Alegre" }),
  ],
  [
    "confirmada",
    secaoDaCidade(cat, cat[1], cat[1], { id: UNIDADES[1].id, nome: "NÓS Porto Alegre" }),
  ],
] as const) {
  conferir(`${nome}: deixa corrigir`, texto.includes("Se ela disser que é de outra cidade"), true);
  conferir(
    `${nome}: manda tirar da lista de alternativas`,
    texto.includes("alternativas da seção de horários"),
    true,
  );
  conferir(
    `${nome}: proíbe o horário da cidade errada`,
    texto.includes("Nunca ofereça o horário de uma cidade para quem disse"),
    true,
  );
}

// O palpite do DDD e os horários podem discordar: a unidade sugerida não tem
// vaga, o palpite cedeu, e os horários são de outra cidade. Dizer "os horários
// já são dessa unidade" ali seria uma frase falsa dentro da instrução.
{
  const texto = secaoDaCidade(cat, null, cat[1], {
    id: UNIDADES[0].id,
    nome: "NÓS Florianópolis",
  });
  conferir(
    "diz que não há horário na cidade do DDD",
    texto.includes("não há horário em NÓS Porto Alegre"),
    true,
  );
  conferir("e de onde são os que há", texto.includes("são da\nNÓS Florianópolis"), true);
  conferir(
    "manda confirmar antes de oferecer",
    texto.includes("Confirme a cidade antes de oferecer"),
    true,
  );
  conferir(
    "e proíbe oferecer a outra se ela confirmar",
    texto.includes("NÃO ofereça os horários da outra cidade"),
    true,
  );
  // A frase do caso bom não pode aparecer aqui: ela afirma o contrário.
  conferir("sem a frase de 'já são dessa unidade'", texto.includes("já são dessa unidade"), false);
}

// O id da unidade não aparece em lugar nenhum da instrução — o modelo trabalha
// com código, e um uuid na instrução é um uuid que ele pode inventar parecido.
for (const confirmada of [null, cat[0], cat[1]]) {
  const texto = secaoDaCidade(cat, confirmada, cat[1], {
    id: UNIDADES[1].id,
    nome: "NÓS Porto Alegre",
  });
  conferir(
    `uuid fora da instrução (${confirmada?.codigo ?? "sem cidade"})`,
    texto.includes(UNIDADES[0].id) || texto.includes(UNIDADES[1].id),
    false,
  );
}

// ── O campo na resposta do modelo ───────────────────────────────────────────
//
// A fronteira: é por este campo que a cidade chega. Um campo lido errado aqui
// vira uma consulta marcada na outra cidade.
{
  const r = lerRespostaAoPaciente(
    JSON.stringify({
      resposta: "Perfeito! Então é em Porto Alegre mesmo.",
      horarioFechado: "",
      casoEnviado: "",
      duvidaEncaminhada: "",
      cidadeConfirmada: "U2",
    }),
  );
  conferir("a fala sai inteira", r.texto, "Perfeito! Então é em Porto Alegre mesmo.");
  conferir("e a cidade também", r.cidadeConfirmada, "U2");
  conferir(
    "que vira a unidade certa",
    unidadeEscolhida({ codigo: r.cidadeConfirmada }, cat)?.nome,
    "NÓS Porto Alegre",
  );
}

// Sem o campo — a imensa maioria das mensagens — nada é confirmado.
conferir(
  "resposta sem o campo não confirma cidade",
  lerRespostaAoPaciente(JSON.stringify({ resposta: "A limpeza fica R$ 300." })).cidadeConfirmada,
  "",
);

// Tipo errado não vira código. O campo é um código, e um objeto aqui viraria
// "[object Object]" se alguém o convertesse sem olhar.
for (const valor of [42, null, true, { a: 1 }, ["U1"]]) {
  conferir(
    `${JSON.stringify(valor)} não vira cidade`,
    lerRespostaAoPaciente(JSON.stringify({ resposta: "oi", cidadeConfirmada: valor }))
      .cidadeConfirmada,
    "",
  );
}

// E uma resposta que não é o JSON pedido continua sendo A FALA — a paciente não
// pode ficar sem resposta por causa de um campo. Sem cidade nenhuma, que é o
// lado seguro.
{
  const r = lerRespostaAoPaciente("Oi! Tudo bem?");
  conferir("texto cru vira a fala", r.texto, "Oi! Tudo bem?");
  conferir("e não confirma cidade", r.cidadeConfirmada, "");
}

console.log(`ok — ${feitas} checagens da cidade do paciente`);

// ── V4.1: a cidade que ela DISSE vira fato na instrução ─────────────────
{
  const { secaoDaCidade: sc, catalogoDeUnidades: cu } =
    await import("../supabase/functions/_shared/cidade-do-paciente.ts");
  const { secaoDeQuemAtende } =
    await import("../supabase/functions/_shared/instrucao-do-agente.ts");
  const cat = cu([
    { id: "flo", nome: "NÓS Florianópolis" },
    { id: "poa", nome: "NÓS Porto Alegre" },
  ]);
  const t = sc(
    cat,
    null,
    null,
    { id: "flo", nome: "NÓS Florianópolis" },
    {
      cidade: "Criciúma",
      uf: "SC",
      unidade: cat[0],
    },
  );
  conferir("V4.1: diz a cidade dita", t.includes("Ela disse que é de Criciúma (SC)"), true);
  conferir(
    "V4.1: diz a unidade mais próxima",
    t.includes("mais próxima de lá é a NÓS Florianópolis (U1)"),
    true,
  );
  conferir(
    "V4.1: manda confirmar o código",
    t.includes("preencha `cidadeConfirmada` com U1"),
    true,
  );
  conferir("V4.1: proíbe 'vou verificar'", t.includes("Não diga que vai verificar"), true);
  conferir("V4.1: proíbe dizer que atende na cidade dela", t.includes("atende em Criciúma"), true);
  conferir("V4.1: não volta a perguntar pelo DDD", t.includes("né?"), false);

  const amb = sc(cat, null, null, null, {
    cidade: "",
    uf: "",
    unidade: null,
    ambiguo: ["Bom Jesus/RS", "Bom Jesus/SC"],
  });
  conferir("V4.1: ambígua pede só o estado", amb.includes("Pergunte só o estado"), true);

  const q = secaoDeQuemAtende([
    {
      nome: "Dra. Mariane Botti",
      especialidades: ["Dentística", "Harmonização Orofacial"],
      registro: "28463",
    },
    { nome: "Isabelli Cavalli", especialidades: [], registro: null },
  ]);
  conferir(
    "V4.1: áreas da profissional certa",
    q.includes(
      "Dra. Mariane Botti (CRO 28463): áreas informadas no cadastro: Dentística, Harmonização Orofacial",
    ),
    true,
  );
  conferir(
    "V4.1: sem cadastro, diz que não há",
    q.includes("Isabelli Cavalli: nenhuma especialidade cadastrada"),
    true,
  );
  conferir("V4.1: não afirma título", q.includes("não afirme título"), true);
  conferir(
    "V4.1: credencial não passa de uma para outra",
    q.includes("nunca vale para outra"),
    true,
  );
  conferir("V4.1: sem profissionais, sem seção", secaoDeQuemAtende([]), "");
  // ── Não fecha horário sem cidade (16/12) ────────────────────────────────
  const fechando = {
    fechando: true,
    quantasUnidades: 2,
    confirmadaAntes: false,
    cidadeNaResposta: false,
  };
  conferir("fechar sem cidade dita volta para reescrever", fechaSemCidade(fechando), true);
  conferir("oferecer sem fechar passa", fechaSemCidade({ ...fechando, fechando: false }), false);
  conferir(
    "cidade confirmada antes passa",
    fechaSemCidade({ ...fechando, confirmadaAntes: true }),
    false,
  );
  conferir(
    "cidade dita nesta resposta passa",
    fechaSemCidade({ ...fechando, cidadeNaResposta: true }),
    false,
  );
  conferir(
    "uma unidade só não tem o que confirmar",
    fechaSemCidade({ ...fechando, quantasUnidades: 1 }),
    false,
  );
  conferir("a correção manda não fechar", CORRECAO_FECHOU_SEM_CIDADE.includes("SEM fechar"), true);
  console.log(`ok — ${feitas} checagens com a V4.1`);
}
