import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { PageHeading } from "@/components/layout/PageHeading";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { WhatsappConnectionCard } from "@/components/atendimentos/WhatsappConnectionCard";
import { getDailySendUsage } from "@/lib/atendimentos/campaigns.functions";

// A conexão do WhatsApp, separada dos indicadores: aqui se conecta o número e
// se acompanha o uso do dia.
export const Route = createFileRoute("/atendimentos/conexao")({
  ssr: false,
  head: () => ({ meta: [{ title: "Conexão · Atendimentos · NÓS Conecta" }] }),
  errorComponent: ({ error }) => (
    <ResponsiveRouteState error={error} title="Não foi possível carregar a conexão" semSidebar />
  ),
  notFoundComponent: () => (
    <ResponsiveRouteState title="Página não encontrada" notFound semSidebar />
  ),
  component: ConexaoPage,
});

function ConexaoPage() {
  const buscarUso = useServerFn(getDailySendUsage);
  const uso = useQuery({
    queryKey: ["campaigns-usage"],
    queryFn: () => buscarUso(),
    staleTime: 15_000,
  });
  return (
    <main className="flex flex-1 flex-col pb-nav lg:pb-8">
      <PageHeading
        className="px-4 pb-4 pt-6 sm:px-6 lg:px-10 lg:pt-7"
        title="Conexão do WhatsApp"
        subtitle="Conecte o número do consultório e acompanhe o uso do dia."
      />
      <div className="max-w-xl px-4 sm:px-6 lg:px-10">
        <WhatsappConnectionCard dailyUsage={uso.data} />
      </div>
    </main>
  );
}
