import { useEffect, useRef, useState } from "react";
import { useUnitSelection } from "@/lib/settings/unit-context";
import type { BlockedTime } from "./types";
import { reservaDeOutraPessoa, rotuloDoPeriodo } from "@/lib/agenda/reservas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PatientCombobox } from "@/components/patients/PatientCombobox";
import { Switch } from "@/components/ui/switch";
import { Combobox } from "@/components/finance/Combobox";
import type {
  Appointment,
  AppointmentStatus,
  AppointmentType,
  Professional,
  Procedure,
  Room,
} from "./types";
import {
  professionals as fallbackProfessionals,
  procedures as fallbackProcedures,
  rooms as fallbackRooms,
} from "./mock-data";
import { STATUS_LABEL, TYPE_LABEL } from "./appointment-utils";
import { AvisosDeWhatsapp } from "./notification-utils";
import { ConfirmCompletion } from "./ConfirmCompletion";
import type { SegundoPagamento } from "@/lib/agenda/pagamento-dividido";
import { formatWhatsappNumber, telefoneBrasileiroValido } from "@/lib/atendimentos/phone";
import { OrigemNoAgendamento } from "./OrigemNoAgendamento";
import { localDateStr, durationBetween, endTimeFrom } from "@/lib/date";
import { rotuloDeSala } from "@/lib/agenda/rotuloDeSala";
import { reenviarConversaoDoAgendamento } from "@/lib/integrations/meta-capi.functions";
import { deleteAppointment, salvarProcedimentosDoAtendimento } from "@/lib/agenda/agenda.functions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ProcedimentosDoAgendamento } from "./ProcedimentosDoAgendamento";
import { DetalheDoAgendamento, Recolhivel } from "./DetalheDoAgendamento";
import {
  duracaoDosProcedimentos,
  nomeDosProcedimentos,
  valorDosProcedimentos,
  type ProcedimentoDoAgendamento,
} from "@/lib/agenda/procedimentos";
import { dividirNome, juntarNome } from "@/lib/patients/nome";
import { cn } from "@/lib/utils";
import { useAreaVisivel } from "@/lib/ui/area-visivel";
import { useTravarRolagem } from "@/lib/ui/travar-rolagem";
import type { NomeDoPacienteNovo } from "@/lib/agenda/useSaveAppointment";

/**
 * O que acompanha o agendamento no save, além das colunas dele.
 *
 * Um objeto, e não mais argumentos posicionais no fim. A versão posicional
 * era a mesma armadilha que já tinha custado caro do lado do servidor: um
 * consumidor que para antes do último parâmetro descarta o valor em SILÊNCIO
 * — não é erro de tipo, e ninguém vê. Foi assim que "pagamento já recebido"
 * quase entrou sem chegar ao banco.
 */
export interface OpcoesDoSave {
  /** Data do retorno pré-agendado, quando a confirmação escolheu um. */
  retornoEm?: string | null;
  /** Nome, sobrenome e telefone de quem ainda não tem ficha. */
  nome?: NomeDoPacienteNovo;
  /** A confirmação marcou que o valor já entrou no caixa. */
  pagamentoRecebido?: boolean;
  /** Como foi pago. Nulo quando ninguém informou. */
  forma?: string | null;
  /** Em quantas vezes, quando foi cartão parcelado. */
  parcelas?: number | null;
  /** O paciente que indicou este, quando veio pelo NÓS Club. Só na criação. */
  indicadoPor?: string | null;
  /** Mandar o recibo em PDF no WhatsApp do paciente, depois de salvar. */
  enviarRecibo?: boolean;
  /** A segunda forma de pagamento, quando o valor foi dividido em duas. */
  segundoPagamento?: SegundoPagamento | null;
}

interface Props {
  open: boolean;
  appointment?: Appointment | null;
  defaultDate?: string;
  /** "HH:MM" de quem clicou num espaço vazio da agenda. */
  defaultTime?: string | null;
  defaultPatient?: { id: string; name: string } | null;
  /**
   * Quando o agendamento nasce de um item da lista "Retornos a agendar": o que
   * já se sabe do atendimento de origem. Só pré-preenche — a data e o horário
   * continuam sendo o que a pessoa combinou.
   */
  defaultRetorno?: {
    procedureName?: string | null;
    professionalId?: string | null;
    professionalName?: string | null;
    startTime?: string | null;
    endTime?: string | null;
  } | null;
  catalog?: { professionals: Professional[]; procedures: Procedure[]; rooms: Room[] };
  /** Reservas de cadeira, para avisar antes de salvar. Sem elas (chat, funil),
   *  quem barra é o servidor. */
  blockedTimes?: BlockedTime[];
  isSaving?: boolean;
  /** Aviso de contexto quando aberto fora da Agenda (ex.: a partir do chat). */
  origin?: string;
  /**
   * Contato de origem, quando o agendamento nasce de uma conversa de WhatsApp.
   *
   * Muda a seção Paciente: o nome vira campo editável (o do WhatsApp costuma
   * ser apelido, emoji ou o próprio número) e o telefone aparece para
   * conferência. Sem isto o formulário se comporta exatamente como na Agenda.
   */
  contact?: { name: string | null; phone: string | null; crmContactId: string | null } | null;
  onClose: () => void;
  /**
   * `retornoEm` só vem quando o atendimento foi confirmado com retorno.
   *
   * `nome` só vem quando o paciente ainda não existe e vai ser criado a partir
   * daqui: são as partes como quem preencheu separou. A Meta casa a conversão
   * por `fn` e `ln`, dois hashes distintos, e "Ana Paula Silva" dividido no
   * automático viraria fn "Ana" / ln "Paula Silva" — errado, e errado em
   * silêncio. O telefone vai junto porque é ele que permite o match: sem
   * telefone nem e-mail, a Meta aceita o evento e não casa com ninguém.
   */
  onSave: (data: Partial<Appointment>, opcoes?: OpcoesDoSave) => void;
  /**
   * Trocar para o formulário de compromisso. Só a Agenda passa: no chat e no
   * funil o agendamento é sempre consulta de um contato, e oferecer
   * "Compromisso" ali seria uma opção sem sentido no contexto.
   */
  onTrocarParaCompromisso?: () => void;
  /**
   * O resumo do paciente, na coluna da direita.
   *
   * Opcional e `ReactNode` de propósito: só a Agenda passa. O chat já tem o
   * painel do contato ao lado e o funil já é uma gaveta com os dados do
   * contato — nos dois, uma segunda coluna aqui mostraria a mesma informação
   * duas vezes. Sem ela, o modal fica idêntico ao que sempre foi.
   */
  resumo?: React.ReactNode;
  /**
   * Abrir já no formulário, sem passar pela leitura.
   *
   * É o caminho do celular: lá a agenda já tem uma gaveta de leitura própria
   * (`MobileAppointmentSheet`), e este modal só abre quando alguém tocou em
   * "Editar agendamento". Abrir em leitura ali seria pedir o mesmo toque duas
   * vezes, com a mesma informação na tela.
   */
  abrirEditando?: boolean;
}

// "completed" ficou de fora de propósito: concluir passou a ser uma ação
// própria, que pede o valor cobrado junto. Deixar a opção aqui seria um
// caminho paralelo para concluir sem valor — exatamente o que a regra evita.
const STATUS_OPTIONS: AppointmentStatus[] = [
  "pending",
  "confirmed",
  "in_progress",
  "missed",
  "cancelled",
];
// Durações que a clínica usa na prática. Uma fora da lista (vinda do catálogo
// de procedimentos ou de um agendamento antigo) entra na hora, ordenada.
const DURACOES = [10, 15, 20, 30, 45, 60, 90, 120];

const TYPE_OPTIONS: AppointmentType[] = [
  "consultation",
  "evaluation",
  "procedure",
  "return",
  "emergency",
];

function umaHoraDepois(hora: string): string {
  const [h, m] = hora.split(":").map(Number);
  const total = Math.min(h * 60 + m + 60, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function AppointmentDrawer({
  open,
  appointment,
  defaultDate,
  defaultTime,
  defaultPatient,
  defaultRetorno,
  catalog,
  isSaving,
  origin,
  contact,
  onClose,
  onSave,
  onTrocarParaCompromisso,
  resumo,
  abrirEditando,
  blockedTimes = [],
}: Props) {
  const isEdit = !!appointment;
  const { recursos, units: unidades } = useUnitSelection();
  // A página de trás não rola com o pop-up aberto: no iPhone era isso que
  // fazia ele pular durante o toque. Ver `travar-rolagem.ts`.
  useTravarRolagem(open);
  const areaRef = useRef<HTMLDivElement>(null);
  useAreaVisivel(areaRef, open);

  // Quem clicou em "vincular a um paciente existente" quer o combobox de volta,
  // mesmo sem ter escolhido ninguém ainda.
  const [buscandoPaciente, setBuscandoPaciente] = useState(false);

  // ── O NÓS Club ────────────────────────────────────────────────────────
  //
  // A única pergunta nova que a recepção responde. O resto do programa —
  // confirmar a indicação, contar, subir de nível, liberar crédito — acontece
  // sozinho quando este atendimento for concluído.
  //
  // Só ao CRIAR: a indicação nasce com o agendamento, e editar um antigo para
  // dizer "ah, foi indicação" é o caso que a tela do membro cobre melhor.
  const [indicadoPor, setIndicadoPor] = useState<{ id: string | null; nome: string } | null>(null);

  /**
   * Abrir um agendamento que existe mostra o que ele É; editar é um pedido.
   *
   * Estado PRÓPRIO, e não `isEdit` com outro nome: `isEdit` é "existe um
   * agendamento por trás", e dele dependem o modo contato, o bloco de
   * paciente novo, os lembretes e o texto do botão de salvar. Amarrar os dois
   * faria clicar em "Editar" mudar sete comportamentos de uma vez.
   */
  const [editando, setEditando] = useState(Boolean(abrirEditando));

  // Só a Agenda passa `appointment` — no chat e no funil o agendamento sempre
  // nasce, então lá isto é sempre falso e o formulário abre como sempre abriu.
  const modoLeitura = isEdit && !editando;

  const professionals = catalog?.professionals ?? fallbackProfessionals;
  const procedures = catalog?.procedures ?? fallbackProcedures;
  const rooms = catalog?.rooms ?? fallbackRooms;

  const [form, setForm] = useState<Partial<Appointment>>({
    patientId: appointment?.patientId ?? defaultPatient?.id,
    patientName: appointment?.patientName ?? defaultPatient?.name ?? "",
    procedureName: appointment?.procedureName ?? defaultRetorno?.procedureName ?? "",
    procedures: appointment?.procedures ?? [],
    professionalId: appointment?.professionalId ?? defaultRetorno?.professionalId ?? "",
    professionalName: appointment?.professionalName ?? defaultRetorno?.professionalName ?? "",
    roomId: appointment?.roomId ?? "",
    roomName: appointment?.roomName ?? "",
    date: appointment?.date ?? defaultDate ?? localDateStr(),
    startTime: appointment?.startTime ?? defaultTime ?? defaultRetorno?.startTime ?? "09:00",
    endTime:
      appointment?.endTime ??
      (defaultTime ? umaHoraDepois(defaultTime) : (defaultRetorno?.endTime ?? "10:00")),
    status: appointment?.status ?? "pending",
    type: appointment?.type ?? (defaultRetorno ? "return" : "consultation"),
    expectedRevenue: appointment?.expectedRevenue ?? 0,
    actualRevenue: appointment?.actualRevenue ?? null,
    notes: appointment?.notes ?? "",
    generateFinancial: appointment?.generateFinancial ?? true,
  });

  // Nome editável quando o agendamento nasce de uma conversa e ainda não há
  // paciente de verdade por trás. Vinculando um paciente existente, ou editando
  // um agendamento já salvo, o campo volta a ser o combobox de sempre.
  const modoContato = Boolean(contact) && !isEdit && !form.patientId && !buscandoPaciente;

  // As duas partes do nome, só usadas no modo contato — é o único caminho
  // daqui que CRIA paciente, e é na criação que a separação importa.
  // `form.patientName` continua sendo a junção das duas: é ele que vira o
  // `patient_name` do agendamento e o rótulo no calendário.
  const [partesDoNome, setPartesDoNome] = useState(() =>
    dividirNome(appointment?.patientName ?? defaultPatient?.name ?? contact?.name ?? ""),
  );
  /**
   * Criando pela Agenda, com nome digitado e nenhuma ficha vinculada: o
   * paciente vai NASCER deste formulário.
   *
   * Este caminho existia e não criava ficha nenhuma. O combobox oferece
   * "Usar 'Fulano' (paciente novo)", o agendamento salvava com `patient_id`
   * nulo, e como o evento da Meta busca os dados pessoais só na tabela de
   * pacientes, o Lead saía com hash de nome e mais nada: aceito pela Meta,
   * marcado como enviado no sistema, e invisível no Gerenciador de Anúncios.
   */
  /**
   * Nenhuma ficha vinculada, mas há um nome: a ficha vai nascer deste
   * formulário.
   *
   * Vale editando também, e é de propósito: é por aqui que se conserta um
   * agendamento já salvo sem ficha. Sem isso, os que já existem ficariam sem
   * telefone para sempre — e a conversão de quando forem concluídos sairia
   * cega do mesmo jeito.
   */
  const semFicha = !form.patientId && Boolean(form.patientName?.trim());

  /**
   * Falta o telefone, venha de onde vier este formulário.
   *
   * ── Por que não basta olhar o modo ──────────────────────────────────────
   *
   * A primeira versão isentava o modo contato inteiro, assumindo que quem vem
   * de uma conversa de WhatsApp sempre tem número. Nem sempre tem: hoje uma
   * ficha nasceu por esse caminho com `phone` nulo, que é exatamente o bug
   * que este campo existe para impedir.
   *
   * A pergunta certa não é "de onde veio", é "temos o número?".
   */
  const faltaTelefone = semFicha && !contact?.phone;

  /** O bloco completo — nome, sobrenome e telefone. No modo contato o nome já
   *  tem campos próprios logo acima, então só o telefone é pedido. */
  const pacienteNovo = semFicha && !modoContato && !contact?.phone;

  /**
   * Reenviar à Meta a conversão deste agendamento.
   *
   * Existe porque completar o telefone depois conserta a ficha, mas não faz o
   * evento que já saiu voltar: ele foi aceito pela Meta sem telefone nem
   * e-mail, não casou com clique nenhum, e não existe para o anúncio.
   *
   * Fica discreto de propósito. Não é uma ação de rotina — é conserto, e
   * reenviar uma conversão que JÁ casou contaria a mesma venda duas vezes.
   * Quem decide se pode é o servidor, que confere no log o que foi mandado da
   * primeira vez; aqui só se mostra a resposta.
   */
  // Excluir o agendamento pelo card, com confirmação: some da agenda e dos
  // lembretes, sem volta.
  const queryClient = useQueryClient();

  // Ajustar o que foi feito sem sair do modo leitura: quem chega e decide fazer
  // mais um procedimento não deveria precisar abrir o formulário inteiro.
  const salvarProcedimentosFn = useServerFn(salvarProcedimentosDoAtendimento);
  const [ajustando, setAjustando] = useState<ProcedimentoDoAgendamento[] | null>(null);
  const salvarAjuste = useMutation({
    mutationFn: (lista: ProcedimentoDoAgendamento[]) =>
      salvarProcedimentosFn({ data: { appointmentId: appointment!.id, procedures: lista } }),
    onSuccess: (r, lista) => {
      // A tela reflete na hora — inclusive o valor previsto, que é o que a
      // confirmação pré-preenche logo abaixo.
      setForm((f) => ({
        ...f,
        procedures: lista,
        procedureName: r.procedureName,
        expectedRevenue: r.expectedRevenue,
      }));
      setAjustando(null);
      toast.success("Procedimentos atualizados");
      queryClient.invalidateQueries({ queryKey: ["agenda-overview"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const excluirFn = useServerFn(deleteAppointment);
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);
  const exclusao = useMutation({
    mutationFn: () => excluirFn({ data: { id: String(appointment?.id) } }),
    onSuccess: () => {
      setConfirmandoExclusao(false);
      queryClient.invalidateQueries({ queryKey: ["agenda-overview"] });
      queryClient.invalidateQueries({ queryKey: ["home-today"] });
      toast.success("Agendamento excluído.");
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const reenviarFn = useServerFn(reenviarConversaoDoAgendamento);
  const reenvio = useMutation({
    mutationFn: () => reenviarFn({ data: { appointmentId: appointment?.id ?? "" } }),
    onSuccess: () => toast.success("Conversão reenviada à Meta."),
    onError: (e: unknown) =>
      toast.error(e instanceof Error ? e.message : "Não foi possível reenviar."),
  });

  /**
   * O campo de observação só existe depois de pedido, quando está vazio.
   *
   * São 40 dos 46 agendamentos com observação — então quase sempre ele
   * aparece preenchido, e este caminho nem acontece. Nos outros seis, o que
   * havia ali era um campo de duas linhas em branco entre o paciente e o
   * atendimento, rolagem pura.
   */
  const [abrirObs, setAbrirObs] = useState(false);

  const [telefoneNovo, setTelefoneNovo] = useState("");
  const telefoneOk = telefoneBrasileiroValido(telefoneNovo);

  const mudarParte = (parte: "primeiro" | "sobrenome", valor: string) =>
    setPartesDoNome((atual) => {
      const proximo = { ...atual, [parte]: valor };
      const completo = juntarNome(proximo.primeiro, proximo.sobrenome);
      setForm((f) => ({ ...f, patientName: completo }));
      return { ...proximo, completo };
    });

  useEffect(() => {
    if (!open) return;
    setBuscandoPaciente(false);
    // Reabrir um agendamento devolve o modo leitura, mesmo que o anterior
    // tenha sido fechado no meio de uma edição — a não ser que quem abriu já
    // tenha pedido o formulário.
    setEditando(Boolean(abrirEditando));
    setAbrirObs(false);
    setForm({
      patientId: appointment?.patientId ?? defaultPatient?.id,
      patientName: appointment?.patientName ?? defaultPatient?.name ?? "",
      procedureName: appointment?.procedureName ?? defaultRetorno?.procedureName ?? "",
      procedures: appointment?.procedures ?? [],
      professionalId: appointment?.professionalId ?? defaultRetorno?.professionalId ?? "",
      professionalName: appointment?.professionalName ?? defaultRetorno?.professionalName ?? "",
      roomId: appointment?.roomId ?? "",
      roomName: appointment?.roomName ?? "",
      date: appointment?.date ?? defaultDate ?? localDateStr(),
      startTime: appointment?.startTime ?? defaultTime ?? defaultRetorno?.startTime ?? "09:00",
      endTime:
        appointment?.endTime ??
        (defaultTime ? umaHoraDepois(defaultTime) : (defaultRetorno?.endTime ?? "10:00")),
      status: appointment?.status ?? "pending",
      type: appointment?.type ?? (defaultRetorno ? "return" : "consultation"),
      expectedRevenue: appointment?.expectedRevenue ?? 0,
      actualRevenue: appointment?.actualRevenue ?? null,
      notes: appointment?.notes ?? "",
      generateFinancial: appointment?.generateFinancial ?? true,
    });
    setPartesDoNome(
      dividirNome(appointment?.patientName ?? defaultPatient?.name ?? contact?.name ?? ""),
    );
    setTelefoneNovo("");
  }, [
    open,
    appointment,
    defaultDate,
    defaultTime,
    defaultPatient?.id,
    defaultPatient?.name,
    defaultRetorno,
    contact?.name,
    abrirEditando,
  ]);

  // A duração é derivada do que está gravado (início e fim), e o fim volta a
  // ser derivado dela sempre que qualquer um dos dois muda. Uma direção só.
  const duracao = durationBetween(form.startTime ?? "09:00", form.endTime ?? "10:00");
  const opcoesDuracao = DURACOES.includes(duracao)
    ? DURACOES
    : [...DURACOES, duracao].sort((a, b) => a - b);

  const mudarDuracao = (min: number) =>
    setForm((f) => ({ ...f, endTime: endTimeFrom(f.startTime ?? "09:00", min) }));

  const mudarInicio = (inicio: string) =>
    setForm((f) => ({ ...f, startTime: inicio, endTime: endTimeFrom(inicio, duracao) }));

  /**
   * A lista mexe em três campos de uma vez, e é por isso que ela mora aqui e
   * não dentro do componente da lista: escolher procedimento sempre decidiu
   * também o valor previsto e o horário de fim — o que mudou é que agora os
   * três SOMAM em vez de substituir.
   *
   * `procedureName` continua sendo escrito: é o resumo que o card do
   * calendário e o lembrete de WhatsApp leem.
   *
   * Duração zero não encolhe o agendamento. Tirar o último procedimento não
   * significa "a sessão passa a durar nada"; significa que a lista não tem
   * mais o que dizer sobre a duração, e o que estava marcado continua valendo.
   */
  const mudarProcedimentos = (lista: ProcedimentoDoAgendamento[]) => {
    const minutos = duracaoDosProcedimentos(lista);
    setForm((f) => ({
      ...f,
      procedures: lista,
      procedureName: lista.length ? nomeDosProcedimentos(lista) : "",
      expectedRevenue: valorDosProcedimentos(lista),
      endTime: minutos > 0 ? endTimeFrom(f.startTime ?? "09:00", minutos) : f.endTime,
    }));
  };

  const handleProfessional = (id: string) => {
    const prof = professionals.find((p) => p.id === id);
    setForm((f) => ({ ...f, professionalId: id, professionalName: prof?.name ?? "" }));
  };

  const salaEscolhida = rooms.find((r) => r.id === form.roomId);

  /**
   * Cadeira, sala e unidade num rótulo só — o MESMO do seletor.
   *
   * É o que apaga a linha "Este agendamento entra na unidade X": ela existia
   * porque o seletor mostrava a unidade e o resto da tela não. Dizendo a
   * unidade dentro do próprio rótulo, a frase vira repetição.
   *
   * `form.roomName` de reserva: é o que está gravado no agendamento, e é o
   * que sobra quando a cadeira saiu do catálogo depois.
   */
  const unidadeDaSala = unidades.find((u) => u.id === salaEscolhida?.unitId);
  /** O Club não vale em toda unidade; sem sala escolhida, decide o acesso da pessoa. */
  const temClub = recursos?.club !== false && unidadeDaSala?.clubAtivo !== false;

  const salaRotulo = salaEscolhida
    ? rotuloDeSala([
        salaEscolhida.chairName ?? salaEscolhida.name,
        salaEscolhida.roomName,
        salaEscolhida.unitName,
      ])
    : (form.roomName ?? null);

  const handleRoom = (id: string) => {
    const room = rooms.find((r) => r.id === id);
    setForm((f) => ({ ...f, roomId: id, roomName: room?.name ?? "" }));
  };

  // "Hoje" pela data local, não por `toISOString`, que usa UTC e faria a
  // agenda considerar o dia seguinte já passado depois das 21h no Brasil.
  const hojeLocal = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();
  const dataNoPassado = Boolean(form.date && form.date < hojeLocal);

  // Consulta que já estava ali quando a reserva foi feita segue editável.
  const mesmoLugar =
    !!appointment &&
    appointment.date === form.date &&
    appointment.startTime === form.startTime &&
    appointment.endTime === form.endTime &&
    appointment.roomId === form.roomId &&
    appointment.professionalId === form.professionalId;
  const reservaNoCaminho =
    mesmoLugar || dataNoPassado ? null : reservaDeOutraPessoa(form, blockedTimes);

  /**
   * Confere o paciente e devolve o que sobe junto do agendamento.
   *
   * Devolve `false` quando falta algo — existe separada porque DOIS botões
   * gravam (Salvar, e o Confirmar atendimento do registro retroativo), e a
   * regra em um só deixaria o outro passar sem telefone.
   */
  const conferirPaciente = (): NomeDoPacienteNovo | undefined | false => {
    if (!form.patientName?.trim()) {
      toast.error("Informe o nome do paciente");
      return false;
    }
    // Obrigatório ao CRIAR: é o momento em que dá para exigir sem atrapalhar
    // ninguém, e é o evento que depende dele (o Lead sai no ato).
    //
    // Editando, é oferta e não exigência: quem abriu um agendamento antigo só
    // para mudar o horário não pode ficar preso atrás de um campo que não
    // existia quando aquilo foi criado. Se digitou, tem de estar certo.
    if (faltaTelefone && !isEdit && !telefoneOk) {
      toast.error(
        "Informe o telefone do paciente novo — é ele que liga este agendamento ao anúncio na Meta.",
      );
      return false;
    }
    if (faltaTelefone && isEdit && telefoneNovo.trim() && !telefoneOk) {
      toast.error("Telefone incompleto. Corrija ou apague o campo para salvar.");
      return false;
    }
    // As partes só sobem quando o paciente vai nascer daqui: nos outros casos
    // a ficha já existe, e reescrever o nome dela a partir de um campo que
    // ninguém editou desfaria a separação que o cadastro já tem.
    // Sem telefone válido no conserto, sobe `undefined`: nada de ficha nova,
    // e o agendamento salva exatamente como estava.
    if (faltaTelefone) {
      return telefoneOk ? { ...partesDoNome, telefone: telefoneNovo } : undefined;
    }
    if (modoContato) return partesDoNome;
    return undefined;
  };

  const handleSave = () => {
    const nome = conferirPaciente();
    if (nome === false) return;
    onSave(form, { nome, indicadoPor: temClub ? (indicadoPor?.id ?? null) : null });
  };

  /**
   * Confirmar que o atendimento aconteceu — o gesto mais frequente do dia.
   *
   * Sai como variável porque aparece nos DOIS modos, em posições diferentes:
   * no modo leitura logo abaixo da data, no formulário no topo de tudo. Duas
   * cópias do mesmo JSX é como caminhos de gravação divergem — e este é um
   * caminho de gravação: ele chama `onSave` por conta própria.
   */
  const blocoConfirmar =
    isEdit || dataNoPassado ? (
      <ConfirmCompletion
        expectedRevenue={form.expectedRevenue ?? 0}
        actualRevenue={form.status === "completed" ? (form.actualRevenue ?? 0) : null}
        appointmentDate={form.date ?? localDateStr()}
        generateFinancial={form.generateFinancial ?? true}
        isPending={isSaving}
        appointmentId={appointment?.id}
        onConfirm={({
          valor,
          retornoEm,
          gerarCobranca,
          pagamentoRecebido,
          forma,
          parcelas,
          enviarRecibo,
          segundoPagamento,
        }) => {
          // Criando pelo registro retroativo, este é o botão que grava —
          // então a checagem do paciente tem de valer aqui também.
          const nome = conferirPaciente();
          if (nome === false) return;
          onSave(
            {
              ...form,
              status: "completed",
              actualRevenue: valor,
              generateFinancial: gerarCobranca,
            },
            { retornoEm, nome, pagamentoRecebido, forma, parcelas, enviarRecibo, segundoPagamento },
          );
        }}
      />
    ) : null;

  if (!open) return null;

  return (
    // Pop-up centralizado (antes era gaveta lateral): mesmo formulário é
    // aberto tanto pela Agenda quanto pelo chat, e no chat uma gaveta
    // lateral cobriria a conversa que se está lendo pra agendar.
    <div
      ref={areaRef}
      className="group/area fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
    >
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/30 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div
        className={cn(
          // Altura FIXA no celular, não só máxima (30/12): com só o teto, o
          // Safari do iPhone deixava o meio crescer com o conteúdo e não havia
          // o que rolar — a Lays não alcançava a data. Com a altura fechada,
          // o título e os botões ficam parados e só o meio rola.
          "relative flex h-[88svh] max-h-full w-full flex-col overflow-hidden rounded-3xl bg-white lg:h-auto lg:max-h-[90svh]",
          // A largura só cresce quando há resumo. Um modal de 880px com o lado
          // direito vazio é pior que o de 480px de sempre.
          resumo ? "max-w-[480px] lg:max-w-[880px]" : "max-w-[480px]",
        )}
        style={{ boxShadow: "var(--shadow-4)" }}
      >
        {/* Header */}
        <div
          className="flex shrink-0 items-center justify-between px-6 py-5 border-b group-data-[teclado]/area:py-2.5 border-border"
          style={{
            background:
              "linear-gradient(135deg,color-mix(in oklab, var(--pink) 6%, transparent) 0%,color-mix(in oklab, var(--coral) 4%, transparent) 100%)",
          }}
        >
          {/* O nome É o título. Antes eram dois: "Detalhes do Agendamento" em
            cima e o nome embaixo — e o nome aparecia mais duas vezes na coluna
            da direita. Quem abre o card já sabe que está num agendamento; o que
            ele quer saber é de quem. */}
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-foreground">
              {isEdit ? appointment?.patientName || "Agendamento" : "Novo Agendamento"}
            </h2>
            {editando && (
              <p className="mt-0.5 text-sm text-muted-foreground">Editando agendamento</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {isEdit && appointment?.id && (
              <button
                type="button"
                onClick={() => setConfirmandoExclusao(true)}
                aria-label="Excluir agendamento"
                title="Excluir agendamento"
                className="h-9 w-9 grid place-items-center rounded-xl text-muted-foreground hover:bg-danger-soft hover:text-danger transition-colors"
              >
                <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.75} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="h-9 w-9 grid place-items-center rounded-xl text-muted-foreground hover:bg-surface transition-colors"
            >
              <X className="h-5 w-5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
        <AlertDialog open={confirmandoExclusao} onOpenChange={setConfirmandoExclusao}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir este agendamento?</AlertDialogTitle>
              <AlertDialogDescription>
                {appointment?.patientName ? `${appointment.patientName}, ` : ""}
                {appointment?.date ? appointment.date.split("-").reverse().join("/") : ""}
                {appointment?.startTime ? ` às ${String(appointment.startTime).slice(0, 5)}` : ""}.
                Ele sai da agenda e os lembretes deixam de ser enviados. Não dá para desfazer.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={exclusao.isPending}>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                className="bg-danger text-white hover:bg-danger/90"
                disabled={exclusao.isPending}
                onClick={(e) => {
                  e.preventDefault();
                  exclusao.mutate();
                }}
              >
                {exclusao.isPending ? "Excluindo…" : "Excluir"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Corpo: o formulário e, quando há, o resumo do paciente.
            `min-h-0` nos dois é obrigatório — item de flex tem altura mínima
            automática, e sem isso a coluna mais alta estoura os 90dvh do modal
            em vez de rolar por dentro. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          {/* No celular quem rola é PRESO às quatro bordas do vão que sobra
              entre o título e os botões. Dependendo só do flex, a altura dele
              saía do cálculo do navegador, e no iPhone o conteúdo às vezes não
              tinha o que rolar. Preso, a altura é sempre a do vão. */}
          <div
            className={cn(
              "relative min-h-0 min-w-0 flex-1 lg:flex lg:flex-col",
              resumo && "lg:w-[480px] lg:flex-none",
            )}
          >
            <div
              data-rolagem
              className="absolute inset-0 touch-pan-y space-y-6 overflow-y-auto overflow-x-hidden overscroll-contain px-6 py-5 lg:static lg:min-h-0 lg:flex-1"
            >
              {/* Consulta ou compromisso — só ao criar pela Agenda. */}
              {!isEdit && onTrocarParaCompromisso && (
                <div className="flex gap-2">
                  <Button type="button" variant="premium" className="h-10 flex-1 rounded-full">
                    Consulta
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 flex-1 rounded-full"
                    onClick={onTrocarParaCompromisso}
                  >
                    Compromisso
                  </Button>
                </div>
              )}

              {origin && (
                <p className="rounded-xl bg-coral-soft px-3 py-2 text-xs leading-5 text-coral">
                  {origin}
                </p>
              )}

              {/* Data já passada num agendamento novo: é registro retroativo, e a
              tela precisa dizer que ninguém vai ser avisado disso. */}
              {!isEdit && dataNoPassado && (
                <p className="rounded-xl bg-surface px-3 py-2 text-xs leading-5 text-foreground-secondary">
                  Esta data já passou. O agendamento entra como registro — o paciente não recebe
                  confirmação nem lembretes.
                </p>
              )}

              {/* ── Ler, ou preencher ──────────────────────────────────────
              No modo leitura a data vem primeiro e a confirmação logo abaixo
              dela: "quinta-feira, 14:30, Pendente" e então "já aconteceu?" se
              leem como uma frase só. No formulário a confirmação fica no topo,
              onde sempre esteve — ali ela disputa com dezesseis campos, e
              perder essa disputa foi o motivo de ela ter subido. */}
              {modoLeitura ? (
                <>
                  <DetalheDoAgendamento
                    date={form.date ?? localDateStr()}
                    startTime={form.startTime ?? "09:00"}
                    endTime={form.endTime ?? "10:00"}
                    status={form.status ?? "pending"}
                    type={form.type ?? "consultation"}
                    procedureName={form.procedureName ?? ""}
                    professionalName={form.professionalName ?? ""}
                    salaRotulo={salaRotulo}
                    expectedRevenue={form.expectedRevenue ?? 0}
                    actualRevenue={form.actualRevenue ?? null}
                    notes={form.notes ?? ""}
                    notifications={appointment?.notifications}
                  />
                  {/* O que foi feito, ajustável aqui mesmo: procedimentos a mais e
                    as quantidades, antes (ou depois) de confirmar. */}
                  {appointment?.id &&
                    (ajustando === null ? (
                      <button
                        type="button"
                        onClick={() => setAjustando(form.procedures ?? [])}
                        className="flex h-9 w-full items-center justify-center rounded-xl border border-dashed border-border text-sm text-foreground-secondary transition-colors hover:border-pink/40 hover:text-pink"
                      >
                        Ajustar procedimentos e quantidades
                      </button>
                    ) : (
                      <div className="space-y-3 rounded-2xl border border-border px-4 py-3">
                        <ProcedimentosDoAgendamento
                          procedimentos={ajustando}
                          catalogo={procedures}
                          onChange={setAjustando}
                        />
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            className="h-9 flex-1 rounded-xl"
                            disabled={salvarAjuste.isPending}
                            onClick={() => setAjustando(null)}
                          >
                            Cancelar
                          </Button>
                          <Button
                            type="button"
                            variant="premium"
                            className="h-9 flex-1 rounded-xl"
                            disabled={salvarAjuste.isPending || ajustando.length === 0}
                            onClick={() => salvarAjuste.mutate(ajustando)}
                          >
                            {salvarAjuste.isPending ? "Salvando…" : "Salvar"}
                          </Button>
                        </div>
                      </div>
                    ))}
                  {blocoConfirmar}
                </>
              ) : (
                <>
                  {blocoConfirmar}

                  {/* Dados do paciente */}
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Paciente
                      </h3>
                      {/* Só editando e com ficha vinculada: sem ficha não há telefone
                  para mandar, e o servidor recusaria de qualquer jeito. */}
                      {isEdit && form.patientId && (
                        <button
                          type="button"
                          onClick={() => reenvio.mutate()}
                          disabled={reenvio.isPending}
                          title="Reenviar a conversão deste agendamento à Meta. Só funciona se ela tiver saído sem telefone nem e-mail — o servidor confere antes."
                          aria-label="Reenviar conversão à Meta"
                          className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-2xs text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:opacity-50"
                        >
                          <Send className="h-3 w-3" strokeWidth={1.75} />
                          {reenvio.isPending ? "Reenviando…" : "Reenviar à Meta"}
                        </button>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="patient" className="text-sm text-foreground-secondary">
                        Nome do paciente *
                      </Label>
                      {modoContato ? (
                        <>
                          {/* Campos de texto comuns, não o combobox: o nome que veio do
                      WhatsApp quase nunca é o nome da pessoa, e o que se quer
                      aqui é corrigir o que está escrito — não procurar alguém.
                      Separados porque é daqui que a ficha nasce, e a Meta
                      recebe nome e sobrenome como dois hashes distintos. */}
                          <div className="grid grid-cols-2 gap-2">
                            <Input
                              id="patient"
                              value={partesDoNome.primeiro}
                              onChange={(e) => mudarParte("primeiro", e.target.value)}
                              placeholder="Nome"
                              className="rounded-xl border-border"
                            />
                            <Input
                              id="patient-sobrenome"
                              aria-label="Sobrenome do paciente"
                              value={partesDoNome.sobrenome}
                              onChange={(e) => mudarParte("sobrenome", e.target.value)}
                              placeholder="Sobrenome"
                              className="rounded-xl border-border"
                            />
                          </div>
                          {/* `relative tap-44` porque o texto sozinho dá 16px de alvo,
                      bem abaixo do mínimo que o resto do app já respeita. */}
                          <button
                            type="button"
                            onClick={() => setBuscandoPaciente(true)}
                            className="relative tap-44 text-xs text-coral underline-offset-2 hover:underline"
                          >
                            Vincular a um paciente existente
                          </button>
                        </>
                      ) : (
                        <PatientCombobox
                          value={form.patientName ?? ""}
                          patientId={form.patientId}
                          onChange={({ id, name }) => {
                            setForm((f) => ({ ...f, patientId: id, patientName: name }));
                            // Sem ficha vinculada, o nome digitado vira as duas partes
                            // do bloco abaixo — já preenchidas, para quem agenda só
                            // corrigir onde a divisão automática errou.
                            if (!id) setPartesDoNome(dividirNome(name));
                          }}
                          className="rounded-xl border-border"
                        />
                      )}
                    </div>

                    {/* De onde veio o lead. Só quando dá para saber QUEM é: paciente com
                      ficha, ou um telefone válido (o do contato do chat ou o digitado
                      para a ficha nova). */}
                    {form.patientId || contact?.phone || telefoneOk ? (
                      <OrigemNoAgendamento
                        patientId={form.patientId}
                        phone={
                          form.patientId
                            ? null
                            : (contact?.phone ?? (telefoneOk ? telefoneNovo : null))
                        }
                      />
                    ) : (
                      // Sempre à vista: escondido até escolher o paciente, ninguém
                      // sabia que o campo existia.
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm text-foreground-secondary">Origem do lead</span>
                        <span className="text-xs text-muted-foreground">
                          Escolha o paciente primeiro
                        </span>
                      </div>
                    )}

                    {/* NÓS Club: a pergunta que a clínica faz no balcão.
                      Só ao criar — ver o comentário em `indicadoPor`. */}
                    {!isEdit && temClub && (
                      <div className="space-y-2 rounded-xl border border-border p-3">
                        <label className="flex items-center justify-between gap-3">
                          <span className="text-sm font-medium">
                            Veio por indicação do NÓS Club?
                          </span>
                          <Switch
                            checked={indicadoPor !== null}
                            onCheckedChange={(v: boolean) =>
                              setIndicadoPor(v ? { id: null, nome: "" } : null)
                            }
                          />
                        </label>
                        {indicadoPor !== null && (
                          <div className="space-y-1.5">
                            <Label className="text-xs text-foreground-secondary">
                              Quem indicou?
                            </Label>
                            <PatientCombobox
                              value={indicadoPor.nome}
                              patientId={indicadoPor.id ?? undefined}
                              onChange={({ id, name }) =>
                                setIndicadoPor({ id: id ?? null, nome: name })
                              }
                              className="rounded-xl border-border"
                            />
                            <p className="text-2xs text-muted-foreground">
                              A indicação fica pendente e se confirma sozinha quando este
                              atendimento for concluído.
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Paciente novo: a ficha nasce daqui, então os dados que a Meta
                usa para casar a conversão são pedidos AGORA — depois ninguém
                volta para completar. Fica em bloco destacado porque é a
                diferença entre o Lead contar e o Lead sumir. */}
                    {pacienteNovo && (
                      <div className="space-y-3 rounded-xl border border-coral/30 bg-coral-soft/40 p-3">
                        <p className="text-2xs font-semibold uppercase tracking-wider text-coral">
                          {isEdit ? "Este agendamento não tem ficha de paciente" : "Paciente novo"}
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1.5">
                            <Label
                              htmlFor="novo-nome"
                              className="text-xs text-foreground-secondary"
                            >
                              Nome
                            </Label>
                            <Input
                              id="novo-nome"
                              value={partesDoNome.primeiro}
                              onChange={(e) => mudarParte("primeiro", e.target.value)}
                              placeholder="Nome"
                              className="rounded-xl border-border bg-white"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label
                              htmlFor="novo-sobrenome"
                              className="text-xs text-foreground-secondary"
                            >
                              Sobrenome
                            </Label>
                            <Input
                              id="novo-sobrenome"
                              value={partesDoNome.sobrenome}
                              onChange={(e) => mudarParte("sobrenome", e.target.value)}
                              placeholder="Sobrenome"
                              className="rounded-xl border-border bg-white"
                            />
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <Label
                            htmlFor="novo-telefone"
                            className="text-xs text-foreground-secondary"
                          >
                            Telefone (WhatsApp){isEdit ? "" : " *"}
                          </Label>
                          <Input
                            id="novo-telefone"
                            type="tel"
                            inputMode="tel"
                            value={telefoneNovo}
                            onChange={(e) => setTelefoneNovo(e.target.value)}
                            placeholder="(48) 99999-9999"
                            aria-invalid={Boolean(telefoneNovo) && !telefoneOk}
                            className="rounded-xl border-border bg-white font-mono"
                          />
                          <p className="text-2xs leading-4 text-muted-foreground">
                            {telefoneNovo && !telefoneOk
                              ? "Número incompleto — faltam dígitos do DDD ou do número."
                              : isEdit
                                ? "Preencher agora cria a ficha deste paciente. O Lead deste agendamento já passou, mas a conversão de quando ele for concluído passa a ser reconhecida pela Meta."
                                : "Obrigatório: é por este número que a Meta reconhece o paciente como um Lead do seu anúncio, e é por ele que sai o lembrete da consulta."}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Modo contato SEM número na conversa. O nome já tem campos
                próprios acima, então aqui falta só o telefone — e ele falta
                mesmo: foi por este caminho que nasceu uma ficha sem telefone
                hoje, que é o bug que este campo existe para impedir. */}
                    {faltaTelefone && !pacienteNovo && (
                      <div className="space-y-1.5 rounded-xl border border-coral/30 bg-coral-soft/40 p-3">
                        <Label
                          htmlFor="contato-telefone"
                          className="text-xs text-foreground-secondary"
                        >
                          Telefone (WhatsApp){isEdit ? "" : " *"}
                        </Label>
                        <Input
                          id="contato-telefone"
                          type="tel"
                          inputMode="tel"
                          value={telefoneNovo}
                          onChange={(e) => setTelefoneNovo(e.target.value)}
                          placeholder="(48) 99999-9999"
                          aria-invalid={Boolean(telefoneNovo) && !telefoneOk}
                          className="rounded-xl border-border bg-white font-mono"
                        />
                        <p className="text-2xs leading-4 text-muted-foreground">
                          {telefoneNovo && !telefoneOk
                            ? "Número incompleto — faltam dígitos do DDD ou do número."
                            : "Esta conversa não tem número registrado. Sem ele, o paciente não recebe lembrete e o anúncio não recebe o Lead."}
                        </p>
                      </div>
                    )}

                    {/* Telefone do WhatsApp, só leitura. É o número da própria conversa,
                então já está correto — aparece para conferência porque é ele que
                vai para a Meta, e um número errado ali é um match perdido. */}
                    {!isEdit && contact?.phone && (
                      <div className="space-y-1.5 rounded-xl bg-surface px-3 py-2.5">
                        <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Telefone do WhatsApp
                        </p>
                        <p className="font-mono text-sm text-foreground">
                          {formatWhatsappNumber(contact.phone)}
                        </p>
                        <p className="text-2xs leading-4 text-muted-foreground">
                          Confira antes de salvar: é este número que será enviado à Meta.
                        </p>
                      </div>
                    )}
                    {form.notes?.trim() || abrirObs ? (
                      <div className="space-y-2">
                        <Label
                          htmlFor="notes_patient"
                          className="text-sm text-foreground-secondary"
                        >
                          Observações
                        </Label>
                        <Textarea
                          id="notes_patient"
                          placeholder="Observações sobre o paciente..."
                          rows={2}
                          value={form.notes}
                          onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                          className="rounded-xl border-border resize-none"
                        />
                      </div>
                    ) : (
                      /* `relative tap-44` pelo mesmo motivo do "Vincular a um
                   paciente existente" logo acima: texto solto dá 16px de alvo. */
                      <button
                        type="button"
                        onClick={() => setAbrirObs(true)}
                        className="relative tap-44 text-xs text-coral underline-offset-2 hover:underline"
                      >
                        + Adicionar observação
                      </button>
                    )}
                  </section>

                  {/* Dados do atendimento */}
                  <section className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Atendimento
                    </h3>
                    <ProcedimentosDoAgendamento
                      procedimentos={form.procedures ?? []}
                      catalogo={procedures}
                      onChange={mudarProcedimentos}
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label className="text-sm text-foreground-secondary">Tipo</Label>
                        <select
                          className="w-full text-sm border border-border rounded-xl px-3 py-2 text-foreground bg-white focus:outline-none focus:ring-2 focus:ring-pink/30"
                          value={form.type}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, type: e.target.value as AppointmentType }))
                          }
                        >
                          {TYPE_OPTIONS.map((t) => (
                            <option key={t} value={t}>
                              {TYPE_LABEL[t]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <Label className="text-sm text-foreground-secondary">Profissional</Label>
                        <Combobox
                          value={form.professionalId ?? ""}
                          onChange={handleProfessional}
                          options={professionals.map((p) => ({ value: p.id, label: p.name }))}
                          placeholder="Selecionar..."
                          searchPlaceholder="Buscar profissional..."
                          emptyText="Nenhum profissional encontrado"
                        />
                      </div>
                      <div className="col-span-2 space-y-2">
                        <Label className="text-sm text-foreground-secondary">Sala</Label>
                        <Combobox
                          value={form.roomId ?? ""}
                          onChange={handleRoom}
                          options={rooms.map((r) => ({
                            value: r.id,
                            // A unidade entra no rótulo: é ela que decide a unidade do
                            // agendamento, então precisa estar visível na hora de
                            // escolher — e não escondida no cadastro da cadeira.
                            //
                            // Pelas partes CRUAS, e não concatenando por cima de
                            // `r.name`: quando a sala se chama como a unidade, o nome
                            // saía "Cadeira · NÓS Florianópolis — NÓS Florianópolis".
                            label: rotuloDeSala([r.chairName ?? r.name, r.roomName, r.unitName]),
                          }))}
                          placeholder="Selecionar..."
                          searchPlaceholder="Buscar sala ou unidade..."
                          emptyText="Nenhuma sala encontrada"
                        />
                        {/* A frase "Este agendamento entra na unidade X" saiu daqui:
                    a unidade já está dentro do rótulo da sala, logo acima e
                    escolhida por quem preencheu. Dizê-la de novo embaixo é a
                    mesma informação ocupando duas linhas. */}
                      </div>
                    </div>
                  </section>

                  {/* Data e horário */}
                  <section className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Data e Horário
                    </h3>
                    {/* Duas colunas no celular, três a partir do tablet.
                Três lado a lado num telefone dá ~95px por campo, e aí duas
                coisas quebram: o Safari reserva uma largura mínima própria
                para `input[type=time]`, que então transborda por cima do
                campo vizinho (a coluna é `minmax(0,1fr)`, então ela não cede),
                e "Confirmado" aparece cortado como "Confirma". O `min-w-0`
                nas células e nos controles é o que autoriza encolher — sem
                ele, item de grade não vai abaixo do próprio conteúdo. */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      <div className="col-span-2 space-y-2 sm:col-span-3">
                        <Label className="text-sm text-foreground-secondary">Data</Label>
                        <Input
                          type="date"
                          value={form.date}
                          onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                          className="w-full min-w-0 rounded-xl border-border"
                        />
                      </div>
                      <div className="min-w-0 space-y-2">
                        <Label className="text-sm text-foreground-secondary">Início</Label>
                        <Input
                          type="time"
                          value={form.startTime}
                          onChange={(e) => mudarInicio(e.target.value)}
                          className="w-full min-w-0 rounded-xl border-border"
                        />
                      </div>
                      {/* Duração no lugar do horário de fim. O fim vira consequência,
                  não outro campo para preencher — e é isso que conserta o
                  problema antigo: mudar o início depois de escolher o
                  procedimento mantinha o fim velho, e a consulta encolhia ou
                  esticava sem ninguém ver. */}
                      <div className="min-w-0 space-y-2">
                        <Label className="text-sm text-foreground-secondary">Duração (min)</Label>
                        <select
                          className="w-full min-w-0 text-sm border border-border rounded-xl px-3 py-2 text-foreground bg-white focus:outline-none"
                          value={duracao}
                          onChange={(e) => mudarDuracao(Number(e.target.value))}
                        >
                          {opcoesDuracao.map((min) => (
                            <option key={min} value={min}>
                              {min}
                            </option>
                          ))}
                        </select>
                      </div>
                      {/* No celular o Status ocupa a linha inteira: é o rótulo mais
                  longo dos três e o único que perde sentido cortado. */}
                      <div className="col-span-2 min-w-0 space-y-2 sm:col-span-1">
                        <Label className="text-sm text-foreground-secondary">Status</Label>
                        <select
                          className="w-full min-w-0 text-sm border border-border rounded-xl px-3 py-2 text-foreground bg-white focus:outline-none"
                          value={form.status}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, status: e.target.value as AppointmentStatus }))
                          }
                        >
                          {/* Já concluído entra na lista só para o select ter o que
                      exibir — sem isso ele apareceria em branco. Não é uma
                      opção nova: quem ainda não concluiu não a vê. */}
                          {(form.status === "completed"
                            ? [...STATUS_OPTIONS, "completed" as AppointmentStatus]
                            : STATUS_OPTIONS
                          ).map((s) => (
                            <option key={s} value={s}>
                              {STATUS_LABEL[s]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </section>

                  {/* Avisos por WhatsApp, recolhida.
              Desceu para o fim porque é acompanhamento, não preenchimento —
              e agora começa fechada porque são três linhas que ninguém
              preenche: elas só contam se o Brevo mandou. Abertas, gastavam um
              terço da rolagem do formulário para dizer "pendente" três vezes. */}
                  {isEdit && (
                    <Recolhivel titulo="Avisos por WhatsApp">
                      <div className="rounded-xl border border-border divide-y divide-surface-muted px-3">
                        <AvisosDeWhatsapp notifications={appointment?.notifications} />
                      </div>
                    </Recolhivel>
                  )}
                </>
              )}

              {/* A seção Financeiro saiu daqui. O valor previsto continua vindo do
              procedimento escolhido (ver `handleProcedure`) e continua servindo
              de sugestão na confirmação — só não é mais um campo para preencher
              semanas antes de existir cobrança. O interruptor de recebimento foi
              junto, para dentro do ConfirmCompletion, onde a decisão cabe. */}
            </div>
          </div>

          {/* O resumo é o SEGUNDO no DOM e sobe por `order` no celular.
              Posto primeiro, o primeiro Tab do modal cairia em "Ver ficha" em
              vez do campo do paciente, e quem usa teclado tabularia por três
              links antes de conseguir editar.

              No celular ele fica em cima — foi o pedido — mas limitado a 38dvh
              com rolagem própria: assim o "Confirmar atendimento", que é o
              gesto mais frequente do dia, continua a uma rolagem curta em vez
              de ser empurrado uma tela inteira para baixo. */}
          {resumo && (
            <aside className="order-first min-h-0 max-h-[38svh] max-lg:group-data-[teclado]/area:hidden shrink-0 overflow-y-auto overscroll-contain border-b border-border bg-surface/50 p-4 lg:order-last lg:max-h-none lg:w-[400px] lg:border-b-0 lg:border-l lg:p-5">
              {resumo}
            </aside>
          )}
        </div>

        {/* Rodapé.
          No modo leitura nenhuma das duas ações grava: fechar e editar. Era
          "Cancelar / Salvar alterações" até para quem só abriu para olhar — e
          um "Salvar" num formulário que ninguém tocou convida a mexer no que
          já estava certo.

          Saindo da edição o botão da esquerda é "Voltar", não "Cancelar": ele
          devolve a leitura, não fecha o modal. Quem clicou em "Editar" sem
          querer perderia a tela inteira. */}
        {!modoLeitura && reservaNoCaminho && (
          <p
            role="status"
            className="shrink-0 border-t border-border bg-info-soft px-6 py-3 text-xs leading-5 text-foreground"
          >
            <span className="font-semibold">
              Cadeira reservada para{" "}
              {professionals.find((p) => p.id === reservaNoCaminho.professionalId)?.name ??
                "outra pessoa"}
            </span>{" "}
            ({rotuloDoPeriodo(reservaNoCaminho.startTime, reservaNoCaminho.endTime)}). Escolha outro
            horário ou outra sala.
          </p>
        )}
        <div className="flex shrink-0 gap-3 border-t border-border px-6 py-4 group-data-[teclado]/area:py-2.5">
          {modoLeitura ? (
            <>
              <Button variant="outline" onClick={onClose} className="flex-1 rounded-xl">
                Fechar
              </Button>
              <Button
                onClick={() => setEditando(true)}
                className="flex-1 rounded-xl text-white font-semibold"
                style={{ background: "var(--gradient-primary)" }}
              >
                Editar
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={() => (isEdit ? setEditando(false) : onClose())}
                className="flex-1 rounded-xl"
              >
                {isEdit ? "Voltar" : "Cancelar"}
              </Button>
              <Button
                onClick={handleSave}
                disabled={isSaving || !!reservaNoCaminho}
                className="flex-1 rounded-xl text-white font-semibold"
                style={{ background: "var(--gradient-primary)" }}
              >
                {isSaving ? "Salvando..." : isEdit ? "Salvar alterações" : "Salvar Agendamento"}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
