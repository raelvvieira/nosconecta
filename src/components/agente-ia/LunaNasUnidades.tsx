import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  apagarPrecoDaUnidade,
  listarLunaPorUnidade,
  precosPorUnidade,
  salvarLunaDaUnidade,
  salvarPrecoDaUnidade,
  type LunaNaUnidade,
  type PrecoNaUnidade,
} from "@/lib/agente-ia/unidades.functions";
import { Bloco, Campo, Chave } from "./campos";

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** "1.250,50", "1250.5" e "1.250" viram o mesmo tipo de número. */
function lerValor(t: string): number | null {
  const limpo = t.replace(/[^\d.,]/g, "");
  const n = Number(
    limpo.includes(",")
      ? limpo.replace(/\./g, "").replace(",", ".")
      : limpo.replace(/\.(?=\d{3}(\D|$))/g, ""),
  );
  return Number.isFinite(n) && n > 0 ? n : null;
}
const escrever = (v: number | null) => (v ? String(v).replace(".", ",") : "");

function precoEmTexto(p: PrecoNaUnidade): string {
  if (!p.oferecido) return "Não oferece";
  if (!p.preco) return p.variantes.map((v) => `${v.nome} ${reais(v.preco)}`).join(" · ");
  if (p.precoAte) return `${reais(p.preco)} a ${reais(p.precoAte)}`;
  return `${p.aPartirDe ? "a partir de " : ""}${reais(p.preco)}`;
}

/** As unidades além da principal. O Testar usa a mesma consulta. */
export function useLunaPorUnidade(ligado = true) {
  const buscar = useServerFn(listarLunaPorUnidade);
  return useQuery({
    queryKey: ["luna-por-unidade"],
    queryFn: () => buscar(),
    enabled: ligado,
    staleTime: 60_000,
  });
}

/** A assistente no número de cada unidade: liga, quem atende e os preços. */
export function LunaNasUnidades() {
  const { data, error } = useLunaPorUnidade();
  if (error) return <p className="text-sm text-danger">{(error as Error).message}</p>;
  return (
    <>
      {data?.unidades.map((u) => (
        <Unidade key={u.unitId} u={u} equipe={data.equipe} principal={data.principal} />
      ))}
    </>
  );
}

function Unidade({
  u,
  equipe,
  principal,
}: {
  u: LunaNaUnidade;
  equipe: { id: string; nome: string }[];
  principal: string;
}) {
  const queryClient = useQueryClient();
  const salvar = useServerFn(salvarLunaDaUnidade);
  const [vendoPrecos, setVendoPrecos] = useState(false);
  const gravar = useMutation({
    mutationFn: (mudou: Partial<LunaNaUnidade>) => {
      const { nome: _nome, ...atual } = { ...u, ...mudou };
      return salvar({ data: atual });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["luna-por-unidade"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Bloco
      titulo={u.nome}
      className="min-w-0"
      descricao="Vale só para as conversas do número desta unidade. Ela não marca horário: pergunta a dentista e passa o pedido para a equipe."
      acao={
        <label className="flex shrink-0 items-center gap-2 text-sm">
          {u.ligada ? "Ligada" : "Desligada"}
          <Switch
            checked={u.ligada}
            disabled={gravar.isPending}
            onCheckedChange={(ligada) => gravar.mutate({ ligada })}
            aria-label={`Ligar a assistente na ${u.nome}`}
          />
        </label>
      }
    >
      <div className="grid gap-4 [&>*]:min-w-0">
        <div>
          <p className="text-sm font-medium">Dentistas que ela oferece</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {equipe.map((p) => {
              const marcada = u.dentistas.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={marcada}
                  disabled={gravar.isPending}
                  onClick={() =>
                    gravar.mutate({
                      dentistas: marcada
                        ? u.dentistas.filter((d) => d !== p.id)
                        : [...u.dentistas, p.id],
                    })
                  }
                  className={cn(
                    "min-h-9 rounded-full border px-3.5 text-sm transition-colors",
                    marcada
                      ? "border-foreground bg-foreground text-white"
                      : "border-border/70 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p.nome}
                </button>
              );
            })}
          </div>
        </div>
        <Chave
          rotulo="Só quem veio de anúncio"
          dica="Desligado, ela responde qualquer pessoa que escrever para este número."
          ligada={u.soDeAnuncio}
          onMudar={(soDeAnuncio) => gravar.mutate({ soDeAnuncio })}
        />
        <Chave
          rotulo="Só quem ainda não é paciente"
          dica="Desligado, ela também responde quem já é paciente."
          ligada={u.soParaNaoPaciente}
          onMudar={(soParaNaoPaciente) => gravar.mutate({ soParaNaoPaciente })}
        />
        <Campo
          rotulo="Pausa com a equipe"
          sufixo="horas"
          valor={u.horasDaEquipe}
          dica="Conta da última mensagem da equipe na conversa. Passado o tempo, ela volta a responder."
          onSalvar={(horasDaEquipe) => gravar.mutate({ horasDaEquipe })}
        />
        <Button
          variant="outline"
          className="w-fit rounded-full"
          onClick={() => setVendoPrecos(true)}
        >
          Preços da {u.nome}
        </Button>
      </div>
      <Dialog open={vendoPrecos} onOpenChange={setVendoPrecos}>
        <DialogContent className="max-h-[88dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Preços da {u.nome}</DialogTitle>
          </DialogHeader>
          {vendoPrecos && <Precos unitId={u.unitId} principal={principal} />}
        </DialogContent>
      </Dialog>
    </Bloco>
  );
}

const NOVO: PrecoNaUnidade = {
  id: null,
  procedureId: null,
  nome: "",
  categoria: null,
  preco: null,
  precoAte: null,
  aPartirDe: false,
  condicao: "",
  nota: "",
  variantes: [],
  oferecido: true,
};

function Precos({ unitId, principal }: { unitId: string; principal: string }) {
  const buscar = useServerFn(precosPorUnidade);
  const { data, isPending, error } = useQuery({
    queryKey: ["precos-da-unidade", unitId],
    queryFn: () => buscar({ data: { unitId } }),
  });
  const [busca, setBusca] = useState("");
  const [editando, setEditando] = useState<PrecoNaUnidade | null>(null);

  if (editando)
    return (
      <Editar
        unitId={unitId}
        principal={principal}
        item={editando}
        fechar={() => setEditando(null)}
      />
    );
  if (isPending) return <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin" />;
  if (error) return <p className="text-sm text-danger">{(error as Error).message}</p>;

  const semAcento = (t: string) =>
    t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const achados = data.filter((p) => semAcento(p.nome).includes(semAcento(busca.trim())));
  const grupos = [
    { titulo: "Preço próprio", itens: achados.filter((p) => p.id && p.oferecido) },
    { titulo: `Preço da ${principal}`, itens: achados.filter((p) => !p.id) },
    { titulo: "Não oferece", itens: achados.filter((p) => p.id && !p.oferecido) },
  ];

  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex gap-2">
        <Input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar procedimento"
          aria-label="Buscar procedimento"
        />
        <Button variant="outline" className="shrink-0 gap-1.5" onClick={() => setEditando(NOVO)}>
          <Plus className="h-4 w-4" />
          Novo
        </Button>
      </div>
      {grupos
        .filter((g) => g.itens.length)
        .map((g) => (
          <section key={g.titulo} className="min-w-0">
            <h3 className="text-xs font-medium text-muted-foreground">
              {g.titulo} · {g.itens.length}
            </h3>
            <ul className="mt-1.5 divide-y divide-border/60">
              {g.itens.map((p) => (
                <li key={p.id ?? p.procedureId}>
                  <button
                    type="button"
                    onClick={() => setEditando(p)}
                    className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm"
                  >
                    <span className="min-w-0">
                      <span className="block">{p.nome}</span>
                      {p.condicao && (
                        <span className="block text-xs text-muted-foreground">{p.condicao}</span>
                      )}
                    </span>
                    <span className="max-w-[45%] shrink-0 text-right tabular-nums">
                      {precoEmTexto(p)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      {!achados.length && <p className="text-sm text-muted-foreground">Nada com esse nome.</p>}
    </div>
  );
}

function Editar({
  unitId,
  principal,
  item,
  fechar,
}: {
  unitId: string;
  principal: string;
  item: PrecoNaUnidade;
  fechar: () => void;
}) {
  const queryClient = useQueryClient();
  const salvar = useServerFn(salvarPrecoDaUnidade);
  const apagar = useServerFn(apagarPrecoDaUnidade);
  const [f, setF] = useState(item);
  const [preco, setPreco] = useState(escrever(item.preco));
  const [ate, setAte] = useState(escrever(item.precoAte));
  const [variantes, setVariantes] = useState(
    item.variantes.map((v) => ({ nome: v.nome, preco: escrever(v.preco) })),
  );
  const depois = (aviso: string) => ({
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["precos-da-unidade", unitId] });
      toast.success(aviso);
      fechar();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const gravar = useMutation({
    mutationFn: () =>
      salvar({
        data: {
          unitId,
          item: {
            ...f,
            preco: lerValor(preco),
            precoAte: lerValor(ate),
            variantes: variantes.map((v) => ({ nome: v.nome, preco: lerValor(v.preco) ?? 0 })),
          },
        },
      }),
    ...depois("Preço salvo"),
  });
  const voltar = useMutation({
    mutationFn: () => apagar({ data: { id: item.id! } }),
    ...depois(item.procedureId ? `Voltou ao preço da ${principal}` : "Item apagado"),
  });
  const ocupado = gravar.isPending || voltar.isPending;
  const mudarVariante = (i: number, campo: "nome" | "preco", valor: string) =>
    setVariantes((vs) => vs.map((v, j) => (j === i ? { ...v, [campo]: valor } : v)));

  return (
    <div className="grid min-w-0 gap-4">
      {item.procedureId ? (
        <p className="font-medium">{item.nome}</p>
      ) : (
        <label className="grid gap-1.5 text-sm">
          Nome
          <Input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} />
        </label>
      )}
      <Chave
        rotulo="Oferece nesta unidade"
        dica="Desligado, a assistente não fala deste item aqui."
        ligada={f.oferecido}
        onMudar={(oferecido) => setF({ ...f, oferecido })}
      />
      {f.oferecido && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1.5 text-sm">
              Preço
              <Input inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} />
            </label>
            <label className="grid gap-1.5 text-sm">
              Até (opcional)
              <Input inputMode="decimal" value={ate} onChange={(e) => setAte(e.target.value)} />
            </label>
          </div>
          {!lerValor(ate) && (
            <Chave
              rotulo="É a partir de"
              dica="O valor final depende da avaliação."
              ligada={f.aPartirDe}
              onMudar={(aPartirDe) => setF({ ...f, aPartirDe })}
            />
          )}
          <label className="grid gap-1.5 text-sm">
            Condição, dita junto do valor
            <Input
              value={f.condicao}
              placeholder="em até 3x"
              onChange={(e) => setF({ ...f, condicao: e.target.value })}
            />
          </label>
          <div className="grid gap-2">
            <p className="text-sm">Variações</p>
            {variantes.map((v, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  value={v.nome}
                  aria-label="Nome da variação"
                  onChange={(e) => mudarVariante(i, "nome", e.target.value)}
                />
                <Input
                  className="w-28 shrink-0"
                  inputMode="decimal"
                  value={v.preco}
                  aria-label="Preço da variação"
                  onChange={(e) => mudarVariante(i, "preco", e.target.value)}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  aria-label="Tirar variação"
                  onClick={() => setVariantes((vs) => vs.filter((_, j) => j !== i))}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button
              variant="ghost"
              size="sm"
              className="w-fit gap-1.5"
              onClick={() => setVariantes((vs) => [...vs, { nome: "", preco: "" }])}
            >
              <Plus className="h-4 w-4" />
              Variação
            </Button>
          </div>
        </>
      )}
      <label className="grid gap-1.5 text-sm">
        Nota da equipe (a assistente não lê)
        <Input value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        {item.id && (
          <Button
            variant="ghost"
            className="mr-auto"
            disabled={ocupado}
            onClick={() => voltar.mutate()}
          >
            {item.procedureId ? `Usar o preço da ${principal}` : "Apagar item"}
          </Button>
        )}
        <Button variant="outline" disabled={ocupado} onClick={fechar}>
          Voltar
        </Button>
        <Button variant="premium" disabled={ocupado} onClick={() => gravar.mutate()}>
          Salvar
        </Button>
      </div>
    </div>
  );
}
