import { createFileRoute, redirect } from "@tanstack/react-router";

// Atendimentos abre no Chat. Os indicadores foram para "Inteligência ›
// Comercial" e a conexão do WhatsApp para "Atendimentos › Conexão".
export const Route = createFileRoute("/atendimentos/")({
  ssr: false,
  beforeLoad: () => {
    throw redirect({ to: "/atendimentos/chat", replace: true });
  },
});
