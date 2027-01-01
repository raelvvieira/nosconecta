import { useEffect, type RefObject } from "react";

/**
 * Mantém um pop-up dentro do pedaço da tela que o teclado não cobre.
 *
 * No celular o teclado não encolhe a página: ele passa por cima. Um pop-up
 * preso à tela inteira ficava com os botões atrás do teclado, e o iPhone
 * empurrava tudo para cima e para baixo tentando mostrar o campo tocado — a
 * Lays via o agendamento "se ajustando" e errava os botões (01/01).
 *
 * Aqui o contêiner passa a ter a posição e a altura da área visível. Direto no
 * elemento, sem estado: redesenhar o formulário no meio do toque seria trocar
 * um salto por outro. Com zoom de pinça não mexe — quem aproximou quer ver de
 * perto, não que o pop-up encolha.
 */
export function useAreaVisivel(ref: RefObject<HTMLElement | null>, ativo: boolean) {
  useEffect(() => {
    const vv = typeof window === "undefined" ? null : window.visualViewport;
    if (!ativo || !vv) return;
    let quadro = 0;
    let altura = 0;
    const ajustar = () => {
      quadro = 0;
      const el = ref.current;
      if (!el || vv.scale > 1.01) return;
      const nova = Math.round(vv.height);
      el.style.top = `${Math.round(vv.offsetTop)}px`;
      el.style.bottom = "auto";
      el.style.height = `${nova}px`;
      // Só quando encolheu (o teclado subiu): traz o campo de volta à vista.
      if (altura && nova < altura - 80) mostrarCampo(el);
      altura = nova;
      el.toggleAttribute("data-teclado", nova < window.innerHeight - 120);
    };
    const pedir = () => {
      if (!quadro) quadro = requestAnimationFrame(ajustar);
    };
    // Com o teclado aberto o iPhone deixa arrastar a página inteira. Arrastar o
    // título, os botões ou o fundo não pode mexer em nada; onde há o que rolar,
    // o gesto passa intacto.
    const segurar = (e: TouchEvent) => {
      if (e.touches.length > 1 || !e.cancelable) return;
      if (!temOQueRolar(e.target, ref.current)) e.preventDefault();
    };
    const alvo = ref.current;
    alvo?.addEventListener("touchmove", segurar, { passive: false });
    ajustar();
    vv.addEventListener("resize", pedir);
    vv.addEventListener("scroll", pedir);
    return () => {
      if (quadro) cancelAnimationFrame(quadro);
      alvo?.removeEventListener("touchmove", segurar);
      vv.removeEventListener("resize", pedir);
      vv.removeEventListener("scroll", pedir);
    };
  }, [ref, ativo]);
}

/** O toque está dentro de alguma área com conteúdo sobrando? */
function temOQueRolar(de: EventTarget | null, ate: HTMLElement | null): boolean {
  for (let p = de instanceof Element ? de : null; p && p !== ate; p = p.parentElement) {
    // O seletor de data e afins têm gesto próprio.
    if (p instanceof HTMLInputElement || p instanceof HTMLTextAreaElement) return true;
    if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY))
      return true;
  }
  return false;
}

/** Rola só a área interna do pop-up. `scrollIntoView` rolaria a página junto. */
function mostrarCampo(dentro: HTMLElement) {
  const campo = document.activeElement;
  if (!(campo instanceof HTMLElement) || !dentro.contains(campo)) return;
  for (let p = campo.parentElement; p && p !== dentro; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight || getComputedStyle(p).overflowY !== "auto") continue;
    const c = campo.getBoundingClientRect();
    const r = p.getBoundingClientRect();
    if (c.top < r.top || c.bottom > r.bottom) p.scrollTop += c.top - r.top - 48;
    return;
  }
}
