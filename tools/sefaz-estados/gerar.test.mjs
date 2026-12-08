import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, generate, OUTPUT, parseSvc, parseWs, readSources } from './gerar.mjs';

test('a tabela gravada é a que os arquivos do nfephp geram (ninguém mexeu à mão)', async () => {
  assert.equal(readFileSync(OUTPUT, 'utf8'), await generate());
});

test('lê o XML de serviços do nfephp: ambiente, serviço, versão e endereço', () => {
  const ws = parseWs(`<WS><UF><sigla>XX</sigla><homologacao>
    <NfeAutorizacao method="nfeAutorizacaoLote" operation="NFeAutorizacao4" version="4.00">https://h.x/a?x=1&amp;y=2</NfeAutorizacao>
    <NfeConsultaQR method="QR-CODE" operation="NfeConsultaQR" version="300">http://h.x/qr</NfeConsultaQR>
  </homologacao><producao></producao></UF></WS>`);
  assert.deepEqual(ws.XX.homologacao.NfeAutorizacao, {
    url: 'https://h.x/a?x=1&y=2',
    operation: 'NFeAutorizacao4',
    method: 'nfeAutorizacaoLote',
    version: '4.00',
  });
  assert.equal(ws.XX.homologacao.NfeConsultaQR.version, '300');
  assert.deepEqual(ws.XX.producao, {});
});

test('lê a SVC de cada estado do Contingency.php', () => {
  assert.deepEqual(parseSvc(`$list = ['AC' => 'SVCAN', 'AM' => 'SVCRS'];`), {
    AC: 'SVCAN',
    AM: 'SVCRS',
  });
});

test('recusa endereço SOAP sem https e estado sem autorizador', () => {
  const { files, meta } = readSources();
  const http = {
    ...files,
    'wsnfe_4.00_mod65.xml': files['wsnfe_4.00_mod65.xml'].replace(
      'https://nfce.fazenda.sp.gov.br/ws/NFeAutorizacao4.asmx',
      'http://nfce.fazenda.sp.gov.br/ws/NFeAutorizacao4.asmx',
    ),
  };
  assert.notEqual(http['wsnfe_4.00_mod65.xml'], files['wsnfe_4.00_mod65.xml']);
  assert.throws(() => build(http, meta), /sem https/);
  const auth = JSON.parse(files['autorizadores.json']);
  delete auth['65'].TO;
  assert.throws(
    () => build({ ...files, 'autorizadores.json': JSON.stringify(auth) }, meta),
    /TO sem autorizador do modelo 65/,
  );
});
