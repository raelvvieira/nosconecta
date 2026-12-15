import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageSquareQuote } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  decidirAtualizacao,
  listarAtualizacoes,
  type AtualizacaoDoProduto,
  type CampoDoProduto,
} from "@/lib/produtos/atualizacoes.functions";

const ROTULO: Record<CampoDoProduto, string> = {
  preco: "Preço",
  descricao: "O que é",
  como_e_feito: "Como é feito",
  cuidados: "Cuidados",
  perguntas_frequentes: "Perguntas comuns",
};

const reais = (t: string | null) => {
  const n = Number(t);
  return t && Number.isFinite(n)
    ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "—";
};

/**
 * O que a IA percebeu nas conversas da equipe sobre os produtos (16/12). Só
 * aparece quando há aviso: um cartão no topo da lista de procedimentos e, ao
 * abrir, cada sugestão com Aceitar, editar e aceitar, ou Descartar.
 */
export function AtualizacoesDosProdutos({ aoMudar }: { aoMudar: () => void }) {
  const qc = useQueryClient();
  const [aberta, setAberta] = useState(false);
  const buscar = useServerFn(listarAtualizacoes);
  const q = useQuery({ queryKey: ["atualizacoes-de-produtos"], queryFn: () => buscar() });
  const lista = q.data ?? [];
  if (!lista.length) return null;

  return (
    <>
      <section className="surface-card mt-4 flex flex-wrap items-center gap-3 border-coral/30 p-4 sm:p-5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-coral-soft text-coral">
          <MessageSquareQuote className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            {lista.length === 1
              ? "1 atualização vinda das conversas"
              : `${lista.length} atualizações vindas das conversas`}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            A equipe explicou um procedimento ou deu um preço que o cadastro não tem.
          </p>
        </div>
        <Button variant="premium" onClick={() => setAberta(true)}>
          Revisar
        </Button>
      </section>

      <Sheet open={aberta} onOpenChange={setAberta}>
        <SheetContent className="w-full overflow-y-auto p-0 sm:max-w-[600px]">
          <SheetHeader className="border-b border-border px-6 py-5 text-left">
            <SheetTitle>Atualizações dos produtos</SheetTitle>
            <SheetDescription>
              Tirado do que a equipe escreveu aos pacientes. Nada muda até você aceitar.
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-3 px-6 py-6">
            {lista.map((a) => (
              <Cartao
                key={a.id}
                a={a}
                aoDecidir={() => {
                  qc.invalidateQueries({ queryKey: ["atualizacoes-de-produtos"] });
                  aoMudar();
                }}
              />
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function Cartao({ a, aoDecidir }: { a: AtualizacaoDoProduto; aoDecidir: () => void }) {
  const decidir = useServerFn(decidirAtualizacao);
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(a.valorSugerido);
  const preco = a.campo === "preco";

  const m = useMutation({
    mutationFn: (acao: "aceitar" | "descartar") =>
      decidir({ data: { id: a.id, acao, valor: editando ? valor : undefined } }),
    onSuccess: (_r, acao) => {
      toast.success(acao === "aceitar" ? "Produto atualizado" : "Descartado");
      aoDecidir();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <article className="rounded-2xl border border-border/70 bg-card p-4 shadow-1">
      <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
        {ROTULO[a.campo]}
      </p>
      <h3 className="mt-0.5 text-sm font-semibold">{a.produto}</h3>

      <blockquote className="mt-3 border-l-2 border-coral/50 pl-3 text-xs italic leading-relaxed text-muted-foreground">
        “{a.evidencia}”
      </blockquote>

      <div className="mt-3 grid gap-2 text-sm">
        <div>
          <p className="text-2xs text-muted-foreground">Hoje no cadastro</p>
          <p className="whitespace-pre-line">
            {preco ? reais(a.valorAtual) : a.valorAtual || "— nada escrito"}
          </p>
        </div>
        <div>
          <p className="text-2xs text-muted-foreground">Sugestão</p>
          {editando ? (
            preco ? (
              <Input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
            ) : (
              <Textarea rows={5} value={valor} onChange={(e) => setValor(e.target.value)} />
            )
          ) : (
            <p className="whitespace-pre-line font-medium">
              {preco ? reais(a.valorSugerido) : a.valorSugerido}
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={m.isPending}
          onClick={() => m.mutate("descartar")}
        >
          Descartar
        </Button>
        {!editando && (
          <Button variant="outline" size="sm" onClick={() => setEditando(true)}>
            Editar
          </Button>
        )}
        <Button
          variant="premium"
          size="sm"
          disabled={m.isPending}
          onClick={() => m.mutate("aceitar")}
        >
          {m.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Aceitar"}
        </Button>
      </div>
    </article>
  );
}
