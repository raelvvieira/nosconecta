// As conversas separadas por número da clínica.
//
// Cada unidade pode ter o próprio WhatsApp, e a unidade de uma conversa está
// na marca do id dela (`_shared/conversa-por-numero.ts`): sem marca, é do
// número principal. Aqui a caixa de entrada vira uma lista por número, em vez
// de todo mundo misturado.
import {
  marcaDaConversa,
  marcaDaUnidade,
} from "../../../supabase/functions/_shared/conversa-por-numero.ts";

export interface NumeroDaClinica {
  /** A unidade dona do número. `null` = o número principal. */
  unidade: string | null;
  nome: string;
  naoLidas: number;
}

interface Unidade {
  id: string;
  name: string;
  isDefault: boolean;
}

/** "NÓS Porto Alegre" → "Porto Alegre": o nome da clínica repetido em toda aba
 *  não ajuda a escolher. */
export const nomeCurto = (nome: string) => nome.replace(/^NÓS\s+/i, "").trim() || nome.trim();

/** Esta conversa é deste número? */
export function ehDoNumero(conversaId: string, unidade: string | null): boolean {
  const marca = marcaDaConversa(conversaId);
  return unidade ? marca === marcaDaUnidade(unidade) : marca === null;
}

/** A conversa é da unidade na tela? Sem conversa conhecida, é do principal. */
export function conversaDaUnidade(
  conversaId: string | null,
  unidade: Pick<Unidade, "id" | "isDefault"> | null | undefined,
): boolean {
  return !unidade || ehDoNumero(conversaId ?? "", unidade.isDefault ? null : unidade.id);
}

/** A unidade de uma conversa: a do número dela; no principal, a unidade principal. */
export function unidadeDaConversa(conversaId: string, unidades: Unidade[]): string | null {
  return numeroDaConversa(conversaId, unidades) ?? unidades.find((u) => u.isDefault)?.id ?? null;
}

/**
 * O contato é de quem está na tela? `marcas` são os números em que ele aparece
 * (`wa_contacts.marcas`): vazio = só o principal. `unidade` nula = as duas.
 */
export function contatoDaUnidade(
  marcas: readonly string[] | null | undefined,
  unidade: Pick<Unidade, "id" | "isDefault"> | null | undefined,
): boolean {
  if (!unidade) return true;
  const marca = unidade.isDefault ? "" : marcaDaUnidade(unidade.id);
  return marcas?.length ? marcas.includes(marca) : marca === "";
}

/** O número de uma conversa: a unidade, ou `null` para o principal. */
export function numeroDaConversa(conversaId: string, unidades: Unidade[]): string | null {
  const marca = marcaDaConversa(conversaId);
  if (!marca) return null;
  return unidades.find((u) => marcaDaUnidade(u.id) === marca)?.id ?? null;
}

/**
 * Os números que aparecem para escolher, na ordem: o principal primeiro.
 *
 * Sai das conversas que a pessoa RECEBEU — e o banco só entrega as das unidades
 * dela. Quem é só de Porto Alegre tem um número só, e a escolha nem aparece.
 */
export function numerosDaCaixa(
  conversas: { id: string; unreadCount: number }[],
  unidades: Unidade[],
): NumeroDaClinica[] {
  const principal = unidades.find((u) => u.isDefault);
  const todos: NumeroDaClinica[] = [
    { unidade: null, nome: principal ? nomeCurto(principal.name) : "Principal", naoLidas: 0 },
    ...unidades
      .filter((u) => !u.isDefault)
      .map((u) => ({ unidade: u.id, nome: nomeCurto(u.name), naoLidas: 0 })),
  ];
  return todos.flatMap((n) => {
    const dele = conversas.filter((c) => ehDoNumero(c.id, n.unidade));
    if (!dele.length) return [];
    return [{ ...n, naoLidas: dele.reduce((t, c) => t + c.unreadCount, 0) }];
  });
}
