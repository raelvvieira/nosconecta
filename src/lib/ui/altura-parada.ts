import { useEffect, useState, type CSSProperties } from "react";

/**
 * A altura da tela no momento em que o pop-up abriu, e que não muda mais.
 *
 * ── O defeito que isto conserta (01/01, vídeo da Lays) ──────────────────
 *
 * No Chrome do iPhone, arrastar faz as barras do navegador sumirem e voltarem,
 * e a cada vez a janela muda de altura NO MEIO do toque. Com `inset-0` o
 * formulário esticava junto: ficava quase do tamanho do conteúdo, os botões
 * desciam para fora da tela e não sobrava nada para rolar. O Safari e o
 * simulador não fazem isso, por isso o teste neles passava.
 *
 * Presa a um número, a tela rola igual com a barra aberta ou fechada, e com o
 * teclado também. Só girar o aparelho (muda a largura) mede de novo.
 *
 * Uso: `style={useAlturaParada(open)}` + `ALTURA_PARADA` na classe.
 */
export const ALTURA_PARADA = "h-[min(100svh,var(--altura-parada,100svh))]";

export function useAlturaParada(ativo: boolean): CSSProperties {
  const [altura, setAltura] = useState<number | null>(null);

  useEffect(() => {
    if (!ativo) return;
    let largura = 0;
    const medir = () => {
      if (window.innerWidth === largura) return;
      largura = window.innerWidth;
      // Com o teclado aberto a medida pode sair pela metade: vale o `100svh`.
      const digitando = document.activeElement?.matches("input,textarea,[contenteditable=true]");
      setAltura(digitando ? null : window.innerHeight);
    };
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [ativo]);

  return altura ? ({ "--altura-parada": `${altura}px` } as CSSProperties) : {};
}
