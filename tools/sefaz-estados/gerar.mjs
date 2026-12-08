#!/usr/bin/env node
/**
 * Gera `packages/shared/src/sefaz-enderecos.ts`: os endereços da SEFAZ de cada estado para a NF-e
 * (modelo 55) e a NFC-e (modelo 65), o QR Code e a consulta da NFC-e e a SVC de cada estado.
 *
 * A fonte são os arquivos que a biblioteca nfephp (sped-nfe) mantém em dia na pasta `storage/`,
 * guardados em `tools/sefaz-estados/nfephp/` exatamente como vieram (o sha256 de cada um vai no
 * arquivo gerado). Assim a tabela se refaz sem internet e o teste confere que ninguém mexeu nela
 * à mão.
 *
 *   node tools/sefaz-estados/gerar.mjs            refaz a tabela com os arquivos guardados
 *   node tools/sefaz-estados/gerar.mjs --baixar   baixa a versão nova do nfephp e refaz
 *   node tools/sefaz-estados/gerar.mjs --conferir só confere (sai com erro se a tabela mudou)
 *
 * Sem dependências além do Prettier do próprio repositório.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
export const SOURCE_DIR = join(HERE, 'nfephp');
export const OUTPUT = join(ROOT, 'packages', 'shared', 'src', 'sefaz-enderecos.ts');
const RAW = 'https://raw.githubusercontent.com/nfephp-org/sped-nfe/master/';

/** Arquivo guardado → caminho dele no repositório do nfephp. */
export const FILES = {
  'wsnfe_4.00_mod55.xml': 'storage/wsnfe_4.00_mod55.xml',
  'wsnfe_4.00_mod65.xml': 'storage/wsnfe_4.00_mod65.xml',
  'autorizadores.json': 'storage/autorizadores.json',
  'uri_consulta_nfce.json': 'storage/uri_consulta_nfce.json',
  'Contingency.php': 'src/Factories/Contingency.php',
};

export const UFS = [
  'AC',
  'AL',
  'AM',
  'AP',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MG',
  'MS',
  'MT',
  'PA',
  'PB',
  'PE',
  'PI',
  'PR',
  'RJ',
  'RN',
  'RO',
  'RR',
  'RS',
  'SC',
  'SE',
  'SP',
  'TO',
];

/** Serviços que só abrem uma página (não são SOAP): podem ser http. */
const PAGE_SERVICES = new Set(['NfeConsultaQR']);

const decode = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .trim();

/**
 * Lê um `wsnfe_4.00_modNN.xml`: `{ SIGLA: { homologacao: { Servico: {url, operation, method,
 * version} }, producao: {...} } }`. Leitor próprio e simples (o arquivo tem um formato fixo).
 */
export function parseWs(xml) {
  const out = {};
  for (const block of xml.match(/<UF>[\s\S]*?<\/UF>/g) ?? []) {
    const sigla = /<sigla>\s*([A-Z]+)\s*<\/sigla>/.exec(block)?.[1];
    if (!sigla) throw new Error('UF sem sigla no arquivo do nfephp');
    const uf = {};
    for (const env of ['homologacao', 'producao']) {
      const part = new RegExp(`<${env}>([\\s\\S]*?)</${env}>`).exec(block)?.[1];
      if (part === undefined) continue;
      const services = {};
      for (const m of part.matchAll(/<([A-Za-z]+)\s+([^>]*)>([^<]*)<\/\1>/g)) {
        const attrs = Object.fromEntries(
          [...m[2].matchAll(/([a-z]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]),
        );
        const url = decode(m[3]);
        if (!url) continue;
        services[m[1]] = {
          url,
          operation: attrs.operation ?? m[1],
          method: attrs.method ?? '',
          version: attrs.version ?? '',
        };
      }
      uf[env] = services;
    }
    out[sigla] = uf;
  }
  return out;
}

/** Lista `'AC' => 'SVCAN'` do `Contingency.php`: qual SVC atende cada estado na NF-e. */
export function parseSvc(php) {
  const out = {};
  for (const m of php.matchAll(/'([A-Z]{2})'\s*=>\s*'(SVCAN|SVCRS)'/g)) out[m[1]] = m[2];
  return out;
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Monta a tabela a partir do conteúdo dos arquivos (puro, para o teste). */
export function build(files, meta) {
  const ws55 = parseWs(files['wsnfe_4.00_mod55.xml']);
  const ws65 = parseWs(files['wsnfe_4.00_mod65.xml']);
  const auth = JSON.parse(files['autorizadores.json']);
  const consulta = JSON.parse(files['uri_consulta_nfce.json']);
  const svc = parseSvc(files['Contingency.php']);
  const problems = [];

  const authorizers = { 55: {}, 65: {} };
  for (const model of ['55', '65'])
    for (const uf of UFS) {
      const a = auth[model]?.[uf];
      if (!a) problems.push(`${uf} sem autorizador do modelo ${model}`);
      authorizers[model][uf] = a;
    }

  // Webservices por autorizador (o próprio estado, SVRS, SVAN, SVC-AN, SVC-RS, AN).
  const webservices = { 55: {}, 65: {} };
  for (const [model, ws] of [
    ['55', ws55],
    ['65', ws65],
  ])
    for (const [who, envs] of Object.entries(ws)) {
      const entry = {};
      for (const env of ['homologacao', 'producao']) {
        const soap = Object.fromEntries(
          Object.entries(envs[env] ?? {}).filter(([name]) => !PAGE_SERVICES.has(name)),
        );
        for (const [name, s] of Object.entries(soap))
          if (!s.url.startsWith('https://'))
            problems.push(`${who} ${model} ${env} ${name} sem https: ${s.url}`);
        if (Object.keys(soap).length) entry[env] = soap;
      }
      if (Object.keys(entry).length) webservices[model][who] = entry;
    }

  // O autorizador de cada estado precisa ter o serviço de autorização nos dois ambientes.
  for (const model of ['55', '65'])
    for (const uf of UFS) {
      const who = authorizers[model][uf];
      for (const env of ['homologacao', 'producao'])
        if (!webservices[model][who]?.[env]?.NfeAutorizacao)
          problems.push(`${uf} modelo ${model} ${env}: ${who} sem NfeAutorizacao`);
    }

  const qr = {};
  const urlChave = {};
  for (const uf of UFS) {
    const envs = ws65[uf];
    const entry = {};
    for (const env of ['homologacao', 'producao']) {
      const q = envs?.[env]?.NfeConsultaQR;
      if (!q) problems.push(`${uf} ${env} sem endereço do QR Code da NFC-e`);
      else entry[env] = { url: q.url, versao: Number(q.version) / 100 };
    }
    qr[uf] = entry;
    const prod = consulta['1']?.[uf];
    const hom = consulta['2']?.[uf];
    if (!prod || !hom) problems.push(`${uf} sem endereço de consulta da NFC-e`);
    urlChave[uf] = { homologacao: hom, producao: prod };
    if (svc[uf] !== 'SVCAN' && svc[uf] !== 'SVCRS') problems.push(`${uf} sem SVC`);
  }
  if (problems.length)
    throw new Error(`Tabela do nfephp com problema:\n- ${problems.join('\n- ')}`);

  return {
    fonte: {
      origem: 'nfephp-org/sped-nfe',
      baixadoEm: meta.baixadoEm,
      arquivos: Object.fromEntries(
        Object.keys(FILES).map((f) => [f, { caminho: FILES[f], sha256: sha256(files[f]) }]),
      ),
    },
    authorizers,
    webservices,
    qr,
    urlChave,
    svc: Object.fromEntries(UFS.map((uf) => [uf, svc[uf]])),
  };
}

const lit = (v) => JSON.stringify(v, null, 2);

/** Texto TypeScript do arquivo gerado (antes do Prettier). */
export function render(t) {
  return `/**
 * Endereços da SEFAZ de cada estado (NF-e 4.00 e NFC-e), o QR Code e a consulta da NFC-e e a SVC
 * de cada estado. GERADO por \`node tools/sefaz-estados/gerar.mjs\` a partir dos arquivos do
 * nfephp (sped-nfe). NÃO EDITE À MÃO: o teste refaz a tabela e falha se ela mudou. Para pegar
 * a versão nova: \`node tools/sefaz-estados/gerar.mjs --baixar\`.
 *
 * As regras de cada estado (prazos, CSC, CSRT, contingência) ficam em \`sefaz-estados.ts\`.
 */

export type SefazAmbiente = 'homologacao' | 'producao';
export type SefazModelo = '55' | '65';

/** Um serviço SOAP da SEFAZ. */
export interface SefazEndereco {
  url: string;
  operation: string;
  method: string;
  version: string;
}

export type SefazServicos = Partial<Record<string, SefazEndereco>>;

/** De onde veio a tabela: arquivo do nfephp, caminho lá e sha256 do que foi guardado. */
export const SEFAZ_FONTE = ${lit(t.fonte)} as const;

/** Quem autoriza a nota de cada estado (o próprio estado, SVRS ou SVAN), por modelo. */
export const SEFAZ_AUTORIZADORES: Record<SefazModelo, Record<string, string>> = ${lit(t.authorizers)};

/** Serviços SOAP de cada autorizador, por modelo e ambiente. */
export const SEFAZ_WEBSERVICES: Record<
  SefazModelo,
  Record<string, Partial<Record<SefazAmbiente, SefazServicos>>>
> = ${lit(t.webservices)};

/** Endereço do QR Code da NFC-e (vai no \`qrCode\`) e a versão que o estado usa em cada ambiente. */
export const NFCE_QR: Record<string, Record<SefazAmbiente, { url: string; versao: number }>> = ${lit(t.qr)};

/** Endereço de consulta pela chave (vai no \`urlChave\` e no cupom). */
export const NFCE_URL_CHAVE: Record<string, Record<SefazAmbiente, string>> = ${lit(t.urlChave)};

/** SVC (contingência da NF-e modelo 55) de cada estado. A NFC-e não usa SVC. */
export const SEFAZ_SVC: Record<string, 'SVCAN' | 'SVCRS'> = ${lit(t.svc)};
`;
}

/** Arquivos guardados + data em que foram baixados. */
export function readSources(dir = SOURCE_DIR) {
  const files = Object.fromEntries(
    Object.keys(FILES).map((f) => [f, readFileSync(join(dir, f), 'utf8')]),
  );
  const meta = JSON.parse(readFileSync(join(dir, 'FONTE.json'), 'utf8'));
  return { files, meta };
}

/** Texto final (com o Prettier do repositório, igual ao `pnpm format`). */
export async function generate(dir = SOURCE_DIR) {
  const { files, meta } = readSources(dir);
  const prettier = await import('prettier');
  const options = (await prettier.resolveConfig(OUTPUT)) ?? {};
  return prettier.format(render(build(files, meta)), { ...options, filepath: OUTPUT });
}

async function download() {
  const today = new Date().toISOString().slice(0, 10);
  for (const [name, path] of Object.entries(FILES)) {
    const r = await fetch(RAW + path);
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    writeFileSync(join(SOURCE_DIR, name), Buffer.from(await r.arrayBuffer()));
  }
  writeFileSync(
    join(SOURCE_DIR, 'FONTE.json'),
    `${JSON.stringify({ origem: RAW, baixadoEm: today }, null, 2)}\n`,
  );
}

async function main(argv) {
  if (argv.includes('--baixar')) await download();
  const text = await generate();
  if (argv.includes('--conferir')) {
    const now = readFileSync(OUTPUT, 'utf8');
    if (now !== text) {
      console.error('sefaz-enderecos.ts não bate com os arquivos do nfephp: rode o gerar.mjs.');
      process.exit(1);
    }
    console.log('Tabela da SEFAZ em dia.');
    return;
  }
  writeFileSync(OUTPUT, text);
  console.log(`Gravado ${OUTPUT}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
