import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import {
  getSettings,
  type SettingsData,
  type UnitSetting,
} from "@/lib/settings/settings.functions";
import type { MemberRole } from "@/lib/auth/clinic-context.middleware";
import type { AreaDoApp, RecursosDoConsultorio } from "@/lib/auth/niveis-de-acesso";
import { settingsQuery } from "@/components/settings/SettingsNav";

type SettingsFetcher = () => Promise<SettingsData>;

const STORAGE_KEY = "nosconecta:selectedUnitId";
/** O valor guardado de quem pediu para ver as unidades juntas. */
const TODAS = "todas";
/** Sempre a mesma referência: um `[]` novo a cada render refaria os menus. */
const NENHUM_EXTRA: AreaDoApp[] = [];
const NENHUMA_UNIDADE: UnitSetting[] = [];

interface UnitContextValue {
  isAdmin: boolean;
  /** O nível de acesso de quem está logado. É daqui que o menu e as rotas
   *  decidem o que mostrar — ver `niveis-de-acesso.ts`. */
  nivel: MemberRole | null;
  /** Áreas que o administrador concedeu a esta pessoa além do nível dela. */
  acessosExtras: AreaDoApp[];
  /** O que o plano do consultório liga. `null` enquanto carrega: aí vale só
   *  o nível, como antes. */
  recursos: RecursosDoConsultorio | null;
  units: UnitSetting[];
  /** Preferência de UI de qual unidade os próximos cadastros (paciente,
   *  agendamento, transação...) devem usar — só existe pra admin, que é
   *  quem enxerga mais de uma unidade; quem não é admin nem chama isto, o
   *  servidor sempre carimba a unidade da própria conta. `null` = "todas as
   *  unidades" (a criação continua exigindo uma escolha real — ver
   *  `resolveUnitId` no servidor, que cai para a única unidade ativa
   *  quando ninguém escolheu e só existe uma). */
  selectedUnitId: string | null;
  setSelectedUnitId: (id: string | null) => void;
  /** As unidades entre as quais esta pessoa escolhe. Vazio para quem trabalha
   *  numa só: o banco já entrega só a dela, e não há o que escolher. */
  unidadesParaEscolher: UnitSetting[];
  /**
   * A unidade que as telas mostram (agenda, pacientes, contatos, funil).
   *
   * É a escolhida; sem escolha, a principal. Ver tudo misturado só quando a
   * pessoa PEDE "as duas" — aí é `null`. Separado de `selectedUnitId` porque
   * um lançamento sem unidade escolhida precisa continuar perguntando qual.
   */
  unidadeNaTela: string | null;
}

const UnitContext = createContext<UnitContextValue | null>(null);

export function UnitProvider({ children }: { children: ReactNode }) {
  const fetchSettings = useServerFn(getSettings);
  const settingsResult = useQuery(settingsQuery(fetchSettings as unknown as SettingsFetcher));
  const units = settingsResult.data?.units ?? [];
  const isAdmin = settingsResult.data?.isAdmin ?? false;
  // `null` enquanto carrega: `podeVerArea` trata nível desconhecido como "só o
  // Início", então o menu nasce curto e cresce — nunca o contrário, que seria
  // mostrar o Financeiro por um quadro para quem não pode vê-lo.
  const nivel = settingsResult.data?.nivel ?? null;
  const recursos = settingsResult.data?.recursos ?? null;
  const acessosExtras = settingsResult.data?.acessosExtras ?? NENHUM_EXTRA;

  const [selectedUnitId, setSelectedUnitIdState] = useState<string | null>(null);
  const [verTodas, setVerTodas] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === TODAS) setVerTodas(true);
    else if (stored) setSelectedUnitIdState(stored);
    setHydrated(true);
  }, []);

  // Unidade guardada foi excluída (ou nunca foi escolhida) e só existe uma
  // agora: cai pra ela sozinho, mesma regra do fallback no servidor — assim
  // o seletor nunca fica "travado" numa unidade que já era.
  useEffect(() => {
    if (!hydrated || !units.length) return;
    const stillExists = units.some((u) => u.id === selectedUnitId);
    if (!stillExists) {
      setSelectedUnitIdState(units.length === 1 ? units[0].id : null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, units]);

  function setSelectedUnitId(id: string | null) {
    setSelectedUnitIdState(id);
    setVerTodas(!id);
    window.localStorage.setItem(STORAGE_KEY, id ?? TODAS);
  }

  const ativas = units.filter((u) => u.active);
  const unidadesParaEscolher = isAdmin && ativas.length > 1 ? ativas : NENHUMA_UNIDADE;
  const unidadeNaTela = unidadesParaEscolher.length
    ? (selectedUnitId ?? (verTodas ? null : (ativas.find((u) => u.isDefault) ?? ativas[0]).id))
    : null;

  return (
    <UnitContext.Provider
      value={{
        isAdmin,
        nivel,
        acessosExtras,
        recursos,
        units,
        selectedUnitId,
        setSelectedUnitId,
        unidadesParaEscolher,
        unidadeNaTela,
      }}
    >
      {children}
    </UnitContext.Provider>
  );
}

export function useUnitSelection() {
  const ctx = useContext(UnitContext);
  if (!ctx) throw new Error("useUnitSelection precisa estar dentro de <UnitProvider>.");
  return ctx;
}

/** A unidade na tela, inteira. `null` = as duas (ou quem é de uma só). */
export function useUnidadeNaTela(): UnitSetting | null {
  const { units, unidadeNaTela } = useUnitSelection();
  return units.find((u) => u.id === unidadeNaTela) ?? null;
}
