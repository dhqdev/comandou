/**
 * Tabela NCM oficial (Siscomex › Classificação fiscal › Nomenclatura, download em JSON). Cada
 * linha é um nível da árvore (capítulo "01", posição "01.01", subposições "0101.2", "0101.21",
 * item "0101.21.00"); só os códigos de 8 números vão na nota. A descrição do item sozinha às vezes
 * não diz nada ("-- Outros"), então cada NCM leva a descrição da posição e dos níveis de cima.
 */

export interface NcmLinha {
  code: string;
  description: string;
}

export interface TabelaNcm {
  /** "Vigente a partir de 01/04/2025" ou parecido (como veio). */
  versao: string | null;
  ato: string | null;
  linhas: NcmLinha[];
}

export class TabelaNcmInvalida extends Error {}

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** "-- Reprodutores de raça pura:" → "Reprodutores de raça pura". */
function limpa(d: string): string {
  return d
    .replace(/^[\s\-–—]+/, '')
    .replace(/\s+/g, ' ')
    .replace(/[:\s]+$/, '')
    .trim();
}

/** dd/mm/aaaa já passou? (fim de vigência; 31/12/9999 = vigente) */
function venceu(fim: string, hoje: Date): boolean {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(fim);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 23, 59, 59));
  return d.getTime() < hoje.getTime();
}

/** Lê o JSON do Siscomex. Lança `TabelaNcmInvalida` se não parecer a tabela. */
export function lerTabelaNcm(json: unknown, hoje = new Date()): TabelaNcm {
  const b = (json && typeof json === 'object' ? json : {}) as Obj;
  const lista = b.Nomenclaturas ?? b.nomenclaturas;
  if (!Array.isArray(lista)) throw new TabelaNcmInvalida('O arquivo não tem a lista de NCM');
  const nivel = new Map<string, string>();
  for (const raw of lista) {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Obj;
    const code = str(o.Codigo ?? o.codigo).replace(/\D/g, '');
    const desc = limpa(str(o.Descricao ?? o.descricao));
    if (!code || code.length > 8 || !desc) continue;
    if (venceu(str(o.Data_Fim ?? o.data_fim), hoje)) continue;
    nivel.set(code, desc);
  }
  const linhas: NcmLinha[] = [];
  for (const [code, desc] of nivel) {
    if (code.length !== 8) continue;
    const partes: string[] = [];
    for (const n of [4, 5, 6, 7]) {
      const p = nivel.get(code.slice(0, n));
      if (p && p !== partes.at(-1)) partes.push(p);
    }
    if (desc !== partes.at(-1)) partes.push(desc);
    linhas.push({ code, description: partes.join(' › ').slice(0, 1000) });
  }
  linhas.sort((a, b) => a.code.localeCompare(b.code));
  // Uma tabela de verdade tem milhares de itens: pouca coisa é arquivo errado ou cortado.
  if (linhas.length < 1000)
    throw new TabelaNcmInvalida(`A tabela veio com ${linhas.length} NCM (esperado milhares)`);
  return {
    versao: str(b.Data_Ultima_Atualizacao_NCM) || null,
    ato: str(b.Ato) || null,
    linhas,
  };
}

/** Texto para buscar: minúsculas e sem acentos. */
export const paraBusca = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
