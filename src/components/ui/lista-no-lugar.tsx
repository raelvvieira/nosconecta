import { useEffect, useRef, type ReactNode } from "react";
import { ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Um seletor que abre NO LUGAR do campo, e não por cima dele.
 *
 * ── Por que não um popover ──────────────────────────────────────────────
 *
 * No celular o popover flutua sobre o formulário — que já é um modal —, cobre
 * o rótulo e o próprio campo, e quando o teclado sobe ele pula para cima e
 * esconde o que a pessoa está digitando. Foi a queixa no "Novo agendamento"
 * (29/12): a lista de pacientes tampava a busca.
 *
 * Aqui o campo vira a caixa de busca e a lista desce logo abaixo, dentro do
 * fluxo da página: o resto do formulário é empurrado para baixo, nada fica por
 * cima de nada. Fecha ao escolher, com Esc, ou tocando fora.
 */
export function ListaNoLugar({
  open,
  onOpenChange,
  disabled,
  valor,
  placeholder,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  /** O que o campo mostra fechado. Vazio mostra o `placeholder`. */
  valor: ReactNode;
  placeholder: string;
  className?: string;
  /** O conteúdo aberto: a busca (`CommandInput`) e a lista, num `Command`. */
  children: ReactNode;
}) {
  const caixa = useRef<HTMLDivElement>(null);

  // Tocar fora fecha — mas só DEPOIS do toque terminar. Fechava no
  // `pointerdown`: a lista sumia com o dedo ainda na tela, o formulário subia e
  // o clique caía no campo de baixo (01/01: tocar em "Sala" abria a data).
  // Rolar não conta como toque: o navegador manda `pointercancel`.
  useEffect(() => {
    if (!open) return;
    let inicio: { x: number; y: number } | null = null;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const desceu = (e: PointerEvent) => {
      const ehFora = !!caixa.current && !caixa.current.contains(e.target as Node);
      inicio = ehFora ? { x: e.clientX, y: e.clientY } : null;
    };
    const subiu = (e: PointerEvent) => {
      const de = inicio;
      inicio = null;
      if (!de || Math.hypot(e.clientX - de.x, e.clientY - de.y) > 10) return;
      // O `click` vem logo depois do `pointerup`; fecha quando ele já chegou.
      espera = setTimeout(() => onOpenChange(false), 60);
    };
    const cancelou = () => {
      inicio = null;
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onOpenChange(false);
      }
    };
    document.addEventListener("pointerdown", desceu, true);
    document.addEventListener("pointerup", subiu, true);
    document.addEventListener("pointercancel", cancelou, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      clearTimeout(espera);
      document.removeEventListener("pointerdown", desceu, true);
      document.removeEventListener("pointerup", subiu, true);
      document.removeEventListener("pointercancel", cancelou, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open, onOpenChange]);

  // No computador, rola só o necessário para a lista caber. No celular ela vai
  // para o topo: o teclado cobre a metade de baixo, e as opções ficavam atrás.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      const el = caixa.current;
      const rolagem = el?.closest("[data-rolagem]");
      if (el && rolagem && window.matchMedia("(max-width: 1023px)").matches) {
        // Só a caixa do formulário: `scrollIntoView` rola também tudo o que
        // está em volta, e empurrava o título para fora da tela.
        const sobra = el.getBoundingClientRect().top - rolagem.getBoundingClientRect().top;
        rolagem.scrollTo({ top: rolagem.scrollTop + sobra - 32, behavior: "smooth" });
      } else {
        el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }, 60);
    return () => clearTimeout(t);
  }, [open]);

  if (!open) {
    return (
      <button
        type="button"
        role="combobox"
        aria-expanded={false}
        disabled={disabled}
        onClick={() => onOpenChange(true)}
        className={cn(
          "flex h-11 w-full items-center justify-between rounded-xl border border-input bg-background px-3 py-2 text-sm",
          "ring-offset-background transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
      >
        <span className={cn("min-w-0 truncate text-left", !valor && "text-muted-foreground")}>
          {valor || placeholder}
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
      </button>
    );
  }

  return (
    <div
      ref={caixa}
      className={cn(
        "w-full overflow-hidden rounded-xl border border-ring/40 bg-background shadow-sm ring-2 ring-ring/15",
        "animate-in fade-in-0 slide-in-from-top-1 duration-150",
        // No computador a lista rola sozinha. No celular, não: com o teclado
        // aberto ela ocupava todo o vão do pop-up e o dedo só conseguia rolar a
        // lista, nunca o formulário. Ali existe uma rolagem só, a do pop-up.
        "lg:[&_[cmdk-list]]:max-h-56",
        "max-lg:[&_[cmdk-list]]:max-h-none max-lg:[&_[cmdk-list]]:overflow-visible",
        "max-lg:[&_[cmdk-item]]:min-h-11",
      )}
    >
      {children}
    </div>
  );
}
