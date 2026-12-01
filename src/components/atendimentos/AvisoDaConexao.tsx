import { Link, useLocation } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { getAvisoDaConexao } from "@/lib/atendimentos/conexao.functions";

/**
 * Aviso fixo no topo quando o WhatsApp está desconectado, ou "aberto" mas sem
 * receber nada há horas. Aparece em qualquer tela, para quem é de atendimentos
 * — foi um dia inteiro sem mensagens antes de alguém perceber.
 */
export function AvisoDaConexao() {
  const { pathname } = useLocation();
  const buscar = useServerFn(getAvisoDaConexao);
  const q = useQuery({
    queryKey: ["aviso-da-conexao"],
    queryFn: () => buscar(),
    refetchInterval: 5 * 60_000,
    staleTime: 60_000,
    retry: false,
  });
  const aviso = q.data;
  if (!aviso) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-50 flex justify-center px-3 pt-3 [pointer-events:none]"
    >
      <div className="flex max-w-2xl items-start gap-3 rounded-2xl border border-danger/30 bg-card/95 px-4 py-3 shadow-2 backdrop-blur-xl [pointer-events:auto]">
        <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
        <div className="min-w-0 text-sm">
          <p className="font-semibold text-danger">{aviso.titulo}</p>
          <p className="mt-0.5 text-muted-foreground">{aviso.texto}</p>
          {pathname !== "/atendimentos/conexao" && (
            <Link
              to="/atendimentos/conexao"
              className="mt-1 inline-block font-medium text-pink hover:underline"
            >
              Abrir a Conexão
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
