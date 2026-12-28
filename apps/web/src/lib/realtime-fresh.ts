/**
 * Ao (re)conectar, a tela precisa baixar tudo de novo?
 *
 * Os eventos perdidos na queda não são reenviados, então a tela sempre recarregava ao conectar. Só
 * que a conexão abre um ou dois segundos depois de a tela carregar: toda abertura baixava tudo duas
 * vezes. O servidor passou a dizer há quanto tempo algo mudou no restaurante (`idleMs` no `ready`);
 * se foi antes da última coisa que a tela sabe, ela já está em dia.
 *
 * Na dúvida, recarrega: servidor sem a marca, aparelho que ficou parado (o dia pode ter virado) ou
 * leitura que falhou / veio do guardado no meio do caminho.
 */

/** Aparelho parado por mais que isso recarrega sempre (o que depende da hora também muda). */
const MAX_GAP_MS = 5 * 60_000;

/** Folga entre a leitura da tela, o relógio do servidor e a gravação da marca. */
const MARGIN_MS = 2_000;

export interface Freshness {
  now: number;
  /** Até quando esta tela sabe de tudo: quando ela carregou ou o último sinal da conexão. */
  since: number;
  /** Há quanto tempo algo mudou no restaurante; `null`/`undefined` = o servidor não sabe dizer. */
  idleMs: number | null | undefined;
  /** Última leitura que falhou ou veio do guardado (0 = nenhuma). */
  problemAt: number;
}

export function needsReload({ now, since, idleMs, problemAt }: Freshness): boolean {
  if (typeof idleMs !== 'number') return true;
  const gap = now - since;
  // Relógio do aparelho andou para trás, ou tempo demais sem notícia.
  if (gap < 0 || gap > MAX_GAP_MS) return true;
  if (problemAt >= since - MARGIN_MS) return true;
  return idleMs <= gap + MARGIN_MS;
}

let problemAt = 0;

/** Leitura que falhou (rede, servidor fora) ou foi respondida pelo guardado: a tela não está em dia. */
export function noteReadProblem(at = Date.now()) {
  problemAt = at;
}

export const lastReadProblem = () => problemAt;
