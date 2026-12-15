import { useState } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert, X } from "lucide-react";
import { getAvisoDaConexao } from "@/lib/atendimentos/conexao.functions";

/**
 * Aviso discreto, no canto de baixo, quando o WhatsApp está desconectado, ou "aberto" mas sem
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
    refetchInterval: 10 * 60_000,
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
  // Uma pílula discreta no canto, e não um quadro por cima da tela: o aviso
  // precisa existir (a conexão trava sem ninguém notar), mas não pode cobrir
  // o que a pessoa está fazendo. O texto completo fica na dica.
  const rotulo = aviso.tipo === "desconectado" ? "WhatsApp desconectado" : "WhatsApp sem receber";
  const dica = [aviso.texto, quando ? `Última mensagem de paciente recebida: ${quando}.` : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      role="status"
      title={dica}
      className="fixed bottom-3 right-3 z-40 flex items-center gap-1 rounded-full border border-danger/30 bg-card/95 py-1 pl-3 pr-1 text-xs shadow-1 backdrop-blur-xl"
    >
      <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
      {pathname !== "/atendimentos/conexao" ? (
        <Link to="/atendimentos/conexao" className="font-medium text-danger hover:underline">
          {rotulo}
        </Link>
      ) : (
        <span className="font-medium text-danger">{rotulo}</span>
      )}
      <button
        type="button"
        onClick={fechar}
        aria-label="Fechar o aviso por uma hora"
        className="press grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
