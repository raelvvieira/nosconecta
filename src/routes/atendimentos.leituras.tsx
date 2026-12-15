import { createFileRoute, redirect } from "@tanstack/react-router";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";

// A central da Leitura morou aqui até 15/12; agora é parte do Agente de IA.
// O endereço antigo continua valendo e leva para o Painel do dono.
export const Route = createFileRoute("/atendimentos/leituras")({
  beforeLoad: () => {
    throw redirect({ to: "/agente-ia", search: { aba: "painel" }, replace: true });
  },
  errorComponent: ({ error }) => (
    <ResponsiveRouteState error={error} title="Não foi possível abrir" semSidebar />
  ),
  notFoundComponent: () => (
    <ResponsiveRouteState title="Página não encontrada" notFound semSidebar />
  ),
});
