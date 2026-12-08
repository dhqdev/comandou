import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Os textos que guiam a IA das fotos dos itens ficam em .md, em apps/api/assets/ai, para
 * quem cuida do cardápio ajustar o jeito da IA sem mexer no código. Lidos uma vez e guardados.
 */
export const AI_PROMPTS_DIR = join(__dirname, '..', '..', 'assets', 'ai');

export type PromptFile =
  'melhorar-foto' | 'criar-foto' | 'melhorar-logo' | 'criar-logo' | 'criar-fundo-entrada';

const cache = new Map<PromptFile, string>();

export function aiPrompt(file: PromptFile): string {
  let text = cache.get(file);
  if (text === undefined) {
    text = readFileSync(join(AI_PROMPTS_DIR, `${file}.md`), 'utf8');
    cache.set(file, text);
  }
  return text;
}

/**
 * O melhorar-foto.md tem duas partes, separadas por uma linha "---": a leitura da foto (o que vai
 * para o modelo que olha) e, depois do título e da explicação, o pedido da foto profissional.
 */
export function photoPrompts(md: string): { analysis: string; clean: string } {
  const at = md.search(/\n---\s*\n/);
  if (at < 0) return { analysis: md.trim(), clean: '' };
  const analysis = md.slice(0, at).trim();
  const paras = md
    .slice(at)
    .replace(/^\n---\s*\n/, '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  // [0] = título "## Foto profissional...", [1] = explicação; o pedido vem depois.
  const clean = paras
    .slice(2)
    .map((p) => p.replace(/\s*\n\s*/g, ' '))
    .join('\n\n');
  return { analysis, clean };
}

/** Pedido da foto com fundo limpo para um item (o nome vai entre aspas, sem quebras). */
export function cleanPrompt(template: string, item: string): string {
  const name = itemName(item);
  return template.replaceAll('{{item}}', name);
}

/** Nome do item para pôr entre aspas num pedido à IA: sem aspas, sem quebras, curto. */
export function itemName(item: string): string {
  return (
    item
      .replace(/["\n\r]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'item do cardápio'
  );
}

/**
 * Pedido da foto criada do zero (criar-foto.md): o texto depois da linha "---", com o nome e a
 * descrição do item no lugar das marcas. Descrição limpa como o nome (sem aspas nem quebras).
 */
export function createPrompt(md: string, item: string, description: string): string {
  const cut = md.indexOf('\n---\n');
  const body = (cut >= 0 ? md.slice(cut + 5) : md).trim();
  const desc =
    description
      .replace(/["\n\r]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240) || 'sem descrição';
  return body.replaceAll('{{item}}', itemName(item)).replaceAll('{{descricao}}', desc);
}

/**
 * Pedido do logo redesenhado (melhorar-logo.md): o texto depois da linha "---", com o nome do
 * restaurante limpo (sem aspas nem quebras) no lugar da marca.
 */
export function logoPrompt(md: string, store: string | null | undefined): string {
  const cut = md.indexOf('\n---\n');
  const body = (cut >= 0 ? md.slice(cut + 5) : md).trim();
  const name =
    (store ?? '')
      .replace(/["\n\r]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'o restaurante';
  return body.replace(/\s*\n\s*/g, ' ').replaceAll('{{nome}}', name);
}

/**
 * Pedido do logo criado do zero (criar-logo.md, 0.326): o texto depois da linha "---", com o nome
 * do restaurante e o que ele vende limpos (sem aspas nem quebras).
 */
export function newLogoPrompt(md: string, store: string | null | undefined, kind: string | null) {
  const clean = (v: string | null | undefined, max: number) =>
    (v ?? '')
      .replace(/["\n\r]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);
  const cut = md.indexOf('\n---\n');
  const body = (cut >= 0 ? md.slice(cut + 5) : md).trim();
  return body
    .replace(/\s*\n\s*/g, ' ')
    .replaceAll('{{nome}}', clean(store, 80) || 'o restaurante')
    .replaceAll('{{tipo}}', clean(kind, 80) || 'comida');
}

/** Formato da foto de fundo da tela de entrada: deitada (computador) ou em pé (celular). */
export type SceneShape = 'larga' | 'alta';

/**
 * Pedido do fundo da tela de entrada (criar-fundo-entrada.md, 0.372): o texto depois da linha
 * "---", com o nome do restaurante, o estilo que a pessoa escreveu e o formato, limpos.
 */
export function scenePrompt(
  md: string,
  store: string | null | undefined,
  style: string | null | undefined,
  shape: SceneShape,
) {
  const cut = md.indexOf('\n---\n');
  const body = (cut >= 0 ? md.slice(cut + 5) : md).trim();
  const clean = (v: string | null | undefined, max: number) =>
    (v ?? '')
      .replace(/["\n\r]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);
  return body
    .replace(/\s*\n\s*/g, ' ')
    .replaceAll('{{nome}}', clean(store, 80) || 'o restaurante')
    .replaceAll('{{estilo}}', clean(style, 200) || 'restaurante aconchegante')
    .replaceAll(
      '{{forma}}',
      shape === 'alta' ? 'em pé (9:16), para celular' : 'deitada (16:9), para computador',
    );
}
