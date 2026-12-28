import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import postcss, { type AtRule, type ChildNode, type Container, type Rule } from 'postcss';
import { build, type Plugin, type Rollup } from 'vite';

/**
 * Monta a primeira tela do cardápio (`src/boot/start.ts`) num arquivo só, à parte do app, e põe o
 * endereço dele no index.html (`<meta name="cm-first">`), de onde o boot.js o chama.
 *
 * O estilo vai junto no mesmo arquivo e não é escrito duas vezes: sai do CSS do próprio app, só com
 * as regras que esta tela usa (`firstCss`). Mudou o visual de uma tela, a próxima montagem já
 * recorta o novo.
 */
export function firstMenu(webRoot: string): Plugin {
  let url = '';
  return {
    name: 'comandou-first-menu',
    apply: 'build',
    async generateBundle(_, bundle) {
      const { code, css } = await buildStart(webRoot);
      const app = appFiles(bundle);
      const put = (text: string, place: string, value: string) => {
        const quoted = new RegExp(`(["'\`])${place}\\1`);
        if (!quoted.test(text)) this.error(`Primeira tela do cardápio: faltou ${place}.`);
        return text.replace(quoted, () => JSON.stringify(value));
      };
      const source = put(
        put(code, '__CM_APP_FILES__', app.later.join(' ')),
        '__CM_FIRST_CSS__',
        firstCss(app.css, code, css),
      );
      if (source.length > MAX_CHARS)
        this.error(
          `Primeira tela do cardápio pesada demais (${Math.round(source.length / 1024)} KB): alguma ` +
            'parte do app entrou em src/boot. Ela precisa chegar antes de tudo.',
        );
      const hash = createHash('sha256').update(source).digest('base64url').slice(0, 8);
      const fileName = `assets/first-menu-${hash}.js`;
      this.emitFile({ type: 'asset', fileName, source });
      url = `/${fileName}`;
    },
    transformIndexHtml: {
      order: 'post',
      handler: () => [
        { tag: 'meta', attrs: { name: 'cm-first', content: url }, injectTo: 'head-prepend' },
      ],
    },
  };
}

/** Com o estilo dentro. Passou disto, entrou coisa do app que não devia. */
const MAX_CHARS = 130_000;

async function buildStart(webRoot: string) {
  const result = (await build({
    configFile: false,
    root: webRoot,
    logLevel: 'warn',
    publicDir: false,
    plugins: [
      {
        name: 'icones-sem-chave',
        // A `key` de cada traço é só para o React.
        transform: (code, id) =>
          /\/lucide-react\/dist\/esm\/icons\//.test(id)
            ? { code: code.replace(/,\s*key: "[^"]*"/g, ''), map: null }
            : null,
      },
    ],
    build: {
      write: false,
      target: 'es2020',
      cssCodeSplit: false,
      rollupOptions: {
        input: resolve(webRoot, 'src/boot/start.ts'),
        output: { format: 'iife' },
        // As regras e os textos vêm de arquivos do app: entra só a função usada, nunca o que o
        // arquivo faria ao abrir (criar contexto do React, ler o tema…).
        treeshake: { moduleSideEffects: false, manualPureFunctions: ['createLucideIcon'] },
      },
    },
  })) as Rollup.RollupOutput;
  const chunk = result.output.find((o) => o.type === 'chunk')!;
  const heavy = Object.entries(chunk.modules).find(
    ([id, m]) => m.renderedLength > 0 && /node_modules\/(react|react-dom)\//.test(id),
  );
  if (heavy) throw new Error(`Primeira tela do cardápio: o React entrou por ${heavy[0]}.`);
  const own = result.output.find((o) => o.type === 'asset' && o.fileName.endsWith('.css'));
  return { code: chunk.code, css: own?.type === 'asset' ? String(own.source) : '' };
}

/** Telas que a primeira tela imita, na ordem em que o navegador as carrega. */
const SCREENS = ['pages/public/StoreApp.tsx', 'pages/public/community/Feed.tsx'];

/**
 * `css`: o estilo das telas imitadas, na ordem do navegador. `later`: os arquivos que o app só
 * descobriria depois da entrada (o index.html já traz os dela).
 */
function appFiles(bundle: Rollup.OutputBundle) {
  const files = new Set<string>();
  const add = (chunk: Rollup.OutputChunk) => {
    if (files.has(chunk.fileName)) return;
    files.add(chunk.fileName);
    for (const name of chunk.imports) {
      const next = bundle[name];
      if (next?.type === 'chunk') add(next);
    }
    for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(css);
  };
  const chunks = Object.values(bundle).filter((o) => o.type === 'chunk');
  add(chunks.find((c) => c.isEntry)!);
  const entry = files.size;
  for (const screen of SCREENS) {
    const chunk = chunks.find((c) => c.moduleIds.some((id) => id.endsWith(screen)));
    if (!chunk) throw new Error(`Primeira tela do cardápio: não achei a tela ${screen}.`);
    add(chunk);
  }
  const all = [...files];
  return {
    css: all
      .map((f) => {
        const o = bundle[f];
        return o?.type === 'asset' ? String(o.source) : '';
      })
      .join(''),
    later: all.slice(entry).map((f) => f.replace(/^assets\//, '')),
  };
}

/* ------------------------------------------------------------------ recorte do CSS */

/** Onde a primeira tela é desenhada (start.ts): o estilo recortado vale só dentro dela. */
const BOX = '#cm-first';
/** Atributos do <html> que a página já tem nesta hora. */
const PAGE_ATTRS = new Set(['data-theme', 'data-sf-seen', 'data-first']);
/** Largura até onde a primeira tela existe (o boot.js só a chama abaixo disso). */
const PHONE_MAX = 699;

/**
 * As regras do CSS do app que valem para a primeira tela: as que só falam de classes, atributos e
 * etiquetas citados em `code`. As variáveis, animações e fontes entram só se uma regra que ficou as
 * usa. Cada seletor passa a valer só dentro de `#cm-first`, então nada daqui toca no app que está
 * sendo montado por baixo. `own` é o estilo da própria abertura (first-menu.css), que vai inteiro.
 */
export function firstCss(css: string, code: string, own = ''): string {
  const root = postcss.parse(css);
  const words = wordsOf(code);
  root.walkComments((c) => void c.remove());
  root.walkAtRules((at) => {
    if (at.name === 'media' && !phoneMedia(at.params)) at.remove();
  });
  root.walkRules((rule) => {
    if (isKeyframe(rule)) return;
    const kept = splitSelectors(rule.selector)
      .filter((s) => parts(s).every((p) => alive(p, words)))
      .map(scoped)
      .filter((s) => s !== null);
    if (kept.length) rule.selector = kept.join(',');
    else rule.remove();
  });
  root.append(postcss.parse(own));
  dropUnused(root);
  dropEmpty(root);
  return root.toString().replace(/\s*\n\s*/g, '');
}

const isKeyframe = (rule: Rule) =>
  rule.parent?.type === 'atrule' && /keyframes$/.test((rule.parent as AtRule).name);

/** Palavras do código (classes, atributos, valores), com `dataset.state` valendo `data-state`. */
function wordsOf(code: string) {
  const words = new Set(code.match(/[A-Za-z_][\w-]*/g));
  for (const [, key] of code.matchAll(/\bdataset\.([A-Za-z]+)/g))
    words.add(`data-${key!.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
  return words;
}

/** Vale para um celular em pé ou deitado (tela de toque com menos de 700 px)? */
export function phoneMedia(params: string): boolean {
  return splitSelectors(params).some((query) => {
    if (/\bprint\b/.test(query)) return false;
    if (/\((hover:\s*hover|(any-)?pointer:\s*fine)\)/.test(query) && !/\bnot\b/.test(query))
      return false;
    const min = [
      ...query.matchAll(/min-width:\s*([\d.]+)px/g),
      ...query.matchAll(/width\s*>=?\s*([\d.]+)px/g),
    ];
    return min.every((m) => Number(m[1]) <= PHONE_MAX);
  });
}

/** Divide nas vírgulas de fora dos parênteses. */
export function splitSelectors(text: string): string[] {
  return cut(text, (c) => c === ',').map((s) => s.trim());
}

/** Corta o texto onde `at` disser, sem entrar em (), [] nem aspas. */
function cut(text: string, at: (char: string, rest: string) => boolean): string[] {
  const out = [''];
  let depth = 0;
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (!depth && at(c, text.slice(i))) {
      out.push('');
      continue;
    }
    out[out.length - 1] += c;
  }
  return out;
}

interface Part {
  /** Espaço, `>`, `+` ou `~` antes desta parte ('' na primeira). */
  link: string;
  text: string;
}

/** `html.sf-root .so > .so-top` → as três partes, cada uma com a ligação que a precede. */
function parts(selector: string): Part[] {
  const out: Part[] = [];
  let link = '';
  // Junta as ligações sem espaço em volta e separa pelo que sobra.
  for (const text of cut(selector.replace(/\s*([>+~])\s*(?![^()[\]]*[)\]])/g, ' $1 '), (c) =>
    /\s/.test(c),
  )) {
    if (/^[>+~]$/.test(text)) link = text;
    else if (text) {
      out.push({ link: out.length ? link || ' ' : '', text });
      link = '';
    }
  }
  return out;
}

/** O que está dentro de `html`, `body` ou `:root` (a página, não a tela). */
const isPage = (text: string) => /^(html|body|:root)(?![\w-])/.test(text);

/** Esta parte do seletor pode casar com alguma coisa da primeira tela? */
function alive({ text }: Part, words: Set<string>): boolean {
  const page = isPage(text);
  const has = (w: string) => words.has(w);
  let rest = text;
  // Primeiro os que têm parênteses: `:not(…)` sempre pode valer; `:is(…)`/`:has(…)`, se uma das
  // opções puder.
  for (const m of functions(text)) {
    rest = rest.replace(m.all, '');
    if (
      /^(is|where|has|-webkit-any)$/.test(m.name) &&
      !splitSelectors(m.args).some((s) => parts(s).every((p) => alive(p, words)))
    )
      return false;
  }
  if (/:(hover|focus|focus-visible|focus-within|placeholder|backdrop|selection|modal)\b/.test(rest))
    return false;
  if (/::(file-|view-transition|-webkit-(search|calendar|date|inner|outer|slider))/.test(rest))
    return false;
  for (const [all, name, , value] of rest.matchAll(
    /\[([\w-]+)\s*([~|^$*]?=)?\s*["']?([^"'\]]*?)["']?(?:\s+[is])?\]/g,
  )) {
    rest = rest.replace(all, '');
    if (page ? !PAGE_ATTRS.has(name!) : !has(name!)) return false;
    // O valor na página (tema claro ou escuro) é de quem abre, não está no código.
    if (!page && value && !/^(true|false|\d+)$/.test(value) && !has(value)) return false;
  }
  rest = rest.replace(/::?[\w-]+/g, '');
  for (const [, mark, name] of rest.matchAll(/([.#])((?:[\w-]|\\.)+)/g))
    if (!has(name!) && !(mark === '#' && name === 'root')) return false;
  const tag = /^[a-z][\w-]*/i.exec(rest)?.[0];
  return !tag || page || has(tag) || tag === 'svg';
}

function functions(text: string) {
  const out: { all: string; name: string; args: string }[] = [];
  for (let i = text.indexOf('('); i >= 0; i = text.indexOf('(', i)) {
    const name = /:([\w-]+)$/.exec(text.slice(0, i))?.[1] ?? '';
    let depth = 0;
    let end = i;
    for (; end < text.length; end++) {
      if (text[end] === '(') depth++;
      else if (text[end] === ')' && !--depth) break;
    }
    out.push({ all: text.slice(i - name.length - 1, end + 1), name, args: text.slice(i + 1, end) });
    i = end;
  }
  return out;
}

/** Põe o seletor dentro da primeira tela; o que é da página inteira (html, body) fica como está. */
function scoped(selector: string): string | null {
  const list = parts(selector);
  const at = list.findIndex((p) => !isPage(p.text));
  if (at < 0) return selector;
  const target = list[at]!;
  // Filho direto do <body>: a primeira tela não é.
  if (at > 0 && target.link !== ' ') return null;
  // `#root` já contava como id: dois mantêm a mesma força diante das outras regras.
  if (target.text.includes('#root')) target.text = target.text.replace('#root', BOX + BOX);
  else {
    target.link = ' ';
    list.splice(at, 0, { link: at ? ' ' : '', text: BOX });
  }
  return list.map((p) => (p.link === ' ' ? ' ' : p.link) + p.text).join('');
}

/** Variáveis, animações e fontes que ninguém do que ficou usa. */
function dropUnused(root: Container<ChildNode>) {
  const defs = new Map<string, string[]>();
  let texts = '';
  root.walkDecls((d) => {
    if (d.parent?.type === 'atrule' && (d.parent as AtRule).name === 'font-face') return;
    if (d.prop.startsWith('--')) defs.set(d.prop, [...(defs.get(d.prop) ?? []), d.value]);
    else texts += ` ${d.value}`;
  });
  const used = new Set<string>();
  const queue = [texts];
  for (let text = queue.pop(); text !== undefined; text = queue.pop())
    for (const [name] of text.matchAll(/--[\w-]+/g))
      if (!used.has(name)) {
        used.add(name);
        for (const value of defs.get(name) ?? []) {
          queue.push(value);
          texts += ` ${value}`;
        }
      }
  root.walkDecls(/^--/, (d) => {
    if (!used.has(d.prop)) d.remove();
  });
  const cited = new Set(texts.match(/[A-Za-z_][\w-]*/g));
  root.walkAtRules((at) => {
    if (/keyframes$/.test(at.name) && !cited.has(at.params.trim())) at.remove();
    if (at.name === 'property' && !used.has(at.params.trim())) at.remove();
    if (at.name !== 'font-face') return;
    let family = '';
    at.walkDecls('font-family', (d) => {
      family = d.value.replace(/["']/g, '');
    });
    if (!texts.includes(family)) at.remove();
  });
}

function dropEmpty(root: Container<ChildNode>) {
  root.each((node) => {
    if (node.type !== 'rule' && node.type !== 'atrule') return;
    if (!node.nodes) return;
    if (node.type === 'atrule') dropEmpty(node as Container<ChildNode>);
    if (!node.nodes.length) node.remove();
  });
}
