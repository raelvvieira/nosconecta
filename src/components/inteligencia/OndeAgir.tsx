import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { getOndeAgir } from "@/lib/inteligencia/inteligencia.functions";

/**
 * Até três situações reais que pedem ação, cada uma com o caminho para
 * resolver. Sem nada pendente, o bloco não aparece.
 */
export function OndeAgir() {
  const buscar = useServerFn(getOndeAgir);
  const q = useQuery({
    queryKey: ["inteligencia-onde-agir"],
    queryFn: () => buscar(),
    staleTime: 60_000,
    retry: false,
  });
  const acoes = q.data ?? [];
  if (acoes.length === 0) return null;
  return (
    <section aria-label="Onde agir" className="mb-6">
      <h2 className="text-2xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        Onde agir
      </h2>
      <div className="mt-2 grid gap-2 md:grid-cols-3">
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
