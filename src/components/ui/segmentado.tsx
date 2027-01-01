import { cn } from "@/lib/utils";

/** Controle segmentado com a pílula que desliza (sem salto, sem overshoot). */
export function Segmentado<T extends string>({
  valor,
  opcoes,
  aoMudar,
  rotulo,
  compacto = false,
}: {
  valor: T;
  opcoes: { id: T; rotulo: string }[];
  aoMudar: (v: T) => void;
  rotulo: string;
  /** Mais baixo e com letra menor: para barras de filtro e telas estreitas. */
  compacto?: boolean;
}) {
  const i = Math.max(
    0,
    opcoes.findIndex((o) => o.id === valor),
  );
  return (
    <div
      role="radiogroup"
      aria-label={rotulo}
      className="relative grid rounded-full bg-muted/80 p-1"
      style={{ gridTemplateColumns: `repeat(${opcoes.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden
        className="absolute inset-y-1 rounded-full bg-card shadow-1 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
        style={{
          width: `calc((100% - 0.5rem) / ${opcoes.length})`,
          transform: `translateX(${i * 100}%)`,
        }}
      />
      {opcoes.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={o.id === valor}
          onClick={() => aoMudar(o.id)}
          className={cn(
            "press relative z-10 whitespace-nowrap rounded-full font-medium transition-colors duration-200",
            compacto ? "px-2.5 py-2 text-xs sm:px-4" : "px-4 py-2 text-sm",
            o.id === valor ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {o.rotulo}
        </button>
      ))}
    </div>
  );
}
