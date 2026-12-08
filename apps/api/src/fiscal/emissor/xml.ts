/**
 * XML do emissor próprio, sem biblioteca: o montador já escreve na forma canônica (C14N 1.0
 * inclusiva) e o leitor entende só o necessário para as respostas da SEFAZ.
 *
 * Forma canônica, para a assinatura não depender de como alguém formata o texto:
 * - nada entre as tags (sem espaço nem quebra de linha);
 * - tag vazia nunca sai (`tag()` devolve '' sem conteúdo; o leiaute não tem tag obrigatória vazia);
 * - nunca `<a/>`: sempre `<a></a>` (só acontece no Signature, que monta à mão);
 * - atributos em ordem alfabética, `xmlns` antes dos outros;
 * - texto escapado como a C14N escreve (`&amp; &lt; &gt; &#xD;`; nos atributos `&quot;` e os
 *   brancos `&#x9; &#xA; &#xD;`).
 */

/** Texto de um campo do leiaute (TString): sem quebra de linha, sem espaço nas pontas, Latin-1. */
const REPLACE: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '‚': "'",
  '“': '"',
  '”': '"',
  '„': '"',
  '–': '-',
  '—': '-',
  '…': '...',
  '€': 'EUR',
  '™': 'TM',
};

/**
 * Limpa um texto para o leiaute: troca aspas e travessões "bonitos", tira emoji e tudo fora do
 * Latin-1 (o XSD aceita só até ÿ), junta os brancos num espaço e corta no tamanho máximo.
 */
export function clean(v: unknown, max = 60): string {
  const s = (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
    .replace(/[‘-„–—…€™]/g, (c) => REPLACE[c] ?? '')
    .normalize('NFC');
  let out = '';
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    if (code <= 0xff) {
      out += code < 0x20 || (code >= 0x7f && code < 0xa0) ? ' ' : ch;
      continue;
    }
    // Letra com acento fora do Latin-1 (ex.: ő) vira a letra sem o acento; o resto sai.
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (base.length === 1 && base.codePointAt(0)! <= 0xff) out += base;
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

/** Escapa texto de elemento como a C14N. */
export function escText(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r/g, '&#xD;');
}

/** Escapa valor de atributo como a C14N. */
export function escAttr(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#x9;')
    .replace(/\n/g, '&#xA;')
    .replace(/\r/g, '&#xD;');
}

export type Attrs = Record<string, string | number | null | undefined>;

/** Atributos na ordem da C14N: `xmlns` primeiro, `xmlns:x` depois, o resto em ordem alfabética. */
export function attrs(a: Attrs | undefined): string {
  if (!a) return '';
  const rank = (k: string) => (k === 'xmlns' ? 0 : k.startsWith('xmlns:') ? 1 : 2);
  return Object.entries(a)
    .filter(([, v]) => v !== null && v !== undefined)
    .sort(([x], [y]) => rank(x) - rank(y) || (x < y ? -1 : x > y ? 1 : 0))
    .map(([k, v]) => ` ${k}="${escAttr(String(v))}"`)
    .join('');
}

/** Elemento com conteúdo já montado (filhos). Sem conteúdo, não sai nada. */
export function tag(name: string, inner: string | null | undefined, a?: Attrs): string {
  if (inner === null || inner === undefined || inner === '') return '';
  return `<${name}${attrs(a)}>${inner}</${name}>`;
}

/** Elemento de texto: escapa o valor. Vazio (null, undefined, '') não sai. */
export function val(name: string, v: string | number | null | undefined, a?: Attrs): string {
  if (v === null || v === undefined || v === '') return '';
  return tag(name, escText(String(v)), a);
}

/** Junta pedaços já montados (ignora vazios e falsos). */
export function join(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join('');
}

// ------------------------------------------------------------------------------------- leitura

export interface XmlEl {
  /** Nome sem o prefixo do namespace (`soap:Body` vira `Body`). */
  name: string;
  /** Nome como veio (com prefixo). */
  qname: string;
  attrs: Record<string, string>;
  children: (XmlEl | string)[];
  /** Posição no texto original: `raw.slice(start, end)` é o elemento inteiro como veio. */
  start: number;
  end: number;
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

/** Erro de leitura do XML (a resposta da SEFAZ veio quebrada). */
export class XmlReadError extends Error {}

/**
 * Lê um XML bem formado (as respostas da SEFAZ). Recusa DOCTYPE e entidades externas: nada de
 * DTD num texto que veio de fora.
 */
export function parseXml(xml: string): XmlEl {
  const s = xml.replace(/^﻿/, '');
  if (/<!DOCTYPE|<!ENTITY/i.test(s)) throw new XmlReadError('XML com DOCTYPE recusado');
  const root: XmlEl = {
    name: '#doc',
    qname: '#doc',
    attrs: {},
    children: [],
    start: 0,
    end: s.length,
  };
  const stack: XmlEl[] = [root];
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) {
      const tail = s.slice(i);
      if (tail.trim()) stack[stack.length - 1]!.children.push(decode(tail));
      break;
    }
    if (lt > i) {
      const text = s.slice(i, lt);
      if (stack.length > 1) stack[stack.length - 1]!.children.push(decode(text));
    }
    if (s.startsWith('<?', lt)) {
      const e = s.indexOf('?>', lt);
      if (e < 0) throw new XmlReadError('instrução sem fim');
      i = e + 2;
      continue;
    }
    if (s.startsWith('<!--', lt)) {
      const e = s.indexOf('-->', lt);
      if (e < 0) throw new XmlReadError('comentário sem fim');
      i = e + 3;
      continue;
    }
    if (s.startsWith('<![CDATA[', lt)) {
      const e = s.indexOf(']]>', lt);
      if (e < 0) throw new XmlReadError('CDATA sem fim');
      stack[stack.length - 1]!.children.push(s.slice(lt + 9, e));
      i = e + 3;
      continue;
    }
    const gt = findTagEnd(s, lt);
    if (s[lt + 1] === '/') {
      const qname = s.slice(lt + 2, gt).trim();
      const open = stack.pop();
      if (!open || open.qname !== qname) throw new XmlReadError(`fechou ${qname} sem abrir`);
      open.end = gt + 1;
      i = gt + 1;
      continue;
    }
    const selfClose = s[gt - 1] === '/';
    const body = s.slice(lt + 1, selfClose ? gt - 1 : gt);
    const m = /^([^\s/>]+)/.exec(body);
    if (!m) throw new XmlReadError('tag sem nome');
    const qname = m[1]!;
    const el: XmlEl = {
      name: qname.includes(':') ? qname.slice(qname.indexOf(':') + 1) : qname,
      qname,
      attrs: readAttrs(body.slice(qname.length)),
      children: [],
      start: lt,
      end: gt + 1,
    };
    stack[stack.length - 1]!.children.push(el);
    if (!selfClose) stack.push(el);
    i = gt + 1;
  }
  if (stack.length !== 1) throw new XmlReadError('XML incompleto');
  const first = root.children.find((c): c is XmlEl => typeof c !== 'string');
  if (!first) throw new XmlReadError('XML vazio');
  return first;
}

function findTagEnd(s: string, from: number): number {
  let q: string | null = null;
  for (let i = from + 1; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) q = null;
    } else if (c === '"' || c === "'") q = c;
    else if (c === '>') return i;
  }
  throw new XmlReadError('tag sem fim');
}

function readAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const k = m[1]!;
    const local = k.includes(':') && !k.startsWith('xmlns') ? k.slice(k.indexOf(':') + 1) : k;
    out[local] = decode(m[3] ?? m[4] ?? '');
  }
  return out;
}

/** Filhos elemento (sem texto). */
export const elements = (el: XmlEl) => el.children.filter((c): c is XmlEl => typeof c !== 'string');

/** Primeiro descendente com esse nome (sem prefixo), em profundidade. */
export function findEl(el: XmlEl, name: string): XmlEl | undefined {
  for (const c of elements(el)) {
    if (c.name === name) return c;
    const deep = findEl(c, name);
    if (deep) return deep;
  }
  return undefined;
}

/** Todos os descendentes com esse nome. */
export function findAll(el: XmlEl, name: string, out: XmlEl[] = []): XmlEl[] {
  for (const c of elements(el)) {
    if (c.name === name) out.push(c);
    findAll(c, name, out);
  }
  return out;
}

/** Texto do elemento (juntando os pedaços), sem os espaços das pontas. */
export function textOf(el: XmlEl | undefined): string {
  if (!el) return '';
  return el.children
    .map((c) => (typeof c === 'string' ? c : textOf(c)))
    .join('')
    .trim();
}

/** Texto do primeiro descendente com esse nome ('' se não houver). */
export const textIn = (el: XmlEl | undefined, name: string) => (el ? textOf(findEl(el, name)) : '');
