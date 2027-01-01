import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { estaLivre, podeTentar, temVersaoNova, type Tentativa } from "./regras";

/**
 * Recarrega o sistema quando sai uma versão nova.
 *
 * O sistema é uma página só: a aba que fica aberta no celular continua com o
 * código do dia em que foi aberta. Em 01/01 uma correção estava no ar e quem
 * precisava dela seguia na tela antiga.
 *
 * A recarga acontece ao VOLTAR para o sistema, ao trocar de tela, ou depois de
 * um tempo parado. Nunca no meio de um formulário: ver `estaLivre`.
 *
 * `VITE_VERSAO` e `/versao.json` são gravados por `publicar-site.mjs`. Sem eles
 * (no Lovable, no computador de quem programa) nada disto liga.
 */
const VERSAO = import.meta.env.VITE_VERSAO as string | undefined;
const CHAVE = "nos:recarga-de-versao";
const ENTRE_CONSULTAS = 5 * 60_000;
const PARADO = 5 * 60_000;
const PUBLICAS = ["/auth", "/convite", "/club", "/comecar"];

const ABERTOS = [
  "[data-rolagem]",
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
].join(",");
const CONTROLES =
  '[role="switch"],[role="checkbox"],[role="radio"],[role="slider"],[role="combobox"],[role="option"]';

function lerTentativa(): Tentativa | null {
  try {
    return JSON.parse(sessionStorage.getItem(CHAVE) ?? "null");
  } catch {
    return null;
  }
}

/** Um campo de texto apagado não segura nada; os outros, mexidos, seguram. */
function temConteudo(el: Element): boolean {
  if (el instanceof HTMLTextAreaElement) return el.value.trim() !== "";
  if (el instanceof HTMLInputElement && !["checkbox", "radio"].includes(el.type))
    return el.value.trim() !== "";
  if (el instanceof HTMLElement && el.isContentEditable) return !!el.textContent?.trim();
  return true;
}

export function AtualizarSozinho() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const queryClient = useQueryClient();
  const publica = PUBLICAS.some((p) => pathname.startsWith(p));
  const tentar = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!VERSAO || publica) return;
    let nova: string | null = null;
    let consultadoEm = 0;
    let mexeuEm = Date.now();
    const mexidos = new Set<Element>();

    const livre = () => {
      for (const el of mexidos) if (!el.isConnected) mexidos.delete(el);
      return estaLivre({
        janelaAberta: !!document.querySelector(ABERTOS),
        campoPreenchido: [...mexidos].some(temConteudo),
        salvando: queryClient.isMutating() > 0,
        midia:
          !!document.querySelector("[data-segura-recarga]") ||
          [...document.querySelectorAll<HTMLMediaElement>("audio,video")].some((m) => !m.paused),
      });
    };

    const recarregar = () => {
      if (!nova || !navigator.onLine || !livre()) return;
      const agora = Date.now();
      if (!podeTentar(lerTentativa(), nova, agora)) return;
      try {
        sessionStorage.setItem(CHAVE, JSON.stringify({ versao: nova, quando: agora }));
      } catch {
        // Sem onde anotar a tentativa, recarregar poderia virar laço.
        return;
      }
      window.location.reload();
    };
    tentar.current = recarregar;

    const consultar = async () => {
      consultadoEm = Date.now();
      try {
        const r = await fetch("/versao.json", { cache: "no-store" });
        if (!r.ok) return;
        const { versao } = (await r.json()) as { versao?: unknown };
        nova = temVersaoNova(VERSAO, versao) ? versao : null;
      } catch {
        // Sem internet, ou endereço sem o arquivo: fica como está.
      }
    };

    const voltou = async () => {
      if (document.visibilityState !== "visible") return;
      const chegou = Date.now();
      await consultar();
      // Resposta lenta: a pessoa já está usando a tela; fica para a próxima.
      if (Date.now() - chegou < 4_000 && mexeuEm < chegou) recarregar();
    };
    const mexeu = () => {
      mexeuEm = Date.now();
    };
    const preencheu = (e: Event) => {
      mexeu();
      if (e.target instanceof Element) mexidos.add(e.target);
    };
    const clicou = (e: Event) => {
      const controle = e.target instanceof Element ? e.target.closest(CONTROLES) : null;
      if (controle) mexidos.add(controle);
    };
    // A tela pedida era da versão antiga e já não existe no servidor.
    const telaSumiu = () => void consultar().then(recarregar);

    const relogio = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - consultadoEm >= ENTRE_CONSULTAS) void consultar();
      if (Date.now() - mexeuEm >= PARADO) recarregar();
    }, 30_000);

    void consultar();
    document.addEventListener("visibilitychange", voltou);
    document.addEventListener("pointerdown", mexeu, true);
    document.addEventListener("keydown", mexeu, true);
    document.addEventListener("input", preencheu, true);
    document.addEventListener("change", preencheu, true);
    document.addEventListener("click", clicou, true);
    window.addEventListener("vite:preloadError", telaSumiu);
    return () => {
      tentar.current = null;
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", voltou);
      document.removeEventListener("pointerdown", mexeu, true);
      document.removeEventListener("keydown", mexeu, true);
      document.removeEventListener("input", preencheu, true);
      document.removeEventListener("change", preencheu, true);
      document.removeEventListener("click", clicou, true);
      window.removeEventListener("vite:preloadError", telaSumiu);
    };
  }, [publica, queryClient]);

  // Trocar de tela já é uma espera: recarregar aqui não interrompe nada.
  const anterior = useRef(pathname);
  useEffect(() => {
    if (anterior.current === pathname) return;
    anterior.current = pathname;
    const t = setTimeout(() => tentar.current?.(), 50);
    return () => clearTimeout(t);
  }, [pathname]);

  return null;
}
