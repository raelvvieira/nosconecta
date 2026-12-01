import { useState } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert, X } from "lucide-react";
import { getAvisoDaConexao } from "@/lib/atendimentos/conexao.functions";

/**
 * Aviso fixo no topo quando o WhatsApp está desconectado, ou "aberto" mas sem
 * receber nada há horas. Aparece em qualquer tela, para quem é de atendimentos
 * — foi um dia inteiro sem mensagens antes de alguém perceber.
 */
const CHAVE = "aviso-da-conexao-silenciado-ate";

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
  // "Fechar" silencia por uma hora neste navegador. Não some para sempre: se a
  // conexão continuar travada, o aviso volta.
  const [silenciadoAte, setSilenciadoAte] = useState<number>(() => {
    try {
      return Number(sessionStorage.getItem(CHAVE) ?? 0);
    } catch {
      return 0;
    }
  });
  const aviso = q.data;
  if (!aviso || Date.now() < silenciadoAte) return null;
  const fechar = () => {
    const ate = Date.now() + 60 * 60_000;
    try {
      sessionStorage.setItem(CHAVE, String(ate));
    } catch {
      // Sem armazenamento, vale só até recarregar a página.
    }
    setSilenciadoAte(ate);
  };
  const quando = aviso.ultimaRecebida
    ? new Date(aviso.ultimaRecebida).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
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
          {quando && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Última mensagem de paciente recebida: {quando}.
            </p>
          )}
          {pathname !== "/atendimentos/conexao" && (
            <Link
              to="/atendimentos/conexao"
              className="mt-1 inline-block font-medium text-pink hover:underline"
            >
              Abrir a Conexão
            </Link>
          )}
        </div>
        <button
          type="button"
          onClick={fechar}
          aria-label="Fechar o aviso por uma hora"
          className="press -mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
