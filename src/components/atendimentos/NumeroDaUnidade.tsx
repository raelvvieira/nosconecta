import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getConexaoPropria } from "@/lib/atendimentos/conexao.functions";
import { formatWhatsappNumber } from "@/lib/atendimentos/phone";
import { ConectarWhatsapp } from "./ConectarWhatsapp";

/**
 * O número de WhatsApp de uma unidade que não é a principal (28/12).
 *
 * Cada unidade pode ter o próprio número: quem escreve para ele é atendido
 * por ele, e a Luna já sabe a cidade. Enquanto a unidade não tiver número, os
 * pacientes dela continuam falando com a clínica pelo número principal — nada
 * para de funcionar.
 */
export function NumeroDaUnidade({ unidade }: { unidade: { id: string; nome: string } }) {
  const buscar = useServerFn(getConexaoPropria);
  const [aberto, setAberto] = useState(false);
  const estado = useQuery({
    queryKey: ["conexao-propria", unidade.id],
    queryFn: () => buscar({ data: { unidade: unidade.id } }),
    staleTime: 15_000,
  });
  const c = estado.data;
  const conectado = c?.estado === "open";

  return (
    <section className="mt-4 rounded-3xl bg-card p-5 shadow-1">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted">
          <Smartphone className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold tracking-[-0.01em]">
            Número de {unidade.nome.trim()}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {estado.isLoading
              ? "Verificando…"
              : conectado
                ? `Conectado${c?.telefone ? ` · ${formatWhatsappNumber(c.telefone)}` : ""}. Quem escreve para este número é atendido por ele.`
                : "Sem número próprio. Os pacientes desta unidade falam pelo número principal até você conectar um."}
          </p>
          <Button
            variant={conectado ? "outline" : "premium"}
            className="press mt-3 rounded-full"
            onClick={() => setAberto(true)}
          >
            {conectado ? "Ver conexão" : "Conectar número"}
          </Button>
        </div>
      </div>
      <ConectarWhatsapp open={aberto} onOpenChange={setAberto} unidade={unidade} />
    </section>
  );
}
