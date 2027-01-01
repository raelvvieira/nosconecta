import { MapPin } from "lucide-react";
import { nomeCurto } from "@/lib/atendimentos/numero-da-conversa";
import { useUnitSelection } from "@/lib/settings/unit-context";
import { cn } from "@/lib/utils";

/**
 * Em que unidades este paciente é atendido: "Florianópolis", "Porto Alegre" ou
 * as duas. É o que decide quem da equipe enxerga a ficha.
 */
export function UnidadesDoPaciente({
  paciente,
  soQuandoMaisDeUma = false,
  className,
}: {
  paciente: { unitId: string | null; unidadesExtras: string[] };
  /** Na lista já filtrada por unidade, repetir o nome dela em toda linha não
   *  diz nada: ali só interessa quem é também de outra. */
  soQuandoMaisDeUma?: boolean;
  className?: string;
}) {
  const { units } = useUnitSelection();
  const ids = [paciente.unitId, ...paciente.unidadesExtras];
  const nomes = units.filter((u) => ids.includes(u.id)).map((u) => nomeCurto(u.name));
  if (units.length < 2 || !nomes.length || (soQuandoMaisDeUma && nomes.length < 2)) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-2xs font-medium text-foreground-secondary",
        className,
      )}
    >
      <MapPin className="h-3 w-3" />
      {nomes.join(" e ")}
    </span>
  );
}
