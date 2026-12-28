/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { exigeConfiguracoes } from "@/lib/auth/area.middleware";
import { extrasValidos, type AreaDoApp, type NivelDeAcesso } from "@/lib/auth/niveis-de-acesso";
import { motivoDaConta, type MotivoDaConta } from "@/lib/auth/erro-do-convite";

/**
 * As pessoas da clínica, numa lista só.
 *
 * ── Por que uma lista só, com duas tabelas por baixo ──────────────────────
 *
 * Configurações tinha "Profissionais" e "Usuários e permissões". A mesma
 * pessoa aparecia nas duas, sem nada dizendo que era a mesma — e a Dra.
 * Mariane chegou a aparecer três vezes, com o acesso de verdade desativado
 * enquanto uma linha fantasma, sem login, parecia ativa.
 *
 * As tabelas continuam duas porque respondem a perguntas diferentes:
 * `professionals` é a quem o agendamento aponta (CRO, cor na agenda,
 * comissão), `clinic_members` é quem entra no sistema. Juntar apagaria o
 * histórico da agenda. O que faltava era o vínculo — `professional_id` — e uma
 * tela que mostrasse as duas caras da mesma pessoa.
 *
 * Daí os dois tipos de linha que esta lista devolve:
 *
 *   **Com acesso** — tem login (ou um convite aceito), tem nível e unidades.
 *   **Só ficha clínica** — atende pacientes e não usa o sistema. É o caso de
 *   quem foi cadastrado só para aparecer na agenda.
 */

export interface PessoaDaClinica {
  /** `membro:<id>` ou `profissional:<id>`. A tela não mistura os dois mundos
   *  numa chave só — e o id de origem vai separado, abaixo. */
  chave: string;
  memberId: string | null;
  professionalId: string | null;
  nome: string;
  email: string;
  telefone: string | null;
  /** Nulo para quem só tem ficha clínica, sem acesso ao sistema. */
  nivel: NivelDeAcesso | null;
  /** Áreas que o administrador concedeu a esta pessoa além do nível dela. */
  acessosExtras: AreaDoApp[];
  /** `pendente` é quem entrou por um link geral e espera aprovação. */
  situacao: "ativo" | "pendente" | "desativado" | "sem_acesso";
  /** `true` quando existe um login de verdade ligado a esta linha. Uma linha
   *  "ativa" sem login é um cadastro que nunca virou conta — e era o que
   *  escondia a Dra. Mariane sem acesso. */
  temLogin: boolean;
  unidadeIds: string[];
  /** Dados da ficha clínica, quando há. */
  especialidade: string;
  especialidades: string[];
  registro: string;
  comissaoPct: number;
  cor: string;
}

export interface ConviteAberto {
  id: string;
  token: string;
  nivel: NivelDeAcesso;
  convidadoNome: string;
  criadoEm: string;
  expiraEm: string;
  /** Link geral: um mesmo link para várias pessoas. */
  geral: boolean;
  usos: number;
  maxUsos: number | null;
}

function assertAdmin(context: { isAdmin: boolean }) {
  if (!context.isAdmin) throw new Error("Apenas administradores podem gerenciar as pessoas.");
}

/** Ninguém mexe no próprio acesso por aqui: tirar o próprio nível de
 *  administrador, sem outro admin na clínica, deixa a clínica sem ninguém que
 *  possa desfazer. */
async function assertNaoEhVoce(supabase: any, memberId: string, ownerId: string, userId: string) {
  const { data, error } = await supabase
    .from("clinic_members")
    .select("user_id")
    .eq("id", memberId)
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.user_id === userId) throw new Error("Você não pode alterar o seu próprio acesso.");
}

export const listarPessoal = createServerFn({ method: "GET" })
  .middleware([exigeConfiguracoes])
  .handler(async ({ context }): Promise<PessoaDaClinica[]> => {
    assertAdmin(context);
    const supabase: any = context.supabase;

    const [membros, vinculos, fichas] = await Promise.all([
      supabase
        .from("clinic_members")
        .select(
          "id, name, email, phone, role, status, unit_id, user_id, professional_id, acessos_extras",
        )
        .eq("owner_id", context.ownerId)
        .in("status", ["active", "pending", "disabled"])
        .order("name"),
      supabase
        .from("clinic_member_units")
        .select("member_id, unit_id")
        .eq("owner_id", context.ownerId),
      supabase
        .from("professionals")
        .select(
          "id, name, email, phone, specialty, specialties, registration_number, commission_pct, color, active, unit_id",
        )
        .eq("owner_id", context.ownerId)
        .order("name"),
    ]);
    if (membros.error) throw new Error(membros.error.message);
    if (fichas.error) throw new Error(fichas.error.message);

    const unidadesDoMembro = new Map<string, string[]>();
    for (const v of (vinculos.data ?? []) as any[]) {
      const lista = unidadesDoMembro.get(String(v.member_id)) ?? [];
      lista.push(String(v.unit_id));
      unidadesDoMembro.set(String(v.member_id), lista);
    }

    const fichaPorId = new Map<string, any>(
      ((fichas.data ?? []) as any[]).map((f) => [String(f.id), f]),
    );
    const fichasUsadas = new Set<string>();

    const pessoas: PessoaDaClinica[] = ((membros.data ?? []) as any[]).map((m) => {
      const ficha = m.professional_id ? fichaPorId.get(String(m.professional_id)) : null;
      if (ficha) fichasUsadas.add(String(ficha.id));
      // A unidade principal entra na lista mesmo sem linha em
      // `clinic_member_units`: é o que o cadastro antigo tinha, e sumir com ela
      // na tela faria parecer que a pessoa perdeu acesso.
      const unidades = new Set(unidadesDoMembro.get(String(m.id)) ?? []);
      if (m.unit_id) unidades.add(String(m.unit_id));
      return {
        chave: `membro:${m.id}`,
        memberId: String(m.id),
        professionalId: ficha ? String(ficha.id) : null,
        nome: String(m.name ?? "").trim(),
        email: String(m.email ?? ""),
        telefone: m.phone ?? null,
        nivel: (m.role ?? null) as NivelDeAcesso | null,
        acessosExtras: extrasValidos(m.acessos_extras),
        situacao:
          m.status === "active" ? "ativo" : m.status === "pending" ? "pendente" : "desativado",
        temLogin: !!m.user_id,
        unidadeIds: [...unidades],
        especialidade: ficha?.specialty ?? "",
        especialidades: Array.isArray(ficha?.specialties) ? ficha.specialties : [],
        registro: ficha?.registration_number ?? "",
        comissaoPct: Number(ficha?.commission_pct ?? 0),
        cor: ficha?.color ?? "#8B5CF6",
      };
    });

    // As fichas clínicas que não pertencem a ninguém com acesso. Elas são
    // pessoas também — só não entram no sistema.
    for (const f of (fichas.data ?? []) as any[]) {
      if (fichasUsadas.has(String(f.id))) continue;
      pessoas.push({
        chave: `profissional:${f.id}`,
        memberId: null,
        professionalId: String(f.id),
        nome: String(f.name ?? "").trim(),
        email: f.email ?? "",
        telefone: f.phone ?? null,
        nivel: null,
        acessosExtras: [],
        situacao: "sem_acesso",
        temLogin: false,
        unidadeIds: f.unit_id ? [String(f.unit_id)] : [],
        especialidade: f.specialty ?? "",
        especialidades: Array.isArray(f.specialties) ? f.specialties : [],
        registro: f.registration_number ?? "",
        comissaoPct: Number(f.commission_pct ?? 0),
        cor: f.color ?? "#8B5CF6",
      });
    }

    return pessoas.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  });

/** Nível e unidades de quem já tem acesso. */
export const salvarAcesso = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator(
    (input: {
      memberId: string;
      nivel: NivelDeAcesso;
      unidadeIds: string[];
      /** Áreas concedidas além do nível. Só as concedíveis passam. */
      acessosExtras?: string[];
    }) => {
      if (!input.memberId?.trim()) throw new Error("Pessoa inválida.");
      return {
        memberId: input.memberId.trim(),
        nivel: input.nivel,
        acessosExtras: extrasValidos(input.acessosExtras ?? []),
        unidadeIds: [...new Set((input.unidadeIds ?? []).filter(Boolean))],
      };
    },
  )
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const supabase: any = context.supabase;
    await assertNaoEhVoce(supabase, data.memberId, context.ownerId, context.userId);

    // Administrador enxerga a clínica inteira: unidade principal nula é como o
    // sistema já representava isso antes desta tela existir.
    const principal = data.nivel === "admin" ? null : (data.unidadeIds[0] ?? null);
    if (data.nivel !== "admin" && !principal) {
      throw new Error("Escolha ao menos uma unidade para esta pessoa.");
    }

    const { error } = await supabase
      .from("clinic_members")
      .update({
        role: data.nivel,
        unit_id: principal,
        // Administrador já tem tudo; guardar extras nele só confundiria a tela
        // se ele voltasse a ser outro nível.
        acessos_extras: data.nivel === "admin" ? [] : data.acessosExtras,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.memberId)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);

    // Troca o conjunto inteiro, como o calendário dos dias de viagem: a tela
    // tem uma lista de marcadas, e mandar diferenças faria dois cliques
    // rápidos fora de ordem deixarem uma unidade que ninguém marcou.
    const fora = await supabase
      .from("clinic_member_units")
      .delete()
      .eq("owner_id", context.ownerId)
      .eq("member_id", data.memberId);
    if (fora.error) throw new Error(fora.error.message);

    if (data.unidadeIds.length) {
      const { error: erroIns } = await supabase.from("clinic_member_units").insert(
        data.unidadeIds.map((unit_id) => ({
          owner_id: context.ownerId,
          member_id: data.memberId,
          unit_id,
        })),
      );
      if (erroIns) throw new Error(erroIns.message);
    }
    return { ok: true };
  });

export const definirSituacao = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator((input: { memberId: string; desativado: boolean }) => input)
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const supabase: any = context.supabase;
    await assertNaoEhVoce(supabase, data.memberId, context.ownerId, context.userId);
    const { error } = await supabase
      .from("clinic_members")
      .update({ status: data.desativado ? "disabled" : "active" })
      .eq("id", data.memberId)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Libera quem entrou por um link geral.
 *
 * A ficha clínica dessa pessoa nasce desativada no banco, para ela não aparecer
 * na agenda antes da hora — então aprovar liga as duas coisas juntas. A ficha
 * vai primeiro: se ela falhar, a pessoa continua pendente e dá para repetir.
 */
export const aprovarPessoa = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator((input: { memberId: string }) => input)
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const supabase: any = context.supabase;
    const { data: membro, error: erroLer } = await supabase
      .from("clinic_members")
      .select("id, professional_id")
      .eq("id", data.memberId)
      .eq("owner_id", context.ownerId)
      .eq("status", "pending")
      .maybeSingle();
    if (erroLer) throw new Error(erroLer.message);
    if (!membro) throw new Error("Esta pessoa não está mais aguardando aprovação.");

    if (membro.professional_id) {
      const { error } = await supabase
        .from("professionals")
        .update({ active: true, updated_at: new Date().toISOString() })
        .eq("id", membro.professional_id)
        .eq("owner_id", context.ownerId);
      if (error) throw new Error(error.message);
    }

    const { error } = await supabase
      .from("clinic_members")
      .update({
        status: "active",
        approved_at: new Date().toISOString(),
        approved_by: context.userId,
      })
      .eq("id", data.memberId)
      .eq("owner_id", context.ownerId)
      .eq("status", "pending");
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Quanto histórico clínico e financeiro aponta para uma ficha.
 *
 * As seis tabelas que guardam `professional_id` apagam a ligação em silêncio
 * quando a ficha some (`ON DELETE SET NULL`). Numa clínica com 100 consultas
 * marcadas, apagar a ficha da dentista não dá erro nenhum: as consultas
 * continuam lá, com o nome gravado em texto, e sem nenhuma ligação com quem
 * atendeu. Comissão por profissional, filtro da agenda e prontuário deixam de
 * fechar, e ninguém descobre no dia.
 *
 * Por isso a conta acontece ANTES de apagar, e é ela que decide entre apagar e
 * desativar.
 */
async function historicoDaFicha(
  supabase: any,
  ownerId: string,
  professionalId: string,
): Promise<number> {
  const tabelas = [
    "appointments",
    "financial_transactions",
    "treatment_plans",
    "patient_notes",
    "patient_anamnesis",
  ];
  let total = 0;
  for (const tabela of tabelas) {
    const { count, error } = await supabase
      .from(tabela)
      .select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId)
      .eq("professional_id", professionalId);
    // Erro de leitura conta como "tem histórico": entre deixar uma ficha a
    // mais no cadastro e desligar 100 consultas de quem as atendeu, o lado
    // seguro não tem dúvida.
    if (error) return 1;
    total += count ?? 0;
  }
  return total;
}

export interface ResultadoDaExclusao {
  ok: true;
  /** A ficha clínica foi preservada (e desativada) por ter histórico. */
  fichaMantida: boolean;
  /** Quantos registros apontavam para a ficha. Zero quando não havia ficha. */
  historico: number;
}

/**
 * Tira uma pessoa do sistema.
 *
 * O acesso sai inteiro: a linha de `clinic_members` é apagada, e com ela o
 * nível e as unidades. A conta de login em si continua existindo no Supabase
 * — não dá para apagá-la daqui, e não faria diferença: sem linha na clínica,
 * ela entra e vê "sua conta não está vinculada a nenhuma clínica".
 *
 * A ficha clínica é outra história, e é onde mora o cuidado. Sem histórico,
 * ela sai junto. Com histórico, ela é DESATIVADA: some da agenda e das
 * escolhas de profissional, e as consultas, lançamentos e prontuários antigos
 * continuam ligados a quem os atendeu. O chamador recebe qual dos dois
 * aconteceu, para dizer isso a quem clicou.
 */
export const excluirPessoa = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator((input: { memberId: string | null; professionalId: string | null }) => ({
    memberId: input.memberId?.trim() || null,
    professionalId: input.professionalId?.trim() || null,
  }))
  .handler(async ({ data, context }): Promise<ResultadoDaExclusao> => {
    assertAdmin(context);
    const supabase: any = context.supabase;
    if (!data.memberId && !data.professionalId) throw new Error("Pessoa inválida.");
    if (data.memberId) {
      await assertNaoEhVoce(supabase, data.memberId, context.ownerId, context.userId);
    }

    let fichaMantida = false;
    let historico = 0;

    if (data.professionalId) {
      historico = await historicoDaFicha(supabase, context.ownerId, data.professionalId);
      if (historico > 0) {
        fichaMantida = true;
        const { error } = await supabase
          .from("professionals")
          .update({ active: false, updated_at: new Date().toISOString() })
          .eq("id", data.professionalId)
          .eq("owner_id", context.ownerId);
        if (error) throw new Error(error.message);
      } else {
        const { error } = await supabase
          .from("professionals")
          .delete()
          .eq("id", data.professionalId)
          .eq("owner_id", context.ownerId);
        if (error) throw new Error(error.message);
      }
    }

    if (data.memberId) {
      const { error } = await supabase
        .from("clinic_members")
        .delete()
        .eq("id", data.memberId)
        .eq("owner_id", context.ownerId);
      if (error) throw new Error(error.message);
    }

    return { ok: true, fichaMantida, historico };
  });

/** Liga (ou desliga) a ficha clínica de uma pessoa com acesso. */
export const vincularFicha = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator((input: { memberId: string; professionalId: string | null }) => input)
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const supabase: any = context.supabase;
    const { error } = await supabase
      .from("clinic_members")
      .update({ professional_id: data.professionalId })
      .eq("id", data.memberId)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ── Convites ──────────────────────────────────────────────────────────────

/** 64 caracteres de hexadecimal. É o segredo do link: quem o tem, tem o
 *  convite — por isso o prazo de sete dias e o uso único, no banco. */
function novoToken(): string {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
}

export const criarConvite = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator(
    (input: { nivel: NivelDeAcesso; nome?: string | null; acessosExtras?: unknown }) => ({
      nivel: input.nivel,
      acessosExtras: input.nivel === "admin" ? [] : extrasValidos(input.acessosExtras),
      nome: String(input.nome ?? "")
        .trim()
        .slice(0, 80),
    }),
  )
  .handler(async ({ data, context }): Promise<{ token: string }> => {
    assertAdmin(context);
    const supabase: any = context.supabase;
    const token = novoToken();
    const { error } = await supabase.from("clinic_invites").insert({
      owner_id: context.ownerId,
      token,
      role: data.nivel,
      convidado_nome: data.nome || null,
      acessos_extras: data.acessosExtras,
      created_by: context.userId,
    });
    if (error) throw new Error(error.message);
    return { token };
  });

/**
 * Um link só para várias pessoas, todas na mesma função.
 *
 * Como o link pode ser encaminhado para quem não devia, ele tem três freios:
 * limite de pessoas, prazo, e quem entra fica aguardando aprovação. E nunca dá
 * nível de administrador — o banco também recusa.
 */
export const criarLinkGeral = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator(
    (input: { nivel: NivelDeAcesso; nome?: string | null; maxUsos: number; dias: number }) => {
      const maxUsos = Math.trunc(Number(input.maxUsos));
      const dias = Math.trunc(Number(input.dias));
      if (!["reception", "dentist", "finance", "tenant"].includes(input.nivel)) {
        throw new Error("Escolha uma função que não seja Administrador.");
      }
      if (!(maxUsos >= 1 && maxUsos <= 100)) {
        throw new Error("O limite precisa ser de 1 a 100 pessoas.");
      }
      if (!(dias >= 1 && dias <= 90)) throw new Error("A validade precisa ser de 1 a 90 dias.");
      return {
        nivel: input.nivel,
        nome: String(input.nome ?? "")
          .trim()
          .slice(0, 80),
        maxUsos,
        dias,
      };
    },
  )
  .handler(async ({ data, context }): Promise<{ token: string }> => {
    assertAdmin(context);
    const supabase: any = context.supabase;
    const token = novoToken();
    const { error } = await supabase.from("clinic_invites").insert({
      owner_id: context.ownerId,
      token,
      role: data.nivel,
      // Não vai em `convidado_nome`: a página do convite mostra aquele campo a
      // quem abre o link, e este nome é só para quem administra.
      rotulo: data.nome || null,
      uso_geral: true,
      max_usos: data.maxUsos,
      status_ao_entrar: "pending",
      expires_at: new Date(Date.now() + data.dias * 86_400_000).toISOString(),
      created_by: context.userId,
    });
    if (error) throw new Error(error.message);
    return { token };
  });

export const listarConvites = createServerFn({ method: "GET" })
  .middleware([exigeConfiguracoes])
  .handler(async ({ context }): Promise<ConviteAberto[]> => {
    assertAdmin(context);
    const supabase: any = context.supabase;
    const { data, error } = await supabase
      .from("clinic_invites")
      .select(
        "id, token, role, convidado_nome, rotulo, created_at, expires_at, uso_geral, usos, max_usos",
      )
      .eq("owner_id", context.ownerId)
      .is("used_at", null)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as any[]).map((c) => ({
      id: String(c.id),
      token: String(c.token),
      nivel: c.role as NivelDeAcesso,
      convidadoNome: c.rotulo ?? c.convidado_nome ?? "",
      criadoEm: c.created_at,
      expiraEm: c.expires_at,
      geral: c.uso_geral === true,
      usos: Number(c.usos ?? 0),
      maxUsos: c.max_usos ?? null,
    }));
  });

export const revogarConvite = createServerFn({ method: "POST" })
  .middleware([exigeConfiguracoes])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const supabase: any = context.supabase;
    // Revoga, não apaga: o registro de que um convite existiu e para qual
    // nível é o que responde "quem deu acesso a essa pessoa?" depois.
    const { error } = await supabase
      .from("clinic_invites")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("owner_id", context.ownerId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * O convite visto por quem o recebeu — antes de existir conta nenhuma.
 *
 * Passa por uma função do banco (`convite_para_mostrar`) e não por uma leitura
 * da tabela: quem abre o link não está logado, e a tabela de convites só é
 * legível por administrador. A função devolve o mínimo: se vale, para qual
 * nível, e as unidades da clínica para a pessoa escolher onde atende.
 */
export const convitePublico = createServerFn({ method: "GET" })
  .inputValidator((input: { token: string }) => ({ token: String(input.token ?? "").trim() }))
  .handler(
    async ({
      data,
    }): Promise<{
      ok: boolean;
      nivel: NivelDeAcesso | null;
      convidadoNome: string;
      unidades: { id: string; nome: string }[];
    }> => {
      const { createClient } = await import("@supabase/supabase-js");
      const supabase = createClient(
        process.env.SUPABASE_URL!,
        process.env.SUPABASE_PUBLISHABLE_KEY!,
        { auth: { persistSession: false, autoRefreshToken: false } },
      );
      const { data: resposta, error } = await supabase.rpc("convite_para_mostrar", {
        _token: data.token,
      });
      if (error) throw new Error("Não foi possível verificar o convite.");
      const r = (resposta ?? {}) as any;
      return {
        ok: r?.ok === true,
        nivel: (r?.nivel ?? null) as NivelDeAcesso | null,
        convidadoNome: r?.convidado_nome ?? "",
        unidades: Array.isArray(r?.unidades) ? r.unidades : [],
      };
    },
  );

/**
 * Cria a conta de quem abriu um convite — já confirmada, sem e-mail nenhum.
 *
 * ── Por que no servidor ───────────────────────────────────────────────────
 *
 * O `signUp` do navegador obedece à confirmação de e-mail ligada no projeto:
 * a conta nasce sem sessão, a tela dizia "Confirme seu e-mail", e a pessoa
 * tinha de ir à caixa de entrada e voltar pelo mesmo link para terminar. A
 * clínica pediu em 21/10 que terminar o formulário bastasse.
 *
 * Bastar é seguro porque a prova de quem ela é já existe: o link. Ele vale
 * para UMA pessoa, por 7 dias, e só quem administra gera. Exigir também a
 * caixa de entrada não provava nada que o link não provasse — o mesmo
 * raciocínio do Club, onde a prova é o cruzamento com a ficha.
 *
 * ── Por que confere o convite ANTES de criar ──────────────────────────────
 *
 * Esta função é pública (quem a chama ainda não tem conta) e cria usuário com
 * a chave de serviço. Sem conferir o convite primeiro, ela seria uma porta
 * para qualquer um criar conta confirmada no projeto. O nível de acesso NÃO é
 * decidido aqui: continua vindo de `aceitar_convite`, lido do convite, depois
 * que a pessoa entra.
 */
export const criarContaDoConvite = createServerFn({ method: "POST" })
  .inputValidator(
    (input: { token: string; email: string; senha: string; nome: string; telefone: string }) => {
      const email = String(input.email ?? "")
        .trim()
        .toLowerCase();
      if (!email.includes("@")) throw new Error("E-mail inválido.");
      if (String(input.senha ?? "").length < 8) {
        throw new Error("A senha precisa ter pelo menos 8 caracteres.");
      }
      return {
        token: String(input.token ?? "").trim(),
        email,
        senha: String(input.senha),
        nome: String(input.nome ?? "")
          .trim()
          .slice(0, 120),
        telefone: String(input.telefone ?? "")
          .trim()
          .slice(0, 40),
      };
    },
  )
  .handler(
    async ({ data }): Promise<{ ok: boolean; motivo?: "convite_invalido" | MotivoDaConta }> => {
      const url = process.env.SUPABASE_URL;
      const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!url || !chave) {
        console.error("[convite] SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY ausentes");
        return { ok: false, motivo: "falhou" };
      }
      const { createClient } = await import("@supabase/supabase-js");
      const admin: any = createClient(url, chave, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const { data: convite, error: erroConvite } = await admin.rpc("convite_para_mostrar", {
        _token: data.token,
      });
      if (erroConvite) {
        console.error("[convite] conferência falhou", erroConvite.message);
        return { ok: false, motivo: "falhou" };
      }
      if ((convite as any)?.ok !== true) return { ok: false, motivo: "convite_invalido" };

      const { data: criado, error } = await admin.auth.admin.createUser({
        email: data.email,
        password: data.senha,
        email_confirm: true,
        user_metadata: { full_name: data.nome, phone: data.telefone },
      });
      if (error || !criado?.user?.id) {
        // Mesmo sem matrícula, a conta pertence a quem controla sua senha/e-mail.
        // O navegador faz login ou oferece recuperação; nunca redefinimos aqui.
        const motivo = motivoDaConta(error);
        if (motivo === "falhou") console.error("[convite] conta não criada", error?.message);
        return { ok: false, motivo };
      }
      return { ok: true };
    },
  );
