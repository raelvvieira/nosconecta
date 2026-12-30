import { useState } from "react";
import { cn } from "@/lib/utils";

/** A partir daqui o texto entra recolhido: uma evolução longa não pode
 *  empurrar todas as outras para fora da tela. */
const LONGO = 420;

export function TextoDaAnotacao({ texto, className }: { texto: string; className?: string }) {
  const [inteiro, setInteiro] = useState(false);
  const longo = texto.length > LONGO || texto.split("\n").length > 8;
  return (
    <>
      <p
        className={cn(
          "whitespace-pre-line break-words text-sm",
          longo && !inteiro && "line-clamp-6",
          className,
        )}
      >
        {texto}
      </p>
      {longo && (
        <button
          type="button"
          onClick={() => setInteiro((v) => !v)}
          className="mt-1 text-xs font-medium text-pink hover:underline"
        >
          {inteiro ? "Mostrar menos" : "Ler tudo"}
        </button>
      )}
    </>
  );
}
