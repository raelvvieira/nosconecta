import { Link, useLocation } from "@tanstack/react-router";
import { podeAbrir } from "@/lib/auth/niveis-de-acesso";
import { useUnitSelection } from "@/lib/settings/unit-context";
import { cn } from "@/lib/utils";

/** Os quatro painéis, na ordem do menu. */
export const PAINEIS = [
  { to: "/inteligencia/visao-geral", rotulo: "Visão geral" },
  { to: "/inteligencia/operacao", rotulo: "Operação" },
  { to: "/inteligencia/comercial", rotulo: "Comercial" },
  { to: "/inteligencia/financeiro", rotulo: "Financeiro" },
] as const;

/** As abas da Inteligência: só os painéis que o nível da pessoa alcança. */
export function AbasDaInteligencia({ className }: { className?: string }) {
  const { pathname } = useLocation();
  const { nivel, recursos, acessosExtras } = useUnitSelection();
  const visiveis = PAINEIS.filter((p) => podeAbrir(nivel, p.to, recursos, acessosExtras));
  if (visiveis.length < 2) return null;
  return (
    <nav
      aria-label="Painéis da Inteligência"
      className={cn(
        // Só no celular: no computador os painéis já estão no menu lateral, e
        // repetir a mesma escolha em dois lugares confunde.
        "-mx-1 mb-5 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none] lg:hidden",
        className,
      )}
    >
      {visiveis.map((p) => {
        const ativo = pathname === p.to;
        return (
          <Link
            key={p.to}
            to={p.to}
            aria-current={ativo ? "page" : undefined}
            className={cn(
              "press shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors duration-200",
              ativo
                ? "bg-foreground text-background shadow-1"
                : "bg-card text-muted-foreground shadow-1 hover:text-foreground",
            )}
          >
            {p.rotulo}
          </Link>
        );
      })}
    </nav>
  );
}
