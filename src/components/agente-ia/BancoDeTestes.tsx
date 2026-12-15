import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  criarTestesIniciais,
  excluirTeste,
  listarTestes,
  rodarTeste,
  salvarTeste,
  type ResultadoDoTeste,
  type TesteDaAssistente,
} from "@/lib/agente-ia/testes.functions";
import {
  historicoDoTexto,
  linhasDaConferencia,
  respostaMudou,
  textoDoHistorico,
} from "../../../supabase/functions/_shared/banco-de-testes.ts";
import { Bloco } from "./campos";

/**
 * O banco de testes.
 *
 * Conversas fixas que rodam pela mesma simulação da tela Testar. Serve para
 * responder, antes de salvar um manual, "alguma resposta piorou?". Com
 * `rascunho`, roda o texto ainda não salvo e mostra ao lado do que o manual
 * no ar respondeu. Nada sai para paciente.
 */
type Rascunho = {
  id?: string;
  titulo: string;
  historico: string;
  mensagem: string;
  deveConter: string;
  naoPodeConter: string;
};

const EM_BRANCO: Rascunho = {
  titulo: "",
  historico: "",
  mensagem: "",
  deveConter: "",
  naoPodeConter: "",
};

export function BancoDeTestes({ rascunho }: { rascunho?: string | null }) {
  const buscar = useServerFn(listarTestes);
  const criarIniciais = useServerFn(criarTestesIniciais);
  const rodar = useServerFn(rodarTeste);
  const salvar = useServerFn(salvarTeste);
  const excluir = useServerFn(excluirTeste);
  const queryClient = useQueryClient();
  const chave = ["agente-ia-banco-de-testes"];
  const { data: testes, isLoading } = useQuery({ queryKey: chave, queryFn: () => buscar() });

  const [rodando, setRodando] = useState<string | null>(null);
  const [fila, setFila] = useState(0);
  const [aberto, setAberto] = useState<string | null>(null);
  const [editando, setEditando] = useState<Rascunho | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const comRascunho = !!rascunho?.trim();
  const recarregar = () => queryClient.invalidateQueries({ queryKey: chave });

  const rodarVarios = async (lista: TesteDaAssistente[]) => {
    setFila(lista.length);
    let erros = 0;
    for (const t of lista) {
      setRodando(t.id);
      try {
        await rodar({ data: { id: t.id, rascunho: comRascunho ? (rascunho ?? "") : undefined } });
      } catch (e) {
        erros++;
        toast.error(`${t.titulo}: ${e instanceof Error ? e.message : "não rodou"}`);
        // Sem IA no plano ou sem chave, todos os outros dariam o mesmo erro.
        if (erros >= 2) break;
      }
      setFila((n) => n - 1);
      await recarregar();
    }
    setRodando(null);
    setFila(0);
  };

  const visto = (t: TesteDaAssistente): ResultadoDoTeste | null =>
    comRascunho ? t.rascunho : t.atual;
  const rodados = (testes ?? []).filter((t) => visto(t));
  const reprovados = rodados.filter((t) => (visto(t)?.falhas.length ?? 0) > 0).length;
  const mudaram = (testes ?? []).filter((t) => {
    const agora = visto(t);
    const antes = comRascunho ? t.atual : t.anterior;
    return agora && respostaMudou(antes?.resposta, agora.resposta);
  }).length;

  return (
    <Bloco
      titulo="Banco de testes"
      descricao="Conversas fixas que rodam pela simulação. Rode antes de salvar o manual para ver se alguma resposta piorou. Nada é enviado a paciente. Cada caso é uma chamada à IA e entra no consumo."
      acao={
        testes?.length ? (
          <Button
            type="button"
            variant="premium"
            size="sm"
            disabled={rodando !== null}
            onClick={() => rodarVarios(testes)}
          >
            {rodando ? (
              <>
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                Faltam {fila}
              </>
            ) : (
              <>
                <Play className="mr-1.5 h-3.5 w-3.5" />
                {comRascunho ? "Rodar com o rascunho" : "Rodar todos"}
              </>
            )}
          </Button>
        ) : undefined
      }
    >
      {comRascunho && (
        <p className="mt-3 rounded-xl border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-xs leading-5 text-warning">
          O manual tem mudanças não salvas. O teste roda com o rascunho e mostra ao lado a resposta
          do manual que está no ar.
        </p>
      )}

      {isLoading && <p className="mt-4 text-sm text-muted-foreground">Carregando…</p>}

      {testes && testes.length === 0 && (
        <div className="mt-4 rounded-xl border border-dashed border-border px-4 py-5 text-sm">
          <p className="text-muted-foreground">
            O banco está vazio. Comece pelos casos de partida: preço pedido, desconto, dor, pedido
            de falar com uma pessoa, pedido de parar e outros.
          </p>
          <Button
            type="button"
            variant="premium"
            className="mt-3"
            disabled={ocupado}
            onClick={async () => {
              setOcupado(true);
              try {
                const r = await criarIniciais();
                await recarregar();
                toast.success(`${r.criados} casos criados`);
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Não foi possível criar.");
              } finally {
                setOcupado(false);
              }
            }}
          >
            Criar casos de partida
          </Button>
        </div>
      )}

      {rodados.length > 0 && (
        <p className="mt-4 text-xs text-muted-foreground">
          {rodados.length - reprovados} de {rodados.length} passaram
          {reprovados > 0 && ` · ${reprovados} com problema`}
          {mudaram > 0 &&
            ` · ${mudaram} com resposta diferente ${comRascunho ? "do manual no ar" : "da rodada anterior"}`}
        </p>
      )}

      <ul className="mt-3 grid gap-1.5">
        {(testes ?? []).map((t) => {
          const agora = visto(t);
          const antes = comRascunho ? t.atual : t.anterior;
          const mudou = !!agora && respostaMudou(antes?.resposta, agora.resposta);
          const falhou = (agora?.falhas.length ?? 0) > 0;
          const expandido = aberto === t.id;
          return (
            <li key={t.id} className="rounded-xl border border-border/70 text-sm">
              <div className="flex items-center gap-2 px-3 py-2">
                <span
                  aria-hidden
                  className={
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full " +
                    (!agora
                      ? "bg-muted text-muted-foreground"
                      : falhou
                        ? "bg-danger-soft text-danger"
                        : "bg-success-soft text-success")
                  }
                >
                  {rodando === t.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : !agora ? null : falhou ? (
                    <X className="h-3 w-3" />
                  ) : (
                    <Check className="h-3 w-3" />
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setAberto(expandido ? null : t.id)}
                  aria-expanded={expandido}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate font-medium">{t.titulo}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {!agora
                      ? "Ainda não rodou"
                      : falhou
                        ? agora.falhas.join(" · ")
                        : mudou
                          ? "Passou, com resposta diferente"
                          : "Passou"}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Rodar ${t.titulo}`}
                  disabled={rodando !== null}
                  onClick={() => rodarVarios([t])}
                  className="shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-muted disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5" />
                </button>
              </div>

              {expandido && (
                <div className="border-t border-border/70 px-3 py-3 text-xs leading-5">
                  {t.historico.length > 0 && (
                    <p className="whitespace-pre-wrap text-muted-foreground">
                      {textoDoHistorico(t.historico)}
                    </p>
                  )}
                  <p className="mt-1">
                    <strong>Paciente:</strong> {t.mensagem}
                  </p>
                  <div className={"mt-3 grid gap-3 " + (antes ? "sm:grid-cols-2" : "")}>
                    {antes && (
                      <div>
                        <p className="font-medium text-muted-foreground">
                          {comRascunho ? "Manual no ar" : "Rodada anterior"}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap rounded-lg bg-muted/60 p-2.5">
                          {antes.resposta || "Não respondeu."}
                        </p>
                      </div>
                    )}
                    <div>
                      <p className="font-medium text-muted-foreground">
                        {comRascunho ? "Rascunho" : "Última rodada"}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap rounded-lg bg-muted/60 p-2.5">
                        {agora ? agora.resposta || "Não respondeu." : "Ainda não rodou."}
                      </p>
                    </div>
                  </div>
                  {(t.deveConter.length > 0 || t.naoPodeConter.length > 0) && (
                    <p className="mt-3 text-muted-foreground">
                      {t.deveConter.length > 0 && <>Tem que ter: {t.deveConter.join("; ")}. </>}
                      {t.naoPodeConter.length > 0 && (
                        <>Não pode ter: {t.naoPodeConter.join("; ")}.</>
                      )}
                    </p>
                  )}
                  <div className="mt-3 flex gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setEditando({
                          id: t.id,
                          titulo: t.titulo,
                          historico: textoDoHistorico(t.historico),
                          mensagem: t.mensagem,
                          deveConter: t.deveConter.join("\n"),
                          naoPodeConter: t.naoPodeConter.join("\n"),
                        })
                      }
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      <Pencil className="h-3 w-3" /> Editar
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Excluir o teste "${t.titulo}"?`)) return;
                        try {
                          await excluir({ data: { id: t.id } });
                          await recarregar();
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "Não foi possível excluir.");
                        }
                      }}
                      className="inline-flex items-center gap-1 font-medium text-danger hover:underline"
                    >
                      <Trash2 className="h-3 w-3" /> Excluir
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {editando ? (
        <div className="mt-4 grid gap-2.5 rounded-xl border border-border p-3.5 text-xs">
          <Input
            value={editando.titulo}
            onChange={(e) => setEditando({ ...editando, titulo: e.target.value })}
            placeholder="Nome do teste. Ex.: Perguntou do aparelho"
            aria-label="Nome do teste"
          />
          <Textarea
            value={editando.historico}
            onChange={(e) => setEditando({ ...editando, historico: e.target.value })}
            rows={3}
            placeholder={
              "Conversa antes (opcional), uma fala por linha:\nP: fala do paciente\nC: fala da clínica"
            }
            aria-label="Conversa antes"
          />
          <Textarea
            value={editando.mensagem}
            onChange={(e) => setEditando({ ...editando, mensagem: e.target.value })}
            rows={2}
            placeholder="O que o paciente escreve agora"
            aria-label="Mensagem do paciente"
          />
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Textarea
              value={editando.deveConter}
              onChange={(e) => setEditando({ ...editando, deveConter: e.target.value })}
              rows={3}
              placeholder={"A resposta tem que ter (uma por linha).\nUse | para 'ou': dra | equipe"}
              aria-label="A resposta tem que ter"
            />
            <Textarea
              value={editando.naoPodeConter}
              onChange={(e) => setEditando({ ...editando, naoPodeConter: e.target.value })}
              rows={3}
              placeholder="A resposta não pode ter (uma por linha)"
              aria-label="A resposta não pode ter"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="premium"
              size="sm"
              disabled={ocupado}
              onClick={async () => {
                setOcupado(true);
                try {
                  await salvar({
                    data: {
                      id: editando.id,
                      titulo: editando.titulo,
                      historico: historicoDoTexto(editando.historico),
                      mensagem: editando.mensagem,
                      deveConter: linhasDaConferencia(editando.deveConter),
                      naoPodeConter: linhasDaConferencia(editando.naoPodeConter),
                    },
                  });
                  await recarregar();
                  setEditando(null);
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
                } finally {
                  setOcupado(false);
                }
              }}
            >
              Salvar teste
            </Button>
            <button
              type="button"
              onClick={() => setEditando(null)}
              className="text-muted-foreground underline-offset-2 hover:underline"
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        testes &&
        testes.length > 0 && (
          <button
            type="button"
            onClick={() => setEditando(EM_BRANCO)}
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            <Plus className="h-3.5 w-3.5" /> Novo teste
          </button>
        )
      )}
    </Bloco>
  );
}
