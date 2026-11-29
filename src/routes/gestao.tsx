import { createFileRoute, redirect } from "@tanstack/react-router";

// A Gestão virou "Inteligência › Visão geral". Os links antigos continuam
// valendo, com o mês e a unidade que traziam.
export const Route = createFileRoute("/gestao")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>) => ({
    mes: typeof s.mes === "string" ? s.mes : undefined,
    unidade: typeof s.unidade === "string" ? s.unidade : undefined,
  }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/inteligencia/visao-geral", search, replace: true });
  },
});
