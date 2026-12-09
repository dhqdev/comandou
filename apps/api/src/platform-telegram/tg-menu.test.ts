import { describe, expect, it } from 'vitest';
import {
  BOT_COMMANDS,
  TG_MAX,
  bar,
  clipHtml,
  commandRoute,
  escapeHtml,
  logLine,
  mainKeyboard,
  parseRoute,
  startCode,
  tenantKeyboard,
  topicOf,
  viewKeyboard,
  waToHtml,
} from './tg-menu';

const ID = '0b6a8c8e-1f2d-4c3b-9a7e-5d4c3b2a1f0e';

describe('bot do Telegram: texto', () => {
  it('troca a formatação do WhatsApp pelo HTML do Telegram', () => {
    expect(waToHtml('*Resumo* do _dia_ ~velho~')).toBe('<b>Resumo</b> do <i>dia</i> <s>velho</s>');
    expect(waToHtml('banco_do_restaurante e 2*3*4')).toBe('banco_do_restaurante e 2*3*4');
    expect(waToHtml('• *Pizzaria*: ok')).toBe('• <b>Pizzaria</b>: ok');
  });

  it('escapa o que viria como HTML', () => {
    expect(escapeHtml('<b>&')).toBe('&lt;b&gt;&amp;');
    expect(waToHtml('<script> *x*')).toBe('&lt;script&gt; <b>x</b>');
  });

  it('corta mensagem longa por linha, sem passar do limite', () => {
    const long = Array.from({ length: 400 }, (_, i) => `<b>linha ${i}</b> com texto`).join('\n');
    const out = clipHtml(long);
    expect(out.length).toBeLessThanOrEqual(TG_MAX);
    expect(out).toContain('(lista cortada)');
    expect(
      out
        .split('\n')
        .filter((l) => l.includes('<b>'))
        .every((l) => l.includes('</b>')),
    ).toBe(true);
    expect(clipHtml('curto')).toBe('curto');
  });

  it('barrinha de uso', () => {
    expect(bar(0)).toBe('▱'.repeat(10));
    expect(bar(50)).toBe('▰'.repeat(5) + '▱'.repeat(5));
    expect(bar(250)).toBe('▰'.repeat(10));
    expect(bar(Number.NaN)).toBe('▱'.repeat(10));
  });

  it('linha do registro sem HTML', () => {
    expect(logLine('\n<b>Olá</b> &amp; tchau\nresto')).toBe('Olá & tchau');
    expect(logLine('x'.repeat(300)).length).toBe(160);
  });
});

describe('bot do Telegram: botões e comandos', () => {
  it('lê os botões do menu', () => {
    expect(parseRoute('m')).toEqual({ kind: 'home' });
    expect(parseRoute('v:vm')).toEqual({ kind: 'view', view: 'vm' });
    expect(parseRoute('pg:2')).toEqual({ kind: 'tenants', page: 2 });
    expect(parseRoute(`t:${ID}`)).toEqual({ kind: 'tenant', id: ID, opt: null });
    expect(parseRoute(`t:${ID}:mov`)).toEqual({ kind: 'tenant', id: ID, opt: 'mov' });
    expect(parseRoute('ask:backup')).toEqual({ kind: 'ask', action: 'backup', id: null });
    expect(parseRoute(`ok:cache:${ID}`)).toEqual({ kind: 'ok', action: 'cache', id: ID });
    expect(parseRoute('tg:fiscal')).toEqual({ kind: 'toggle', what: 'fiscal' });
  });

  it('ignora botão fora do formato', () => {
    for (const bad of [
      '',
      'v:nada',
      'pg:x',
      't:123',
      `t:${ID}:drop`,
      'ok:cache',
      'ok:backup:1',
      'tg:x',
      'x'.repeat(65),
    ])
      expect(parseRoute(bad)).toBeNull();
    expect(parseRoute(undefined)).toBeNull();
  });

  it('todo botão dos teclados volta a uma rota válida e cabe nos 64 bytes', () => {
    const views = [
      'sum',
      'issues',
      'vm',
      'svc',
      'health',
      'backups',
      'servers',
      'new',
      'billing',
      'alerts',
      'help',
    ] as const;
    const boards = [
      mainKeyboard(),
      ...views.map((v) => viewKeyboard(v)),
      tenantKeyboard(ID, 'https://x.y', 'ov'),
    ];
    for (const kb of boards)
      for (const row of kb)
        for (const b of row)
          if ('callback_data' in b) {
            expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
            expect(parseRoute(b.callback_data), b.callback_data).not.toBeNull();
          }
  });

  it('comandos digitados', () => {
    expect(commandRoute('/vm')).toEqual({ kind: 'view', view: 'vm' });
    expect(commandRoute('/status@ComandouBot')).toEqual({ kind: 'view', view: 'sum' });
    expect(commandRoute('/restaurantes')).toEqual({ kind: 'tenants', page: 0 });
    expect(commandRoute('pizzaria')).toBeNull();
    expect(commandRoute('/desconhecido')).toBeNull();
    for (const c of BOT_COMMANDS) expect(commandRoute(`/${c.command}`), c.command).not.toBeNull();
  });

  it('código do /start', () => {
    expect(startCode('/start abcDEF123456')).toBe('abcDEF123456');
    expect(startCode('/start')).toBeNull();
    expect(startCode('/start ab')).toBeNull();
    expect(startCode('/start abc def')).toBeNull();
  });

  it('assunto de cada aviso pela chave', () => {
    expect(topicOf('tenant:new:abc')).toBe('novos');
    expect(topicOf('app:version:0.382.0')).toBe('versoes');
    expect(topicOf('backup:last')).toBe('backups');
    expect(topicOf('vm:disk:/')).toBe('servidor');
    expect(topicOf('site:abc:down')).toBe('restaurantes');
    expect(topicOf('pastdue:abc')).toBe('cobranca');
    expect(topicOf('support:new')).toBe('suporte');
    expect(topicOf('sefaz:SP')).toBe('fiscal');
    expect(topicOf('qualquer')).toBe('servidor');
  });
});
