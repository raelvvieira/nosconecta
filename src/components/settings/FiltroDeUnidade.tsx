import { Segmentado } from "@/components/ui/segmentado";
import { nomeCurto } from "@/lib/atendimentos/numero-da-conversa";
import { useUnitSelection } from "@/lib/settings/unit-context";

const AS_DUAS = "todas";

/**
 * De qual unidade é o que está na tela: Florianópolis | Porto Alegre | As duas.
 *
 * Só aparece para quem cuida de mais de uma. Quem é de uma unidade só já recebe
 * do banco apenas a dela. A escolha é uma só para o sistema inteiro: trocar na
 * agenda troca também em Pacientes, e é a unidade sugerida nos cadastros novos.
 */
export function FiltroDeUnidade({ className }: { className?: string }) {
  const { unidadesParaEscolher, unidadeNaTela, setSelectedUnitId } = useUnitSelection();
  if (!unidadesParaEscolher.length) return null;
  return (
    <div className={className}>
      <Segmentado
        compacto
        rotulo="Unidade"
        valor={unidadeNaTela ?? AS_DUAS}
        opcoes={[
          ...unidadesParaEscolher.map((u) => ({ id: u.id, rotulo: nomeCurto(u.name) })),
          { id: AS_DUAS, rotulo: unidadesParaEscolher.length > 2 ? "Todas" : "As duas" },
        ]}
        aoMudar={(v) => setSelectedUnitId(v === AS_DUAS ? null : v)}
      />
    </div>
  );
}
