// Quanto da agenda se carrega de uma vez.
//
// O banco devolve no máximo mil linhas por pedido, e a agenda lia "da mais
// antiga para a mais nova": quando o histórico passasse de mil, as consultas
// que sumiriam da tela seriam justamente as de hoje. Agora ela abre com uma
// janela recente e o futuro inteiro, e um mês antigo só é lido quando alguém
// navega até ele.

/** Dias para trás que a agenda já traz ao abrir. */
export const DIAS_DE_HISTORICO = 120;

function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** O primeiro dia que a abertura da agenda já traz. */
export function inicioDaJanela(hoje: string): string {
  return somarDias(hoje, -DIAS_DE_HISTORICO);
}

/**
 * O trecho antigo que falta para mostrar `dia`, ou nulo se a janela já cobre.
 *
 * Vai do mês anterior ao seguinte: a semana e o mês desenhados atravessam a
 * virada, e as setas do calendário andam sem esperar a cada clique. Nunca
 * entra na janela, para a mesma consulta não vir duas vezes.
 */
export function trechoAntigo(dia: string, hoje: string): { de: string; ate: string } | null {
  const inicio = inicioDaJanela(hoje);
  const [ano, mes] = dia.split("-").map(Number);
  const de = new Date(Date.UTC(ano, mes - 2, 1)).toISOString().slice(0, 10);
  const fimDoSeguinte = new Date(Date.UTC(ano, mes + 1, 0)).toISOString().slice(0, 10);
  if (de >= inicio) return null;
  const vespera = somarDias(inicio, -1);
  return { de, ate: fimDoSeguinte < vespera ? fimDoSeguinte : vespera };
}

/** Lê em páginas de mil até acabar. A consulta precisa de ordem estável. */
export async function lerEmPaginas<T>(
  montar: (
    de: number,
    ate: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const linhas: T[] = [];
  for (let p = 0; p < 30; p++) {
    const { data, error } = await montar(p * 1000, p * 1000 + 999);
    if (error) throw new Error(error.message);
    linhas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return linhas;
}
