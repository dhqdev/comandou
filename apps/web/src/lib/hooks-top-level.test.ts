import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Todo arquivo .ts/.tsx do app (sem os testes). */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === 'node_modules' ? [] : sources(p);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

describe('hooks do React', () => {
  // 0.344.1: um `const phone = usePhone()` caiu fora da função (no topo do arquivo) e todas as
  // telas do Fiscal abriam em "Algo deu errado". Hook só vale dentro do componente.
  it('nenhum hook é chamado no topo de um arquivo', () => {
    const root = join(process.cwd(), 'src');
    const bad = sources(root).flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .flatMap((line, i) =>
          /^(?:export\s+)?(?:const|let|var)\s+[\w{}\s,[\]]+=\s*use[A-Z]\w*\(/.test(line)
            ? [`${relative(root, f)}:${i + 1}`]
            : [],
        ),
    );
    expect(bad).toEqual([]);
  });
});
