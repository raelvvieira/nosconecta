import { useEffect, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarDays,
  CircleDollarSign,
  Loader2,
  Megaphone,
  Stethoscope,
  StickyNote,
  Tag as TagIcon,
  UserPlus,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FotoDoContato } from "@/components/atendimentos/chat/FotoDoContato";
import { SeletorDeTags } from "@/components/tags/SeletorDeTags";
import { CardDeSugestoes } from "./CardDeSugestoes";
import { CardDaLeitura } from "./CardDaLeitura";
import {
  CardDeConsulta,
  CardDoPainel,
  LinhaDoPainel,
  NumeroDoPainel,
} from "@/components/painel/CardDoPainel";
import { useUnitSelection } from "@/lib/settings/unit-context";
import { formatBRL } from "@/lib/finance/format";
import { diaParaLer } from "@/lib/date";
import { formatWhatsappNumber } from "@/lib/atendimentos/phone";
import { montarPainel } from "@/lib/atendimentos/painelDoContato";
import { renomearPessoa } from "@/lib/atendimentos/atendimentos.functions";
import {
  createPatient,
  getPatientByCrmContact,
  getPatientDetail,
} from "@/lib/patients/patients.functions";
import { getProntuario } from "@/lib/patients/clinical-record.functions";
import { getRecentRecipients } from "@/lib/atendimentos/broadcast.functions";
import { addDealNote, getDealTimeline } from "@/lib/atendimentos/deals.functions";
import type { ConversationRow } from "@/lib/atendimentos/atendimentos.functions";
import { cn } from "@/lib/utils";

/**
 * O perfil de quem está do outro lado da conversa.
 *
 * ── O que ele resolve ────────────────────────────────────────────────────
 *
 * Quem atende via só nome, telefone e etapa, tudo espremido no cabeçalho. Para
 * saber se a pessoa tem consulta marcada, se deve alguma coisa ou se é alérgica
 * a algo, era preciso sair da conversa, ir em Pacientes e procurar. O
 * `ConversaDoPaciente` já tinha resolvido a direção contrária — trouxe o chat
 * para dentro da ficha; faltava o caminho de volta.
 *
 * ── Um paciente rende muito mais painel do que um lead ───────────────────
 *
 * E isso é a coisa certa. `montarPainel` decide o que existe; aqui só se
 * desenha. Seção sem conteúdo não é renderizada: na referência que originou
 * este painel metade das seções fica vazia com um "+" ao lado, e cada uma custa
 * uma linha de altura em toda conversa.
 *
 * ── Nenhuma consulta nova ────────────────────────────────────────────────
 *
 * `getPatientDetail` já devolve ficha, agenda, tratamento e financeiro numa
 * chamada; `getRecentRecipients` já sabe se o contato está na fila de um
 * disparo; as notas são as MESMAS que o `DealDetailSheet` do funil mostra,
 * porque `addDealNote` aceita a chave da conversa (`conv:<id>`) igual à do card.
 */
export function PainelDoContato({
  conversa,
  chaveDoDesfecho,
  chaveDasMensagens,
  onUsarSugestao,
  onArrastarSugestao,
  onFechar,
  className,
}: {
  conversa: ConversationRow;
  /** Chave da negociação — card do funil, ou `conv:<id>`. `null` = sem chave,
   *  e aí não há onde pendurar nota. */
  chaveDoDesfecho: string | null;
  /**
   * O id da última mensagem da conversa.
   *
   * Um escalar, e não a lista de mensagens: o painel não precisa delas, e
   * passar o array inteiro faria ele re-renderizar a cada busca da thread.
   * É o que mantém a sugestão presa à CONVERSA e não ao relógio.
   */
  chaveDasMensagens?: string | null;
  /** Põe o texto no composer, na posição do cursor. */
  onUsarSugestao?: (texto: string) => void;
  onArrastarSugestao?: (e: React.PointerEvent, texto: string) => void;
  onFechar?: () => void;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const buscarPaciente = useServerFn(getPatientByCrmContact);
  const buscarFicha = useServerFn(getPatientDetail);
  const buscarProntuario = useServerFn(getProntuario);
  const buscarCampanhas = useServerFn(getRecentRecipients);
  const buscarNotas = useServerFn(getDealTimeline);
  const criarPaciente = useServerFn(createPatient);
  const escreverNota = useServerFn(addDealNote);
  const { selectedUnitId, units } = useUnitSelection();
  // Vendo "todas as unidades", criar ficha exige dizer em qual.
  const [unidadeEscolhida, setUnidadeEscolhida] = useState("");
  const unidadesAtivas = units.filter((u) => u.active);
  const precisaEscolherUnidade = !selectedUnitId && unidadesAtivas.length > 1;

  const contactId = conversa.contactId;
  const nome = conversa.contactName ?? conversa.phone ?? "Contato";

  const vinculo = useQuery({
    queryKey: ["patient-by-crm-contact", contactId, conversa.phone ?? null],
    queryFn: () =>
      buscarPaciente({ data: { crmContactId: contactId ?? "", phone: conversa.phone ?? null } }),
    enabled: Boolean(contactId || conversa.phone),
    staleTime: 60_000,
  });
  const patientId = vinculo.data?.id ?? null;

  const ficha = useQuery({
    queryKey: ["patient-detail", patientId],
    queryFn: () => buscarFicha({ data: { patientId: patientId! } }),
    enabled: Boolean(patientId),
    staleTime: 30_000,
  });

  // Só depois de saber que é paciente: é a consulta mais pesada do painel e a
  // que menos gente abre.
  const prontuario = useQuery({
    queryKey: ["prontuario", patientId],
    queryFn: () => buscarProntuario({ data: { patientId: patientId! } }),
    enabled: Boolean(patientId),
    staleTime: 60_000,
  });

  const campanhas = useQuery({
    queryKey: ["broadcast-recent-recipients"],
    queryFn: () => buscarCampanhas(),
    staleTime: 60_000,
  });

  const notas = useQuery({
    queryKey: ["deal-timeline", chaveDoDesfecho],
    queryFn: () => buscarNotas({ data: { itemId: chaveDoDesfecho! } }),
    enabled: Boolean(chaveDoDesfecho),
    staleTime: 15_000,
  });

  const [rascunho, setRascunho] = useState("");

  const salvarNota = useMutation({
    mutationFn: () => escreverNota({ data: { itemId: chaveDoDesfecho!, body: rascunho } }),
    onSuccess: () => {
      setRascunho("");
      queryClient.invalidateQueries({ queryKey: ["deal-timeline", chaveDoDesfecho] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Idempotente por `crm_contact_id`: a mesma composição que a Agenda usa em
  // `useSaveAppointment`, então clicar duas vezes reencontra em vez de duplicar.
  const criarFicha = useMutation({
    mutationFn: () =>
      criarPaciente({
        data: {
          name: nome,
          phone: conversa.phone ? formatWhatsappNumber(conversa.phone) : undefined,
          crmContactId: contactId ?? undefined,
          unitId: selectedUnitId ?? (unidadeEscolhida || undefined),
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["patient-by-crm-contact"] });
      queryClient.invalidateQueries({ queryKey: ["contatos-com-paciente"] });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      toast.success("Ficha criada — o painel já mostra o paciente.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const painel = montarPainel({
    contato: { nome: conversa.contactName, telefone: conversa.phone },
    paciente: ficha.data ?? null,
    prontuario: prontuario.data ?? null,
    campanha: contactId
      ? ((campanhas.data ?? []).find((r) => r.contactId === contactId) ?? null)
      : null,
  });

  const carregando = vinculo.isPending || (Boolean(patientId) && ficha.isPending);
  const observacoes = (notas.data ?? []).filter((e) => e.kind === "note").slice(0, 3);

  return (
    <div className={cn("flex min-h-0 flex-col bg-surface", className)}>
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-white/70 px-5 py-4">
        <h2 className="text-base font-semibold">Perfil</h2>
        {onFechar && (
          <button
            type="button"
            onClick={onFechar}
            className="press grid h-8 w-8 place-items-center rounded-xl text-muted-foreground hover:bg-muted"
            aria-label="Fechar painel"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </header>

      <div className="custom-scroll min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-clip p-4">
        {/* ── Atraso ────────────────────────────────────────────────────────
            Uma faixa, não um card: é a única informação do painel que muda o
            que se escreve na frase seguinte, e precisa ser lida sem rolar.
            A alergia, que é contexto clínico, fica lá embaixo no prontuário. */}
        {painel.atraso !== null && (
          <p className="flex items-center gap-2 rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">
            <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={2} />
            <span>
              <strong>{formatBRL(painel.atraso)}</strong> em atraso
            </span>
          </p>
        )}

        {/* ── Identidade ──────────────────────────────────────────────────── */}
        {/* O card de sugestões vem logo DEPOIS dela, mais abaixo: saber quem é
            a pessoa vem antes de saber o que dizer a ela. */}
        <section className="surface-card p-5">
          <div className="flex items-center gap-3.5">
            <FotoDoContato
              nome={nome}
              url={conversa.avatarUrl}
              className="h-14 w-14 shrink-0 bg-coral-soft text-coral"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold">{nome}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {painel.ehPaciente ? "Paciente da clínica" : "Contato do WhatsApp"}
              </p>
            </div>
          </div>

          {painel.ehPaciente && patientId ? (
            <Button asChild variant="outline" size="sm" className="mt-4 w-full">
              <Link to="/pacientes/$patientId" params={{ patientId }}>
                <UserRound className="h-4 w-4" /> Ver ficha completa
              </Link>
            </Button>
          ) : (
            contactId && (
              <>
                {precisaEscolherUnidade && (
                  <div className="mt-4">
                    <Select value={unidadeEscolhida} onValueChange={setUnidadeEscolhida}>
                      <SelectTrigger className="h-9 w-full text-xs">
                        <SelectValue placeholder="Em qual unidade?" />
                      </SelectTrigger>
                      <SelectContent>
                        {unidadesAtivas.map((u) => (
                          <SelectItem key={u.id} value={u.id}>
                            {u.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <Button
                  variant="premium"
                  size="sm"
                  className="mt-4 w-full"
                  disabled={criarFicha.isPending || (precisaEscolherUnidade && !unidadeEscolhida)}
                  onClick={() => criarFicha.mutate()}
                >
                  {criarFicha.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <UserPlus className="h-4 w-4" />
                  )}
                  Criar ficha de paciente
                </Button>
                <p className="mt-2 text-2xs leading-4 text-muted-foreground">
                  Liga esta conversa a um cadastro — é o que abre agenda, prontuário e financeiro
                  para esta pessoa.
                </p>
              </>
            )
          )}
        </section>

        {carregando && (
          <div className="flex justify-center py-3">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        )}

        {/* ── O que dizer agora ─────────────────────────────────────────────
            O único card do painel que pede ação — todo o resto é fato sobre a
            pessoa. Por isso fica no alto, logo abaixo de quem ela é. */}
        {onUsarSugestao && (
          <CardDeSugestoes
            conversationId={conversa.id}
            chaveDasMensagens={chaveDasMensagens ?? null}
            onUsar={onUsarSugestao}
            onArrastar={onArrastarSugestao}
          />
        )}

        {/* ── Leitura ──────────────────────────────────────────────────────
            O que a IA entendeu da conversa, com a prova de cada coisa. Some
            quando a conversa ainda não foi lida. */}
        <CardDaLeitura telefone={conversa.phone ?? null} />

        {/* ── Dados ────────────────────────────────────────────────────────── */}
        <CardDoPainel
          icone={UserRound}
          titulo="Dados"
          recolhivel
          chave="dados"
          resumo={painel.dados.find((d) => d.rotulo === "Telefone")?.valor ?? undefined}
        >
          <div className="divide-y divide-border">
            <NomeEditavel nome={nome} patientId={patientId} crmContactId={contactId ?? null} />
            {painel.dados.map((d) => (
              <LinhaDoPainel key={d.rotulo} rotulo={d.rotulo} valor={d.valor} />
            ))}
          </div>
        </CardDoPainel>

        {/* ── Agenda ───────────────────────────────────────────────────────── */}
        {painel.agenda && (
          <CardDoPainel
            icone={CalendarDays}
            titulo="Agenda"
            recolhivel
            chave="agenda"
            resumo={
              painel.agenda.proxima
                ? `Próxima ${diaParaLer(painel.agenda.proxima.date)} · ${painel.agenda.proxima.time}`
                : painel.agenda.ultima
                  ? `Última ${diaParaLer(painel.agenda.ultima.date)}`
                  : "Nenhuma consulta"
            }
          >
            {!painel.agenda.proxima && !painel.agenda.ultima ? (
              <p className="text-sm text-muted-foreground">Nenhuma consulta registrada.</p>
            ) : (
              <div className="grid gap-3">
                {painel.agenda.proxima && (
                  <CardDeConsulta rotulo="Próxima" c={painel.agenda.proxima} destaque />
                )}
                {painel.agenda.ultima && (
                  <CardDeConsulta rotulo="Última" c={painel.agenda.ultima} />
                )}
              </div>
            )}
          </CardDoPainel>
        )}

        {/* ── Tratamento ───────────────────────────────────────────────────── */}
        {painel.tratamento && (
          <CardDoPainel
            icone={Stethoscope}
            titulo="Tratamento"
            recolhivel
            chave="tratamento"
            resumo={`${painel.tratamento.feitas} de ${painel.tratamento.total} sessões`}
          >
            <p className="text-sm font-medium">{painel.tratamento.nome}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {painel.tratamento.feitas} de {painel.tratamento.total} sessões
            </p>
            <div
              className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuenow={painel.tratamento.feitas}
              aria-valuemin={0}
              aria-valuemax={painel.tratamento.total}
              aria-label="Sessões concluídas"
            >
              <div
                className="h-full rounded-full bg-gradient-primary"
                style={{
                  width: `${(painel.tratamento.feitas / painel.tratamento.total) * 100}%`,
                }}
              />
            </div>
          </CardDoPainel>
        )}

        {/* ── Financeiro ───────────────────────────────────────────────────── */}
        {painel.financeiro && (
          <CardDoPainel
            icone={CircleDollarSign}
            titulo="Financeiro"
            recolhivel
            chave="financeiro"
            resumo={
              (painel.financeiro.atraso ?? 0) > 0 ? (
                <span className="font-medium text-danger">
                  {formatBRL(painel.financeiro.atraso ?? 0)} em atraso
                </span>
              ) : (painel.financeiro.aReceber ?? 0) > 0 ? (
                `${formatBRL(painel.financeiro.aReceber ?? 0)} a receber`
              ) : painel.financeiro.atraso === null &&
                painel.financeiro.aReceber === null &&
                painel.financeiro.pago === null ? undefined : (
                "Em dia"
              )
            }
          >
            <div className="grid grid-cols-3 gap-3">
              <NumeroDoPainel
                rotulo="Em atraso"
                valor={
                  painel.financeiro.atraso === null ? null : formatBRL(painel.financeiro.atraso)
                }
                tom="atraso"
              />
              <NumeroDoPainel
                rotulo="A receber"
                valor={
                  painel.financeiro.aReceber === null ? null : formatBRL(painel.financeiro.aReceber)
                }
              />
              <NumeroDoPainel
                rotulo="Já pago"
                valor={painel.financeiro.pago === null ? null : formatBRL(painel.financeiro.pago)}
              />
            </div>
          </CardDoPainel>
        )}

        {/* ── Tags ─────────────────────────────────────────────────────────── */}
        <CardDoPainel icone={TagIcon} titulo="Tags" recolhivel chave="tags">
          <SeletorDeTags
            alvo={patientId ? { patientId } : { crmContactId: contactId ?? null }}
            vazio="Adicionar tag"
          />
        </CardDoPainel>

        {/* ── Campanhas ────────────────────────────────────────────────────── */}
        {painel.campanha && (
          <CardDoPainel
            icone={Megaphone}
            titulo="Campanhas"
            recolhivel
            chave="campanhas"
            resumo={painel.campanha.naFila ? "Na fila de disparo" : "Recebeu disparo"}
          >
            <p className="text-sm">
              {painel.campanha.naFila ? (
                <>
                  Na fila para receber um disparo em{" "}
                  <strong>{quando(painel.campanha.quando)}</strong>.
                </>
              ) : (
                <>
                  Recebeu um disparo em <strong>{quando(painel.campanha.quando)}</strong>.
                </>
              )}
            </p>
          </CardDoPainel>
        )}

        {/* ── Notas ────────────────────────────────────────────────────────
            As MESMAS do funil: `addDealNote` aceita a chave da conversa igual
            à do card, então quem escreve aqui e quem abre o card do funil leem
            a mesma coisa. Duas listas de observação da mesma pessoa seria pior
            que nenhuma. */}
        {chaveDoDesfecho && (
          <CardDoPainel
            icone={StickyNote}
            titulo="Notas"
            recolhivel
            chave="notas"
            resumo={
              observacoes.length
                ? `${observacoes.length} nota${observacoes.length === 1 ? "" : "s"}`
                : "Nenhuma"
            }
          >
            {observacoes.length > 0 && (
              <ul className="mb-3 grid gap-2">
                {observacoes.map((n) => (
                  <li key={n.id} className="rounded-xl bg-muted/60 px-3.5 py-2.5">
                    <p className="whitespace-pre-wrap text-sm leading-5">{n.body}</p>
                    <p className="mt-1 text-2xs text-muted-foreground">{quando(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
            <Textarea
              value={rascunho}
              onChange={(e) => setRascunho(e.target.value)}
              rows={2}
              className="resize-none bg-white"
              placeholder="Anotar algo sobre esta pessoa"
            />
            <div className="mt-2 flex justify-end">
              <Button
                variant="outline"
                size="sm"
                disabled={!rascunho.trim() || salvarNota.isPending}
                onClick={() => salvarNota.mutate()}
              >
                {salvarNota.isPending && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                Salvar nota
              </Button>
            </div>
          </CardDoPainel>
        )}

        {/* ── Prontuário ───────────────────────────────────────────────────── */}
        {painel.prontuario && (
          <CardDoPainel
            icone={Stethoscope}
            titulo="Prontuário"
            recolhivel
            chave="prontuario"
            resumo={
              painel.prontuario.alergias ? (
                <span className="inline-flex items-center gap-1 font-medium text-warning">
                  <AlertTriangle className="h-3 w-3" strokeWidth={2} /> Alergias registradas
                </span>
              ) : painel.prontuario.ultimaEvolucao ? (
                `Evolução ${quando(painel.prontuario.ultimaEvolucao.quando)}`
              ) : undefined
            }
            acao={
              patientId && (
                <Link
                  to="/pacientes/$patientId"
                  params={{ patientId }}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Abrir
                </Link>
              )
            }
          >
            {painel.prontuario.alergias && (
              <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                <span className="text-foreground">{painel.prontuario.alergias}</span>
              </p>
            )}
            {painel.prontuario.ultimaEvolucao && (
              <div className={cn(painel.prontuario.alergias && "mt-3")}>
                <p className="text-2xs uppercase tracking-wide text-muted-foreground">
                  Última evolução
                </p>
                <p className="mt-1 text-sm leading-5">{painel.prontuario.ultimaEvolucao.texto}</p>
                <p className="mt-1 text-2xs text-muted-foreground">
                  {quando(painel.prontuario.ultimaEvolucao.quando)}
                  {painel.prontuario.ultimaEvolucao.profissional &&
                    ` · ${painel.prontuario.ultimaEvolucao.profissional}`}
                </p>
              </div>
            )}
          </CardDoPainel>
        )}
      </div>
    </div>
  );
}

function quando(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * O nome, editável ali mesmo (11/12). Clica, digita e pronto: salva ao sair do
 * campo ou no Enter. Esc desfaz. Com ficha, muda o nome do paciente; sem
 * ficha, o nome que a clínica deu ao contato.
 */
function NomeEditavel({
  nome,
  patientId,
  crmContactId,
}: {
  nome: string;
  patientId: string | null;
  crmContactId: string | null;
}) {
  const queryClient = useQueryClient();
  const renomear = useServerFn(renomearPessoa);
  const [texto, setTexto] = useState(nome);
  const [salvo, setSalvo] = useState(nome);
  useEffect(() => {
    setTexto(nome);
    setSalvo(nome);
  }, [nome]);
  const m = useMutation({
    mutationFn: (novo: string) => renomear({ data: { nome: novo, patientId, crmContactId } }),
    onSuccess: (_r, novo) => {
      setSalvo(novo);
      toast.success("Nome salvo.");
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      queryClient.invalidateQueries({ queryKey: ["patient-detail"] });
    },
    onError: (e: Error) => {
      setTexto(salvo);
      toast.error(e.message);
    },
  });
  const salvar = () => {
    const novo = texto.replace(/\s+/g, " ").trim();
    if (!novo) return setTexto(salvo);
    if (novo === salvo || m.isPending) return;
    m.mutate(novo);
  };
  return (
    <label className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span className="shrink-0 text-xs text-muted-foreground">Nome</span>
      <input
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={salvar}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setTexto(salvo);
            requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
          }
        }}
        aria-label="Nome da pessoa"
        title="Clique para editar"
        className="min-w-0 flex-1 rounded-md bg-transparent px-1.5 py-0.5 text-right text-foreground outline-none transition-colors hover:bg-muted/60 focus:bg-muted/60 focus:ring-1 focus:ring-ring/40"
      />
    </label>
  );
}
