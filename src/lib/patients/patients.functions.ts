/* eslint-disable @typescript-eslint/no-explicit-any */
import { metodoDeRecebimento } from "@/lib/finance/metodo-de-recebimento";
import { fichasDaUnidade, valoresVisiveis } from "./unidades";
import { lerEmPaginas } from "@/lib/agenda/janela";
import { pessoaCasa } from "@/lib/pessoas/busca";
import { createServerFn } from "@tanstack/react-start";
import { requireClinicMembership } from "@/lib/auth/clinic-context.middleware";
import {
  historicoDoPaciente,
  type ConsultaDoHistorico,
  type HistoricoDoPaciente,
} from "@/lib/agenda/historicoDoPaciente";
import { clinicNowStamp } from "@/lib/date";
import { resolveUnitId } from "@/lib/auth/resolve-unit";
import { dividirNome, montarNome } from "./nome";
import { gravarTolerandoColunaAusente, semColuna } from "@/lib/schema-fallback";
import { variantesDoNumero } from "@/lib/atendimentos/phone";
import { normalizeBrazilianPhone } from "@/lib/atendimentos/phone";
import { clinicTodayStr } from "@/lib/date";
import { foneCanonico } from "../../../supabase/functions/_shared/inteligencia-do-lead.ts";

export type PatientStatus =
  | "active"
  | "in_treatment"
  | "return_pending"
  | "delinquent"
  | "inactive";
export type PatientFilter = "all" | PatientStatus;

export interface PatientAppointment {
  id: string;
  date: string;
  time: string;
  procedure: string;
  professional: string;
  status: string;
}

export type PatientGender = "M" | "F";

export interface PatientSummary {
  id: string;
  /** Unidade da ficha: é ela que diz se o NÓS Club aparece. */
  unitId: string | null;
  /** As outras unidades que também atendem este paciente. */
  unidadesExtras: string[];
  name: string;
  /** Nome e sobrenome como o cadastro os separou — é o que a Meta recebe em
   *  `fn` e `ln`. Em ficha antiga vem da divisão automática do nome inteiro. */
  firstName: string;
  lastName: string;
  initials: string;
  phone: string | null;
  email: string | null;
  cpf: string | null;
  birthDate: string | null;
  age: number | null;
  status: PatientStatus;
  allergyNotes: string | null;
  notes: string | null;
  gender: PatientGender | null;
  neighborhood: string | null;
  zipCode: string | null;
  city: string | null;
  address: string | null;
  state: string | null;
  addressComplement: string | null;
  guardianName: string | null;
  guardianCpf: string | null;
  legacyPatientId: string | null;
  nextAppointment: PatientAppointment | null;
  lastAppointment: PatientAppointment | null;
  overdueAmount: number;
  pendingAmount: number;
  treatmentName: string | null;
  completedSessions: number;
  totalSessions: number;
}

export interface CareEvent {
  id: string;
  date: string;
  title: string;
  description: string | null;
  type: string;
  status: "completed" | "current" | "scheduled";
}

export interface PatientFinanceRow {
  id: string;
  description: string;
  amount: number;
  dueDate: string;
  paidDate: string | null;
  status: string;
  /** Como foi pago ("Pix", "Cartão de crédito em 3x"…); null se não foi gravado. */
  method: string | null;
}

export interface PatientDetail extends PatientSummary {
  professionalName: string | null;
  /** Contato correspondente no CRM, quando o paciente já foi vinculado.
   *  A coluna sempre veio no `select("*")` do detalhe; só não era exposta —
   *  e é ela que permite mostrar a conversa de WhatsApp dentro da ficha, sem
   *  nenhuma consulta nova. */
  crmContactId: string | null;
  /** Quando a ficha foi criada. Já vinha no `select("*")` e era descartada —
   *  é o "paciente desde" que o painel do chat mostra. */
  createdAt: string | null;
  treatmentId: string | null;
  timeline: CareEvent[];
  appointments: PatientAppointment[];
  finances: PatientFinanceRow[];
  receivedAmount: number;
}

export interface PatientsOverview {
  patients: PatientSummary[];
  total: number;
  attention: { returns: number; delinquent: number };
}

/** As duas colunas que a migration 20260902120000 cria, juntas. */
const NOME_SEPARADO = ["first_name", "last_name"];

const cleanDigits = (value?: string | null) => value?.replace(/\D/g, "") ?? "";
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
const money = (value: unknown) => Number(value ?? 0);

function ageFromBirthDate(value?: string | null) {
  if (!value) return null;
  const birth = new Date(`${value}T00:00:00`);
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const beforeBirthday =
    now.getMonth() < birth.getMonth() ||
    (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate());
  if (beforeBirthday) age -= 1;
  return age;
}

function effectiveStatus(row: any, overdueAmount: number): PatientStatus {
  const allowed: PatientStatus[] = [
    "active",
    "in_treatment",
    "return_pending",
    "delinquent",
    "inactive",
  ];
  if (allowed.includes(row.status)) return row.status;
  return overdueAmount > 0 ? "delinquent" : "active";
}

function buildSummary(
  row: any,
  transactions: any[],
  historico?: HistoricoDoPaciente | null,
): PatientSummary {
  // Enquanto a migration não roda, `first_name`/`last_name` nem existem na
  // linha e chegam `undefined`; `montarNome` cai na divisão automática do nome
  // inteiro, e o formulário de edição já abre com as duas partes preenchidas
  // em vez de um campo vazio.
  const nome = montarNome({
    name: row.name,
    firstName: row.first_name,
    lastName: row.last_name,
  });
  const patientTransactions = transactions.filter((item) => item.patient_id === row.id);
  const today = clinicTodayStr();
  const overdueAmount = patientTransactions
    .filter(
      (item) => item.status === "overdue" || (item.status === "pending" && item.due_date < today),
    )
    .reduce((sum, item) => sum + money(item.amount), 0);
  const pendingAmount = patientTransactions
    .filter((item) => item.status === "pending")
    .reduce((sum, item) => sum + money(item.amount), 0);
  return {
    id: row.id,
    unitId: row.unit_id ?? null,
    unidadesExtras: row.unidades_extras ?? [],
    name: row.name,
    firstName: nome.primeiro,
    lastName: nome.sobrenome,
    initials: initialsOf(row.name),
    phone: row.phone ?? null,
    email: row.email ?? null,
    cpf: row.cpf ?? null,
    birthDate: row.birth_date ?? null,
    age: ageFromBirthDate(row.birth_date),
    status: effectiveStatus(row, overdueAmount),
    allergyNotes: row.allergy_notes ?? null,
    notes: row.notes ?? null,
    gender: row.gender ?? null,
    neighborhood: row.neighborhood ?? null,
    zipCode: row.zip_code ?? null,
    city: row.city ?? null,
    address: row.address ?? null,
    state: row.state ?? null,
    addressComplement: row.address_complement ?? null,
    guardianName: row.guardian_name ?? null,
    guardianCpf: row.guardian_cpf ?? null,
    legacyPatientId: row.legacy_patient_id ?? null,
    // Vinham `null` FIXOS daqui, e por isso o card "Agenda" do painel do chat
    // e o bloco "Próximo agendamento" da ficha nasceram vazios e nunca
    // encheram. Quem tem o histórico passa; quem não tem (a lista de
    // pacientes, que não vai pagar uma consulta por linha) continua sem — mas
    // agora isso é uma ausência declarada, não um literal mudo.
    nextAppointment: historico?.proxima ? paraConsultaDaFicha(historico.proxima) : null,
    lastAppointment: historico?.ultima ? paraConsultaDaFicha(historico.ultima) : null,
    overdueAmount,
    pendingAmount,
    // Os três de tratamento continuam vazios, e de propósito. Existem DOIS
    // modelos no banco: o legado `patient_treatments`, que tem exatamente
    // estes campos, e o atual `treatment_plans`/`treatment_items`, que é o que
    // `getTratamentos` lê e o que a clínica vai usar. Ligar o legado seria
    // ressuscitar o modelo morto; ligar o novo custa duas consultas a mais em
    // toda abertura de ficha por uma tabela com zero linhas hoje.
    //
    // Quando existir o primeiro plano, o caminho é o painel buscar
    // `getTratamentos` sob demanda — o mesmo jeito preguiçoso que ele já usa
    // para o prontuário. `montarPainel` esconde o card enquanto `totalSessions`
    // for zero, então nada mente na tela.
    treatmentName: null,
    completedSessions: 0,
    totalSessions: 0,
  };
}

/** Uma consulta do histórico no formato que a ficha e o painel já desenham. */
function paraConsultaDaFicha(c: ConsultaDoHistorico): PatientAppointment {
  return {
    id: c.id,
    date: c.date,
    time: String(c.startTime ?? "").slice(0, 5),
    procedure: c.procedureName,
    professional: c.professionalName,
    status: c.status,
  };
}

/**
 * `unitId` explícito: RLS já garante que ninguém enxerga fora da própria
 * unidade (nem que este filtro fosse esquecido), mas é ele quem decide o que
 * pedir de fato. `null` = sem filtro — admin vendo "todas as unidades" — só
 * possível pra quem é admin, RLS bloqueia o mesmo pedido pra qualquer outro
 * papel de qualquer forma.
 */
async function fetchBase(supabase: any, ownerId: string, unitId: string | null) {
  // O servidor entrega no máximo 1000 linhas por pedido, mesmo com `.limit(10000)`:
  // lê por páginas para a lista (e a busca) não parar no 1000º paciente.
  const rows: any[] = [];
  for (let pagina = 0; ; pagina++) {
    let patientsQuery = supabase
      .from("patients")
      .select("*")
      .eq("owner_id", ownerId)
      .order("name")
      .range(pagina * 1000, pagina * 1000 + 999);
    if (unitId) patientsQuery = patientsQuery.or(fichasDaUnidade(unitId));
    const { data, error } = await patientsQuery;
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  // Financeiro pelo servidor: o navegador não lê essa tabela. Filtro de dono explícito.
  const { clienteAdmin } = await import("@/lib/auth/cliente-admin");
  const transactionsRes = await (await clienteAdmin())
    .from("financial_transactions")
    .select("id,patient_id,unit_id,description,amount,due_date,paid_date,status")
    .eq("owner_id", ownerId)
    .eq("type", "receivable");
  if (transactionsRes.error) throw new Error(transactionsRes.error.message);
  return { rows, transactions: transactionsRes.data ?? [] };
}

export const getPatientsOverview = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { q?: string; status?: PatientFilter; unitId?: string } | undefined) => ({
    q: input?.q?.trim() ?? "",
    status: input?.status ?? "all",
    unitId: input?.unitId ?? null,
  }))
  .handler(async ({ data, context }): Promise<PatientsOverview> => {
    // Não-admin nunca escolhe: sempre a própria unidade, ignorando qualquer
    // coisa que viesse no payload.
    const unitFilter = context.isAdmin ? data.unitId : context.unitId;
    const base = await fetchBase(context.supabase, context.ownerId, unitFilter);
    const all = base.rows.map((row: any) =>
      buildSummary(
        row,
        row.unidades_extras?.length
          ? valoresVisiveis(base.transactions as any[], context, row.unit_id)
          : base.transactions,
      ),
    );
    const patients = all.filter((patient: PatientSummary) => {
      const matchesQuery = pessoaCasa(data.q, patient, [patient.email, patient.cpf]);
      const matchesStatus = data.status === "all" || patient.status === data.status;
      return matchesQuery && matchesStatus;
    });
    return {
      patients,
      total: all.length,
      attention: {
        returns: all.filter((p: PatientSummary) => p.status === "return_pending").length,
        delinquent: all.filter((p: PatientSummary) => p.status === "delinquent").length,
      },
    };
  });

export const getPatientDetail = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { patientId: string }) => ({ patientId: input.patientId }))
  .handler(async ({ data, context }): Promise<PatientDetail> => {
    const supabase: any = context.supabase;
    // Busca direta pelo id: a lista paginada podia não conter o paciente
    // (limite de linhas), fazendo um paciente existente parecer inexistente.
    // A RLS decide sozinha se essa linha existe pra quem está pedindo.
    const patientRes = await supabase
      .from("patients")
      .select("*")
      .eq("id", data.patientId)
      .maybeSingle();
    if (patientRes.error) throw new Error(patientRes.error.message);
    const row = patientRes.data;
    if (!row) throw new Error("Paciente não encontrado.");
    // As três em paralelo. Eram três `await` em fila, e a consulta de
    // agendamentos que entra aqui sairia de graça mesmo assim — mas em fila
    // ela somaria uma ida inteira ao banco em toda abertura de ficha e de
    // conversa. Em paralelo, a chamada fica MAIS rápida que antes.
    const [transactionsRes, professionalsRes, appointmentsRes] = await Promise.all([
      (await import("@/lib/auth/cliente-admin"))
        .clienteAdmin()
        .then((adm) =>
          adm
            .from("financial_transactions")
            .select(
              "id,patient_id,unit_id,description,amount,due_date,paid_date,status,payment_method,installment_total",
            )
            .eq("owner_id", context.ownerId)
            .eq("type", "receivable")
            .eq("patient_id", data.patientId),
        ),
      row.responsible_professional_id
        ? supabase
            .from("professionals")
            .select("name")
            .eq("id", row.responsible_professional_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      // Sem filtro de unidade: a RLS já recorta o que esta clínica enxerga, e
      // a ficha é da PESSOA, não da sala. Alguém atendido nas duas unidades
      // tem um histórico só.
      //
      // `procedure_name` basta — a coluna já guarda o resumo unido por " + ",
      // que é exatamente o que a lista mostra. Ler `appointment_procedures`
      // seria uma quarta consulta para reescrever o mesmo texto.
      supabase
        .from("appointments")
        .select(
          "id,patient_id,date,start_time,status,procedure_name,professional_name,expected_revenue,actual_revenue",
        )
        .eq("patient_id", data.patientId)
        .eq("owner_id", context.ownerId)
        .order("date", { ascending: false })
        .order("start_time", { ascending: false })
        .limit(200),
    ]);

    const base = {
      transactions: row.unidades_extras?.length
        ? valoresVisiveis((transactionsRes.data ?? []) as any[], context, row.unit_id)
        : (transactionsRes.data ?? []),
    };

    // O MESMO cálculo que a agenda faz com o que já tem em memória. Duas
    // implementações divergiriam no que conta como "aconteceu", e a mesma
    // pessoa teria duas últimas consultas diferentes em duas telas.
    const historico = historicoDoPaciente(
      (appointmentsRes.data ?? []).map(
        (a: any): ConsultaDoHistorico => ({
          id: String(a.id),
          patientId: a.patient_id ?? null,
          date: String(a.date ?? ""),
          startTime: String(a.start_time ?? ""),
          status: a.status,
          procedureName: a.procedure_name ?? "",
          professionalName: a.professional_name ?? "",
          expectedRevenue: money(a.expected_revenue),
          actualRevenue: a.actual_revenue === null ? null : money(a.actual_revenue),
        }),
      ),
      data.patientId,
      clinicNowStamp(),
    );

    const summary = buildSummary(row, base.transactions, historico);
    const finances = base.transactions
      .filter((item: any) => item.patient_id === data.patientId)
      .map((item: any) => ({
        id: item.id,
        description: item.description,
        amount: money(item.amount),
        dueDate: item.due_date,
        paidDate: item.paid_date,
        status: item.status,
        method: metodoDeRecebimento(item.payment_method, item.installment_total),
      }));
    return {
      ...summary,
      professionalName: professionalsRes.data?.name ?? null,
      crmContactId: row.crm_contact_id ?? null,
      createdAt: row.created_at ?? null,
      treatmentId: null,
      timeline: [],
      appointments: historico.historico.map(paraConsultaDaFicha),
      finances,
      receivedAmount: finances
        .filter((item: PatientFinanceRow) => item.status === "paid")
        .reduce((sum: number, item: PatientFinanceRow) => sum + item.amount, 0),
    };
  });

const patientInput = (input: {
  id?: string;
  /**
   * O nome inteiro numa linha. Continua aceito porque nem todo caminho tem os
   * dois campos: o painel do chat cria a ficha com o nome que veio do
   * WhatsApp, e ali não há o que separar. Quando `firstName` vem junto, ele
   * manda — ver `montarNome`.
   */
  name?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
  cpf?: string;
  birthDate?: string;
  status?: PatientStatus;
  allergyNotes?: string;
  notes?: string;
  gender?: PatientGender | "";
  neighborhood?: string;
  zipCode?: string;
  city?: string;
  address?: string;
  state?: string;
  addressComplement?: string;
  guardianName?: string;
  guardianCpf?: string;
  /**
   * Identificador da pessoa no WhatsApp que originou este paciente, quando ele
   * nasce de uma conversa em vez do cadastro manual.
   *
   * O nome diz "crm" por herança: a coluna nasceu quando os contatos vinham do
   * CRM externo, que não existe mais. O que ela guarda continua valendo, e
   * gravá-la na criação importa por dois motivos. É a chave que evita paciente
   * duplicado — `resolverPacienteDoContato` reencontra por ela em vez de criar
   * um segundo. E é por ela que o `resolvePerson` da Meta CAPI acha o paciente
   * quando o evento não traz patientId, inclusive em conversão antiga.
   */
  crmContactId?: string;
  /** Só é lido de fato pra admin — quem não é admin sempre cai na própria
   *  unidade, carimbada pelo servidor. */
  unitId?: string;
  /** Só na edição e só de admin: as unidades que atendem o paciente, a
   *  principal primeiro. Ausente = não mexe. */
  unidades?: string[];
}) => {
  // Um lugar só decide o nome: aqui. `createPatient` e `updatePatient`
  // gravam o que sair daqui, e o gatilho do banco é a rede embaixo — para a
  // escrita que não passa por esta função (importação, interface do Lovable).
  const nome = montarNome(input);
  return {
    id: input.id,
    name: nome.completo,
    firstName: nome.primeiro || null,
    lastName: nome.sobrenome || null,
    crmContactId: input.crmContactId?.trim() || null,
    unitId: input.unitId?.trim() || null,
    unidades: input.unidades ? [...new Set(input.unidades.filter(Boolean))] : null,
    // Completa o "55" quando falta — telefone sem código do país faz o CRM
    // interpretar o DDD como de outro país e criar um contato pro qual o
    // WhatsApp nunca entrega (ver normalizeBrazilianPhone).
    phone: input.phone?.trim() ? normalizeBrazilianPhone(input.phone) : null,
    email: input.email?.trim().toLowerCase() || null,
    cpf: input.cpf?.trim() || null,
    birthDate: input.birthDate || null,
    status: input.status ?? "active",
    allergyNotes: input.allergyNotes?.trim() || null,
    notes: input.notes?.trim() || null,
    gender: (input.gender || null) as PatientGender | null,
    neighborhood: input.neighborhood?.trim() || null,
    zipCode: input.zipCode?.trim() || null,
    city: input.city?.trim() || null,
    address: input.address?.trim() || null,
    state: input.state?.trim() || null,
    addressComplement: input.addressComplement?.trim() || null,
    guardianName: input.guardianName?.trim() || null,
    guardianCpf: input.guardianCpf?.trim() || null,
  };
};

// Caminho inverso do pushContactToCrm: dado um contato do CRM, acha o
// paciente local correspondente. Até agora esse lookup só existia dentro da
// Edge Function da Meta CAPI, que roda com service role.
export const getPatientByCrmContact = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator(
    (input: {
      crmContactId: string;
      phone?: string | null;
      /** Só o vínculo explícito, sem cair no telefone. É o que o agendamento
       *  feito a partir de uma conversa precisa: ali a pessoa pode estar
       *  marcando para OUTRA (o filho, no número da mãe), e ligar à ficha que
       *  divide o número seria marcar para a pessoa errada. */
      exato?: boolean;
    }) => input,
  )
  .handler(async ({ data, context }): Promise<{ id: string; name: string } | null> => {
    if (!data.crmContactId && !data.phone) return null;
    const supabase: any = context.supabase;

    // 1. O vínculo explícito: a ficha que já guarda o código desta conversa.
    if (data.crmContactId) {
      const { data: row, error } = await supabase
        .from("patients")
        .select("id, name")
        .eq("crm_contact_id", data.crmContactId)
        .eq("owner_id", context.ownerId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (row) return { id: row.id, name: row.name };
    }

    if (data.exato) return null;

    // 2. Pelo telefone — o caso da ficha criada na AGENDA, por digitação, que
    // nunca recebeu o código da conversa. Sem isto, quem veio à consulta
    // continuava aparecendo como "Criar ficha de paciente" no chat (em
    // 04/11, 50 dos 84 pacientes com consulta estavam assim), e o botão
    // criava uma ficha DUPLICADA.
    //
    // Compara pelo telefone canônico, que trata o nono dígito: a ficha tinha
    // 5548996266217 e a conversa, 554896266217. O número vem do contato e, na
    // falta dele, do próprio código da conversa (o JID).
    const jid = String(data.crmContactId ?? "");
    const fone =
      foneCanonico(data.phone) ?? (jid.includes("@") ? foneCanonico(jid.split("@")[0]) : null);
    if (!fone) return null;
    // Os quatro últimos dígitos são contíguos em qualquer formatação
    // ("(48) 99626-6217", "5548996266217"): estreita no banco sem depender da
    // máscara, e a igualdade de verdade é conferida aqui.
    const { data: candidatos, error: erroFone } = await supabase
      .from("patients")
      .select("id, name, phone, crm_contact_id")
      .eq("owner_id", context.ownerId)
      .ilike("phone", `%${fone.slice(-4)}`)
      .limit(50);
    if (erroFone) throw new Error(erroFone.message);
    const iguais = ((candidatos ?? []) as any[]).filter((p) => foneCanonico(p.phone) === fone);
    // Dois cadastros no mesmo número (mãe e filho, por exemplo): não adivinha.
    // O painel oferece criar/escolher, em vez de ligar a conversa à pessoa errada.
    if (iguais.length !== 1) return null;
    const achado = iguais[0];

    // Liga de vez: a próxima abertura já cai no caso 1, e o filtro "paciente ou
    // lead" da caixa de entrada, o funil e a Meta passam a enxergar o vínculo.
    // Falha aqui (ficha de outra unidade, por exemplo) não impede de mostrar.
    if (data.crmContactId && !achado.crm_contact_id) {
      await supabase
        .from("patients")
        .update({ crm_contact_id: data.crmContactId })
        .eq("id", achado.id)
        .is("crm_contact_id", null);
    }
    return { id: achado.id, name: achado.name };
  });

/**
 * A ficha que esta pessoa já tem na clínica, em qualquer unidade.
 *
 * Quem cadastra em Porto Alegre não enxerga a ficha de Florianópolis, e criaria
 * uma segunda. Aqui a ficha é reencontrada (CPF, ou telefone com o mesmo nome)
 * e, com `unidade`, passa a ser também dela: é o registro de que o paciente é
 * atendido nas duas. `cliente` é o do servidor.
 */
async function fichaQueJaExiste(
  cliente: any,
  ownerId: string,
  quem: { cpf?: string | null; fone?: string | null; nome: string },
  unidade: string | null,
): Promise<{ id: string; name: string; phone: string | null } | null> {
  const { data: id } = await cliente.rpc("paciente_existente", {
    p_owner: ownerId,
    p_cpf: quem.cpf ?? null,
    p_fone: quem.fone ?? null,
    p_nome: quem.nome,
  });
  if (!id) return null;
  const { data: ficha, error } = await cliente
    .from("patients")
    .select("id, name, phone, unit_id, unidades_extras")
    .eq("id", id)
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!ficha) return null;
  const extras: string[] = ficha.unidades_extras ?? [];
  if (unidade && ficha.unit_id !== unidade && !extras.includes(unidade)) {
    const { error: erroMarca } = await cliente
      .from("patients")
      .update({ unidades_extras: [...extras, unidade] })
      .eq("id", ficha.id);
    if (erroMarca) throw new Error(erroMarca.message);
  }
  return { id: String(ficha.id), name: ficha.name, phone: ficha.phone ?? null };
}

/**
 * Garante um paciente de verdade por trás de um contato de WhatsApp.
 *
 * Sem uma linha em `patients`, a Edge Function da Meta não tem de onde tirar
 * telefone e e-mail: o `resolvePerson` busca **só** nessa tabela, por `id` ou
 * por `crm_contact_id`. Sem ela, a conversão sai com hash de nome e mais nada,
 * e o casamento na Meta se perde. Era o que acontecia com todo "Ganho" do
 * funil.
 *
 * É idempotente por `crm_contact_id`: reencontra em vez de duplicar. A coluna
 * é o identificador da pessoa no WhatsApp — o nome é herança do CRM externo,
 * que não existe mais, mas a chave continua sendo a mesma.
 *
 * O telefone é gravado no formato do `formatWhatsappNumber`, igual ao caminho
 * da Agenda. Duas convenções na mesma coluna seria pior que nenhuma; o
 * `normPhone` da Meta tira a pontuação e valida o E.164 depois.
 *
 * Versão de servidor da `resolvePatientId` de `useSaveAppointment.ts`, que
 * precisa viver no cliente por compor várias server functions numa mutation.
 */
export async function resolverPacienteDoContato(
  supabase: any,
  ownerId: string,
  contato: {
    patientId?: string | null;
    name?: string | null;
    phone?: string | null;
    crmContactId?: string | null;
  },
  // Obrigatório pra CRIAR paciente novo (unit_id é NOT NULL); pra reencontro
  // por id/crm_contact_id não é usado — a linha já tem a unidade dela.
  unitId: string,
): Promise<{ id: string; name: string; phone: string | null } | null> {
  const partes = dividirNome(contato.name);
  const nome = partes.completo;
  // Completa o "55" quando falta — mesmo cuidado do patientInput/PatientFormSheet,
  // aqui pro caminho de quem nasce de uma conversa (Agenda por chat, funil "Ganho").
  const telefone = contato.phone ? normalizeBrazilianPhone(contato.phone) : null;

  const ler = async (coluna: "id" | "crm_contact_id", valor: string) => {
    const { data } = await supabase
      .from("patients")
      .select("id, name, phone")
      .eq(coluna, valor)
      .eq("owner_id", ownerId)
      .maybeSingle();
    return data ?? null;
  };

  let paciente =
    (contato.patientId ? await ler("id", contato.patientId) : null) ??
    (contato.crmContactId ? await ler("crm_contact_id", contato.crmContactId) : null);

  if (paciente) {
    // Paciente antigo sem telefone: completar é o que faz a conversão passar a
    // casar. Nunca sobrescreve um número que já existe — quem digitou lá sabia
    // mais do que o CRM sabe.
    if (telefone && !paciente.phone) {
      await supabase
        .from("patients")
        .update({ phone: telefone, updated_at: new Date().toISOString() })
        .eq("id", paciente.id)
        .eq("owner_id", ownerId);
      paciente = { ...paciente, phone: telefone };
    }
    return { id: paciente.id, name: paciente.name, phone: paciente.phone ?? null };
  }

  // Sem nome não se inventa paciente — ficaria uma linha órfã sem serventia.
  if (!nome) return null;

  // Já tem ficha na outra unidade (que quem está aqui não enxerga): é a mesma
  // pessoa, e a ficha passa a ser das duas.
  const { clienteAdmin } = await import("@/lib/auth/cliente-admin");
  const existente = await fichaQueJaExiste(
    await clienteAdmin(),
    ownerId,
    { cpf: null, fone: telefone, nome },
    unitId,
  );
  if (existente) return existente;

  const linha = {
    owner_id: ownerId,
    unit_id: unitId,
    name: partes.completo,
    // Nome do WhatsApp não vem separado, então a divisão é a automática — a
    // mesma que a Meta já fazia sozinha. Gravar aqui em vez de deixar só pro
    // gatilho deixa a divisão visível e corrigível na ficha.
    first_name: partes.primeiro || null,
    last_name: partes.sobrenome || null,
    phone: telefone,
    crm_contact_id: contato.crmContactId || null,
    status: "active",
  };
  const { data: criado, error } = await gravarTolerandoColunaAusente({
    coluna: NOME_SEPARADO,
    // Nada se perde sem elas: `name` já leva o nome inteiro, e a Meta volta a
    // dividir sozinha, como fazia antes.
    exigida: false,
    motivo: "Nome e sobrenome separados.",
    tentar: (sem) =>
      supabase
        .from("patients")
        .insert(sem ? semColuna(linha, NOME_SEPARADO) : linha)
        .select("id, name, phone")
        .single(),
  });
  if (error) throw new Error(error.message);

  // Mesmos efeitos do createPatient, pelos mesmos motivos (ver comentários lá).
  const { dispatchMetaCapiEvent } = await import("@/lib/integrations/meta-capi.server");
  await dispatchMetaCapiEvent(ownerId, "patient.created", {
    entityId: criado.id,
    patientId: criado.id,
    contactName: criado.name,
  });
  const { dispatchAutomationEvent } = await import("@/lib/atendimentos/automations.server");
  await dispatchAutomationEvent(ownerId, "patient.created", {
    entityId: criado.id,
    patientId: criado.id,
    contactName: criado.name,
  });

  return { id: criado.id, name: criado.name, phone: criado.phone ?? null };
}

export const createPatient = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator(patientInput)
  .handler(async ({ data, context }) => {
    if (!data.name) throw new Error("Informe o nome do paciente.");
    // Não-admin: sempre a própria unidade, ignora qualquer unitId do payload.
    const unitId = await resolveUnitId(context, data.unitId);
    // A profissional parceira só enxerga pacientes já agendados com ela: o
    // banco recusaria o cadastro novo (ainda sem agendamento). Ela cadastra
    // pelo servidor, que fixa a clínica; o paciente passa a ser visível para
    // ela quando o agendamento dela é gravado, logo em seguida.
    const { clienteAdmin } = await import("@/lib/auth/cliente-admin");
    const admin = await clienteAdmin();
    const parceira = context.memberRole === "dentist";
    // Sem cadastro duplicado: mesmo CPF, ou mesmo telefone com o mesmo nome,
    // é a mesma pessoa — usa o cadastro que já existe. A busca é na clínica
    // inteira e só devolve o id (a parceira não vê a ficha por causa disso:
    // só depois que a clínica aprovar o horário dela).
    const existente = await fichaQueJaExiste(
      admin,
      context.ownerId,
      { cpf: data.cpf, fone: data.phone, nome: data.name },
      parceira ? null : unitId,
    );
    if (existente) return { id: existente.id, jaExistia: true as const };

    const supabase: any = parceira ? admin : context.supabase;
    let meuProfissional: string | null = null;
    if (parceira) {
      const { data: auth } = await context.supabase.auth.getUser();
      const { data: m } = await admin
        .from("clinic_members")
        .select("professional_id")
        .eq("owner_id", context.ownerId)
        .eq("user_id", auth?.user?.id ?? "")
        .maybeSingle();
      meuProfissional = m?.professional_id ?? null;
    }
    const linha = {
      ...(meuProfissional ? { cadastrado_por_profissional: meuProfissional } : {}),
      owner_id: context.ownerId,
      unit_id: unitId,
      name: data.name,
      first_name: data.firstName,
      last_name: data.lastName,
      phone: data.phone,
      email: data.email,
      cpf: data.cpf,
      birth_date: data.birthDate,
      status: data.status,
      allergy_notes: data.allergyNotes,
      notes: data.notes,
      gender: data.gender,
      neighborhood: data.neighborhood,
      zip_code: data.zipCode,
      city: data.city,
      address: data.address,
      state: data.state,
      address_complement: data.addressComplement,
      guardian_name: data.guardianName,
      guardian_cpf: data.guardianCpf,
      crm_contact_id: data.crmContactId,
    };
    // Nome e sobrenome não podem impedir um cadastro: enquanto a migration não
    // roda, `name` sozinho já sustenta tudo que existia antes (ver
    // `schema-fallback`).
    const { data: created, error } = await gravarTolerandoColunaAusente({
      coluna: NOME_SEPARADO,
      exigida: false,
      motivo: "Nome e sobrenome separados.",
      tentar: (sem) =>
        supabase
          .from("patients")
          .insert(sem ? semColuna(linha, NOME_SEPARADO) : linha)
          .select("id")
          .single(),
    });
    if (error) throw new Error(error.message);
    const { dispatchMetaCapiEvent } = await import("@/lib/integrations/meta-capi.server");
    await dispatchMetaCapiEvent(context.ownerId, "patient.created", {
      entityId: created.id,
      patientId: created.id,
    });
    const { dispatchAutomationEvent } = await import("@/lib/atendimentos/automations.server");
    await dispatchAutomationEvent(context.ownerId, "patient.created", {
      entityId: created.id,
      patientId: created.id,
      contactName: data.name,
    });
    return { id: created.id, jaExistia: false as const };
  });

export const updatePatient = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator(patientInput)
  .handler(async ({ data, context }) => {
    if (!data.id) throw new Error("Paciente inválido.");
    const supabase: any = context.supabase;
    const mudancas = {
      name: data.name,
      first_name: data.firstName,
      last_name: data.lastName,
      phone: data.phone,
      email: data.email,
      cpf: data.cpf,
      birth_date: data.birthDate,
      status: data.status,
      allergy_notes: data.allergyNotes,
      notes: data.notes,
      gender: data.gender,
      neighborhood: data.neighborhood,
      zip_code: data.zipCode,
      city: data.city,
      address: data.address,
      state: data.state,
      address_complement: data.addressComplement,
      guardian_name: data.guardianName,
      guardian_cpf: data.guardianCpf,
    };
    // Só a administração muda as unidades, e o banco confere de novo.
    if (data.unidades?.length && context.isAdmin) {
      const { data: minhas, error: erroUnidades } = await supabase
        .from("clinic_units")
        .select("id")
        .eq("owner_id", context.ownerId)
        .in("id", data.unidades);
      if (erroUnidades) throw new Error(erroUnidades.message);
      if ((minhas ?? []).length !== data.unidades.length) throw new Error("Unidade inválida.");
      const [principal, ...extras] = data.unidades;
      Object.assign(mudancas, { unit_id: principal, unidades_extras: extras });
    }
    const { error } = await gravarTolerandoColunaAusente({
      coluna: NOME_SEPARADO,
      exigida: false,
      motivo: "Nome e sobrenome separados.",
      tentar: (sem) =>
        supabase
          .from("patients")
          .update(sem ? semColuna(mudancas, NOME_SEPARADO) : mudancas)
          .eq("id", data.id!)
          .eq("owner_id", context.ownerId),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export interface PatientSearchResult {
  id: string;
  name: string;
  phone: string | null;
}

export const searchPatients = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { q?: string } | undefined) => ({
    q: input?.q?.trim() ?? "",
  }))
  .handler(async ({ data, context }): Promise<PatientSearchResult[]> => {
    const supabase: any = context.supabase;
    const LIMITE = 30;
    const achados: PatientSearchResult[] = [];
    // O banco não ignora acento e não olha o telefone; a regra única de busca
    // roda aqui, sobre a base paginada (o servidor entrega no máximo 1000 por vez).
    for (let pagina = 0; achados.length < LIMITE; pagina++) {
      const { data: rows, error } = await supabase
        .from("patients")
        .select("id,name,phone")
        .eq("owner_id", context.ownerId)
        .order("name")
        .range(pagina * 1000, pagina * 1000 + 999);
      if (error) throw new Error(error.message);
      for (const row of rows ?? []) {
        if (!pessoaCasa(data.q, row)) continue;
        achados.push({ id: row.id, name: row.name, phone: row.phone ?? null });
        if (achados.length >= LIMITE) break;
      }
      if ((rows ?? []).length < 1000) break;
    }
    return achados;
  });

export const deletePatient = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const supabase: any = context.supabase;
    const { data: apagados, error } = await supabase
      .from("patients")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.ownerId)
      .select("id");
    if (error) throw new Error(error.message);
    // O banco não reclama quando a regra impede: só apaga zero linhas.
    if (!apagados?.length)
      throw new Error("Este paciente só pode ser excluído na unidade principal dele.");
    return { ok: true };
  });

export const formatPatientWhatsApp = (phone: string | null) => {
  const digits = cleanDigits(phone);
  return digits ? `https://wa.me/${digits.startsWith("55") ? digits : `55${digits}`}` : null;
};

export interface PatientContact {
  id: string;
  name: string;
  phone: string;
  /** As unidades que atendem a pessoa. */
  unidades: string[];
}

/**
 * Todo paciente com telefone, para "Selecionar contatos" na campanha.
 *
 * ── Por que deixou de filtrar ───────────────────────────────────────────
 *
 * Antes isto trazia só quem NÃO tinha contato no CRM, porque a outra fonte da
 * tela era a lista de contatos do CRM — quem tinha contato lá já vinha por
 * aquele caminho, e trazer de novo era duplicar.
 *
 * A outra fonte agora é o espelho do WhatsApp (`wa_contacts`), e os dois
 * recortes não são o mesmo: existe paciente com `crm_contact_id` preenchido
 * que nunca ganhou linha no espelho. Mantido o filtro, essa gente sumiria da
 * tela de disparo sem nada avisando.
 *
 * Duplicar não é risco: `pessoasUnicas` (`prepararAlvos.ts`) fecha a lista
 * pelo telefone normalizado antes de qualquer seleção, justamente porque um id
 * repetido já virou, uma vez, duas mensagens para a mesma pessoa.
 */
export const getPatientContacts = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .handler(async ({ context }): Promise<PatientContact[]> => {
    const supabase: any = context.supabase;
    const contatos: PatientContact[] = [];
    // Em páginas: o servidor entrega no máximo 1000 linhas por pedido, e cala.
    for (let pagina = 0; ; pagina++) {
      const { data, error } = await supabase
        .from("patients")
        .select("id, name, phone, unit_id, unidades_extras")
        .eq("owner_id", context.ownerId)
        .not("phone", "is", null)
        .order("id")
        .range(pagina * 1000, pagina * 1000 + 999);
      if (error) throw new Error(error.message);
      for (const p of data ?? []) {
        if (!p.phone) continue;
        contatos.push({
          id: p.id,
          name: p.name ?? "Sem nome",
          phone: p.phone,
          unidades: [p.unit_id, ...(p.unidades_extras ?? [])].filter(Boolean),
        });
      }
      if (!data || data.length < 1000) break;
    }
    return contatos;
  });

/**
 * Quais contatos do CRM já viraram ficha de paciente.
 *
 * Só a coluna do vínculo, sem nome nem telefone: o filtro "paciente ou lead" da
 * caixa de entrada precisa responder uma pergunta de sim/não sobre centenas de
 * conversas de uma vez, e é o oposto de `getPatientByCrmContact`, que responde
 * sobre UMA pessoa. Perguntar uma por uma seria uma ida ao servidor por linha
 * da lista.
 */
export const getContatosComPaciente = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .handler(async ({ context }): Promise<string[]> => {
    const supabase: any = context.supabase;
    const ligados = new Set<string>();
    const fones = new Set<string>();
    for (let pagina = 0; ; pagina++) {
      const { data, error } = await supabase
        .from("patients")
        .select("crm_contact_id, phone")
        .eq("owner_id", context.ownerId)
        .range(pagina * 1000, pagina * 1000 + 999);
      if (error) throw new Error(error.message);
      for (const p of data ?? []) {
        if (p.crm_contact_id) ligados.add(String(p.crm_contact_id));
        const f = foneCanonico(p.phone);
        if (f) fones.add(f);
      }
      if (!data || data.length < 1000) break;
    }
    // Também vale a ficha que só tem o TELEFONE igual ao da conversa — a mesma
    // regra do painel do chat (`getPatientByCrmContact`), para o filtro e o
    // painel não discordarem sobre quem é paciente.
    const { data: conversas } = await supabase
      .from("wa_conversations")
      .select("crm_contact_id, crm_conversation_id")
      .eq("owner_id", context.ownerId)
      .limit(5000);
    for (const c of (conversas ?? []) as any[]) {
      const contato = String(c.crm_contact_id ?? "");
      if (!contato || ligados.has(contato)) continue;
      const jid = String(c.crm_conversation_id ?? "");
      const f = jid.includes("@") ? foneCanonico(jid.split("@")[0]) : null;
      if (f && fones.has(f)) ligados.add(contato);
    }
    return [...ligados];
  });

/**
 * O contato do CRM: não existe mais.
 *
 * Aqui viviam `pushContactToCrm`, `garantirContatoCrm` e
 * `backfillCrmContactLinks` — três formas de empurrar paciente para a conta do
 * CRM, porque o envio de lá endereçava por id de contato e não por número.
 *
 * As duas primeiras falhavam em silêncio de propósito (o cadastro do paciente
 * nunca podia quebrar por causa disso), e a terceira era um botão de
 * manutenção para vincular a base inteira de uma vez. Nada disso é necessário
 * desde que o envio passou a endereçar pelo telefone.
 *
 * A coluna `patients.crm_contact_id` fica: é por ela que a Meta ainda acha o
 * paciente de uma conversão antiga.
 */

/**
 * Corrige telefone de paciente salvo sem o "55" do Brasil (ex.:
 * "51993351821" — DDD 51, faltando o código do país) — confirmado pelo time
 * do CRM (15/08): esse formato faz o CRM interpretar o DDD como código de
 * outro país (Peru/Argentina) e criar um contato pro qual o WhatsApp nunca
 * entrega. Só corrige o padrão exato do bug relatado — 10 ou 11 dígitos,
 * sem "55" na frente — nunca telefones já certos ou claramente de outro
 * formato, pra não inventar código de país por cima de algo que já é válido.
 *
 * Zera `crm_contact_id` de quem corrige: o contato que já existe no CRM pra
 * esse paciente é o errado (o brasileiro virou peruano/argentino), então o
 * vínculo antigo precisa ser esquecido — o próximo disparo (ou rodar
 * "Vincular pacientes ao CRM" de novo) resolve o contato certo do zero,
 * agora com o telefone corrigido.
 */
export const fixMissingCountryCodePhones = createServerFn({ method: "POST" })
  .middleware([requireClinicMembership])
  .handler(async ({ context }): Promise<{ corrigidos: number }> => {
    if (!context.isAdmin) throw new Error("Apenas administradores podem rodar isto.");
    const supabase: any = context.supabase;
    const { data: pacientes, error } = await supabase
      .from("patients")
      .select("id, phone")
      .eq("owner_id", context.ownerId)
      .not("phone", "is", null);
    if (error) throw new Error(error.message);

    let corrigidos = 0;
    for (const p of (pacientes ?? []) as any[]) {
      const digitos = String(p.phone).replace(/\D/g, "");
      // 10 ou 11 dígitos = falta o país, e ponto. Havia aqui um segundo
      // guarda, `digitos.startsWith("55") → continue`, que era redundante com
      // o teste de comprimento (com o país o número teria 12 ou 13) e ainda
      // por cima nocivo: ele pulava calado todo número de DDD 55 — Santa
      // Maria, Uruguaiana, Santana do Livramento —, que continuava sem
      // entregar sem aparecer em lugar nenhum.
      if (digitos.length !== 10 && digitos.length !== 11) continue;
      const { error: updError } = await supabase
        .from("patients")
        .update({ phone: `55${digitos}`, crm_contact_id: null })
        .eq("id", p.id)
        .eq("owner_id", context.ownerId);
      if (!updError) corrigidos++;
    }
    return { corrigidos };
  });

/**
 * Os telefones de quem já esteve na agenda, em todas as formas.
 *
 * ── Por que telefone, e não `crm_contact_id` ────────────────────────────
 *
 * Porque `crm_contact_id` acha 11 pessoas e telefone acha 44, das 49 que já
 * tiveram horário marcado. Medido nesta base, em 14/10.
 *
 * A coluna só é preenchida por `createPatient`, ou seja, por quem virou
 * paciente a partir de uma conversa. Quem a recepção cadastrou direto na
 * agenda — que é a maioria de quem efetivamente se consultou — não tem nada
 * ali. Usar a coluna faria o filtro esconder 4 de cada 5 clientes de verdade, e
 * esconder em silêncio: a tela mostraria um número menor e ninguém saberia que
 * faltava gente.
 *
 * `quem-e-paciente.ts` escolheu `crm_contact_id` para a pergunta DELE, que é
 * outra ("esta conversa é de alguém com ficha?") e exige concordar com o painel
 * do chat. Aqui a pergunta é "quem já se consultou?", e a resposta certa é a
 * mais larga.
 *
 * ── Por que as duas formas do número ────────────────────────────────────
 *
 * A ficha guarda `5551993967887` e o WhatsApp `555193967887`. Comparar
 * literalmente acha 6 das 49. `variantesDoNumero` devolve as duas formas, e é
 * a mesma função que o resto do sistema já usa para casar paciente com
 * conversa — inventar aqui uma chave curta própria criaria uma segunda
 * definição de "mesmo número", que é como duas telas passam a discordar.
 *
 * Qualquer status serve: cancelado também é alguém que esteve na agenda, e a
 * clínica pediu "alguma vez, com horário marcado".
 */
export const getTelefonesNaAgenda = createServerFn({ method: "GET" })
  .middleware([requireClinicMembership])
  .handler(async ({ context }): Promise<string[]> => {
    const supabase: any = context.supabase;

    // O telefone vem embutido: uma lista de ids não cabe na URL quando são
    // milhares, e sem página o banco para em mil linhas sem avisar.
    const linhas = await lerEmPaginas<any>((de, ate) =>
      supabase
        .from("patients")
        .select("phone, appointments!inner(id)")
        .eq("owner_id", context.ownerId)
        .not("phone", "is", null)
        .limit(1, { referencedTable: "appointments" })
        .order("id", { ascending: true })
        .range(de, ate),
    );

    const formas = new Set<string>();
    for (const f of linhas) {
      for (const v of variantesDoNumero(f.phone)) formas.add(v);
    }
    return [...formas];
  });
