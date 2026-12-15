import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { SlidersHorizontal } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getFunilDeLeads, type LeadNoFunil } from "@/lib/atendimentos/funis.functions";
import type { Publico } from "@/lib/atendimentos/publico";
import { SINAL, type SinalDaFicha } from "@/lib/atendimentos/rotulosDaLeitura";
import { cn } from "@/lib/utils";

/**
 * Filtros do funil de Leads (14/12): produto de interesse, tempo sem
 * conversa, temperatura e quem pede atenção. Tudo na tela, sobre os leads que
 * o quadro já carregou — trocar o filtro não busca nada de novo.
 */
export interface FiltrosDoFunil {
  produtos: string[];
  /** Títulos dos anúncios que trouxeram a pessoa. */
  anuncios: string[];
  silencio: "hoje" | "semana" | "mes" | "antigo" | null;
  temperatura: "quente" | "morno" | "frio" | null;
  atencao: boolean;
  /** Sinais da Leitura da conversa (pediu para parar, pediu um tempo…). */
  sinais?: SinalDaFicha[];
}

export const SEM_FILTRO: FiltrosDoFunil = {
  produtos: [],
  anuncios: [],
  silencio: null,
  temperatura: null,
  atencao: false,
  sinais: [],
};

const SILENCIO: { value: NonNullable<FiltrosDoFunil["silencio"]>; label: string }[] = [
  { value: "hoje", label: "Até 1 dia" },
  { value: "semana", label: "2 a 7 dias" },
  { value: "mes", label: "8 a 30 dias" },
  { value: "antigo", label: "Mais de 30 dias" },
];
const TEMPERATURA: { value: NonNullable<FiltrosDoFunil["temperatura"]>; label: string }[] = [
  { value: "quente", label: "Quente" },
  { value: "morno", label: "Morno" },
  { value: "frio", label: "Frio" },
];

/** O lead passa nos filtros? */
export function passaNoFiltro(l: LeadNoFunil, f: FiltrosDoFunil): boolean {
  if (f.produtos.length && !(l.procedimento && f.produtos.includes(l.procedimento))) return false;
  if (f.anuncios?.length && !(l.anuncio && f.anuncios.includes(l.anuncio))) return false;
  if (f.silencio) {
    const d = l.diasEmSilencio ?? 0;
    const ok =
      f.silencio === "hoje"
        ? d <= 1
        : f.silencio === "semana"
          ? d > 1 && d <= 7
          : f.silencio === "mes"
            ? d > 7 && d <= 30
            : d > 30;
    if (!ok) return false;
  }
  if (f.temperatura && l.faixa !== f.temperatura) return false;
  if (f.atencao && !(l.risco?.nivel === "alto" || l.risco?.nivel === "medio")) return false;
  if (f.sinais?.length && !f.sinais.some((s) => l.sinais?.includes(s))) return false;
  return true;
}

export const quantosFiltros = (f: FiltrosDoFunil) =>
  f.produtos.length +
  (f.anuncios?.length ?? 0) +
  (f.silencio ? 1 : 0) +
  (f.temperatura ? 1 : 0) +
  (f.atencao ? 1 : 0) +
  (f.sinais?.length ?? 0);

function Chip({
  ativo,
  onClick,
  children,
}: {
  ativo: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        ativo
          ? "border-foreground bg-foreground text-white"
          : "border-border bg-white text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <p className="text-3xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
        {titulo}
      </p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

export function FiltroDoFunil({
  publico,
  filtros,
  onChange,
}: {
  publico: Publico;
  filtros: FiltrosDoFunil;
  onChange: (f: FiltrosDoFunil) => void;
}) {
  // Mesma chave e mesma busca do quadro: os produtos saem do que já foi lido.
  const buscar = useServerFn(getFunilDeLeads);
  const funil = useQuery({
    queryKey: ["funil-leads", publico],
    queryFn: () => buscar({ data: { publico } }),
    staleTime: 60_000,
  });
  const produtos = useMemo(() => {
    const conta = new Map<string, number>();
    for (const l of funil.data?.leads ?? [])
      if (l.procedimento) conta.set(l.procedimento, (conta.get(l.procedimento) ?? 0) + 1);
    return [...conta.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  }, [funil.data]);
  const anuncios = useMemo(() => {
    const conta = new Map<string, number>();
    for (const l of funil.data?.leads ?? [])
      if (l.anuncio) conta.set(l.anuncio, (conta.get(l.anuncio) ?? 0) + 1);
    return [...conta.entries()].sort((a, b) => b[1] - a[1]);
  }, [funil.data]);

  const n = quantosFiltros(filtros);
  const alternar = <K extends keyof FiltrosDoFunil>(k: K, v: FiltrosDoFunil[K]) =>
    onChange({ ...filtros, [k]: filtros[k] === v ? (k === "atencao" ? false : null) : v });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={n ? `Filtros (${n})` : "Filtros"}
          className={cn(
            "relative grid h-9 w-9 place-items-center rounded-full border bg-white transition-colors",
            n
              ? "border-foreground text-foreground"
              : "border-border text-muted-foreground hover:text-foreground",
          )}
        >
          <SlidersHorizontal className="h-4 w-4" />
          {n > 0 && (
            <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-foreground px-1 text-3xs font-bold text-white">
              {n}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] p-4">
        <div className="grid gap-4">
          <Grupo titulo="Produto de interesse">
            {produtos.length ? (
              produtos.map(([p, q]) => (
                <Chip
                  key={p}
                  ativo={filtros.produtos.includes(p)}
                  onClick={() =>
                    onChange({
                      ...filtros,
                      produtos: filtros.produtos.includes(p)
                        ? filtros.produtos.filter((x) => x !== p)
                        : [...filtros.produtos, p],
                    })
                  }
                >
                  {p} <span className="opacity-60">{q}</span>
                </Chip>
              ))
            ) : (
              <span className="text-xs text-muted-foreground">Carregando…</span>
            )}
          </Grupo>
          {anuncios.length > 0 && (
            <Grupo titulo="Anúncio de origem">
              {anuncios.map(([a, q]) => {
                const lista = filtros.anuncios ?? [];
                return (
                  <Chip
                    key={a}
                    ativo={lista.includes(a)}
                    onClick={() =>
                      onChange({
                        ...filtros,
                        anuncios: lista.includes(a) ? lista.filter((x) => x !== a) : [...lista, a],
                      })
                    }
                  >
                    {a} <span className="opacity-60">{q}</span>
                  </Chip>
                );
              })}
            </Grupo>
          )}
          <Grupo titulo="Tempo sem conversa">
            {SILENCIO.map((s) => (
              <Chip
                key={s.value}
                ativo={filtros.silencio === s.value}
                onClick={() => alternar("silencio", s.value)}
              >
                {s.label}
              </Chip>
            ))}
          </Grupo>
          <Grupo titulo="Temperatura">
            {TEMPERATURA.map((t) => (
              <Chip
                key={t.value}
                ativo={filtros.temperatura === t.value}
                onClick={() => alternar("temperatura", t.value)}
              >
                {t.label}
              </Chip>
            ))}
          </Grupo>
          <Grupo titulo="Situação">
            <Chip
              ativo={filtros.atencao}
              onClick={() => onChange({ ...filtros, atencao: !filtros.atencao })}
            >
              Pede atenção
            </Chip>
          </Grupo>
          <Grupo titulo="A leitura da conversa viu">
            {(Object.keys(SINAL) as SinalDaFicha[]).map((k) => {
              const lista = filtros.sinais ?? [];
              return (
                <Chip
                  key={k}
                  ativo={lista.includes(k)}
                  onClick={() =>
                    onChange({
                      ...filtros,
                      sinais: lista.includes(k) ? lista.filter((x) => x !== k) : [...lista, k],
                    })
                  }
                >
                  {SINAL[k]}
                </Chip>
              );
            })}
          </Grupo>
          {n > 0 && (
            <button
              type="button"
              onClick={() => onChange(SEM_FILTRO)}
              className="justify-self-start text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Limpar filtros
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
