import { useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  ARCADAS,
  REGIOES_GERAIS,
  normalizarRegioes,
  rotuloDasRegioes,
  type Denticao,
} from "@/lib/patients/odontograma";
import { cn } from "@/lib/utils";

// Marca em quais dentes (e regiões) uma anotação vale.
//
// Fechado é uma linha só, dizendo o que está marcado; aberto mostra os números
// na mesma posição em que aparecem no odontograma, um quadrante por linha para
// cada número caber num toque de dedo no celular.

export function SeletorDeDentes({
  valor,
  onChange,
  vazio = "Marcar dentes",
}: {
  valor: string[];
  onChange: (regioes: string[]) => void;
  /** O que o botão diz quando nada está marcado. */
  vazio?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [denticao, setDenticao] = useState<Denticao>("permanente");
  const alternar = (id: string) =>
    onChange(
      normalizarRegioes(valor.includes(id) ? valor.filter((v) => v !== id) : [...valor, id]),
    );
  const { superior, inferior } = ARCADAS[denticao];

  return (
    <div>
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        className={cn(
          "press inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-left text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          valor.length
            ? "bg-pink-soft text-pink"
            : "bg-surface-subtle text-muted-foreground hover:text-foreground",
        )}
      >
        <span className="min-w-0">{valor.length ? rotuloDasRegioes(valor) : vazio}</span>
        <ChevronDown
          className={cn("h-3.5 w-3.5 shrink-0 transition-transform", aberto && "rotate-180")}
        />
      </button>

      {aberto && (
        <div className="mt-2 max-w-sm space-y-3 rounded-2xl bg-surface-subtle p-3">
          {[superior, inferior].map((metades, i) => (
            <div key={i} className="space-y-1">
              <p className="text-3xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                {i === 0 ? "Superior" : "Inferior"}
              </p>
              {metades.map((lado, k) => (
                <div key={k} className="grid grid-cols-8 gap-1">
                  {lado.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => alternar(n)}
                      aria-pressed={valor.includes(n)}
                      aria-label={`Dente ${n}`}
                      className={cn(
                        "press h-9 rounded-xl text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                        valor.includes(n)
                          ? "bg-pink text-white"
                          : "bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ))}
          <div className="flex flex-wrap gap-1.5">
            {REGIOES_GERAIS.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => alternar(r.id)}
                aria-pressed={valor.includes(r.id)}
                className={cn(
                  "press rounded-full px-2.5 py-1.5 text-2xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  valor.includes(r.id)
                    ? "bg-pink text-white"
                    : "bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {r.rotulo}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setDenticao((d) => (d === "permanente" ? "deciduo" : "permanente"))}
            className="text-2xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            {denticao === "permanente" ? "Mostrar dentes de leite" : "Mostrar permanentes"}
          </button>
        </div>
      )}
    </div>
  );
}
