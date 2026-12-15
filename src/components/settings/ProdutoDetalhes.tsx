import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Tag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Segmentado } from "@/components/ui/segmentado";
import {
  criarOfertaDoProduto,
  detalheDoProduto,
  salvarDetalheDoProduto,
  type VarianteDoProduto,
} from "@/lib/produtos/produtos.functions";

type Aba = "ia" | "variacoes" | "ofertas";

// `k` é só a chave da linha na tela: os campos de preço não são controlados,
// e remover uma linha do meio não pode deslocar os valores.
type Linha = VarianteDoProduto & { k: number };
let proximaChave = 0;
const comChave = (v: VarianteDoProduto): Linha => ({ ...v, k: ++proximaChave });

const reais = (v: number | null) =>
  v === null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const numero = (t: string): number => {
  const s = t.replace(/\./g, "").replace(",", ".").trim();
  return Number.isFinite(Number(s)) ? Number(s) : 0;
};

const ESTADO: Record<string, string> = {
  rascunho: "Rascunho",
  teste: "Em teste",
  ligado: "Ativa",
  encerrada: "Encerrada",
};

/**
 * O que o produto é para a IA, as variações e as ofertas que o incluem
 * (16/12). Fica embaixo do cadastro do produto, com o seu próprio salvar:
 * o cadastro (nome, preço, duração) é o mesmo de sempre.
 */
export function ProdutoDetalhes({ id }: { id: string }) {
  const [aba, setAba] = useState<Aba>("ia");
  const qc = useQueryClient();
  const navigate = useNavigate();
  const buscar = useServerFn(detalheDoProduto);
  const salvar = useServerFn(salvarDetalheDoProduto);
  const criarOferta = useServerFn(criarOfertaDoProduto);
  const q = useQuery({
    queryKey: ["produto-detalhe", id],
    queryFn: () => buscar({ data: { id } }),
  });

  const [descricao, setDescricao] = useState("");
  const [comoEFeito, setComoEFeito] = useState("");
  const [cuidados, setCuidados] = useState("");
  const [perguntas, setPerguntas] = useState("");
  const [variantes, setVariantes] = useState<Linha[]>([]);

  useEffect(() => {
    if (!q.data) return;
    setDescricao(q.data.descricao);
    setComoEFeito(q.data.comoEFeito);
    setCuidados(q.data.cuidados);
    setPerguntas(q.data.perguntasFrequentes);
    setVariantes(q.data.variantes.map(comChave));
  }, [q.data]);

  const gravar = useMutation({
    mutationFn: () =>
      salvar({
        data: {
          id,
          descricao,
          comoEFeito,
          cuidados,
          perguntasFrequentes: perguntas,
          variantes: variantes.map(({ nome, preco, duracaoMinutos }) => ({
            nome,
            preco,
            duracaoMinutos,
          })),
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["produto-detalhe", id] });
      toast.success("Produto atualizado");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const nova = useMutation({
    mutationFn: () => criarOferta({ data: { id } }),
    onSuccess: (r) => navigate({ to: "/agente-ia/ofertas/$id", params: { id: r.id } }),
    onError: (e) => toast.error((e as Error).message),
  });

  const mudarVariante = (i: number, patch: Partial<VarianteDoProduto>) =>
    setVariantes((l) => l.map((v, j) => (j === i ? { ...v, ...patch } : v)));

  return (
    <section className="space-y-5 border-t border-border px-6 py-6">
      <Segmentado
        rotulo="Detalhes do produto"
        valor={aba}
        aoMudar={setAba}
        opcoes={[
          { id: "ia", rotulo: "Para a IA" },
          { id: "variacoes", rotulo: "Variações" },
          { id: "ofertas", rotulo: "Ofertas" },
        ]}
      />

      {q.isLoading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : q.error ? (
        <p className="text-sm text-danger">{(q.error as Error).message}</p>
      ) : aba === "ofertas" ? (
        <div className="space-y-3">
          {q.data?.ofertas.length ? (
            <ul className="space-y-2">
              {q.data.ofertas.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => navigate({ to: "/agente-ia/ofertas/$id", params: { id: o.id } })}
                    className="flex w-full items-center gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3 text-left shadow-1 hover:shadow-2"
                  >
                    <Tag className="h-4 w-4 shrink-0 text-coral" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{o.nome}</span>
                      <span className="block text-xs text-muted-foreground">
                        {ESTADO[o.estado] ?? o.estado}
                        {o.fim ? ` · até ${o.fim.split("-").reverse().join("/")}` : ""}
                      </span>
                    </span>
                    <span className="text-sm font-semibold tabular-nums">
                      {reais(o.precoVista)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Nenhuma oferta inclui este produto ainda.
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            className="gap-1.5"
            disabled={nova.isPending}
            onClick={() => nova.mutate()}
          >
            <Plus className="h-3.5 w-3.5" />
            Criar oferta deste produto
          </Button>
        </div>
      ) : (
        <>
          {aba === "ia" ? (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-muted-foreground">
                A assistente usa só o que estiver escrito aqui para explicar o procedimento. O que
                ficar em branco, ela diz que a equipe explica na avaliação.
              </p>
              <Campo rotulo="O que é">
                <Textarea
                  rows={3}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Em poucas frases, para quem nunca ouviu falar."
                />
              </Campo>
              <Campo rotulo="Como é feito">
                <Textarea
                  rows={3}
                  value={comoEFeito}
                  onChange={(e) => setComoEFeito(e.target.value)}
                  placeholder="Etapas, quantas sessões, quanto tempo leva, se dói."
                />
              </Campo>
              <Campo rotulo="Cuidados">
                <Textarea
                  rows={2}
                  value={cuidados}
                  onChange={(e) => setCuidados(e.target.value)}
                  placeholder="Antes e depois. Contraindicações."
                />
              </Campo>
              <Campo rotulo="Perguntas comuns">
                <Textarea
                  rows={3}
                  value={perguntas}
                  onChange={(e) => setPerguntas(e.target.value)}
                  placeholder="Ex.: Quanto tempo dura o resultado? Dura de 1 a 3 anos."
                />
              </Campo>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-muted-foreground">
                Para o mesmo procedimento em opções diferentes, cada uma com o seu preço. Ex.:
                limpeza + 1, 2, 3 ou 4 sessões de clareamento.
              </p>
              {variantes.map((v, i) => (
                <div key={v.k} className="grid gap-2 rounded-2xl bg-muted/40 p-3">
                  <Input
                    value={v.nome}
                    placeholder="Nome da variação"
                    onChange={(e) => mudarVariante(i, { nome: e.target.value })}
                  />
                  <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
                    <Input
                      inputMode="decimal"
                      placeholder="Preço (R$)"
                      defaultValue={v.preco || ""}
                      onChange={(e) => mudarVariante(i, { preco: numero(e.target.value) })}
                    />
                    <Input
                      inputMode="numeric"
                      placeholder="Duração (min)"
                      defaultValue={v.duracaoMinutos ?? ""}
                      onChange={(e) =>
                        mudarVariante(i, { duracaoMinutos: numero(e.target.value) || null })
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Remover variação"
                      onClick={() => setVariantes((l) => l.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1"
                onClick={() =>
                  setVariantes((l) => [
                    ...l,
                    comChave({ nome: "", preco: 0, duracaoMinutos: null }),
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Variação
              </Button>
            </div>
          )}
          <Button
            type="button"
            variant="premium"
            className="w-full"
            disabled={gravar.isPending}
            onClick={() => gravar.mutate()}
          >
            {gravar.isPending ? "Salvando..." : "Salvar detalhes"}
          </Button>
        </>
      )}
    </section>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label>{rotulo}</Label>
      {children}
    </div>
  );
}
