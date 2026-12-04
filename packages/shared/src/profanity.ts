/**
 * Palavrões, ofensas e termos que não podem ser ditos na comunidade (0.319, pedido do David:
 * "crie um leque de palavrões e palavras ofensivas e tudo mais que não podem ser ditas").
 *
 * Vale sempre (posts, comentários, perfis e comentários dos itens), somada à lista que cada loja
 * cadastra (`blockedWordIn`). A comparação aguenta os disfarces comuns:
 * - acento e maiúscula ("PÔRRA");
 * - número e símbolo no lugar de letra ("p0rr@", "fd$");
 * - letra repetida ("caralhoooo", "porrrra");
 * - letras separadas ("p u t a", "p.u.t.a", "c-u").
 *
 * Cada termo está escrito já "normalizado" (sem acento e sem letra repetida). Termo com `*` no
 * fim pega toda palavra que começa com ele ("merd*" pega "merda", "merdinha"); sem `*`, só a
 * palavra (ou frase) inteira, para não pegar palavra comum ("cu" não pega "cuidado"). Palavras
 * que também são comida ou coisa comum (pica-pau, rola, pinto, peito, galinha, rabo de boi,
 * gostosa, macaco, burrito, shiitake) ficaram de fora de propósito.
 */
export const OFFENSIVE_WORDS: readonly string[] = [
  // palavrões
  // "porra" sem letra repetida; sem `*` para não pegar "porão"
  'pora',
  'poras',
  'porinha',
  'porada',
  'caralh*',
  'carai',
  'caraio',
  'caralio',
  'krl',
  'crl',
  'merd*',
  'bost*',
  'puta*',
  'puto',
  'putos',
  'putinh*',
  'fod*',
  // "fuder" e família, sem `*` para não pegar "fudge"
  'fude',
  'fuder',
  'fudeu',
  'fudendo',
  'fudido',
  'fudida',
  'fudidos',
  'fudidas',
  'foda se',
  'cacet*',
  'kct',
  'pqp',
  'fdp',
  'vsf',
  'vtnc',
  'vtmnc',
  'tnc',
  'pnc',
  'cagar*',
  'cagad*',
  'cagao',
  'caguei',
  'cagou',
  'escrot*',
  // partes do corpo e sexo (vulgar)
  'cu',
  'cus',
  'cuzao*',
  'cuzinh*',
  'buceta*',
  'boceta*',
  'xoxot*',
  'xerec*',
  'xota',
  'xotas',
  'piroc*',
  'punhet*',
  'siriric*',
  'boquet*',
  'tetas',
  'tetud*',
  'porn*',
  'nudes',
  'xvideos',
  // ofensas
  'arombad*', // arrombado
  'babac*',
  'otari*',
  'idiot*',
  'imbecil*',
  'retardad*',
  'debil mental',
  'mongoloid*',
  'burro',
  'burra',
  'burros',
  'buras', // burras
  'vagabund*',
  'vadia*',
  'piranha',
  'piranhas',
  'rapariga*',
  'quenga*',
  'biscat*',
  'safad*',
  'canalh*',
  'desgracad*',
  'lazarent*',
  'cretin*',
  'corno*',
  'corna',
  'cornas',
  'chifrud*',
  'broxa*',
  'lixo humano',
  // preconceito (orientação, gênero, cor, deficiência)
  'viado',
  'viados',
  'viadinh*',
  'viadao',
  'viadagem',
  'bicha',
  'bichas',
  'bichinha',
  'bichona',
  'baitol*',
  'boiol*',
  'sapatao*',
  'travec*',
  'crioulo',
  'crioula',
  'ticao',
  'macaco imundo',
  'preto imundo',
  'aleijad*',
  // violência
  'estupr*',
  'pedofil*',
  'vou te matar',
  'se mata',
  'vai morer', // vai morrer
  // inglês
  'fuck*',
  'motherfuck*',
  'shit',
  'shits',
  'shity', // shitty
  'bulshit', // bullshit
  'bitch*',
  'ashole*', // asshole
  'bastard*',
  'cunt*',
  'whore*',
  'slut*',
  'pusy', // pussy
  'dickhead',
  'niger', // nigger (sem `*` para não pegar "Nigéria")
  'nigers',
  'niga',
  'nigas',
  'fagot', // faggot (sem `*` para não pegar "fagote")
  'fagots',
  'retard',
  'retards',
  'kys',
];

/** Letras que viram número ou símbolo para fugir do filtro. */
const LEET: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  '@': 'a',
  $: 's',
};

/**
 * Texto do jeito que o filtro compara: palavras sem acento, minúsculas, sem letra repetida, com
 * número/símbolo trocado por letra (só dentro de palavra com letra) e as letras soltas juntadas
 * ("p u t a" vira "puta").
 */
export function profanityText(text: string): string {
  const raw = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const tokens = raw
    .split(/[^a-z0-9@$]+/)
    // "@fulano" (marcação) não vira "afulano".
    .map((t) => t.replace(/^@+/, ''))
    .filter(Boolean)
    .map((t) => (/[a-z]/.test(t) ? t.replace(/[0-9@$]/g, (c) => LEET[c] ?? '') : t))
    .map((t) => t.replace(/[^a-z0-9]/g, '').replace(/(.)\1+/g, '$1'))
    .filter(Boolean);
  // Letras soltas em sequência ("p u t a", "c u") viram uma palavra só.
  const out: string[] = [];
  let run = '';
  for (const t of tokens) {
    if (t.length === 1 && /[a-z]/.test(t)) {
      run += t;
      continue;
    }
    if (run) out.push(run.replace(/(.)\1+/g, '$1'));
    run = '';
    out.push(t);
  }
  if (run) out.push(run.replace(/(.)\1+/g, '$1'));
  return out.join(' ');
}

/** O termo da lista escrito do mesmo jeito que o texto (sem `*`). */
function entryText(w: string) {
  return profanityText(w.replace(/\*$/, ''));
}

const ENTRIES = OFFENSIVE_WORDS.map((w) => ({ w, k: entryText(w), stem: w.endsWith('*') }));

/** O texto tem palavrão ou ofensa? Devolve o termo da lista que pegou (para log e teste), ou null. */
export function offensiveWordIn(text: string): string | null {
  const t = profanityText(text);
  if (!t) return null;
  const padded = ` ${t} `;
  for (const e of ENTRIES) {
    if (!e.k) continue;
    if (e.stem ? padded.includes(` ${e.k}`) : padded.includes(` ${e.k} `)) return e.w;
  }
  return null;
}

/** Mensagem padrão quando o texto tem palavrão ou ofensa. */
export const OFFENSIVE_MESSAGE =
  'Esse texto tem uma palavra ofensiva ou que não é permitida aqui. Mude o texto e tente de novo.';
