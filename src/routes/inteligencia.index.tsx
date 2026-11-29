import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PAINEIS } from "@/components/inteligencia/AbasDaInteligencia";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { ROTA_INICIAL, podeAbrir } from "@/lib/auth/niveis-de-acesso";
import { useUnitSelection } from "@/lib/settings/unit-context";

// "Inteligência" abre no painel mais útil para o perfil: administrador na
// Visão geral, recepção no Comercial, dentista na Operação, financeiro no
// Financeiro. A ordem de preferência por nível está em `PRIMEIRO_PAINEL`.
export const Route = createFileRoute("/inteligencia/")({
  ssr: false,
  head: () => ({ meta: [{ title: "Inteligência · NÓS Conecta" }] }),
  errorComponent: ({ error }) => (
    <ResponsiveRouteState error={error} title="Não foi possível abrir a Inteligência" />
  ),
  notFoundComponent: () => <ResponsiveRouteState title="Página não encontrada" notFound />,
  component: Entrada,
});

const PRIMEIRO_PAINEL: Record<string, readonly string[]> = {
  admin: ["/inteligencia/visao-geral"],
  reception: ["/inteligencia/comercial", "/inteligencia/operacao"],
  dentist: ["/inteligencia/operacao"],
  finance: ["/inteligencia/financeiro"],
};

function Entrada() {
  const navigate = useNavigate();
  const { nivel, recursos, acessosExtras } = useUnitSelection();
  useEffect(() => {
    const ordem = [...(PRIMEIRO_PAINEL[nivel ?? ""] ?? []), ...PAINEIS.map((p) => p.to)];
    const destino = ordem.find((to) => podeAbrir(nivel, to, recursos, acessosExtras));
    navigate({ to: (destino ?? ROTA_INICIAL) as "/inicio", replace: true });
  }, [nivel, recursos, acessosExtras, navigate]);
  return null;
}
