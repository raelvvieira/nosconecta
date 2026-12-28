import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { atualizarConversas } from "@/lib/atendimentos/conexao.functions";
import { PageHeading } from "@/components/layout/PageHeading";
import { ResponsiveRouteState } from "@/components/layout/ResponsiveRouteState";
import { WhatsappConnectionCard } from "@/components/atendimentos/WhatsappConnectionCard";
import { getDailySendUsage } from "@/lib/atendimentos/campaigns.functions";
import { NumeroDaUnidade } from "@/components/atendimentos/NumeroDaUnidade";
import { useUnitSelection } from "@/lib/settings/unit-context";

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
  // Os números das outras unidades: só o administrador conecta (o servidor
  // também recusa para os outros níveis).
  const { isAdmin, units } = useUnitSelection();
  const outrasUnidades = isAdmin ? units.filter((u) => u.active && !u.isDefault) : [];
  const buscarUso = useServerFn(getDailySendUsage);
  const uso = useQuery({
    queryKey: ["campaigns-usage"],
    queryFn: () => buscarUso(),
    staleTime: 15_000,
  });
  const qc = useQueryClient();
  const doAtualizar = useServerFn(atualizarConversas);
  const atualizar = useMutation({
    mutationFn: () => doAtualizar({ data: { horas: 48 } }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.motivo || "Não foi possível atualizar as conversas.");
        return;
      }
      const n = r.gravadas ?? 0;
      toast.success(
        n === 0
          ? "Nada faltando: as conversas já estão em dia."
          : `${n} ${n === 1 ? "mensagem recuperada" : "mensagens recuperadas"} (${r.recebidas ?? 0} de pacientes).${r.incompleto ? " Ainda há mais: clique de novo." : ""}`,
      );
      void qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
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
        {outrasUnidades.map((u) => (
          <NumeroDaUnidade key={u.id} unidade={{ id: u.id, nome: u.name }} />
        ))}
        <section className="mt-4 rounded-3xl bg-card p-5 shadow-1">
          <h2 className="text-base font-semibold tracking-[-0.01em]">Atualizar conversas</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Se alguma mensagem chegou no WhatsApp e não apareceu aqui, busque as das últimas 48
            horas. Só traz o que falta; nada é respondido automaticamente.
          </p>
          <Button
            variant="premium"
            className="press mt-3 rounded-full"
            disabled={atualizar.isPending}
            onClick={() => atualizar.mutate()}
          >
            <RefreshCw className={atualizar.isPending ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            {atualizar.isPending ? "Buscando…" : "Atualizar conversas"}
          </Button>
        </section>
      </div>
    </main>
  );
}
