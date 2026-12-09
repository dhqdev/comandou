import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyDigit } from './sim.mjs';
import { operationOf, SefazSim } from './sefaz.mjs';

const chave = ({ numero = 1, tpEmis = '1', modelo = '65', cnpj = '12345678000195' } = {}) => {
  const base = `352612${cnpj}${modelo}002${String(numero).padStart(9, '0')}${tpEmis}12345678`;
  return base + keyDigit(base);
};
const env = (op, inner) =>
  `<soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/${op}">${inner}</nfeDadosMsg></soap12:Body></soap12:Envelope>`;
const SIG =
  '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo/><SignatureValue>abc=</SignatureValue></Signature>';
const nota = (
  k,
  { vNF = '30.00', tpAmb = '2', sig = SIG, indPres = '1', dest = '', transp = '' } = {},
) =>
  env(
    'NFeAutorizacao4',
    `<enviNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><idLote>1</idLote><indSinc>1</indSinc><NFe><infNFe Id="NFe${k}" versao="4.00"><ide><tpAmb>${tpAmb}</tpAmb><indPres>${indPres}</indPres></ide>${dest}<total><ICMSTot><vNF>${vNF}</vNF></ICMSTot></total>${transp}</infNFe>${sig.replace('<SignedInfo/>', '<SignedInfo/><DigestValue>ZGln</DigestValue>')}</NFe></enviNFe>`,
  );
const autorizar = (s, k, o) => s.handle({ operation: 'NFeAutorizacao4', body: nota(k, o) });
const cStatProt = (r) => /<protNFe[\s\S]*?<cStat>(\d+)<\/cStat>/.exec(r.body)?.[1];
const cStatLote = (r) =>
  /<retEnviNFe[^>]*><tpAmb>\d<\/tpAmb><verAplic>[^<]*<\/verAplic><cStat>(\d+)/.exec(r.body)?.[1];
const consultar = (s, k) =>
  s.handle({
    operation: 'NFeConsultaProtocolo4',
    body: env(
      'NFeConsultaProtocolo4',
      `<consSitNFe versao="4.00"><tpAmb>2</tpAmb><xServ>CONSULTAR</xServ><chNFe>${k}</chNFe></consSitNFe>`,
    ),
  });

test('autoriza com protocolo e o digVal da assinatura; repetir a chave é duplicidade (204)', () => {
  const s = new SefazSim();
  const k = chave();
  const r = autorizar(s, k);
  assert.equal(r.status, 200);
  assert.equal(cStatLote(r), '104');
  assert.equal(cStatProt(r), '100');
  assert.match(r.body, /<digVal>ZGln<\/digVal>/);
  assert.match(r.body, /<nProt>135\d{12}<\/nProt>/);
  assert.equal(cStatProt(autorizar(s, k)), '204');
  // Mesmo número com outra chave: 539.
  const outra = chave().slice(0, 35) + '87654321';
  assert.equal(cStatProt(autorizar(s, outra.slice(0, 43) + keyDigit(outra.slice(0, 43)))), '539');
});

test('confere assinatura, dígito da chave e ambiente', () => {
  const s = new SefazSim();
  assert.equal(cStatLote(autorizar(s, chave(), { sig: '' })), '225');
  const ruim = chave().slice(0, 43) + ((Number(chave()[43]) + 1) % 10);
  assert.equal(cStatLote(autorizar(s, ruim)), '225');
  assert.equal(cStatLote(autorizar(s, chave({ numero: 2 }), { tpAmb: '1' })), '252');
  // CNPJ com letras na chave.
  assert.equal(cStatProt(autorizar(s, chave({ numero: 3, cnpj: '12ABC34501DE35' }))), '100');
});

test('NFC-e de entrega (indPres 4): sem CPF/CNPJ é 787, sem endereço é 788, sem transportador é 786', () => {
  const s = new SefazSim();
  assert.equal(cStatProt(autorizar(s, chave({ numero: 1 }), { indPres: '4' })), '787');
  const cpf = '<dest><CPF>52998224725</CPF><xNome>Cliente</xNome><indIEDest>9</indIEDest></dest>';
  assert.equal(cStatProt(autorizar(s, chave({ numero: 2 }), { indPres: '4', dest: cpf })), '788');
  const comEndereco = cpf.replace(
    '<indIEDest>',
    '<enderDest><xLgr>Rua A</xLgr><nro>1</nro></enderDest><indIEDest>',
  );
  // Sem o transportador: 786 (o validador do ACBr e a SEFAZ conferem o CNPJ/CPF e o nome).
  assert.equal(
    cStatProt(autorizar(s, chave({ numero: 3 }), { indPres: '4', dest: comEndereco })),
    '786',
  );
  const transp =
    '<transp><modFrete>3</modFrete><transporta><CNPJ>12345678000195</CNPJ><xNome>Loja</xNome></transporta></transp>';
  assert.equal(
    cStatProt(autorizar(s, chave({ numero: 4 }), { indPres: '4', dest: comEndereco, transp })),
    '100',
  );
  // Balcão sem cliente segue autorizando; balcão com transportador é 754.
  assert.equal(cStatProt(autorizar(s, chave({ numero: 5 }))), '100');
  assert.equal(cStatProt(autorizar(s, chave({ numero: 6 }), { transp })), '754');
});

test('centavos: ,91 recusa (778), ,93 parada (108) até a SEFAZ voltar, ,94 cai duas vezes', () => {
  const s = new SefazSim();
  assert.equal(cStatProt(autorizar(s, chave({ numero: 1 }), { vNF: '10.91' })), '778');
  assert.equal(cStatProt(autorizar(s, chave({ numero: 1 }), { vNF: '10.00' })), '100');
  assert.equal(cStatLote(autorizar(s, chave({ numero: 2 }), { vNF: '10.93' })), '108');
  const off = chave({ numero: 2, tpEmis: '9' });
  assert.equal(cStatLote(autorizar(s, off, { vNF: '10.93' })), '108');
  s.settle();
  assert.equal(cStatProt(autorizar(s, off, { vNF: '10.93' })), '100');
  const k = chave({ numero: 3 });
  assert.equal(autorizar(s, k, { vNF: '10.94' }).status, 503);
  assert.equal(autorizar(s, k, { vNF: '10.94' }).status, 503);
  assert.equal(cStatProt(autorizar(s, k, { vNF: '10.94' })), '100');
});

test(',92 autoriza sem responder; a consulta pela chave acha a nota', () => {
  const s = new SefazSim();
  const k = chave({ numero: 9 });
  const r = autorizar(s, k, { vNF: '10.92' });
  assert.equal(r.hang, true);
  const c = consultar(s, k);
  assert.match(
    c.body,
    /<retConsSitNFe[^>]*><tpAmb>2<\/tpAmb><verAplic>[^<]*<\/verAplic><cStat>100<\/cStat>/,
  );
  assert.match(c.body, /<protNFe/);
  assert.match(consultar(s, chave({ numero: 10 })).body, /<cStat>217<\/cStat>/);
});

test('modos: consumo indevido (656), fora do ar (503), desativado (404)', () => {
  const s = new SefazSim();
  s.setMode('consumo');
  assert.equal(cStatLote(autorizar(s, chave())), '656');
  s.setMode('fora');
  assert.equal(autorizar(s, chave()).status, 503);
  s.setMode('desativado');
  assert.equal(autorizar(s, chave()).status, 404);
});

test('cancelamento (135), recusa fora do prazo (501) e nota cancelada na consulta (101)', () => {
  const s = new SefazSim();
  const k = chave();
  autorizar(s, k);
  const ev = (tp) =>
    s.handle({
      operation: 'NFeRecepcaoEvento4',
      body: env(
        'NFeRecepcaoEvento4',
        `<envEvento versao="1.00"><idLote>1</idLote><evento versao="1.00"><infEvento Id="ID${tp}${k}01"><tpAmb>2</tpAmb><chNFe>${k}</chNFe><tpEvento>${tp}</tpEvento><nSeqEvento>1</nSeqEvento></infEvento>${SIG}</evento></envEvento>`,
      ),
    });
  s.cancelRefuse = true;
  assert.match(ev('110111').body, /<cStat>501<\/cStat>/);
  s.cancelRefuse = false;
  const r = ev('110111');
  assert.match(r.body, /<cStat>128<\/cStat>/);
  assert.match(r.body, /<retEvento[\s\S]*<cStat>135<\/cStat>/);
  assert.match(consultar(s, k).body, /<cStat>101<\/cStat>[\s\S]*<procEventoNFe/);
  assert.match(ev('110111').body, /<cStat>218<\/cStat>/);
  // Carta de correção só para NF-e.
  assert.match(ev('110110').body, /<cStat>(218|489)<\/cStat>/);
});

test('inutilização homologada (102) e situação do serviço', () => {
  const s = new SefazSim();
  const r = s.handle({
    operation: 'NFeInutilizacao4',
    body: env(
      'NFeInutilizacao4',
      `<inutNFe versao="4.00"><infInut Id="x"><tpAmb>2</tpAmb><cUF>31</cUF><ano>26</ano><CNPJ>12345678000195</CNPJ><mod>65</mod><serie>2</serie><nNFIni>5</nNFIni><nNFFin>6</nNFFin></infInut>${SIG}</inutNFe>`,
    ),
  });
  assert.match(r.body, /<cStat>102<\/cStat>/);
  assert.equal(s.voided.length, 1);
  const st = () =>
    s.handle({
      operation: 'NFeStatusServico4',
      body: env(
        'NFeStatusServico4',
        '<consStatServ versao="4.00"><tpAmb>2</tpAmb><cUF>35</cUF><xServ>STATUS</xServ></consStatServ>',
      ),
    });
  assert.match(st().body, /<cStat>107<\/cStat>/);
  s.setMode('contingencia');
  assert.match(st().body, /<cStat>108<\/cStat>/);
});

test('Ambiente Nacional: distribuição (138/137/656), manifestação e a nota completa depois da ciência', () => {
  let agora = new Date('2026-12-09T15:00:00Z');
  const s = new SefazSim({ now: () => agora });
  const dest = '11444777000161';
  const k = s.addReceived({ cnpjDest: dest, vNF: '99.90' });
  s.addReceived({ cnpjDest: '99999999000191' });
  const dist = (inner) =>
    s.handle({
      operation: 'NFeDistribuicaoDFe',
      body: `<soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg><distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>2</tpAmb><cUFAutor>35</cUFAutor><CNPJ>${dest}</CNPJ>${inner}</distDFeInt></nfeDadosMsg></nfeDistDFeInteresse></soap12:Body></soap12:Envelope>`,
    });
  const docs = (r) =>
    [...r.body.matchAll(/<docZip NSU="(\d+)" schema="([^"]+)">([^<]+)<\/docZip>/g)].map((m) => ({
      nsu: Number(m[1]),
      schema: m[2],
      xml: gunzipSync(Buffer.from(m[3], 'base64')).toString('utf8'),
    }));
  const r1 = dist('<distNSU><ultNSU>000000000000000</ultNSU></distNSU>');
  assert.equal(r1.cStat, '138');
  const d1 = docs(r1);
  assert.equal(d1.length, 1, 'só a nota do próprio CNPJ');
  assert.equal(d1[0].schema, 'resNFe_v1.01.xsd');
  assert.match(d1[0].xml, new RegExp(`<chNFe>${k}</chNFe>[\\s\\S]*<vNF>99.90</vNF>`));
  const ult = String(d1[0].nsu).padStart(15, '0');
  assert.equal(dist(`<distNSU><ultNSU>${ult}</ultNSU></distNSU>`).cStat, '137');
  // Buscar de novo antes da hora: consumo indevido.
  assert.equal(dist(`<distNSU><ultNSU>${ult}</ultNSU></distNSU>`).cStat, '656');
  // Sem ciência, a consulta pela chave dá só o resumo.
  assert.equal(
    docs(dist(`<consChNFe><chNFe>${k}</chNFe></consChNFe>`))[0].schema,
    'resNFe_v1.01.xsd',
  );

  const manif = (tp, cOrgao = '91', extra = '') =>
    s.handle({
      operation: 'NFeRecepcaoEvento4',
      body: env(
        'NFeRecepcaoEvento4',
        `<envEvento versao="1.00"><idLote>1</idLote><evento versao="1.00"><infEvento Id="ID${tp}${k}01"><cOrgao>${cOrgao}</cOrgao><tpAmb>2</tpAmb><CNPJ>${dest}</CNPJ><chNFe>${k}</chNFe><tpEvento>${tp}</tpEvento><nSeqEvento>1</nSeqEvento><detEvento versao="1.00"><descEvento>x</descEvento>${extra}</detEvento></infEvento>${SIG}</evento></envEvento>`,
      ),
    });
  const cStatEv = (r) => /<retEvento[\s\S]*?<cStat>(\d+)<\/cStat>/.exec(r.body)?.[1];
  assert.equal(cStatEv(manif('210210', '35')), '491');
  assert.equal(cStatEv(manif('210240')), '225', 'operação não realizada pede a justificativa');
  assert.equal(cStatEv(manif('210210')), '135');
  assert.equal(cStatEv(manif('210210')), '573');
  assert.deepEqual(s.received.get(k).manif, ['210210']);
  // A ciência libera a nota completa: pela chave e na fila (a espera acaba com documento novo).
  const full = docs(dist(`<consChNFe><chNFe>${k}</chNFe></consChNFe>`))[0];
  assert.equal(full.schema, 'procNFe_v4.00.xsd');
  assert.match(full.xml, /<nfeProc[\s\S]*<mod>55<\/mod>[\s\S]*<cStat>100<\/cStat>/);
  const r2 = dist(`<distNSU><ultNSU>${ult}</ultNSU></distNSU>`);
  assert.equal(r2.cStat, '138');
  assert.equal(docs(r2)[0].schema, 'procNFe_v4.00.xsd');
  // Cancelamento do fornecedor entra como evento.
  s.cancelReceived(k);
  const ult2 = String(docs(r2)[0].nsu).padStart(15, '0');
  const r3 = dist(`<distNSU><ultNSU>${ult2}</ultNSU></distNSU>`);
  assert.equal(docs(r3)[0].schema, 'procEventoNFe_v1.00.xsd');
  assert.match(docs(r3)[0].xml, /<tpEvento>110111<\/tpEvento>/);
  // Outro CNPJ não consulta a nota pela chave.
  agora = new Date(agora.getTime() + 3_600_000);
  assert.equal(
    s.handle({
      operation: 'NFeDistribuicaoDFe',
      body: `<nfeDadosMsg><distDFeInt><tpAmb>2</tpAmb><CNPJ>99999999000191</CNPJ><consChNFe><chNFe>${k}</chNFe></consChNFe></distDFeInt></nfeDadosMsg>`,
    }).cStat,
    '640',
  );
});

test('operação pelo caminho ou pela ação do SOAP', () => {
  assert.equal(operationOf('/sefaz/AN/NFeDistribuicaoDFe'), 'NFeDistribuicaoDFe');
  assert.equal(
    operationOf(
      '/sefaz',
      'application/soap+xml; action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe/nfeDistDFeInteresse"',
    ),
    'NFeDistribuicaoDFe',
  );
  assert.equal(operationOf('/sefaz/NFeAutorizacao4'), 'NFeAutorizacao4');
  assert.equal(operationOf('/sefaz/SP/NFeConsultaProtocolo4'), 'NFeConsultaProtocolo4');
  assert.equal(
    operationOf(
      '/sefaz',
      'application/soap+xml; charset=utf-8; action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4/nfeRecepcaoEvento"',
    ),
    'NFeRecepcaoEvento4',
  );
  assert.equal(operationOf('/v2/nfce'), '');
});

test('servidor: /sefaz/<serviço> responde SOAP, o painel mostra a nota e a consulta do QR Code acha', async () => {
  const { createSimServer } = await import('./server.mjs');
  const { FocusSim } = await import('./sim.mjs');
  const sefaz = new SefazSim();
  const server = createSimServer(new FocusSim(), { sefaz, hangMs: 50 });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const k = chave({ numero: 7 });
    const r = await fetch(`${base}/sefaz/SP/NFeAutorizacao4`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/soap+xml; charset=utf-8' },
      body: nota(k),
    });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /soap\+xml/);
    assert.match(await r.text(), /<cStat>100<\/cStat>/);
    const st = await (await fetch(`${base}/_sim/sefaz/estado`)).json();
    assert.equal(st.notes[0].chave, k);
    assert.match(
      await (await fetch(`${base}/sefaz/consulta?p=${k}|3|2`)).text(),
      /Autorizado o uso/,
    );
    assert.match(await (await fetch(`${base}/`)).text(), /SEFAZ simulada \(emissor próprio\)/);
    // "Demorar" (,92): a conexão fica aberta até cair.
    const hang = await fetch(`${base}/sefaz/NFeAutorizacao4`, {
      method: 'POST',
      body: nota(chave({ numero: 8 }), { vNF: '10.92' }),
    }).catch((e) => e);
    assert.ok(hang instanceof Error);
    assert.equal(sefaz.notes.get(chave({ numero: 8 })).cStat, '100');
    const modo = await fetch(`${base}/_sim/sefaz/modo`, {
      method: 'POST',
      body: 'mode=fora',
      redirect: 'manual',
    });
    assert.equal(modo.status, 303);
    assert.equal(sefaz.mode, 'fora');
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});
