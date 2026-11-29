import { createFileRoute, redirect } from "@tanstack/react-router";

// O Financeiro abre em Recebimentos. A análise dos indicadores mudou para
// "Inteligência › Financeiro"; este endereço antigo continua valendo.
export const Route = createFileRoute("/financeiro")({
  ssr: false,
  beforeLoad: () => {
    throw redirect({ to: "/recebimentos", replace: true });
  },
});
