import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === 'node_modules' ? [] : sources(p);
    return /\.tsx$/.test(n) && !/\.test\.tsx$/.test(n) ? [p] : [];
  });
}

describe('campos de segredo', () => {
  // 0.380: o CSRT do Emissor fiscal veio preenchido com a senha do painel, porque o Chrome
  // ignora autoComplete="off" em campo de senha. Segredo que não é login usa o SECRET_FIELD.
  it('nenhum campo de senha usa autoComplete="off"', () => {
    const root = join(process.cwd(), 'src');
    const bad = sources(root).flatMap((f) => {
      const lines = readFileSync(f, 'utf8').split('\n');
      return lines.flatMap((line, i) => {
        if (!/type="password"/.test(line)) return [];
        // Só o próprio campo: da abertura da tag (`<`) até o fechamento (`/>`).
        let start = i;
        while (start > 0 && !/<\w/.test(lines[start]!)) start--;
        let end = i;
        while (end < lines.length - 1 && !/\/?>\s*$/.test(lines[end]!)) end++;
        const tag = lines.slice(start, end + 1).join('\n');
        return /autoComplete="off"/.test(tag) ? [`${relative(root, f)}:${i + 1}`] : [];
      });
    });
    expect(bad).toEqual([]);
  });
});
