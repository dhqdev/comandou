import { createHash, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Cadeia da ICP-Brasil que vai junto com o Comandou (`apps/api/assets/fiscal/icp-brasil.pem`).
 * A SEFAZ (SVRS, Portal Nacional e os webservices) usa certificado de servidor da ICP-Brasil,
 * que não vem no Node (só nos navegadores do Windows): sem esta cadeia a conexão para em
 * "autoridade desconhecida". Ela vale só para os endereços fixos da SEFAZ e das páginas oficiais,
 * nunca para link informado por alguém, e soma às autoridades de sempre (nunca substitui).
 *
 * Só passa certificado cuja impressão digital está na lista abaixo: trocar o arquivo sem mudar o
 * código (e o teste) não muda em quem o servidor confia.
 */
export const ICP_BRASIL_FILE = join(
  __dirname,
  '..',
  '..',
  '..',
  'assets',
  'fiscal',
  'icp-brasil.pem',
);

/** Nome e SHA-256 de cada certificado aceito (do arquivo oficial do ITI, coletado em 2026-09-25). */
export const ICP_BRASIL_SHA256: readonly (readonly [string, string])[] = [
  [
    'Autoridade Certificadora Raiz Brasileira v5',
    'CAA53FC6091C6951887C976E378F6EF89AA6377C55D97B6475422B71ED7E9B17',
  ],
  [
    'Autoridade Certificadora Raiz Brasileira v10',
    '6E0BFF069A26994C15DE2C4888CC54AF84882E5495B7FBF66BE9CCFFEC7489F6',
  ],
  [
    'Autoridade Certificadora Raiz Brasileira v11',
    '1406710058180FA4081AAB3F246F1702429C552A11FA3143B84C88CB3AB8E5E7',
  ],
  [
    'Autoridade Certificadora Raiz Brasileira v12',
    'D8478E37CE19C690CF657381E68FE600E4E1A042536830F06847E03E554C4B01',
  ],
  [
    'Autoridade Certificadora do SERPRO SSLv1',
    '08FC942D5176E568ACBEF9C595F36A20DE6ACF9EA30C6F5FCEDD48216ED5B070',
  ],
  ['AC SOLUTI SSL EV G4', '8E30F7F0B678CA1440A94A5BE416BED9AE5AFF7F0F2E08D4BBE28AF2C8EB8660'],
  [
    'AC Certisign ICP-Brasil SSL EV G4',
    '1E36DCC28BC6FBDB23D5DF49E55CFB6B27E29D99CC0D555226C2E1E07B838A23',
  ],
];

const PEM_BLOCK = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

/** Os blocos PEM de um texto que estão na lista (os outros são descartados). */
export function pinnedBlocks(text: string): string[] {
  const allowed = new Set(ICP_BRASIL_SHA256.map(([, fp]) => fp));
  return (text.match(PEM_BLOCK) ?? []).filter((pem) => {
    try {
      const der = new X509Certificate(pem).raw;
      return allowed.has(createHash('sha256').update(der).digest('hex').toUpperCase());
    } catch {
      return false;
    }
  });
}

let cached: string[] | null = null;

/** A cadeia em PEM, um certificado por item (lida uma vez; vazia se o arquivo faltar). */
export function icpBrasilCa(): string[] {
  if (cached) return cached;
  try {
    cached = pinnedBlocks(readFileSync(ICP_BRASIL_FILE, 'utf8'));
  } catch {
    cached = [];
  }
  return cached;
}
