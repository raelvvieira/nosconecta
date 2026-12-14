import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SeletorDePosicao } from "@/components/atendimentos/pipeline/MoverLead";
import { getFunilDeLeads } from "@/lib/atendimentos/funis.functions";
import { PUBLICOS, type Publico } from "@/lib/atendimentos/publico";
import { foneCanonico } from "../../../../supabase/functions/_shared/inteligencia-do-lead.ts";

/**
 * A etapa da pessoa no funil de vendas, no topo da conversa (14/12).
 *
 * É o MESMO funil do Pipeline: a coluna vem do mesmo cálculo e mudar daqui
 * move o card de lá (e vice-versa). Antes este seletor mostrava as etapas do
 * quadro antigo ("Primeiro Contato"), que não existe mais no Pipeline.
 */
export function EtapaDaConversa({ telefone }: { telefone: string | null }) {
  const fone = foneCanonico(String(telefone ?? "").split("@")[0]);
  const buscar = useServerFn(getFunilDeLeads);
  const [aberto, setAberto] = useState(false);

  // Procura a pessoa nos funis, na ordem; o primeiro que a tem é o dela. A
  // chave é a mesma do Pipeline, então um aproveita o que o outro já leu.
  const funis = PUBLICOS.map((p) => p.value as Publico);
  const consultas = useQuery({
    queryKey: ["funil-leads-da-conversa", fone],
    enabled: !!fone,
    staleTime: 60_000,
    queryFn: async () => {
      for (const publico of funis) {
        const funil = await buscar({ data: { publico } });
        const lead = funil.leads.find((l) => foneCanonico(l.fone) === fone);
        if (lead) return { publico, lead, colunas: funil.colunas };
      }
      return null;
    },
  });

  const achado = consultas.data;
  const coluna = achado ? achado.colunas.find((c) => c.id === achado.lead.stage) : null;
  const rotulo = consultas.isLoading ? "Etapa…" : (coluna?.nome ?? "Fora do funil");

  const gatilho = (
    <button
      type="button"
      disabled={!achado}
      aria-label={`Etapa: ${rotulo}`}
      title={achado ? undefined : "Cliente ou perdido: a etapa fica nos funis Clientes e Perdidos"}
      className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border bg-white px-3 text-xs font-semibold disabled:cursor-default disabled:opacity-70"
    >
      <span
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: coluna?.cor ?? "var(--foreground-subtle)" }}
      />
      <span className="max-w-[9rem] truncate">{rotulo}</span>
      {achado && <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
    </button>
  );
  if (!achado) return gatilho;

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>{gatilho}</PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-4">
        <SeletorDePosicao
          lead={achado.lead}
          publico={achado.publico}
          colunas={achado.colunas}
          onFeito={() => {
            setAberto(false);
            consultas.refetch();
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
