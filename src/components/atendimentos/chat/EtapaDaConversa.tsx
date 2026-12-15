import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SeletorDePosicao } from "@/components/atendimentos/pipeline/MoverLead";
import { getFunilDeLeads } from "@/lib/atendimentos/funis.functions";
import { foneCanonico } from "../../../../supabase/functions/_shared/inteligencia-do-lead.ts";

/**
 * A etapa da pessoa no funil de vendas, no topo da conversa (14/12).
 *
 * É o MESMO funil do Pipeline: a coluna vem do mesmo cálculo e mudar daqui
 * move o card de lá (e vice-versa). Quem não está no funil de Leads diz por
 * quê: já é cliente, foi desqualificado ou foi dado como perdido.
 */
const FORA: Record<string, { rotulo: string; dica: string }> = {
  cliente: {
    rotulo: "Cliente",
    dica: "Já teve atendimento: a etapa fica no funil de Clientes.",
  },
  desqualificado: {
    rotulo: "Desqualificado",
    dica: "Com a tag Desqualificado a pessoa sai do funil. Tire a tag para ela voltar.",
  },
  perdido: {
    rotulo: "Perdido",
    dica: "Marcado como perdido. Volte para “Em negociação” para ela voltar ao funil.",
  },
  sem_conversa: {
    rotulo: "Fora do funil",
    dica: "Ainda sem conversa registrada para entrar no funil.",
  },
};

export function EtapaDaConversa({ telefone }: { telefone: string | null }) {
  const fone = foneCanonico(String(telefone ?? "").split("@")[0]);
  const buscar = useServerFn(getFunilDeLeads);
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);

  // Uma consulta só, desta pessoa: rápida, e com o motivo quando ela está fora.
  const q = useQuery({
    queryKey: ["funil-leads-da-conversa", fone],
    enabled: !!fone,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: () => buscar({ data: { fone } }),
  });

  const lead = q.data?.leads[0] ?? null;
  const coluna = lead ? q.data!.colunas.find((c) => c.id === lead.stage) : null;
  const fora = q.data?.foraDoFunil ? FORA[q.data.foraDoFunil] : null;
  const rotulo = q.isLoading ? "Etapa…" : (coluna?.nome ?? fora?.rotulo ?? "Fora do funil");

  const gatilho = (
    <button
      type="button"
      disabled={!lead}
      aria-label={`Etapa: ${rotulo}`}
      title={lead ? undefined : fora?.dica}
      className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border bg-white px-3 text-xs font-semibold disabled:cursor-help disabled:opacity-80"
    >
      <span
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: coluna?.cor ?? "var(--foreground-subtle)" }}
      />
      <span className="max-w-[9rem] truncate">{rotulo}</span>
      {lead && <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
    </button>
  );
  if (!lead || !q.data?.publicoDaPessoa) return gatilho;

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>{gatilho}</PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-4">
        <SeletorDePosicao
          lead={lead}
          publico={q.data.publicoDaPessoa}
          colunas={q.data.colunas}
          onFeito={() => {
            setAberto(false);
            qc.invalidateQueries({ queryKey: ["funil-leads-da-conversa"] });
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
