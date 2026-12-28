// De qual número é esta conversa (28/12).
//
// ── O problema ──────────────────────────────────────────────────────────
//
// O id de uma conversa é o próprio número de quem escreve, do jeito que o
// WhatsApp conhece: `5551999990000@s.whatsapp.net`. Com um número só na
// clínica, isso bastava. Com um número por unidade, a mesma pessoa pode
// escrever para Florianópolis E para Porto Alegre — e as duas conversas teriam
// o mesmo id. Uma cairia por cima da outra, e a resposta da Luna sairia pelo
// número errado.
//
// ── A saída ─────────────────────────────────────────────────────────────
//
// A conversa de uma unidade que NÃO é a principal ganha uma marca antes do
// "@": `5551999990000:upmfj@s.whatsapp.net`. A da principal fica exatamente
// como sempre foi — nenhuma conversa que já existe muda de id.
//
// O formato foi escolhido para não quebrar ninguém que já lê esse id:
// - continua terminando em `@s.whatsapp.net` (quem separa pessoa de grupo);
// - o ":" já aparece em id de aparelho (`5548...:12@...`), e quem extrai o
//   número já corta nele;
// - a marca é SÓ de letras, então quem tira o telefone pelos dígitos não pega
//   nenhum dígito a mais.
//
// Para a Evolution o id vai sempre SEM a marca: ela só conhece o número.

/** Só letras: "u" + uma letra (a–p) para cada um dos 8 primeiros dígitos
 *  hexadecimais do id da unidade. Determinística — não precisa ser guardada. */
export function marcaDaUnidade(unidade: string): string {
  const hex = String(unidade ?? "")
    .replace(/[^0-9a-f]/gi, "")
    .slice(0, 8)
    .toLowerCase();
  return "u" + [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
}

const COM_MARCA = /^(.*):(u[a-p]{8})(@.*)$/;

/**
 * O id da conversa no sistema.
 *
 * Unidade principal (ou nenhuma informada): o id do WhatsApp, sem tocar.
 * Outra unidade: com a marca dela.
 */
export function idDaConversa(
  jid: string,
  unidade: string | null | undefined,
  unidadePrincipal: string | null | undefined,
): string {
  const limpo = semMarca(jid);
  if (!unidade || !unidadePrincipal || unidade === unidadePrincipal) return limpo;
  const i = limpo.indexOf("@");
  if (i < 0) return limpo;
  return `${limpo.slice(0, i)}:${marcaDaUnidade(unidade)}${limpo.slice(i)}`;
}

/** O id que a Evolution conhece: sem a marca da unidade. */
export function semMarca(id: string): string {
  const texto = String(id ?? "");
  const m = COM_MARCA.exec(texto);
  return m ? `${m[1]}${m[3]}` : texto;
}

/** A marca do id, ou `null` (conversa da unidade principal). */
export function marcaDaConversa(id: string | null | undefined): string | null {
  const m = COM_MARCA.exec(String(id ?? ""));
  return m ? m[2] : null;
}

/**
 * A unidade de uma conversa.
 *
 * Sem marca: a principal. Com marca: a unidade cuja marca bate. Marca que não
 * bate com nenhuma unidade devolve `null` — e quem envia trata `null` como
 * "não sei", não como "a principal": mandar pelo número errado é o defeito
 * que este arquivo existe para impedir.
 */
export function unidadeDaConversa(
  id: string | null | undefined,
  unidades: string[],
  unidadePrincipal: string | null | undefined,
): string | null {
  const marca = marcaDaConversa(id);
  if (!marca) return unidadePrincipal ?? null;
  return unidades.find((u) => marcaDaUnidade(u) === marca) ?? null;
}
