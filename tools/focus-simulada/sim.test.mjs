import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FocusSim, accessKey, keyDigit, noteTotal, minimalPdf } from './sim.mjs';
import { createSimServer } from './server.mjs';

const AUTH = `Basic ${Buffer.from('sim-token:').toString('base64')}`;
const CNPJ = '11444777000161';

function payload(total = '25.50', extra = {}) {
  return {
    cnpj_emitente: CNPJ,
    items: [
      {
        numero_item: '1',
        codigo_produto: 'X1',
        descricao: 'X-Burguer',
        codigo_ncm: '21069090',
        cfop: '5102',
        quantidade_comercial: '1',
        valor_unitario_comercial: total,
        valor_bruto: total,
      },
    ],
    formas_pagamento: [{ forma_pagamento: '01', valor_pagamento: total }],
    ...extra,
  };
}

function setup(opts = {}) {
  let t = new Date('2026-12-08T12:00:00-03:00').getTime();
  const sim = new FocusSim({ now: () => new Date(t), random: () => 0.5, delayMs: 5000, ...opts });
  const call = (method, url, body, auth = AUTH) => sim.handle({ method, url, body, auth });
  return { sim, call, tick: (ms) => (t += ms) };
}

test('dígito da chave de acesso confere com o exemplo do manual da NF-e', () => {
  // Exemplo do Manual de Orientação do Contribuinte: 5206…0161 tem dígito 5.
  assert.equal(keyDigit('5206043300991100250655012000000780026730161'), 5);
});

test('chave de acesso tem 44 números, modelo 65 e emissão em contingência com tpEmis 9', () => {
  const k = accessKey({
    uf: 'SP',
    date: new Date('2026-12-08'),
    cnpj: CNPJ,
    model: 65,
    series: 1,
    number: 7,
    offline: true,
    code: 1,
  });
  assert.match(k, /^\d{44}$/);
  assert.equal(k.slice(0, 2), '35');
  assert.equal(k.slice(2, 6), '2612');
  assert.equal(k.slice(6, 20), CNPJ);
  assert.equal(k.slice(20, 22), '65');
  assert.equal(k[34], '9');
  assert.equal(Number(k[43]), keyDigit(k.slice(0, 43)));
});

test('chave com o CNPJ novo (letras) usa ASCII − 48 no dígito, como o manual', () => {
  // NT conjunta 2025.001: A vale 17, B 18… Conta conferida à mão com o exemplo da Receita.
  assert.equal(keyDigit('35261212ABC34501DE3565002000000001112345678'), 8);
  const k = accessKey({
    uf: 'SP',
    date: new Date('2026-12-08'),
    cnpj: '12.abc.345/01de-35',
    model: 65,
    series: 2,
    number: 1,
    code: 12345678,
  });
  assert.equal(k, '35261212ABC34501DE35650020000000011123456788');
  assert.match(k, /^\d{6}[0-9A-Z]{12}\d{26}$/);
});

test('total da nota é a soma dos pagamentos', () => {
  assert.equal(noteTotal(payload('10.91')), 1091);
});

test('o troco do dinheiro sai do total da nota', () => {
  const p = {
    ...payload('10.91'),
    formas_pagamento: [{ forma_pagamento: '01', valor_pagamento: '20.00' }],
    valor_troco: '9.09',
  };
  assert.equal(noteTotal(p), 1091);
});

test('sem token a simulação recusa, como a Focus', () => {
  const { call } = setup();
  assert.equal(call('POST', '/v2/nfce?ref=a', payload(), null).status, 401);
  assert.equal(
    call('POST', '/v2/nfce?ref=a', payload(), `Basic ${Buffer.from('errado:').toString('base64')}`)
      .status,
    401,
  );
});

test('autoriza a NFC-e na hora, numera em sequência e não duplica a referência', () => {
  const { call } = setup();
  const r1 = call('POST', '/v2/nfce?ref=v1', payload());
  assert.equal(r1.status, 201);
  assert.equal(r1.body.status, 'autorizado');
  assert.equal(r1.body.status_sefaz, '100');
  assert.match(r1.body.chave_nfe, /^NFe\d{44}$/);
  assert.equal(r1.body.numero, '1');
  assert.ok(r1.body.protocolo);
  assert.ok(r1.body.qrcode_url.includes('/consulta?p='));
  assert.ok(r1.body.caminho_xml_nota_fiscal.startsWith('/arquivos/'));
  assert.equal(call('POST', '/v2/nfce?ref=v2', payload()).body.numero, '2');
  const again = call('POST', '/v2/nfce?ref=v1', payload());
  assert.equal(again.status, 422);
  assert.equal(again.body.codigo, 'already_processed');
  assert.equal(call('GET', '/v2/nfce/v1').body.status, 'autorizado');
  assert.equal(call('GET', '/v2/nfce/nao-existe').status, 404);
});

test('emite com o CNPJ novo (letras): chave com letras e consulta pelo QR acha a nota', () => {
  const { call } = setup();
  const r = call(
    'POST',
    '/v2/nfce?ref=letras',
    payload('12.00', { cnpj_emitente: '12ABC34501DE35' }),
  );
  assert.equal(r.status, 201);
  assert.match(r.body.chave_nfe, /^NFe\d{6}12ABC34501DE3565\d{22}$/);
  const key = r.body.chave_nfe.slice(3);
  assert.equal(Number(key[43]), keyDigit(key.slice(0, 43)));
  assert.equal(call('GET', `/consulta?chave=${key.toLowerCase()}`).status, 200);
  assert.equal(call('GET', '/v2/cnpjs/12ABC34501DE35').status, 200);
});

test('modo recusar: nota recusada pode ser corrigida e reenviada com o mesmo número', () => {
  const { sim, call } = setup();
  sim.setMode('recusar');
  const r = call('POST', '/v2/nfce?ref=r1', payload());
  assert.equal(r.body.status, 'erro_autorizacao');
  assert.equal(r.body.status_sefaz, '778');
  sim.setMode('autorizar');
  const ok = call('POST', '/v2/nfce?ref=r1', payload());
  assert.equal(ok.body.status, 'autorizado');
  assert.equal(ok.body.numero, '1');
});

test('centavos do total escolhem o cenário sem mexer no painel', () => {
  const { call } = setup();
  assert.equal(call('POST', '/v2/nfce?ref=c91', payload('10.91')).body.status_sefaz, '778');
  assert.equal(call('POST', '/v2/nfce?ref=c95', payload('10.95')).body.status_sefaz, '237');
  assert.equal(call('POST', '/v2/nfce?ref=c92', payload('10.92')).status, 202);
  // Focus cai duas vezes e depois autoriza.
  assert.equal(call('POST', '/v2/nfce?ref=c94', payload('10.94')).status, 503);
  assert.equal(call('POST', '/v2/nfce?ref=c94', payload('10.94')).status, 503);
  assert.equal(call('POST', '/v2/nfce?ref=c94', payload('10.94')).body.status, 'autorizado');
});

test('modo demorar: processando até dar o tempo, depois autorizada na consulta', () => {
  const { sim, call, tick } = setup();
  sim.setMode('demorar');
  assert.equal(call('POST', '/v2/nfce?ref=d1', payload()).body.status, 'processando_autorizacao');
  assert.equal(call('GET', '/v2/nfce/d1').body.status, 'processando_autorizacao');
  tick(5000);
  assert.equal(call('GET', '/v2/nfce/d1').body.status, 'autorizado');
});

test('contingência offline: autorizada, pendente, sem cancelar, até a SEFAZ voltar', () => {
  const { sim, call } = setup();
  sim.setMode('contingencia');
  const r = call('POST', '/v2/nfce?ref=o1', payload());
  assert.equal(r.body.status, 'autorizado');
  assert.equal(r.body.contingencia_offline, true);
  assert.equal(r.body.contingencia_offline_efetivada, false);
  assert.equal(r.body.chave_nfe[3 + 34], '9');
  const c = call('DELETE', '/v2/nfce/o1', { justificativa: 'Cliente desistiu da compra' });
  assert.equal(c.body.status, 'erro_cancelamento');
  assert.equal(sim.settleContingency(), 1);
  const after = call('GET', '/v2/nfce/o1').body;
  assert.equal(after.contingencia_offline_efetivada, true);
  assert.ok(after.protocolo);
  assert.equal(
    call('DELETE', '/v2/nfce/o1', { justificativa: 'Cliente desistiu da compra' }).body.status,
    'cancelado',
  );
});

test('cancelamento: exige justificativa de 15 letras e pode ser recusado pelo painel', () => {
  const { sim, call } = setup();
  call('POST', '/v2/nfce?ref=x1', payload());
  assert.equal(call('DELETE', '/v2/nfce/x1', { justificativa: 'curta' }).status, 400);
  sim.cancelRefuse = true;
  assert.equal(
    call('DELETE', '/v2/nfce/x1', { justificativa: 'Venda lançada errada' }).body.status_sefaz,
    '501',
  );
  sim.cancelRefuse = false;
  const ok = call('DELETE', '/v2/nfce/x1', { justificativa: 'Venda lançada errada' });
  assert.equal(ok.body.status, 'cancelado');
  assert.equal(call('GET', '/v2/nfce/x1').body.status, 'cancelado');
});

test('NF-e é assíncrona: processando no envio, autorizada na consulta; carta de correção', () => {
  const { call } = setup();
  const r = call('POST', '/v2/nfe?ref=n1', payload('300.00', { nome_destinatario: 'Empresa X' }));
  assert.equal(r.status, 202);
  const got = call('GET', '/v2/nfe/n1').body;
  assert.equal(got.status, 'autorizado');
  assert.equal(got.modelo, '55');
  assert.equal(got.qrcode_url, undefined);
  const cce = call('POST', '/v2/nfe/n1/carta_correcao', { correcao: 'Endereço do destinatário' });
  assert.equal(cce.body.numero_carta_correcao, 1);
  assert.equal(call('GET', '/v2/nfce/n1').status, 404, 'NF-e não aparece como NFC-e');
});

test('inutilização: recusa faixa já usada e pula a faixa inutilizada na numeração', () => {
  const { call } = setup();
  call('POST', '/v2/nfce?ref=i1', payload());
  const used = call('POST', '/v2/nfce/inutilizacao', {
    cnpj: CNPJ,
    serie: '1',
    numero_inicial: '1',
    numero_final: '1',
    justificativa: 'Número pulado no sistema',
  });
  assert.equal(used.body.status_sefaz, '241');
  const ok = call('POST', '/v2/nfce/inutilizacao', {
    cnpj: CNPJ,
    serie: '1',
    numero_inicial: '2',
    numero_final: '3',
    justificativa: 'Números pulados no sistema',
  });
  assert.equal(ok.body.status, 'autorizado');
  assert.equal(call('POST', '/v2/nfce?ref=i2', payload()).body.numero, '4');
});

test('empresas (modo revenda): cria com tokens próprios, senha errada recusa, CNPJ preenche o cadastro', () => {
  const { call } = setup();
  assert.equal(
    call('POST', '/v2/empresas', { cnpj: CNPJ, senha_certificado: 'errada' }).status,
    422,
  );
  const c = call('POST', '/v2/empresas', {
    cnpj: CNPJ,
    nome: 'Teste',
    arquivo_certificado_base64: 'eA==',
    senha_certificado: '1',
  });
  assert.equal(c.status, 200);
  assert.match(c.body.token_homologacao, /^sim-homolog-/);
  assert.ok(c.body.certificado_valido_ate);
  assert.equal(c.body.arquivo_certificado_base64, undefined);
  assert.equal(call('GET', `/v2/empresas/${c.body.id}`).body.token_producao, c.body.token_producao);
  assert.equal(call('GET', '/v2/empresas').body.length, 1);
  assert.equal(call('GET', `/v2/cnpjs/${CNPJ}`).body.razao_social, 'RESTAURANTE SIMULADO LTDA');
  assert.equal(call('GET', '/v2/cnpjs/00000000000000').status, 404);
});

test('NCM, notas recebidas e manifestação', () => {
  const { call } = setup();
  assert.ok(call('GET', '/v2/ncms?codigo=2203').body.some((n) => n.codigo === '22030000'));
  assert.ok(call('GET', '/v2/ncms?descricao=cerveja').body.length >= 1);
  const rec = call('GET', `/v2/nfes_recebidas?cnpj=${CNPJ}&versao=0`);
  assert.equal(rec.body.length, 2);
  assert.equal(rec.headers['X-Max-Version'], '2');
  assert.equal(call('GET', `/v2/nfes_recebidas?cnpj=${CNPJ}&versao=2`).body.length, 0);
  const key = rec.body[0].chave_nfe;
  assert.equal(
    call('POST', `/v2/nfes_recebidas/${key}/manifesto`, { tipo: 'ciencia' }).body.status,
    'evento_registrado',
  );
  assert.equal(call('GET', `/v2/nfes_recebidas/${key}.pdf`).type, 'pdf');
});

test('PDF mínimo abre como PDF', () => {
  const pdf = minimalPdf('teste');
  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.ok(pdf.trimEnd().endsWith('%%EOF'));
});

test('servidor HTTP: emite, baixa o XML, abre DANFE e painel, e guarda o estado', async () => {
  const sim = new FocusSim({ publicUrl: 'http://pub.example' });
  const server = createSimServer(sim);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const r = await fetch(`${base}/v2/nfce?ref=h1`, {
      method: 'POST',
      headers: { Authorization: AUTH, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload()),
    });
    assert.equal(r.status, 201);
    const b = await r.json();
    assert.ok(b.caminho_danfe.startsWith('http://pub.example/danfe/'));
    const xml = await fetch(`${base}${b.caminho_xml_nota_fiscal}`, {
      headers: { Authorization: AUTH },
    });
    assert.match(await xml.text(), /<nNF>1<\/nNF>/);
    const danfe = await fetch(`${base}/danfe/h1.html`);
    assert.match(await danfe.text(), /SEM VALOR FISCAL/);
    const panel = await fetch(`${base}/`);
    assert.match(await panel.text(), /Focus NFe simulada/);
    const st = await (await fetch(`${base}/_sim/estado`)).json();
    assert.equal(st.notes.length, 1);
    assert.equal(st.notes[0].payload, undefined);
    const mode = await fetch(`${base}/_sim/modo`, {
      method: 'POST',
      body: 'mode=recusar',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    assert.equal(mode.status, 303);
    assert.equal(sim.mode, 'recusar');
    const bad = await fetch(`${base}/v2/nfce?ref=h2`, {
      method: 'POST',
      headers: { Authorization: AUTH },
      body: '{x',
    });
    assert.equal(bad.status, 400);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
