import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { getOndeAgir, type AcaoSugerida } from "@/lib/inteligencia/inteligencia.functions";

/**
 * Até três situações reais que pedem ação, cada uma com o caminho para
 * resolver. Sem nada pendente, o bloco não aparece.
 */
export function OndeAgir({ areas }: { areas?: readonly AcaoSugerida["area"][] }) {
  const buscar = useServerFn(getOndeAgir);
  const q = useQuery({
    queryKey: ["inteligencia-onde-agir"],
    queryFn: () => buscar(),
    staleTime: 60_000,
    retry: false,
  });
  // Cada painel mostra o que é do assunto dele; a Visão geral mostra tudo.
  const acoes = (q.data ?? []).filter((a) => !areas || areas.includes(a.area)).slice(0, 3);
  if (acoes.length === 0) return null;
  return (
    <section aria-label="Onde agir" className="space-y-3">
      <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Onde agir</h2>
      <div
        className={cn(
          "grid gap-3",
          acoes.length >= 3 ? "md:grid-cols-3" : acoes.length === 2 ? "md:grid-cols-2" : "",
        )}
      >
        {acoes.map((a) => (
          <Link
            key={a.texto}
            to={a.destino}
            search={a.destino === "/recebimentos" ? { status: "overdue" } : undefined}
            className="press group flex flex-col rounded-2xl bg-card p-4 shadow-1 transition-shadow hover:shadow-2"
          >
            <span className="text-2xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              {a.area}
            </span>
            <span className="mt-1 text-sm font-semibold leading-snug tracking-[-0.01em]">
              {a.texto}
            </span>
            <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-pink">
              {a.rotuloDoDestino}
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none" />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
