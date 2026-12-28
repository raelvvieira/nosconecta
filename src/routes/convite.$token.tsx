import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Lock, Phone, ShieldAlert, User } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { NIVEIS } from "@/lib/auth/niveis-de-acesso";
import { ESPECIALIDADES } from "@/lib/settings/especialidades";
import { cn } from "@/lib/utils";
import { salvarMeuPerfil } from "@/lib/locacao/locacao.functions";
import { CONSELHOS, montarRegistro } from "@/lib/locacao/regras";
import { convitePublico, criarContaDoConvite } from "@/lib/settings/pessoal.functions";
import { motivoDaConta } from "@/lib/auth/erro-do-convite";

/**
 * A página do convite.
 *
 * ── Por que ela substitui o cadastro aberto ──────────────────────────────
 *
 * Antes qualquer pessoa com o endereço `/cadastro-equipe` criava uma conta e
 * entrava numa fila de aprovação, onde um administrador escolhia o nível. Dois
 * passos, e o primeiro aberto para o mundo.
 *
 * Agora o nível é escolhido ANTES, por quem convida, e viaja dentro do link.
 * Quem abre preenche só o que é dela — nome, telefone, senha e em que unidades
 * atende — e já entra no nível certo. Decisão da clínica em 20/10.
 *
 * Rota pública, como `/auth`: sem loader autenticado, e fora do
 * `MembershipGate` (ver a lista de isenções lá).
 */
export const Route = createFileRoute("/convite/$token")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Convite · NÓS Conecta" },
      { name: "description", content: "Aceite seu convite de acesso à equipe da NÓS Conecta." },
      { property: "og:title", content: "Convite · NÓS Conecta" },
      {
        property: "og:description",
        content: "Aceite seu convite de acesso à equipe da NÓS Conecta.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ConvitePage,
});

function ConvitePage() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const buscar = useServerFn(convitePublico);
  const criarConta = useServerFn(criarContaDoConvite);

  const convite = useQuery({
    queryKey: ["convite", token],
    queryFn: () => buscar({ data: { token } }),
    retry: false,
  });

  const [nome, setNome] = useState("");
  const [sobrenome, setSobrenome] = useState("");
  const [email, setEmail] = useState("");
  const [telefone, setTelefone] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [unidades, setUnidades] = useState<string[]>([]);
  // A ficha clínica, preenchida pela própria pessoa. Decisão da clínica em
  // 20/10: CRO, especialidades e cor são dados DELA. A comissão não entra
  // aqui — é combinação comercial, e quem define é quem administra.
  const [atende, setAtende] = useState(false);
  const [profissao, setProfissao] = useState("");
  const [conselho, setConselho] = useState<string>("CRO");
  const [outroConselho, setOutroConselho] = useState("");
  const [registro, setRegistro] = useState("");
  const [avisos, setAvisos] = useState(false);
  const doPerfil = useServerFn(salvarMeuPerfil);
  const [cro, setCro] = useState("");
  const [especialidades, setEspecialidades] = useState<string[]>([]);
  const [cor, setCor] = useState("#8B5CF6");
  const [salvando, setSalvando] = useState(false);
  // O e-mail já tem conta e a senha digitada não é a dela: mostra o caminho
  // do "esqueci a senha" em vez de um beco sem saída.
  const [contaExistente, setContaExistente] = useState(false);
  const [marcouAtende, setMarcouAtende] = useState(false);

  const nivel = NIVEIS.find((n) => n.valor === convite.data?.nivel);

  // Convite de Dentista chega com "atendo pacientes" já marcado — é o que o
  // nível quer dizer. Quem administra também pode atender (é o caso da Dra.
  // Mariane), então a chave existe para todos e começa desligada nos outros.
  // `marcouAtende` guarda se a pessoa já mexeu, para a resposta do convite
  // chegando depois não desfazer a escolha dela.
  if (
    !marcouAtende &&
    (convite.data?.nivel === "dentist" || convite.data?.nivel === "socia") &&
    !atende
  ) {
    setMarcouAtende(true);
    setAtende(true);
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const nomeCompleto = `${nome.trim()} ${sobrenome.trim()}`.trim();
    if (!nomeCompleto) return toast.error("Preencha seu nome.");
    if (senha.length < 8) return toast.error("A senha precisa ter pelo menos 8 caracteres.");
    if (senha !== confirmacao) return toast.error("As senhas não conferem.");
    if (!unidades.length && convite.data?.nivel !== "admin") {
      return toast.error("Escolha ao menos uma unidade.");
    }

    setSalvando(true);

    // Voltou pelo link de "esqueci a senha": já está entrada como ela mesma.
    // A senha digitada vira a senha nova, e o convite é aceito na sequência.
    const { data: atual } = await supabase.auth.getSession();
    if (atual.session?.user?.email?.toLowerCase() === email.trim().toLowerCase()) {
      const { error: erroSenha } = await supabase.auth.updateUser({ password: senha });
      if (erroSenha) {
        setSalvando(false);
        toast.error(
          motivoDaConta(erroSenha) === "senha_fraca"
            ? "Esta senha é muito comum ou foi exposta. Escolha uma senha mais forte e repita nos dois campos."
            : "Não deu para gravar a senha nova. Tente de novo.",
        );
        return;
      }
      await aceitar();
      return;
    }

    // A conta nasce no servidor, já confirmada — o link do convite é a prova
    // de quem ela é (ver `criarContaDoConvite`). Daqui ela entra e aceita na
    // mesma tela: terminar o formulário é o que libera o acesso.
    let criada: Awaited<ReturnType<typeof criarConta>>;
    try {
      criada = await criarConta({
        data: { token, email, senha, nome: nomeCompleto, telefone },
      });
    } catch (erro) {
      setSalvando(false);
      toast.error(erro instanceof Error ? erro.message : "Não foi possível criar sua conta.");
      return;
    }
    // O e-mail já tem conta — o caso da Dra. Mariane, em 23/10: conta de
    // setembro, sem acesso à clínica. Não se cria outra, e o convite não
    // troca a senha de uma conta que já foi usada (seria tomar a conta de
    // alguém com um link). A prova é a própria senha: se a digitada abre a
    // conta, o convite é aceito nela. Se não abre, ela redefine.
    if (!criada.ok && criada.motivo === "email_em_uso") {
      const { error: erroEntrar } = await supabase.auth.signInWithPassword({
        email,
        password: senha,
      });
      if (!erroEntrar) {
        await aceitar();
        return;
      }
      setSalvando(false);
      setContaExistente(true);
      return;
    }
    if (!criada.ok) {
      setSalvando(false);
      toast.error(
        criada.motivo === "convite_invalido"
          ? "Este convite não vale mais. Peça um novo."
          : criada.motivo === "senha_fraca"
            ? "Esta senha é muito comum ou foi exposta. Escolha uma senha mais forte e repita nos dois campos."
            : "Não foi possível criar sua conta. Tente novamente.",
      );
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
    if (error) {
      setSalvando(false);
      toast.error(
        "Sua conta foi criada, mas não deu para entrar. Tente entrar com e-mail e senha.",
      );
      return;
    }

    await aceitar();
  }

  async function aceitar() {
    const nomeCompleto = `${nome.trim()} ${sobrenome.trim()}`.trim();
    // Direto na função do banco: ela é `SECURITY DEFINER` e é o único caminho
    // por onde nasce um acesso já ativo e com nível. O nível vem do convite,
    // lido lá dentro — nada do que esta tela manda escolhe isso.
    // `as any` na chamada: `types.ts` é gerado pelo Lovable e só conhece a
    // função depois que a migration rodar lá. Mesmo escape que o resto do
    // projeto usa para tabela e coluna novas.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: r, error } = await (supabase as any).rpc("aceitar_convite", {
      _token: token,
      _nome: nomeCompleto,
      _telefone: telefone,
      _unidades: unidades,
      _atende: convite.data?.nivel === "tenant" ? false : atende,
      _cro: cro,
      _especialidades: especialidades,
      _cor: cor,
    });
    setSalvando(false);

    const resposta = (r ?? {}) as { ok?: boolean; motivo?: string; pendente?: boolean };
    if (error || !resposta.ok) {
      toast.error(
        resposta.motivo === "ja_tem_acesso"
          ? "Esta conta já tem acesso à clínica."
          : resposta.motivo === "convite_invalido"
            ? "Este convite não vale mais. Peça um novo."
            : "Não foi possível concluir. Tente novamente.",
      );
      return;
    }
    toast.success(
      resposta.pendente
        ? "Cadastro enviado! A clínica vai aprovar o seu acesso."
        : "Pronto! Seu acesso já está liberado.",
    );
    if (convite.data?.nivel === "tenant") {
      // Atividade e registro são opcionais; se falhar, o acesso já está feito.
      const registroCompleto = montarRegistro(
        conselho === "OUTRO" ? outroConselho : conselho,
        registro,
      );
      if (profissao.trim() || registroCompleto || avisos)
        await doPerfil({ data: { profissao, registro: registroCompleto, avisos } }).catch(
          () => null,
        );
      navigate({ to: "/minhas-locacoes", replace: true });
      return;
    }
    navigate({ to: "/inicio", replace: true });
  }

  if (convite.isPending) {
    return (
      <Moldura>
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <p className="mt-3 text-sm text-muted-foreground">Verificando o convite…</p>
      </Moldura>
    );
  }

  if (!convite.data?.ok) {
    return (
      <Moldura>
        <ShieldAlert className="h-7 w-7 text-destructive" />
        <h1 className="mt-3 text-lg font-semibold">Convite inválido ou vencido</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Convites valem por 7 dias e servem para uma pessoa só. Peça um link novo para quem
          administra a clínica.
        </p>
      </Moldura>
    );
  }

  return (
    <div className="min-h-dvh w-full bg-surface-subtle px-4 py-10">
      <div className="mx-auto w-full max-w-[460px]">
        <div className="mb-7 flex flex-col items-center text-center">
          <span
            className="marca-nos w-[140px] text-foreground"
            role="img"
            aria-label="NÓS Conecta"
          />
          <h1 className="mt-3 text-xl font-semibold">
            {convite.data.convidadoNome
              ? `Olá, ${convite.data.convidadoNome.split(" ")[0]}!`
              : "Bem-vindo à NÓS"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Seu acesso já está definido como <strong>{nivel?.rotulo}</strong>. {nivel?.resumo}
          </p>
        </div>

        <form className="surface-card space-y-4 p-6" onSubmit={enviar}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="nome">Nome</Label>
              <Input
                id="nome"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                required
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="sobrenome">Sobrenome</Label>
              <Input
                id="sobrenome"
                value={sobrenome}
                onChange={(e) => setSobrenome(e.target.value)}
                className="mt-1"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="email">E-mail</Label>
            <div className="relative mt-1">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setContaExistente(false);
                }}
                required
                className="pl-9"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="telefone">Telefone</Label>
            <div className="relative mt-1">
              <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="telefone"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                placeholder="(48) 99999-0000"
                className="pl-9"
              />
            </div>
          </div>

          {convite.data.nivel === "admin" ? null : (
            <div>
              <Label>
                {convite.data.nivel === "tenant"
                  ? "Em qual unidade você vai alugar?"
                  : "Onde você atende"}
              </Label>
              <div className="mt-2 space-y-2">
                {convite.data.unidades.map((u) => (
                  <label key={u.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">{u.nome}</span>
                    <Switch
                      checked={unidades.includes(u.id)}
                      onCheckedChange={(v) =>
                        setUnidades((atual) =>
                          // Locatário fica em UMA unidade; os demais, em quantas quiserem.
                          convite.data?.nivel === "tenant"
                            ? v
                              ? [u.id]
                              : []
                            : v
                              ? [...new Set([...atual, u.id])]
                              : atual.filter((x) => x !== u.id),
                        )
                      }
                    />
                  </label>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {convite.data.nivel === "tenant"
                  ? "Escolha a unidade onde vai usar as salas."
                  : "Pode marcar mais de uma. Dá para mudar depois com quem administra."}
              </p>
            </div>
          )}

          {convite.data.nivel === "tenant" ? (
            <div className="rounded-xl border border-border p-3">
              <p className="text-sm font-medium">Sua atividade (opcional)</p>
              <div className="mt-3 space-y-3">
                <div>
                  <Label htmlFor="profissao">Profissão ou área</Label>
                  <Input
                    id="profissao"
                    list="profissoes"
                    value={profissao}
                    onChange={(e) => setProfissao(e.target.value)}
                    placeholder="Ex.: Dentista, Esteticista, Biomédica…"
                    className="mt-1"
                    maxLength={80}
                  />
                  <datalist id="profissoes">
                    {[
                      "Dentista",
                      "Esteticista",
                      "Biomédico(a)",
                      "Médico(a)",
                      "Fisioterapeuta",
                      "Enfermeiro(a)",
                      "Nutricionista",
                      "Psicólogo(a)",
                    ].map((o) => (
                      <option key={o} value={o} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <Label htmlFor="registro-prof">Registro profissional (se tiver)</Label>
                  <div className="mt-1 flex gap-2">
                    <select
                      value={conselho}
                      onChange={(e) => setConselho(e.target.value)}
                      aria-label="Conselho"
                      className="h-10 w-28 shrink-0 rounded-xl border border-border bg-background px-2 text-sm"
                    >
                      {CONSELHOS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                      <option value="OUTRO">Outro…</option>
                    </select>
                    {conselho === "OUTRO" && (
                      <Input
                        value={outroConselho}
                        onChange={(e) => setOutroConselho(e.target.value)}
                        placeholder="Sigla"
                        aria-label="Sigla do conselho"
                        className="w-24 shrink-0"
                        maxLength={12}
                      />
                    )}
                    <Input
                      id="registro-prof"
                      value={registro}
                      onChange={(e) => setRegistro(e.target.value)}
                      placeholder="Número (ex.: SC 12345)"
                      className="min-w-0 flex-1"
                      maxLength={40}
                    />
                  </div>
                </div>
                <div className="rounded-lg bg-muted/60 p-3">
                  <label className="flex items-start justify-between gap-3 text-sm font-medium">
                    <span>Enviar confirmação de agendamento aos meus pacientes</span>
                    <Switch checked={avisos} onCheckedChange={(v) => setAvisos(v === true)} />
                  </label>
                  <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                    Quando uma reserva com paciente for confirmada, ele recebe um aviso automático.
                    A mensagem sai do WhatsApp do consultório e informa que quem vai atender é você.
                    Isso aumenta a taxa de comparecimento. Você pode deixar desligado.
                  </p>
                </div>
              </div>
            </div>
          ) : null}
          {convite.data.nivel === "tenant" ? null : (
            <div className="rounded-xl border border-border p-3">
              <label className="flex items-center justify-between gap-3 text-sm font-medium">
                Atendo pacientes
                <Switch
                  checked={atende}
                  onCheckedChange={(v) => {
                    setMarcouAtende(true);
                    setAtende(v === true);
                  }}
                />
              </label>
              <p className="mt-1 text-xs text-muted-foreground">
                Ligue se você vai aparecer na agenda como profissional. Quem só usa o sistema deixa
                desligado.
              </p>

              {atende ? (
                <div className="mt-4 space-y-4 border-t border-border pt-4">
                  <div>
                    <Label htmlFor="cro">Registro profissional</Label>
                    <Input
                      id="cro"
                      value={cro}
                      onChange={(e) => setCro(e.target.value)}
                      placeholder="Ex.: CRO-SC 12345"
                      className="mt-1"
                    />
                  </div>

                  <div>
                    <Label>Especialidades</Label>
                    <p className="mt-0.5 text-xs text-muted-foreground">Pode marcar mais de uma.</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {ESPECIALIDADES.map((e) => {
                        const marcada = especialidades.includes(e);
                        return (
                          <button
                            key={e}
                            type="button"
                            onClick={() =>
                              setEspecialidades((atual) =>
                                marcada ? atual.filter((x) => x !== e) : [...atual, e],
                              )
                            }
                            className={cn(
                              "rounded-full border px-3 py-1.5 text-xs transition-colors",
                              marcada
                                ? "border-transparent bg-foreground text-white"
                                : "border-border bg-white text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {e}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="cor">Sua cor na agenda</Label>
                    <Input
                      id="cor"
                      type="color"
                      value={cor}
                      onChange={(e) => setCor(e.target.value)}
                      className="mt-1 h-10 w-20 p-1"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="senha">Senha</Label>
              <div className="relative mt-1">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="senha"
                  type="password"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  required
                  className="pl-9"
                />
              </div>
            </div>
            <div>
              <Label htmlFor="confirmacao">Repita a senha</Label>
              <Input
                id="confirmacao"
                type="password"
                value={confirmacao}
                onChange={(e) => setConfirmacao(e.target.value)}
                required
                className="mt-1"
              />
            </div>
          </div>

          {contaExistente && (
            <div className="rounded-xl bg-warning-soft px-4 py-3 text-xs leading-5 text-warning">
              <p className="font-medium">Este e-mail já tem uma conta.</p>
              <p className="mt-1">
                Digite a senha que você já usa nela e envie de novo. Não lembra? Mandamos um link
                para criar uma senha nova — ele traz você de volta para este convite.
              </p>
              <button
                type="button"
                className="mt-2 font-semibold underline underline-offset-2"
                onClick={async () => {
                  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
                    redirectTo: window.location.href,
                  });
                  if (error) toast.error("Não deu para mandar o link agora. Tente de novo.");
                  else toast.success(`Link enviado para ${email.trim()}.`);
                }}
              >
                Esqueci a senha
              </button>
            </div>
          )}

          <Button type="submit" variant="premium" className="w-full" disabled={salvando}>
            {salvando ? "Criando seu acesso…" : "Criar meu acesso"}
          </Button>
        </form>
      </div>
    </div>
  );
}

function Moldura({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh w-full place-items-center bg-surface-subtle px-4">
      <div className="surface-card flex w-full max-w-[420px] flex-col items-center p-8 text-center">
        {children}
      </div>
    </div>
  );
}
