import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { formatBRL } from "@/lib/finance/format";
import { getPosicaoFinanceira } from "@/lib/inteligencia/inteligencia.functions";
import type { PontoDaProjecao } from "@/lib/inteligencia/regras";
import { cn } from "@/lib/utils";

const VAZIA: PontoDaProjecao[] = [7, 15, 30].map((dias) => ({
  dias,
  entradas: 0,
  saidas: 0,
  saldo: 0,
}));

const br = (iso: string) => iso.split("-").reverse().join("/");

/**
 * As posições de HOJE, que não dependem do filtro de período da tela: o que
 * está vencido a receber, por faixa de atraso, e o caixa previsto em 7, 15 e
 * 30 dias. A data de referência vai no próprio rótulo.
 */
export function PosicaoDeHoje() {
  const buscar = useServerFn(getPosicaoFinanceira);
  const q = useQuery({
    queryKey: ["inteligencia-posicao-financeira"],
    queryFn: () => buscar(),
    staleTime: 60_000,
    retry: false,
  });
  const d = q.data;
  if (q.isError)
    return (
      <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">
        Não foi possível carregar os vencidos e a projeção de caixa.
      </p>
    );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="rounded-3xl bg-card p-5 shadow-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold tracking-[-0.01em]">Recebíveis vencidos</h2>
          <span className="text-2xs text-muted-foreground">
            {d ? `posição de ${br(d.hoje)}` : "carregando…"}
          </span>
        </div>
        <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] tabular-nums">
          {d ? formatBRL(d.totalVencido) : "—"}
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[18rem] text-sm">
            <thead>
              <tr className="text-left text-2xs uppercase tracking-[0.08em] text-muted-foreground">
                <th className="py-2 font-medium">Atraso</th>
                <th className="py-2 text-right font-medium">Títulos</th>
                <th className="py-2 text-right font-medium">Valor</th>
              </tr>
            </thead>
            <tbody>
              {(d?.atraso ?? []).map((f) => (
                <tr key={f.id} className="border-t border-border/60">
                  <td className="py-2.5">{f.rotulo}</td>
                  <td className="py-2.5 text-right tabular-nums">{f.quantidade}</td>
                  <td className="py-2.5 text-right tabular-nums">{formatBRL(f.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Link
          to="/recebimentos"
          search={{ status: "overdue" }}
          className="mt-3 inline-block text-xs font-medium text-pink hover:underline"
        >
          Abrir Recebimentos em atraso
        </Link>
      </section>

      <section className="rounded-3xl bg-card p-5 shadow-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold tracking-[-0.01em]">Caixa previsto</h2>
          <span className="text-2xs text-muted-foreground">
            {d ? `a partir de ${br(d.hoje)}` : "carregando…"}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Saldo de hoje + o que vence a receber − o que vence a pagar. Recebível já vencido não
          entra (é incerto); pagamento vencido entra.
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {(d?.projecao ?? VAZIA).map((p) => (
            <div key={p.dias} className="rounded-2xl bg-muted/50 p-3">
              <p className="text-2xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
                Em {p.dias} dias
              </p>
              <p
                className={cn(
                  "mt-1 truncate text-lg font-semibold tabular-nums tracking-[-0.01em]",
                  d && p.saldo < 0 && "text-danger",
                )}
              >
                {d && d.saldoHoje != null ? formatBRL(p.saldo) : "—"}
              </p>
              {d && (
                <p className="mt-1 text-2xs leading-4 text-muted-foreground tabular-nums">
                  + {formatBRL(p.entradas)}
                  <br />− {formatBRL(p.saidas)}
                </p>
              )}
            </div>
          ))}
        </div>
        {d && d.saldoHoje == null && (
          <p className="mt-2 text-xs text-warning">
            Sem saldo das contas informado, o caixa previsto não pode ser calculado.{" "}
            <Link to="/configuracoes/contas" className="font-medium underline">
              Informar o saldo
            </Link>
          </p>
        )}
      </section>
    </div>
  );
}
