import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import { getMembershipStatus } from "@/lib/auth/membership.functions";
import { sairDaConta } from "@/lib/plataforma/plataforma.functions";

/**
 * Faixa fixa enquanto a plataforma está dentro da conta de um consultório
 * parceiro. Existe para nunca haver dúvida de em qual conta se está mexendo —
 * o que for feito aqui vale como se fosse o cliente.
 */
export function FaixaDeVisita() {
  const buscar = useServerFn(getMembershipStatus);
  const sair = useServerFn(sairDaConta);
  const [saindo, setSaindo] = useState(false);
  const q = useQuery({
    queryKey: ["membership-status"],
    queryFn: () => buscar(),
    refetchInterval: 15_000,
    retry: false,
  });
  const visita = q.data?.visita;
  if (!visita) return null;
  const ate = new Date(visita.expiraEm).toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-0 z-[60] flex justify-center px-3 pb-3 [pointer-events:none] lg:bottom-auto lg:top-0 lg:pb-0 lg:pt-3"
    >
      <div className="flex items-center gap-3 rounded-full bg-foreground px-4 py-2 text-sm text-background shadow-2 [pointer-events:auto]">
        <span className="min-w-0 truncate">
          Você está na conta <strong>{visita.nome}</strong> · até {ate}
        </span>
        <button
          type="button"
          disabled={saindo}
          onClick={async () => {
            setSaindo(true);
            try {
              await sair();
              // Recarrega tudo: nenhum dado do cliente pode ficar em memória.
              window.location.href = "/plataforma";
            } catch (e) {
              setSaindo(false);
              toast.error(e instanceof Error ? e.message : "Não foi possível sair da conta.");
            }
          }}
          className="press inline-flex shrink-0 items-center gap-1.5 rounded-full bg-background/15 px-3 py-1 text-xs font-semibold hover:bg-background/25"
        >
          <LogOut className="h-3.5 w-3.5" /> {saindo ? "Saindo…" : "Sair da conta"}
        </button>
      </div>
    </div>
  );
}
