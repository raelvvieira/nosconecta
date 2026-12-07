import { reais } from "@/lib/gestao/formato";
import type { RetratoDoMes as Retrato } from "@/lib/gestao/visao";
import { cn } from "@/lib/utils";

/**
 * O mês em uma frase.
 *
 * Quem abre a tela é dentista, não contador: a primeira coisa que ela lê tem
 * de ser a resposta ("sobrou quanto?"), em português do dia a dia. Os
 * indicadores detalhados continuam abaixo, para quem quiser conferir.
 */
export function fraseDoMes(mes: string, r: Retrato, emAndamento: boolean): string {
  const nome = mes.charAt(0).toUpperCase() + mes.slice(1);
  if (r.receita === 0 && r.sobra === 0) return `${nome} ainda não tem movimento`;
  if (emAndamento) {
    return r.sobra >= 0
      ? `${nome} está com ${reais(r.sobra)} de sobra até agora`
      : `${nome} está ${reais(Math.abs(r.sobra))} no vermelho até agora`;
  }
  return r.sobra >= 0
    ? `${nome} fechou com ${reais(r.sobra)} de sobra`
    : `${nome} fechou ${reais(Math.abs(r.sobra))} no vermelho`;
}

interface Passo {
  rotulo: string;
  explica?: string;
  valor: number;
  tipo: "inicio" | "saida" | "fim";
}

/**
 * Da receita à sobra: cada barra é o que sai da receita até chegar ao que
 * ficou. É a DRE desenhada, na mesma ordem da DRE do Financeiro.
 */
export function CascataDoMes({ retrato }: { retrato: Retrato }) {
  const passos: Passo[] = [
    {
      rotulo: "Receita",
      explica: "O que os pacientes pagaram",
      valor: retrato.receita,
      tipo: "inicio",
    },
    {
      rotulo: "Custos dos atendimentos",
      explica: "Insumos, laboratório, comissões, taxas",
      valor: retrato.custosVariaveis,
      tipo: "saida",
    },
    {
      rotulo: "Despesas fixas",
      explica: "Aluguel, salários, pró-labore, contas",
      valor: retrato.despesasFixas,
      tipo: "saida",
    },
    { rotulo: "Juros e impostos", valor: retrato.financeiro, tipo: "saida" },
    {
      rotulo: "Investimentos",
      explica: "Móveis, equipamentos, obra",
      valor: retrato.investimento,
      tipo: "saida",
    },
    { rotulo: "Sobra do mês", valor: retrato.sobra, tipo: "fim" },
  ].filter((p) => p.tipo !== "saida" || p.valor > 0) as Passo[];

  const base = Math.max(retrato.receita, 1);
  let corrente = 0;

  return (
    <div className="space-y-2">
      {passos.map((p) => {
        let de = 0;
        let ate = 0;
        if (p.tipo === "inicio") {
          ate = p.valor;
          corrente = p.valor;
        } else if (p.tipo === "saida") {
          ate = corrente;
          de = corrente - p.valor;
          corrente = de;
        } else {
          ate = Math.max(p.valor, 0);
        }
        const esquerda = Math.max(0, Math.min(100, (de / base) * 100));
        const largura = Math.max(0.6, Math.min(100 - esquerda, ((ate - de) / base) * 100));
        const negativo = p.tipo === "fim" && p.valor < 0;
        return (
          <div
            key={p.rotulo}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[minmax(9rem,15rem)_minmax(0,1fr)_7.5rem]"
          >
            <span className="min-w-0">
              <span className={cn("block truncate", p.tipo !== "saida" && "font-semibold")}>
                {p.rotulo}
              </span>
              {p.explica && (
                <span className="hidden truncate text-2xs text-muted-foreground sm:block">
                  {p.explica}
                </span>
              )}
            </span>
            <span className="relative col-span-2 row-start-2 h-6 sm:col-span-1 sm:row-start-auto">
              <span
                className={cn(
                  "absolute inset-y-0 rounded-md",
                  p.tipo === "inicio" && "bg-foreground",
                  p.tipo === "saida" && "bg-coral",
                  p.tipo === "fim" && (negativo ? "bg-danger" : "bg-success"),
                )}
                style={{ left: `${esquerda}%`, width: `${largura}%` }}
              />
            </span>
            <span
              className={cn(
                "whitespace-nowrap text-right font-semibold tabular-nums",
                p.tipo === "saida" && "text-danger",
                p.tipo === "fim" && (negativo ? "text-danger" : "text-success"),
              )}
            >
              {p.tipo === "saida" ? "− " : ""}
              {reais(p.tipo === "saida" ? p.valor : p.valor)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Para onde foi o dinheiro: as maiores despesas do mês, em barras. */
export function MaioresDespesas({ retrato }: { retrato: Retrato }) {
  const maior = retrato.maiores[0]?.valor ?? 0;
  if (!maior) {
    return <p className="text-sm text-muted-foreground">Nenhuma despesa lançada neste mês.</p>;
  }
  return (
    <div className="space-y-2.5">
      {retrato.maiores.map((d, i) => (
        <div
          key={d.nome}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[minmax(8rem,13rem)_minmax(0,1fr)_6.5rem]"
        >
          <span className="min-w-0 truncate">{d.nome}</span>
          <span className="col-span-2 row-start-2 h-3 overflow-hidden rounded-full bg-background sm:col-span-1 sm:row-start-auto">
            <span
              className={cn(
                "block h-full rounded-full",
                i < 3 ? "bg-coral" : "bg-muted-foreground/40",
              )}
              style={{ width: `${Math.max(2, (d.valor / maior) * 100)}%` }}
            />
          </span>
          <span className="whitespace-nowrap text-right tabular-nums">{reais(d.valor)}</span>
        </div>
      ))}
    </div>
  );
}
