import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  marcarPedidoVisto,
  pedidosDeHorarioNovos,
} from "@/lib/notifications/pedidos-de-horario.functions";

/**
 * O pop-up de "alguém pediu um horário" (11/12): uma locação de sala ou um
 * atendimento marcado por uma profissional parceira. Aparece em qualquer tela
 * para quem aprova (recepção e administração), diz quem pediu e quando, e
 * some quando a pessoa vê o pedido ou fecha. O aviso continua no sino.
 */
export function AvisoDePedidoDeHorario() {
  const buscar = useServerFn(pedidosDeHorarioNovos);
  const visto = useServerFn(marcarPedidoVisto);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["pedidos-de-horario"],
    queryFn: () => buscar(),
    refetchInterval: 2 * 60_000,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    retry: false,
  });
  const m = useMutation({
    mutationFn: (ids: string[]) => visto({ data: { ids } }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["pedidos-de-horario"] });
      qc.invalidateQueries({ queryKey: ["clinic-notifications"] });
    },
  });
  const pedidos = q.data ?? [];
  if (!pedidos.length) return null;
  const [primeiro] = pedidos;
  const mais = pedidos.length - 1;
  const fechar = () => m.mutate(pedidos.map((p) => p.id));

  return (
    <div
      role="alert"
      className="fixed right-3 top-3 z-50 w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-border bg-card/95 p-4 shadow-2 backdrop-blur-xl"
    >
      <div className="flex items-start gap-3">
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
          style={{ background: "var(--violet-soft)" }}
        >
          <CalendarClock className="h-5 w-5" style={{ color: "var(--violet)" }} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">{primeiro.title}</p>
          {primeiro.body && <p className="mt-0.5 text-sm text-muted-foreground">{primeiro.body}</p>}
          {mais > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">
              + {mais} {mais === 1 ? "outro pedido" : "outros pedidos"}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={fechar}
          aria-label="Fechar"
          className="press -mr-1 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={fechar}>
          Depois
        </Button>
        <Button variant="premium" size="sm" asChild>
          <Link
            to={primeiro.url === "/locacoes" ? "/locacoes" : "/agenda"}
            onClick={() => m.mutate([primeiro.id])}
          >
            Ver pedido
          </Link>
        </Button>
      </div>
    </div>
  );
}
