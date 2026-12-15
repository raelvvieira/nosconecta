import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  decidirSugestao,
  gerarSugestoesDaFaxina,
  sugestoesDaFaxina,
  type SugestaoDaFaxina,
} from "@/lib/produtos/faxina.functions";
import { cn } from "@/lib/utils";

const reais = (v: number) =>
  v > 0 ? v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "sem preço";

const TIPO: Record<SugestaoDaFaxina["tipo"], { rotulo: string; cor: string }> = {
  juntar: { rotulo: "Juntar em variações", cor: "bg-coral-soft text-coral" },
  repetido: { rotulo: "Repetido", cor: "bg-warning-soft text-warning" },
  sem_preco: { rotulo: "Sem preço", cor: "bg-muted text-muted-foreground" },
};

/**
 * A faxina dos produtos (16/12): um cartão no topo da lista de
 * procedimentos e, ao abrir, as sugestões para aprovar uma a uma. Nada é
 * apagado: o que sai é desativado, e o histórico continua.
 */
export function FaxinaDeProdutos({ aoMudar }: { aoMudar: () => void }) {
  const qc = useQueryClient();
  const [aberta, setAberta] = useState(false);
  const buscar = useServerFn(sugestoesDaFaxina);
  const gerar = useServerFn(gerarSugestoesDaFaxina);
  const q = useQuery({ queryKey: ["faxina-de-produtos"], queryFn: () => buscar() });
  const lista = q.data ?? [];

  const rodar = useMutation({
    mutationFn: () => gerar(),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["faxina-de-produtos"] });
      if (r.avisoDaIa) toast.info(r.avisoDaIa);
      toast.success(r.total ? `${r.total} sugestões para revisar` : "Nada para organizar agora");
      if (r.total) setAberta(true);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <>
      <section className="surface-card mt-4 flex flex-wrap items-center gap-3 p-4 sm:p-5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-coral-soft text-coral">
          <Wand2 className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Organizar produtos</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {lista.length
              ? `${lista.length} sugestões esperando você: repetidos, sem preço e opções que viram variações.`
              : "A IA procura repetidos, itens sem preço e opções que deveriam ser variações de um produto só."}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="gap-1.5"
            disabled={rodar.isPending}
            onClick={() => rodar.mutate()}
          >
            {rodar.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {rodar.isPending ? "Analisando…" : lista.length ? "Analisar de novo" : "Analisar"}
          </Button>
          {lista.length > 0 && (
            <Button variant="premium" onClick={() => setAberta(true)}>
              Revisar
            </Button>
          )}
        </div>
      </section>

      <Sheet open={aberta} onOpenChange={setAberta}>
        <SheetContent className="w-full overflow-y-auto p-0 sm:max-w-[600px]">
          <SheetHeader className="border-b border-border px-6 py-5 text-left">
            <SheetTitle>Organizar produtos</SheetTitle>
            <SheetDescription>
              Aprove uma a uma. Nada é apagado: o que sai é desativado, e a agenda e o financeiro
              continuam com o histórico.
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-3 px-6 py-6">
            {q.isLoading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : !lista.length ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                Tudo revisado por aqui.
              </p>
            ) : (
              lista.map((s) => (
                <Sugestao
                  key={s.id}
                  s={s}
                  aoDecidir={() => {
                    qc.invalidateQueries({ queryKey: ["faxina-de-produtos"] });
                    aoMudar();
                  }}
                />
              ))
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function Sugestao({ s, aoDecidir }: { s: SugestaoDaFaxina; aoDecidir: () => void }) {
  const decidir = useServerFn(decidirSugestao);
  const [nome, setNome] = useState(s.nome ?? "");
  const [variacoes, setVariacoes] = useState<Record<string, string>>({});
  useEffect(() => {
    setNome(s.nome ?? "");
    setVariacoes(Object.fromEntries(s.itens.map((i) => [i.id, i.variacao])));
  }, [s]);
  const porId = new Map(s.produtos.map((p) => [p.id, p]));

  const m = useMutation({
    mutationFn: (acao: "aplicar" | "descartar") =>
      decidir({
        data: {
          id: s.id,
          acao,
          nome,
          itens: s.itens.map((i) => ({ id: i.id, variacao: variacoes[i.id] ?? i.variacao })),
        },
      }),
    onSuccess: (_r, acao) => {
      toast.success(acao === "aplicar" ? "Aplicado" : "Descartado");
      aoDecidir();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const usos = (id: string) => {
    const n = porId.get(id)?.usos ?? 0;
    return n ? `usado ${n}×` : "nunca usado";
  };

  return (
    <article className="rounded-2xl border border-border/70 bg-card p-4 shadow-1">
      <div className="flex items-start gap-2">
        <span
          className={cn("shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium", TIPO[s.tipo].cor)}
        >
          {TIPO[s.tipo].rotulo}
        </span>
        {s.quemSugeriu === "ia" && (
          <span className="text-2xs text-muted-foreground">sugerido pela IA</span>
        )}
      </div>
      <h3 className="mt-2 text-sm font-semibold">{s.titulo}</h3>
      {s.motivo && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{s.motivo}</p>}

      {s.tipo === "juntar" ? (
        <div className="mt-3 space-y-2">
          <label className="block text-2xs font-medium text-muted-foreground">
            Nome do produto
            <Input className="mt-1" value={nome} onChange={(e) => setNome(e.target.value)} />
          </label>
          <p className="pt-1 text-2xs font-medium text-muted-foreground">Variações</p>
          {s.itens.map((i) => {
            const p = porId.get(i.id);
            return (
              <div key={i.id} className="rounded-xl bg-muted/40 p-2.5">
                <div className="grid grid-cols-[1fr_auto] items-center gap-2">
                  <Input
                    value={variacoes[i.id] ?? i.variacao}
                    onChange={(e) => setVariacoes((v) => ({ ...v, [i.id]: e.target.value }))}
                  />
                  <span className="text-sm font-semibold tabular-nums">{reais(p?.preco ?? 0)}</span>
                </div>
                <p className="mt-1 truncate text-2xs text-muted-foreground">
                  era "{p?.nome ?? "?"}" · {usos(i.id)}
                  {i.id === s.manterId ? " · este cadastro fica" : ""}
                </p>
              </div>
            );
          })}
        </div>
      ) : (
        <ul className="mt-3 space-y-1.5">
          {s.produtos.map((p) => {
            const fica = p.id === s.manterId;
            return (
              <li
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate">
                  {p.nome}
                  <span className="text-2xs text-muted-foreground"> · {usos(p.id)}</span>
                </span>
                <span className="shrink-0 text-xs">
                  <span className="tabular-nums">{reais(p.preco)}</span>
                  <span
                    className={cn(
                      "ml-2 font-medium",
                      fica ? "text-success" : "text-muted-foreground",
                    )}
                  >
                    {fica ? "fica" : "desativa"}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4 flex justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={m.isPending}
          onClick={() => m.mutate("descartar")}
        >
          Descartar
        </Button>
        <Button
          variant="premium"
          size="sm"
          disabled={m.isPending || (s.tipo === "juntar" && !nome.trim())}
          onClick={() => m.mutate("aplicar")}
        >
          {s.tipo === "sem_preco" ? "Desativar" : "Aplicar"}
        </Button>
      </div>
    </article>
  );
}
