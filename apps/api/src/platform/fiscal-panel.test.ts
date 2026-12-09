import { describe, expect, it } from 'vitest';
import {
  calendarOrder,
  certificates,
  certThreshold,
  groupRejections,
  panelAlerts,
  sefazText,
  startOfDayBrt,
  type PanelInput,
  type PanelTenant,
  type RejectionRow,
  type SefazState,
} from './fiscal-panel';
import { maskEmail } from './platform-fiscal-panel.service';
import { situacaoDoStatus } from '../fiscal/emissor/sefaz-status.service';

const NOW = Date.parse('2026-12-09T15:00:00Z');
const DAY = 86_400_000;
const HOUR = 3_600_000;

function tenant(over: Partial<PanelTenant> = {}): PanelTenant {
  return {
    tenantId: 't1',
    name: 'Fumaça Burger',
    slug: 'fumaca',
    status: 'provisioned',
    enabled: true,
    nfeEnabled: false,
    environment: 'homologacao',
    uf: 'SP',
    providers: { nfce: 'comandou', nfe: 'focus' },
    own: {
      certificate: true,
      certUntil: new Date(NOW + 200 * DAY).toISOString(),
      cscHomolog: true,
      cscProd: false,
      pausedUntil: null,
      missing: [],
      missingItems: [],
    },
    focus: { certUntil: null, cscHomolog: false, cscProd: false },
    docs: {
      today: 0,
      okToday: 0,
      badToday: 0,
      inFlight: 0,
      contingencyPending: 0,
      contingencyOldest: null,
      lastAt: null,
    },
    lastError: null,
    ...over,
  };
}

function input(over: Partial<PanelInput> = {}): PanelInput {
  return {
    now: NOW,
    today: '2026-12-09',
    platformEnabled: true,
    respTecComplete: true,
    csrtUfs: new Set(),
    tenants: [tenant()],
    states: [],
    rejections: { last24h: 0, previous7d: 0 },
    ...over,
  };
}

const state = (over: Partial<SefazState> = {}): SefazState => ({
  uf: 'SP',
  model: '65',
  environment: 'homologacao',
  state: 'ok',
  cStat: '107',
  motive: 'Serviço em operação',
  ms: 400,
  checkedAt: new Date(NOW - 60_000).toISOString(),
  downSince: null,
  lastOkAt: new Date(NOW - 60_000).toISOString(),
  simulated: true,
  ...over,
});

describe('alertas do Emissor fiscal', () => {
  it('tudo em ordem: nenhum alerta', () => {
    expect(panelAlerts(input({ states: [state()] }))).toEqual([]);
  });

  it('SEFAZ fora do ar onde há restaurante no emissor do Comandou vira aviso urgente', () => {
    const since = new Date(NOW - 30 * 60_000).toISOString();
    const a = panelAlerts(
      input({ states: [state({ state: 'down', cStat: '108', downSince: since })] }),
    );
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({
      key: `sefaz:SP:65:homologacao:${since}`,
      level: 'bad',
      whatsapp: true,
      action: { kind: 'check' },
    });
    expect(a[0]!.text).toContain('SEFAZ de SP');
  });

  it('SEFAZ fora do ar em estado sem ninguém no emissor do Comandou não avisa', () => {
    const t = tenant({ providers: { nfce: 'focus', nfe: 'focus' } });
    expect(panelAlerts(input({ tenants: [t], states: [state({ state: 'down' })] }))).toEqual([]);
    // Outro estado, outro ambiente ou outro modelo também não.
    expect(panelAlerts(input({ states: [state({ uf: 'RJ', state: 'down' })] }))).toEqual([]);
    expect(
      panelAlerts(input({ states: [state({ environment: 'producao', state: 'down' })] })),
    ).toEqual([]);
    expect(panelAlerts(input({ states: [state({ model: '55', state: 'down' })] }))).toEqual([]);
  });

  it('a chave do aviso da SEFAZ fica a mesma enquanto a queda dura', () => {
    const since = new Date(NOW - 3 * HOUR).toISOString();
    const k1 = panelAlerts(input({ states: [state({ state: 'down', downSince: since })] }))[0]!.key;
    const k2 = panelAlerts(
      input({
        now: NOW + 10 * 60_000,
        states: [
          state({ state: 'down', downSince: since, checkedAt: new Date(NOW).toISOString() }),
        ],
      }),
    )[0]!.key;
    expect(k1).toBe(k2);
  });

  it('SEFAZ devagar e consulta parada aparecem no painel, sem WhatsApp', () => {
    const a = panelAlerts(
      input({
        states: [
          state({ state: 'slow', ms: 8000, checkedAt: new Date(NOW - 40 * 60_000).toISOString() }),
        ],
      }),
    );
    expect(a.map((x) => x.key)).toEqual([
      'sefaz:slow:SP:65:homologacao',
      'sefaz:stale:SP:65:homologacao',
    ]);
    expect(a.every((x) => !x.whatsapp && x.level === 'info')).toBe(true);
  });

  it('contingência: aparece com 2 h e vira urgente com 20 h', () => {
    const at = (h: number) =>
      tenant({
        docs: {
          ...tenant().docs,
          contingencyPending: 3,
          contingencyOldest: new Date(NOW - h * HOUR).toISOString(),
        },
      });
    expect(panelAlerts(input({ tenants: [at(1)] }))).toEqual([]);
    const warn = panelAlerts(input({ tenants: [at(3)] }));
    expect(warn[0]).toMatchObject({ level: 'warn', whatsapp: false });
    const bad = panelAlerts(input({ tenants: [at(21)] }));
    expect(bad[0]).toMatchObject({ level: 'bad', whatsapp: true });
    expect(bad[0]!.key).toMatch(/^fiscalcont:t1:/);
    expect(bad[0]!.text).toContain('21 h');
  });

  it('recusas acima do normal: pelo menos 5 e mais que o dobro da média', () => {
    expect(panelAlerts(input({ rejections: { last24h: 4, previous7d: 0 } }))).toEqual([]);
    expect(panelAlerts(input({ rejections: { last24h: 6, previous7d: 35 } }))).toEqual([]);
    const a = panelAlerts(input({ rejections: { last24h: 12, previous7d: 14 } }));
    expect(a[0]).toMatchObject({ key: 'fiscalrej:2026-12-09', whatsapp: true });
    // Número com vírgula, como se escreve no Brasil.
    expect(a[0]!.text).toContain('média de 2,0 por dia');
  });

  it('certificado em uso vencendo: aviso por faixa de 30, 15 e 7 dias', () => {
    const at = (d: number) =>
      tenant({
        own: { ...tenant().own, certUntil: new Date(NOW + d * DAY + HOUR).toISOString() },
      });
    expect(panelAlerts(input({ tenants: [at(45)] }))).toEqual([]);
    const k30 = panelAlerts(input({ tenants: [at(25)] }))[0]!;
    const k15 = panelAlerts(input({ tenants: [at(12)] }))[0]!;
    const k7 = panelAlerts(input({ tenants: [at(5)] }))[0]!;
    expect([k30.level, k15.level, k7.level]).toEqual(['info', 'warn', 'bad']);
    expect(k30.key).toContain(':comandou:30:');
    expect(k15.key).toContain(':comandou:15:');
    expect(k7.key).toContain(':comandou:7:');
    // Sem "dia(s)": o plural certo em cada caso.
    expect(k7.text).toContain('vence em 5 dias');
    expect(panelAlerts(input({ tenants: [at(1)] }))[0]!.text).toContain('vence em 1 dia,');
    expect(k7.action).toEqual({
      kind: 'notify',
      tenantId: 't1',
      where: 'comandou',
      label: 'Avisar o restaurante',
    });
  });

  it('certificado da Focus que não está em uso não avisa', () => {
    const t = tenant({
      focus: { certUntil: new Date(NOW + 3 * DAY).toISOString(), cscHomolog: true, cscProd: true },
    });
    expect(panelAlerts(input({ tenants: [t] }))).toEqual([]);
    const both = tenant({ ...t, providers: { nfce: 'focus', nfe: 'focus' } });
    expect(panelAlerts(input({ tenants: [both] }))[0]!.key).toContain(':focus:7:');
  });

  it('estado que exige responsável técnico ou CSRT sem cadastro', () => {
    const pr = tenant({ uf: 'PR' });
    const a = panelAlerts(input({ tenants: [pr], respTecComplete: false }));
    expect(a.map((x) => x.key).sort()).toEqual(['fiscalcsrt:PR', 'fiscalresp:PR']);
    expect(a.every((x) => x.whatsapp && x.level === 'bad')).toBe(true);
    expect(
      panelAlerts(input({ tenants: [pr], respTecComplete: true, csrtUfs: new Set(['PR']) })),
    ).toEqual([]);
    // SP não exige nenhum dos dois.
    expect(panelAlerts(input({ respTecComplete: false }))).toEqual([]);
  });

  it('pausa da SEFAZ (656) tem o botão de tirar a pausa', () => {
    const t = tenant({
      own: { ...tenant().own, pausedUntil: new Date(NOW + HOUR).toISOString() },
    });
    const a = panelAlerts(input({ tenants: [t] }));
    expect(a[0]!.action).toEqual({ kind: 'unpause', tenantId: 't1', label: 'Tirar a pausa' });
    expect(a[0]!.whatsapp).toBe(false);
    const past = tenant({
      own: { ...tenant().own, pausedUntil: new Date(NOW - HOUR).toISOString() },
    });
    expect(panelAlerts(input({ tenants: [past] }))).toEqual([]);
  });

  it('do mais urgente ao menos', () => {
    const pr = tenant({
      uf: 'PR',
      own: { ...tenant().own, missing: ['o certificado digital A1'] },
    });
    const a = panelAlerts(
      input({
        tenants: [pr],
        respTecComplete: false,
        platformEnabled: false,
        csrtUfs: new Set(['PR']),
      }),
    );
    expect(a.map((x) => x.level)).toEqual(['bad', 'warn', 'info']);
  });
});

describe('certificados', () => {
  it('faixas de aviso', () => {
    expect(certThreshold(40)).toBeNull();
    expect(certThreshold(30)).toBe(30);
    expect(certThreshold(15)).toBe(15);
    expect(certThreshold(7)).toBe(7);
    expect(certThreshold(0)).toBe(7);
    expect(certThreshold(-1)).toBe(0);
  });

  it('lista os dois certificados, o mais perto de vencer primeiro', () => {
    const t = tenant({
      focus: { certUntil: new Date(NOW + 10 * DAY).toISOString(), cscHomolog: true, cscProd: true },
    });
    const list = certificates([t], NOW);
    expect(list.map((c) => [c.where, c.inUse, c.threshold])).toEqual([
      ['focus', false, 15],
      ['comandou', true, null],
    ]);
  });
});

describe('recusas agrupadas', () => {
  const names = new Map([
    ['t1', 'Fumaça Burger'],
    ['t2', 'Cantina'],
  ]);
  const row = (over: Partial<RejectionRow>): RejectionRow => ({
    tenantId: 't1',
    provider: 'comandou',
    kind: 'nfce',
    code: '',
    n30: 1,
    n7: 1,
    n24: 0,
    today: 0,
    lastAt: new Date(NOW).toISOString(),
    message: null,
    ...over,
  });

  it('junta pelo código, explica o conhecido e diz onde corrigir', () => {
    const g = groupRejections(
      [
        row({ code: '778', n30: 4, n7: 3, message: 'Rejeição: NCM inexistente' }),
        row({ tenantId: 't2', provider: 'focus', code: '778', n30: 2, n7: 2 }),
      ],
      names,
    );
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ code: '778', known: true, total: 5 });
    expect(g[0]!.fixWhere).toContain('cardápio');
    expect(g[0]!.providers).toEqual({ focus: 2, comandou: 3 });
    expect(g[0]!.tenants.map((t) => t.name)).toEqual(['Fumaça Burger', 'Cantina']);
  });

  it('código sem explicação aparece como "sem explicação ainda" com o texto da SEFAZ', () => {
    const [g] = groupRejections(
      [row({ code: '9876', message: 'Rejeição: algo novo da SEFAZ' })],
      names,
    );
    expect(g).toMatchObject({ known: false, title: 'Sem explicação ainda', fixWhere: null });
    expect(g!.example).toBe('Rejeição: algo novo da SEFAZ');
  });

  it('sem código: o texto explica quando pode, senão é erro antes da SEFAZ', () => {
    const [cert] = groupRejections([row({ message: 'Certificado digital vencido' })], names);
    expect(cert!.title).not.toBe('Erro antes da SEFAZ (configuração ou conexão)');
    const [conn] = groupRejections([row({ message: 'ECONNRESET' })], names);
    expect(conn!.title).toBe('Erro antes da SEFAZ (configuração ou conexão)');
  });

  it('o período escolhe a contagem (hoje, 7 e 30 dias)', () => {
    const all = [row({ code: '539', n30: 9, n7: 2, today: 0 })];
    expect(groupRejections(all, names, 'hoje')).toEqual([]);
    expect(groupRejections(all, names, '7d')[0]!.total).toBe(2);
    expect(groupRejections(all, names, '30d')[0]!.total).toBe(9);
  });

  it('o exemplo da SEFAZ sai sem documento e sem e-mail', () => {
    expect(sefazText('CPF 12345678901 do destinatário inválido')).toBe(
      'CPF *** do destinatário inválido',
    );
    expect(sefazText('CNPJ 12.ABC.345/01DE-35 x')).toContain('CNPJ');
    expect(sefazText('e-mail joao@x.com.br recusado')).toBe('e-mail *** recusado');
    expect(sefazText('a\n\n b')).toBe('a b');
    expect(sefazText('x'.repeat(500))).toHaveLength(240);
  });
});

describe('calendário fiscal', () => {
  it('pendente primeiro, depois a próxima data, o acompanhado e por fim o que já passou', () => {
    const items = [
      { code: 'Inutilização', status: 'pronto', daysToNext: null },
      { code: 'NT 2026.001', status: 'acompanhando', daysToNext: null },
      { code: 'Envio síncrono', status: 'pronto', daysToNext: 117 },
      { code: 'NT 2026.005', status: 'pronto', daysToNext: 5 },
      { code: 'PL_010i', status: 'pendente', daysToNext: null },
      { code: 'NT 2026.011', status: 'nao_afeta', daysToNext: 40 },
    ];
    expect([...items].sort(calendarOrder).map((c) => c.code)).toEqual([
      'PL_010i',
      'NT 2026.005',
      'Envio síncrono',
      'NT 2026.001',
      'Inutilização',
      'NT 2026.011',
    ]);
  });
});

describe('peças pequenas', () => {
  it('o dia começa às 3h UTC (meia-noite em Brasília)', () => {
    expect(startOfDayBrt(Date.parse('2026-12-09T02:59:00Z'))).toEqual({
      iso: '2026-12-08T03:00:00.000Z',
      day: '2026-12-08',
    });
    expect(startOfDayBrt(Date.parse('2026-12-09T03:00:00Z')).day).toBe('2026-12-09');
  });

  it('e-mail mascarado na resposta do aviso', () => {
    expect(maskEmail('marina@fumaca.com')).toBe('ma***@fumaca.com');
    expect(maskEmail('semarroba')).toBe('***');
  });

  it('situação da SEFAZ pela consulta de status', () => {
    expect(situacaoDoStatus('107', 800)).toBe('ok');
    expect(situacaoDoStatus('107', 9000)).toBe('slow');
    expect(situacaoDoStatus('108', 100)).toBe('down');
    expect(situacaoDoStatus('109', 100)).toBe('down');
  });
});
