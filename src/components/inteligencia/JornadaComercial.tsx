import { Link } from "@tanstack/react-router";
import type { JornadaComercial as Dados } from "@/lib/inteligencia/inteligencia.functions";
import { cn } from "@/lib/utils";

const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v)}%`);

/**
 * A jornada da MESMA coorte de contatos novos e a conversão por origem.
 * Sempre a contagem junto da taxa ("6 de 10"), porque com base pequena a taxa
 * sozinha engana.
 */
export function JornadaComercial({
  dados,
  atualizando,
}: {
  dados: Dados | null;
  atualizando: boolean;
}) {
  const etapas = dados?.etapas ?? [];
  const topo = Math.max(1, etapas[0]?.quantidade ?? 0);
  return (
    <div
      className={cn(
        "mt-6 grid gap-4 transition-opacity duration-300 lg:grid-cols-2",
        atualizando && "opacity-60",
      )}
    >
      <section className="rounded-3xl bg-card p-5 shadow-1">
        <h2 className="text-base font-semibold tracking-[-0.01em]">Jornada dos contatos novos</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Quem chamou pela primeira vez neste período, e até onde chegou. “Fechou com valor” é o
          atendimento concluído com valor cobrado — o sistema ainda não registra a proposta aceita.
        </p>
        <div className="mt-4 space-y-3">
          {etapas.map((e, i) => (
            <div key={e.id}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium">{e.rotulo}</span>
                <span className="tabular-nums text-muted-foreground">
                  {i === 0 ? (
                    <strong className="text-foreground">{e.quantidade}</strong>
                  ) : (
                    <>
                      <strong className="text-foreground">{e.quantidade}</strong> de{" "}
                      {etapas[i - 1].quantidade} · {pct(e.pct)}
                    </>
                  )}
                </span>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-gradient-primary transition-[width] duration-300 ease-out motion-reduce:transition-none"
                  style={{ width: `${(e.quantidade / topo) * 100}%` }}
                />
              </div>
            </div>
          ))}
          {!dados && <p className="text-sm text-muted-foreground">Carregando…</p>}
        </div>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <Link to="/atendimentos/chat" className="font-medium text-pink hover:underline">
            Abrir o Chat
          </Link>
          <Link to="/atendimentos/pipeline" className="font-medium text-pink hover:underline">
            Abrir o Pipeline
          </Link>
        </div>
      </section>

      <section className="rounded-3xl bg-card p-5 shadow-1">
        <h2 className="text-base font-semibold tracking-[-0.01em]">
          Conversão em agendamento por origem
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Origem marcada pela recepção ou identificada pelo WhatsApp. Vale para a clínica inteira,
          sem recorte por unidade.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[20rem] text-sm">
            <thead>
              <tr className="text-left text-2xs uppercase tracking-[0.08em] text-muted-foreground">
                <th className="py-2 font-medium">Origem</th>
                <th className="py-2 text-right font-medium">Contatos</th>
                <th className="py-2 text-right font-medium">Agendaram</th>
                <th className="py-2 text-right font-medium">Taxa</th>
              </tr>
            </thead>
            <tbody>
              {(dados?.porOrigem ?? []).map((l) => (
                <tr key={l.origem} className="border-t border-border/60">
                  <td className="py-2.5">{l.rotulo}</td>
                  <td className="py-2.5 text-right tabular-nums">{l.contatos}</td>
                  <td className="py-2.5 text-right tabular-nums">{l.agendaram}</td>
                  <td className="py-2.5 text-right tabular-nums">{pct(l.pct)}</td>
                </tr>
              ))}
              {dados && dados.porOrigem.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-4 text-muted-foreground">
                    Nenhum contato novo neste período.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
