import { dirname, resolve } from 'node:path';
import type { Rollup } from 'vite';

/**
 * Como os arquivos do app são separados na montagem, para uma versão nova não trocar o nome (e
 * obrigar a baixar de novo) do que não mudou.
 *
 * O nome de cada arquivo leva o resumo do conteúdo, e o conteúdo leva o nome dos arquivos que ele
 * puxa. A entrada guarda a lista de todas as telas, então muda sempre; enquanto as telas puxavam
 * peças dela, uma linha mudada numa tela renomeava quase tudo (306 de 346 arquivos). Agora ninguém
 * puxa nada da entrada:
 *
 * - `react`: React e roteador (só mudam quando a dependência muda);
 * - `base`: o que a entrada usa do design system, de `lib/` e do pacote compartilhado;
 * - `icones-loja` e `icones-equipe`: os ícones de cada app num arquivo só (eram uns 50 arquivinhos
 *   de 300 bytes para abrir o cardápio);
 * - a entrada: `main.tsx`, `App.tsx` e o que só eles usam para abrir telas.
 *
 * O resto continua como o Rollup separa (um arquivo por tela). Usar com
 * `onlyExplicitManualChunks: true`: sem ele, `base` arrastaria o pacote compartilhado inteiro.
 */
export function chunkGroups(webRoot: string): Rollup.GetManualChunk {
  const src = resolve(webRoot, 'src') + '/';
  let groups: Map<string, string> | null = null;
  return (id, meta) => {
    if (REACT.test(id)) return 'react';
    groups ??= planGroups(src, meta);
    return groups.get(id.replace(/\?.*$/, ''));
  };
}

/** React, o agendador e o roteador, com o que só eles usam. */
const REACT = /\/node_modules\/(react|react-dom|scheduler|react-router|cookie|set-cookie-parser)\//;
/** Ninguém de fora importa estes dois: são a entrada e a lista de telas. */
const ENTRY = ['main.tsx', 'app/App.tsx'];

type Meta = Pick<Rollup.ManualChunkMeta, 'getModuleInfo' | 'getModuleIds'>;

function planGroups(src: string, { getModuleInfo, getModuleIds }: Meta): Map<string, string> {
  const mine = (id: string) => id.startsWith(src);
  const imports = (id: string) => getModuleInfo(id)?.importedIds ?? [];
  /** Tudo que `roots` puxa de saída (sem as telas que abrem depois), só do código do app. */
  const closure = (roots: string[]) => {
    const seen = new Set<string>();
    const queue = [...roots];
    for (let id = queue.pop(); id; id = queue.pop()) {
      if (seen.has(id) || !mine(id)) continue;
      seen.add(id);
      queue.push(...imports(id));
    }
    return seen;
  };

  const all = [...getModuleIds()];
  const shared = sharedNames(all, getModuleInfo);
  const icons = iconNames(all, getModuleInfo);
  /** Módulos do pacote compartilhado e ícones que estes arquivos usam pelo nome. */
  const used = (files: Iterable<string>) => {
    const outShared = new Set<string>();
    const outIcons = new Set<string>();
    for (const f of files)
      for (const [from, name] of importedNames(getModuleInfo(f)?.code ?? '')) {
        const icon = from === 'lucide-react' && icons.get(name);
        if (icon) outIcons.add(icon);
        const mod = from === '@comandou/shared' && shared.get(name);
        if (mod) withImports(mod, imports, outShared);
      }
    return { shared: outShared, icons: outIcons };
  };

  const groups = new Map<string, string>();
  const put = (ids: Iterable<string>, name: string) => {
    for (const id of ids) if (!groups.has(id)) groups.set(id, name);
  };

  const entry = new Set(ENTRY.map((f) => src + f));
  const base = closure([...entry]);
  const inBase = used(base);
  // Quem abre telas guarda o nome do arquivo delas, que troca a cada mudança. Se só a entrada usa
  // (app/store-app.ts), fica com ela: na base, renomearia tudo que puxa a base.
  for (const id of [...base].reverse())
    if (
      getModuleInfo(id)?.dynamicallyImportedIds.some(mine) &&
      getModuleInfo(id)!.importers.every((by) => entry.has(by))
    )
      entry.add(id);
  for (const id of entry) base.delete(id);
  put(base, 'base');
  put(inBase.shared, 'base');
  put(inBase.icons, 'base');
  // O miolo que todo ícone usa vai junto com os da base.
  put(
    all.filter((id) => /\/lucide-react\/dist\/esm\/(?!icons\/|lucide-react\.js$)/.test(id)),
    'base',
  );
  const store = all.filter((id) => id.startsWith(`${src}pages/public/`));
  put(used(store).icons, 'icones-loja');
  put(used(closure([`${src}app/StaffApp.tsx`])).icons, 'icones-equipe');
  return groups;
}

/** `import { a, b as c } from 'x'` → [['x','a'], ['x','b']] (código já convertido para JS). */
export function importedNames(code: string): [string, string][] {
  const out: [string, string][] = [];
  for (const m of code.matchAll(/\bimport\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g))
    for (const part of m[1]!.split(',')) {
      const name = part
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)[0]!
        .trim();
      if (name) out.push([m[2]!, name]);
    }
  return out;
}

function withImports(id: string, imports: (id: string) => readonly string[], out: Set<string>) {
  if (out.has(id)) return;
  out.add(id);
  for (const next of imports(id)) withImports(next, imports, out);
}

/** Nome exportado → arquivo do pacote compartilhado que o define. */
function sharedNames(all: string[], getModuleInfo: Meta['getModuleInfo']) {
  const out = new Map<string, string>();
  for (const id of all)
    if (/\/packages\/shared\/dist\/esm\/(?!index\.js$)/.test(id))
      for (const name of getModuleInfo(id)?.exports ?? [])
        if (!name.startsWith('*') && !out.has(name)) out.set(name, id);
  return out;
}

/** Nome do ícone (com os apelidos) → arquivo dele, lido do índice da lucide. */
function iconNames(all: string[], getModuleInfo: Meta['getModuleInfo']) {
  const out = new Map<string, string>();
  const index = all.find((id) => /\/lucide-react\/dist\/esm\/lucide-react\.js$/.test(id));
  const code = (index && getModuleInfo(index)?.code) || '';
  for (const m of code.matchAll(/export\s*\{([^}]*)\}\s*from\s*["'](\.\/icons\/[^"']+)["']/g))
    for (const part of m[1]!.split(',')) {
      const name = part.trim().replace(/^default\s+as\s+/, '');
      if (name) out.set(name, resolve(dirname(index!), m[2]!));
    }
  return out;
}
