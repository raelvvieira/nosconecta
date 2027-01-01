// Quem vê o quê — e, sobretudo, quem NÃO vê.
//
// O erro aqui não dá tela de erro: dá a recepcionista abrindo o faturamento
// da clínica, ou a dentista lendo as conversas de venda. Era o estado até
// 20/10, quando o nível era gravado e nenhuma linha de código o lia.
//
// As três formas de errar que estas checagens fecham:
//
//   **Área nova sem decisão.** Uma página nova que ninguém mapeou cai em
//   `areaDaRota` como `null` e passa para todo mundo.
//
//   **Nível desconhecido.** Uma linha do banco com `role` que o código não
//   conhece não pode virar "vê tudo".
//
//   **Prefixo frouxo.** `/pacientes/<id>` tem de ser pacientes, e
//   `/planejamento` tem de ser financeiro — não é o mesmo prefixo de nada.
import {
  AREAS_DO_NIVEL,
  NIVEIS,
  areaDaRota,
  podeAbrir,
  podeVerArea,
  type AreaDoApp,
  type NivelDeAcesso,
} from "../src/lib/auth/niveis-de-acesso.ts";

let ok = 0;
const falhas: string[] = [];
function conferir(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else
    falhas.push(`${nome} — esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
}

// ── O combinado com a clínica, linha por linha ──────────────────────────

conferir("administrador vê as onze áreas", AREAS_DO_NIVEL.admin.length, 11);
// 03/11: a recepção vê tudo, menos o financeiro e a equipe.
conferir(
  "recepção vê tudo menos financeiro e equipe",
  [...AREAS_DO_NIVEL.reception],
  [
    "inicio",
    "agenda",
    "pacientes",
    "atendimentos",
    "agente_ia",
    "club",
    "estoque",
    "configuracoes",
  ],
);
// 15/11: o estoque é de quem toca o consultório (administrador e recepção).
conferir("recepção vê o estoque", podeVerArea("reception", "estoque"), true);
conferir("administrador vê o estoque", podeVerArea("admin", "estoque"), true);
conferir("dentista não vê o estoque", podeVerArea("dentist", "estoque"), false);
conferir("financeiro não vê o estoque", podeVerArea("finance", "estoque"), false);
conferir("dentista não abre o estoque", podeAbrir("dentist", "/estoque"), false);
conferir(
  "profissional parceira vê quatro",
  [...AREAS_DO_NIVEL.dentist],
  ["inicio", "agenda", "pacientes", "locacao"],
);
conferir(
  "sócia da unidade vê cinco",
  [...AREAS_DO_NIVEL.socia],
  ["inicio", "agenda", "pacientes", "conversas", "financeiro"],
);
conferir("sócia vê o financeiro (o dela)", podeVerArea("socia", "financeiro"), true);
conferir("sócia abre o chat", podeAbrir("socia", "/atendimentos/chat"), true);
conferir("e a entrada de Atendimentos", podeAbrir("socia", "/atendimentos"), true);
for (const r of ["pipeline", "campanhas", "automacoes", "conexao", "leituras"])
  conferir(`sócia não abre ${r}`, podeAbrir("socia", `/atendimentos/${r}`), false);
conferir("recepção continua no chat", podeAbrir("reception", "/atendimentos/chat"), true);
conferir(
  "atendimentos concedido dá o chat",
  podeAbrir("finance", "/atendimentos/chat", null, ["atendimentos"]),
  true,
);
conferir("parceira não abre o chat", podeAbrir("dentist", "/atendimentos/chat"), false);
conferir("sócia não vê a equipe", podeVerArea("socia", "equipe"), false);
conferir("sócia abre a agenda", podeAbrir("socia", "/agenda"), true);
conferir("financeiro vê duas", [...AREAS_DO_NIVEL.finance], ["inicio", "financeiro"]);

// O Início é de todos: um nível sem página nenhuma é uma conta que entra e não
// mostra nada.
// A exceção é o Locatário: ele não é da equipe e só tem a página de locação.
for (const n of NIVEIS) {
  if (n.valor === "tenant") continue;
  conferir(`${n.rotulo} tem Início`, podeVerArea(n.valor, "inicio"), true);
}

// O Locatário: só a própria página, nada da clínica, e extras não o abrem.
conferir("locatário vê locação", podeVerArea("tenant", "locacao"), true);
conferir("locatário não vê Início", podeVerArea("tenant", "inicio"), false);
conferir("locatário não vê agenda", podeVerArea("tenant", "agenda"), false);
conferir("locatário não vê financeiro", podeVerArea("tenant", "financeiro"), false);
conferir("locatário não abre /pacientes", podeAbrir("tenant", "/pacientes"), false);
conferir("locatário abre /minhas-locacoes", podeAbrir("tenant", "/minhas-locacoes"), true);
conferir("parceira abre /minhas-locacoes", podeAbrir("dentist", "/minhas-locacoes"), true);
conferir("parceira não abre /locacoes (é da clínica)", podeAbrir("dentist", "/locacoes"), false);
conferir("recepção abre /locacoes", podeAbrir("reception", "/locacoes"), true);
conferir("parceira não abre a Inteligência", podeAbrir("dentist", "/inteligencia/operacao"), false);
conferir("financeiro não abre /locacoes", podeAbrir("finance", "/locacoes"), false);

// ── A Inteligência: cada painel é da área do assunto dele ───────────────
conferir("admin abre a visão geral", podeAbrir("admin", "/inteligencia/visao-geral"), true);
conferir(
  "recepção não abre a visão geral",
  podeAbrir("reception", "/inteligencia/visao-geral"),
  false,
);
conferir("recepção abre o comercial", podeAbrir("reception", "/inteligencia/comercial"), true);
conferir("recepção abre a operação", podeAbrir("reception", "/inteligencia/operacao"), true);
conferir(
  "recepção não abre o financeiro",
  podeAbrir("reception", "/inteligencia/financeiro"),
  false,
);
conferir("parceira não abre a operação", podeAbrir("dentist", "/inteligencia/operacao"), false);
conferir("recepção abre a operação", podeAbrir("reception", "/inteligencia/operacao"), true);
conferir("dentista não abre o comercial", podeAbrir("dentist", "/inteligencia/comercial"), false);
conferir("dentista não abre o financeiro", podeAbrir("dentist", "/inteligencia/financeiro"), false);
conferir(
  "financeiro abre o painel financeiro",
  podeAbrir("finance", "/inteligencia/financeiro"),
  true,
);
conferir("financeiro não abre a operação", podeAbrir("finance", "/inteligencia/operacao"), false);
conferir("toda a equipe abre a entrada", podeAbrir("finance", "/inteligencia"), true);
conferir("locatário não abre a Inteligência", podeAbrir("tenant", "/inteligencia"), false);
conferir("locatário não abre a operação", podeAbrir("tenant", "/inteligencia/operacao"), false);
conferir(
  "acesso extra abre o painel",
  podeAbrir("reception", "/inteligencia/financeiro", null, ["financeiro"]),
  true,
);
conferir(
  "conexão do WhatsApp é de atendimentos",
  podeAbrir("dentist", "/atendimentos/conexao"),
  false,
);

// ── O que o nível fecha ─────────────────────────────────────────────────

conferir("recepção não vê o financeiro", podeVerArea("reception", "financeiro"), false);
conferir("recepção vê configurações", podeVerArea("reception", "configuracoes"), true);
// 04/11: o painel de gestão (lucro, margem, crescimento) é só do administrador.
conferir("administrador vê a gestão", podeVerArea("admin", "gestao"), true);
conferir("recepção não vê a gestão", podeVerArea("reception", "gestao"), false);
conferir("dentista não vê a gestão", podeVerArea("dentist", "gestao"), false);
conferir("financeiro não vê a gestão", podeVerArea("finance", "gestao"), false);
conferir("recepção não abre /gestao", podeAbrir("reception", "/gestao"), false);
conferir("financeiro não abre /gestao", podeAbrir("finance", "/gestao"), false);
conferir("administrador abre /gestao", podeAbrir("admin", "/gestao"), true);
conferir("recepção vê o agente de IA", podeVerArea("reception", "agente_ia"), true);
conferir("recepção não abre Pessoal", podeAbrir("reception", "/configuracoes/pessoal"), false);
conferir("recepção não abre Contas", podeAbrir("reception", "/configuracoes/contas"), false);
conferir(
  "recepção não abre o Grupo do financeiro",
  podeAbrir("reception", "/configuracoes/grupo-do-financeiro"),
  false,
);
conferir("recepção abre Campanhas", podeAbrir("reception", "/configuracoes/campanhas"), true);
conferir("administrador abre Pessoal", podeAbrir("admin", "/configuracoes/pessoal"), true);
conferir("dentista não vê as conversas", podeVerArea("dentist", "atendimentos"), false);
conferir("dentista não vê o financeiro", podeVerArea("dentist", "financeiro"), false);
conferir("dentista não vê o Club", podeVerArea("dentist", "club"), false);
conferir("recepção vê o Club", podeVerArea("reception", "club"), true);
conferir("financeiro não vê pacientes", podeVerArea("finance", "pacientes"), false);
conferir("financeiro não vê a agenda", podeVerArea("finance", "agenda"), false);
conferir("só administrador abre configurações", podeVerArea("admin", "configuracoes"), true);

// Nível que o código não conhece não vira "vê tudo". A linha pode vir de uma
// migration antiga, de um papel que deixou de existir, ou de alguém editando o
// banco à mão.
for (const estranho of ["superadmin", "", "ADMIN", null, undefined]) {
  conferir(
    `${JSON.stringify(estranho)} não vê o financeiro`,
    podeVerArea(estranho as NivelDeAcesso, "financeiro"),
    false,
  );
  conferir(
    `${JSON.stringify(estranho)} ainda vê o início`,
    podeVerArea(estranho as NivelDeAcesso, "inicio"),
    true,
  );
}

// ── A rota vira área ────────────────────────────────────────────────────

const ROTAS: [string, AreaDoApp | null][] = [
  ["/", "inicio"],
  ["/inicio", "inicio"],
  ["/agenda", "agenda"],
  ["/pacientes", "pacientes"],
  ["/pacientes/9f0c-abc", "pacientes"],
  ["/atendimentos", "conversas"],
  ["/atendimentos/chat", "conversas"],
  ["/atendimentos/automacoes/funil/novo", "atendimentos"],
  ["/agente-ia", "agente_ia"],
  ["/nos-club", "club"],
  ["/estoque", "estoque"],
  ["/configuracoes", "configuracoes"],
  ["/configuracoes/dias-de-viagem", "configuracoes"],
  // As quatro telas financeiras, e três delas não começam com "financeiro".
  ["/financeiro", "financeiro"],
  ["/recebimentos", "financeiro"],
  ["/pagamentos", "financeiro"],
  ["/planejamento", "financeiro"],
  // Fora dos módulos: quem barra é a autenticação, não o nível.
  ["/auth", null],
  ["/convite/abc123", null],
];
for (const [rota, area] of ROTAS) {
  conferir(`${rota} é ${area}`, areaDaRota(rota), area);
}

// Query string não muda a área — um link com `?mes=2026-10` é a mesma página.
conferir("a query string é ignorada", areaDaRota("/recebimentos?mes=2026-10"), "financeiro");

// Prefixo não pode ser frouxo: uma rota futura chamada "/agendamentos" não é a
// agenda, e tratá-la como tal daria acesso de graça.
conferir("prefixo não vaza", areaDaRota("/agendamentos"), null);
conferir("nem no financeiro", areaDaRota("/financeiro-antigo"), null);

// ── A pergunta que o app faz ────────────────────────────────────────────

conferir("recepção abre a agenda", podeAbrir("reception", "/agenda"), true);
conferir("recepção não abre pagamentos", podeAbrir("reception", "/pagamentos"), false);
conferir("dentista não abre o chat", podeAbrir("dentist", "/atendimentos/chat"), false);
conferir("financeiro abre planejamento", podeAbrir("finance", "/planejamento"), true);
conferir("financeiro não abre a ficha de um paciente", podeAbrir("finance", "/pacientes/1"), false);
conferir("administrador abre tudo", podeAbrir("admin", "/configuracoes/dias-de-viagem"), true);
// A tela de login não é de módulo nenhum: barrá-la por nível deixaria quem não
// tem nível sem conseguir nem entrar.
conferir("o login passa sem nível", podeAbrir(null, "/auth"), true);
conferir("o convite também", podeAbrir(null, "/convite/xyz"), true);

// ── Menus escondidos pela plataforma ─────────────────────────────────────
// O consultório simplificado: Financeiro, Estoque, Agente de IA e Locações
// somem para toda a equipe, até para quem administra a clínica. A plataforma,
// em visita, continua vendo tudo.
const simples = {
  ia: true,
  club: false,
  ocultos: ["financeiro", "estoque", "agente_ia", "locacoes"] as const,
};
conferir(
  "admin do simples não abre o Financeiro",
  podeAbrir("admin", "/recebimentos", simples),
  false,
);
conferir("nem o Estoque", podeAbrir("admin", "/estoque", simples), false);
conferir("nem o Agente de IA", podeAbrir("admin", "/agente-ia", simples), false);
conferir("nem as Locações", podeAbrir("admin", "/locacoes", simples), false);
conferir("mas abre a Agenda", podeAbrir("admin", "/agenda", simples), true);
conferir("e o funil", podeAbrir("admin", "/atendimentos/pipeline", simples), true);
conferir("e a Inteligência", podeAbrir("admin", "/inteligencia/comercial", simples), true);
conferir(
  "acesso extra não fura o que a plataforma escondeu",
  podeAbrir("reception", "/recebimentos", simples, ["financeiro"]),
  false,
);
const visita = { ia: true, club: false, ocultos: [], soVoce: simples.ocultos };
conferir(
  "a plataforma em visita abre o Financeiro",
  podeAbrir("admin", "/recebimentos", visita),
  true,
);
conferir("e as Locações", podeAbrir("admin", "/locacoes", visita), true);
conferir(
  "sem nada escondido, tudo como antes",
  podeAbrir("admin", "/estoque", { ia: true, club: true }),
  true,
);

if (falhas.length) {
  console.error(`${falhas.length} falha(s):`);
  for (const f of falhas) console.error("  - " + f);
  process.exit(1);
}
console.log(`ok — ${ok} checagens dos níveis de acesso`);
