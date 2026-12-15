import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listarVersoesDoManual, voltarVersaoDoManual } from "@/lib/agente-ia/testes.functions";

/**
 * As versões do manual.
 *
 * Toda vez que o manual muda, o banco guarda o texto que entrou. A primeira
 * linha da lista é o manual no ar; qualquer outra pode voltar. Voltar também
 * vira versão, então a volta dá para desfazer.
 */
export function VersoesDoManual() {
  const buscar = useServerFn(listarVersoesDoManual);
  const voltar = useServerFn(voltarVersaoDoManual);
  const queryClient = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [voltando, setVoltando] = useState<string | null>(null);
  const { data: versoes } = useQuery({
    queryKey: ["agente-ia-versoes-do-manual"],
    queryFn: () => buscar(),
  });

  if (!versoes?.length) return null;

  const quando = (iso: string) =>
    new Date(iso).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <div className="mt-4 border-t border-border/70 pt-3">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        className="text-xs font-medium text-muted-foreground underline-offset-2 hover:underline"
      >
        {aberto ? "Esconder versões" : `Versões guardadas (${versoes.length})`}
      </button>
      {aberto && (
        <ul className="mt-2 grid gap-1.5">
          {versoes.map((v, i) => (
            <li
              key={v.id}
              className="flex items-center gap-3 rounded-xl border border-border/70 px-3 py-2 text-xs"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{v.titulo || "Sem título"}</p>
                <p className="text-muted-foreground">
                  {quando(v.criadaEm)} · {v.tamanho.toLocaleString("pt-BR")} caracteres
                </p>
              </div>
              {i === 0 ? (
                <span className="shrink-0 rounded-full bg-success-soft px-2 py-0.5 text-success">
                  No ar
                </span>
              ) : (
                <button
                  type="button"
                  disabled={voltando !== null}
                  onClick={async () => {
                    if (
                      !window.confirm(
                        `Voltar o manual para a versão de ${quando(v.criadaEm)}? O manual de agora continua guardado na lista.`,
                      )
                    )
                      return;
                    setVoltando(v.id);
                    try {
                      await voltar({ data: { id: v.id } });
                      await Promise.all([
                        queryClient.invalidateQueries({ queryKey: ["agente-ia-atendimento"] }),
                        queryClient.invalidateQueries({
                          queryKey: ["agente-ia-versoes-do-manual"],
                        }),
                      ]);
                      toast.success("Manual voltou para a versão escolhida");
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Não foi possível voltar.");
                    } finally {
                      setVoltando(null);
                    }
                  }}
                  className="shrink-0 font-medium text-primary underline-offset-2 hover:underline disabled:opacity-50"
                >
                  {voltando === v.id ? "Voltando…" : "Voltar para esta"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
