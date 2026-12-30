import { useEffect } from "react";

/**
 * Trava a rolagem da página enquanto um pop-up está aberto.
 *
 * ── O defeito que isto conserta (30/12) ─────────────────────────────────
 *
 * No iPhone, rolar até o fim de um pop-up passava a rolar a PÁGINA de trás.
 * A página rolando faz a barra do Safari encolher e crescer, a tela muda de
 * altura, e o pop-up — centralizado na tela — pulava para cima e para baixo
 * no meio do toque. A Lays errava o botão por causa disso.
 *
 * `overflow: hidden` no body não basta no iOS (ele ignora). O que funciona é
 * prender o body com `position: fixed` no ponto onde estava e devolver a
 * rolagem exata ao fechar, para a agenda não voltar para o topo.
 *
 * Aninhável: dois pop-ups abertos não destravam a página quando só um fecha.
 */
let travas = 0;
let salvo: { y: number; estilo: string } | null = null;

export function useTravarRolagem(ativo: boolean) {
  useEffect(() => {
    if (!ativo || typeof document === "undefined") return;
    const body = document.body;
    if (travas === 0) {
      const y = window.scrollY;
      salvo = { y, estilo: body.getAttribute("style") ?? "" };
      body.style.position = "fixed";
      body.style.top = `-${y}px`;
      body.style.left = "0";
      body.style.right = "0";
      body.style.width = "100%";
      body.style.overflow = "hidden";
    }
    travas++;
    return () => {
      travas--;
      if (travas > 0 || !salvo) return;
      const { y, estilo } = salvo;
      salvo = null;
      if (estilo) body.setAttribute("style", estilo);
      else body.removeAttribute("style");
      window.scrollTo(0, y);
    };
  }, [ativo]);
}
