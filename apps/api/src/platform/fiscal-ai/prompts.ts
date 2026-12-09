import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AI_PROMPTS_DIR } from '../../catalog/ai-prompts';

/** Textos da IA do Emissor fiscal: apps/api/assets/ai/emissor/*.md. */
export const EMISSOR_AI_DIR = join(AI_PROMPTS_DIR, 'emissor');

/**
 * O que o emissor do Comandou já faz, para a daily não pedir mudança no que já existe. Fica no
 * código (e não no .md) porque muda junto com o emissor; a mensagem do sistema continua igual
 * entre os dias (sai do cache do provedor).
 */
export const EMITTER_DOES = [
  'NFC-e (modelo 65) e NF-e (modelo 55) na versão 4.00, direto na SEFAZ de cada estado',
  'envio síncrono (uma nota por lote, indSinc=1)',
  'contingência off-line da NFC-e (tpEmis 9) com transmissão depois',
  'cancelamento, carta de correção (NF-e) e inutilização onde o estado tem o serviço',
  'NFC-e de entrega a domicílio (indPres 4) com o CPF ou CNPJ e o endereço do cliente',
  'grupos do IBS e da CBS (reforma tributária) com cClassTrib, inclusive os campos do Simples Nacional',
  'CNPJ com letras e números',
  'intermediador (pedido do iFood e de outros aplicativos)',
  'QR Code da NFC-e na versão 3 (sem CSC) em homologação e produção; versão 2 com CSC só na contingência off-line',
  'responsável técnico (infRespTec) e CSRT onde o estado exige',
].join('; ');

const cache = new Map<string, string>();

function load(name: 'daily' | 'pergunte', dir = EMISSOR_AI_DIR): string {
  const key = join(dir, `${name}.md`);
  let text = cache.get(key);
  if (text === undefined) {
    text = readFileSync(key, 'utf8');
    cache.set(key, text);
  }
  return text;
}

const fill = (text: string, marks: Record<string, string>) =>
  text.replace(/<<([A-Z]+)>>/g, (all, k: string) => marks[k] ?? all).trim();

/** Instruções da leitura diária (daily.md com as marcas preenchidas). */
export function dailyPrompt(dir?: string): string {
  return fill(load('daily', dir), { FAZ: EMITTER_DOES });
}

/** Instruções do Pergunte à IA (pergunte.md). */
export function askPrompt(dir?: string): string {
  return fill(load('pergunte', dir), {});
}
