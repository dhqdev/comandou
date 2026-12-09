import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/password';
import { createApp } from '../src/bootstrap';
import { seal } from '../src/common/secret-box';
import { SEGREDO } from '../src/fiscal/emissor/segredos';
import { OWNER_KEY_CONTEXT } from '../src/platform/ai-keys';
import type { DailyReport } from '../src/platform/fiscal-ai/daily';
import { FiscalDailyService } from '../src/platform/fiscal-ai/fiscal-daily.service';
import { FiscalSourceReader, type SourcePage } from '../src/platform/fiscal-ai/source-reader';
import { FISCAL_SOURCES } from '../src/platform/fiscal-ai/sources';
import { totpContext } from '../src/platform/platform-auth';
import { newTotpSecret, totpCode, totpStep } from '../src/platform/totp';
import { PipelineService } from '../src/tickets/pipeline.service';
import { PLATFORM_URL, testEnv } from './env';
import { ownerQuery, PASSWORD, seedTwoTenants } from './fixtures';

/**
 * Emissor fiscal › IA (0.377): a leitura diária das 7h (páginas oficiais falsas, IA falsa) e o
 * Pergunte à IA. Confere que a IA só é chamada com novidade, que a fonte que não abre aparece no
 * resumo, que só datas escritas numa página entram no calendário (nunca por cima da correção do
 * Super Admin), que cada ação vira um chamado sem restaurante esperando a aprovação, e que nada
 * secreto (certificado, senha, token, CSC, CNPJ, CPF, e-mail) vai para a IA.
 */
const ADMIN_HOST = 'admin.comandou.test';
const HOST_A = 'eia-a.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const KEY = randomBytes(32).toString('base64');
const SECRET = newTotpSecret();
const CNPJ = '11222333000181';
const CSC = 'CSC-DA-IA-NAO-VAI-0123456789';
const TOKEN = 'token-da-focus-que-nao-vai-para-a-ia';
const AI_KEY = 'sk-or-chave-do-sistema-teste';
const D1 = '2098-01-01';
const D2 = '2098-01-02';
const D3 = '2098-01-03';
const ACTION = 'Emissor: montar os campos novos da NT 2098.001';

let app: INestApplication;
let http: ReturnType<typeof request>;
let daily: FiscalDailyService;
let admin = '';
let adminId = '';
let tenantA = '';
const servers: Server[] = [];

// ---------------------------------------------------------------- páginas oficiais falsas
const p = (...lines: string[]) =>
  `<html><head><title>Portal</title><script>var x = 1;</script></head><body>${lines
    .map((l) => `<p>${l}</p>`)
    .join('')}</body></html>`;
const pages: Record<string, string | null> = {
  nfe_avisos: p(
    '01/12/2097 - Publicada a Nota Técnica 2098.001 v1.00 com novos campos de pagamento. Produção a partir de 04/05/2098.',
    'Homologação da NT 2098.003 disponível a partir de 01/07/2098 para testes das empresas.',
  ),
  nfce_avisos: p('NT 2098.002: entrada em produção prevista para 01/06/2098 conforme cronograma.'),
  nfe_documentos: p('Pacote de schemas PL_099a publicado em 10/12/2097 com os grupos novos.'),
  nfce_legislacao: p('Ajuste SINIEF 99/2097 altera regras da NFC-e de entrega a partir de 2098.'),
  moc: p('Manual de Orientação do Contribuinte, versão 7.00, atualizado até a NT 2098.001 v.1.00'),
  portal_nacional: null, // não abre
};
const reads: string[] = [];

// ---------------------------------------------------------------- IA falsa (OpenRouter)
interface AiCall {
  system: string;
  user: string;
  messages: { role: string; content: string }[];
  raw: string;
  web: boolean;
  auth: string;
}
const calls: AiCall[] = [];
let aiDown = false;
const dailyAnswer = {
  resumo: ['Conferir a NT 2098.001: produção em 04/05/2098 (NFC-e e NF-e).'],
  notas: [
    {
      codigo: 'NT 2098.1',
      titulo: 'Novos campos de pagamento',
      afeta: 'ambos',
      oQueMuda: 'Campos novos no grupo de pagamento.',
      homologacao: null,
      producao: '2098-05-04',
      noComandou: 'Montar os campos novos no XML.',
      fonte: 'nfe_avisos',
    },
    {
      codigo: 'NT 2098.002',
      titulo: 'Cronograma da NFC-e',
      afeta: 'nfce',
      oQueMuda: 'Data de produção.',
      producao: '2098-06-01',
      noComandou: 'Nada.',
      fonte: 'nfce_avisos',
    },
    {
      codigo: 'NT 2098.003',
      titulo: 'Grupo novo da reforma',
      afeta: 'nfe',
      oQueMuda: 'Grupo novo.',
      homologacao: '2098-07-01',
      producao: '2098-08-01', // não está escrita em página nenhuma
      noComandou: 'Avaliar.',
      fonte: 'nfe_avisos',
    },
    {
      codigo: 'Ajuste SINIEF 99/2097',
      titulo: 'Entrega na NFC-e',
      afeta: 'nenhum',
      oQueMuda: 'Nada para o Comandou.',
      noComandou: '',
      fonte: 'nfce_legislacao',
    },
  ],
  acoes: [
    {
      titulo: ACTION,
      descricao: 'Campos novos de pagamento no XML da NFC-e e da NF-e.',
      urgencia: 'high',
      nota: 'NT 2098.001',
    },
  ],
};

function openRouter(req: IncomingMessage, res: ServerResponse, raw: string) {
  if (req.url !== '/chat/completions') {
    res.writeHead(404);
    return res.end();
  }
  const body = JSON.parse(raw) as {
    messages: { role: string; content: string }[];
    plugins?: { id: string }[];
  };
  const system = body.messages[0]!.content;
  calls.push({
    system,
    user: body.messages.at(-1)!.content,
    messages: body.messages,
    raw,
    web: !!body.plugins?.some((x) => x.id === 'web'),
    auth: String(req.headers.authorization ?? ''),
  });
  if (aiDown) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: { message: 'fora do ar' } }));
  }
  const isDaily = system.includes('Leitura diária do emissor fiscal');
  const content = isDaily
    ? '```json\n' + JSON.stringify(dailyAnswer) + '\n```'
    : 'A NT 2026.005 muda os campos do Simples. Fonte: Portal da NF-e.';
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      model: 'teste/modelo',
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content,
            annotations: isDaily
              ? []
              : [
                  {
                    type: 'url_citation',
                    url_citation: { url: 'https://www.nfe.fazenda.gov.br/x' },
                  },
                  { type: 'url_citation', url_citation: { url: 'https://user:senha@evil.test/a' } },
                  { type: 'url_citation', url_citation: { url: 'http://sem-https.test/b' } },
                ],
          },
        },
      ],
      usage: { prompt_tokens: 120, completion_tokens: 40, cost: 0.0004 },
    }),
  );
}

function serve(handler: (req: IncomingMessage, res: ServerResponse, raw: string) => void) {
  const s = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => handler(req, res, raw));
  });
  servers.push(s);
  return new Promise<string>((r) =>
    s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)),
  );
}

const panel = {
  get: (url: string) =>
    http.get(`/api/v1/platform/fiscal-emitter${url}`).set('Host', ADMIN_HOST).set('Cookie', admin),
  post: (url: string, body: object = {}) =>
    http
      .post(`/api/v1/platform/fiscal-emitter${url}`)
      .set('Host', ADMIN_HOST)
      .set('Cookie', admin)
      .set(CSRF)
      .send(body),
};

const calendar = async (code: string) =>
  (
    await ownerQuery<{
      homolog_at: string | null;
      production_at: string | null;
      status: string;
      updated_by: string;
      ticket_id: string | null;
    }>(
      `SELECT to_char(homolog_at, 'YYYY-MM-DD') AS homolog_at,
              to_char(production_at, 'YYYY-MM-DD') AS production_at, status, updated_by, ticket_id
         FROM platform_fiscal_calendar WHERE code = $1`,
      [code],
    )
  )[0];

async function setKey(on: boolean) {
  await ownerQuery(
    `UPDATE platform_ai_settings SET owner_api_key_enc = $1, api_key_enc = NULL, model = 'teste/modelo'
      WHERE id`,
    [on ? seal(KEY, AI_KEY, OWNER_KEY_CONTEXT) : null],
  );
}

async function cleanup() {
  await ownerQuery(`DELETE FROM platform_fiscal_calendar WHERE code LIKE 'NT 2098.%'`);
  await ownerQuery(`DELETE FROM platform_fiscal_dailies`);
  await ownerQuery(`DELETE FROM platform_fiscal_sources`);
  await ownerQuery(`DELETE FROM platform_fiscal_questions`);
  await ownerQuery(`DELETE FROM platform_tickets WHERE source = 'emissor'`);
}

beforeAll(async () => {
  await cleanup();
  const fx = await seedTwoTenants('eia');
  tenantA = fx.tenantA;
  const [row] = await ownerQuery<{ id: string }>(
    `INSERT INTO platform_admins (email, name, password_hash, totp_secret_enc)
     VALUES ('ia-fiscal@plataforma.test', 'David', $1, '\\x00') RETURNING id`,
    [await hashPassword('senha-super-admin-123')],
  );
  adminId = row!.id;
  await ownerQuery(`UPDATE platform_admins SET totp_secret_enc = $2 WHERE id = $1`, [
    adminId,
    seal(KEY, SECRET, totpContext(adminId)),
  ]);
  // Calendário: uma nota com a data da leitura e outra que o Super Admin corrigiu à mão.
  await ownerQuery(
    `INSERT INTO platform_fiscal_calendar (code, title, scope, production_at, updated_by)
     VALUES ('NT 2098.001', 'Campos de pagamento', 'ambos', NULL, 'inicial'),
            ('NT 2098.002', 'Cronograma da NFC-e', 'nfce', '2098-03-01', 'admin')`,
  );
  const orUrl = await serve(openRouter);
  await setKey(true);
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      PLATFORM_DATABASE_URL: PLATFORM_URL,
      INTEGRATIONS_KEY: KEY,
      OPENROUTER_BASE_URL: orUrl,
      TICKETS_PIPELINE_SECONDS: '0',
      FISCAL_DAILY_INTERVAL_SECONDS: '0',
      SEFAZ_STATUS_INTERVAL_SECONDS: '0',
      FISCAL_SWEEP_INTERVAL_SECONDS: '0',
    }),
    { logger: false },
  );
  await app.init();
  http = request(app.getHttpServer());
  daily = app.get(FiscalDailyService);
  // As páginas oficiais vêm da lista acima (nada sai para a internet no teste).
  const reader = app.get(FiscalSourceReader);
  reader.read = async (url: string): Promise<SourcePage> => {
    reads.push(url);
    const src = FISCAL_SOURCES.find((s) => s.url === url)!;
    const html = pages[src.id];
    return html == null
      ? { ok: false, error: 'a página não respondeu (fora do ar ou recusou a conexão)' }
      : { ok: true, html };
  };
  const r = await http
    .post('/api/v1/platform/auth/login')
    .set('Host', ADMIN_HOST)
    .set(CSRF)
    .send({
      email: 'ia-fiscal@plataforma.test',
      password: 'senha-super-admin-123',
      code: totpCode(SECRET, totpStep()),
    })
    .expect(200);
  admin = (r.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_admin='))!
    .split(';')[0]!;
  // Um restaurante emitindo pelo Comandou, com token, CSC e CNPJ guardados (nada disso vai à IA).
  const login = await http
    .post('/api/v1/auth/login')
    .set('Host', HOST_A)
    .set(CSRF)
    .send({ email: 'admin@eia-a.test', password: PASSWORD })
    .expect(200);
  const cookie = (login.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_sid='))!
    .split(';')[0]!;
  await http
    .put('/api/v1/fiscal/settings')
    .set('Host', HOST_A)
    .set('Cookie', cookie)
    .set(CSRF)
    .set('Idempotency-Key', `eia-${Date.now()}`)
    .send({ mode: 'own', enabled: true, cnpj: CNPJ, tokenHomolog: TOKEN })
    .expect(200);
  await ownerQuery(
    `UPDATE tenant_fiscal_settings SET company = '{"nome": "Fumaça IA Ltda", "uf": "SP"}'::jsonb,
            own_csc_homolog_enc = $2, provider_nfce = 'comandou'
      WHERE tenant_id = $1`,
    [
      tenantA,
      seal(KEY, JSON.stringify({ id: '1', csc: CSC }), SEGREDO.csc(tenantA, 'homologacao')),
    ],
  );
});

afterAll(async () => {
  await cleanup().catch(() => undefined);
  await ownerQuery(`UPDATE tenant_fiscal_settings SET enabled = false WHERE tenant_id = $1`, [
    tenantA,
  ]).catch(() => undefined);
  await ownerQuery(
    `UPDATE platform_ai_settings SET owner_api_key_enc = NULL, api_key_enc = NULL WHERE id`,
  ).catch(() => undefined);
  await app?.close();
  for (const s of servers) await new Promise((r) => s.close(r));
});

/** Nada secreto nem pessoal no que foi para a IA. */
function noSecrets(raw: string) {
  for (const s of [CNPJ, '11.222.333/0001-81', CSC, TOKEN, AI_KEY, 'own_cert', 'password'])
    expect(raw).not.toContain(s);
}

describe('Emissor fiscal › leitura diária', () => {
  let first: DailyReport;

  it('primeira leitura: lê as páginas, chama a IA, atualiza só datas escritas e abre o chamado', async () => {
    first = (await daily.runOnce({ day: D1, trigger: 'agenda' }))!;
    expect(first).toBeTruthy();
    // As 6 páginas oficiais foram pedidas, cada uma uma vez.
    expect(new Set(reads)).toEqual(new Set(FISCAL_SOURCES.map((s) => s.url)));
    // A IA foi chamada uma vez, pela chave do sistema, com as novidades como dado.
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.auth).toBe(`Bearer ${AI_KEY}`);
    expect(c.system).toContain('Leitura diária do emissor fiscal');
    expect(c.system).toContain('nunca muda código nem configuração');
    expect(c.user).toContain('<<<NOVIDADES');
    expect(c.user).toContain('04/05/2098');
    expect(c.user).not.toContain('var x = 1'); // script da página não vai
    expect(c.web).toBe(false);
    noSecrets(c.raw);

    expect(first.ai.used).toBe(true);
    expect(first.ai.tokens).toBe(160);
    // A fonte que não abriu aparece no resumo (nunca "nada mudou").
    const portal = first.sources.find((s) => s.id === 'portal_nacional')!;
    expect(portal.ok).toBe(false);
    expect(first.summary.join('\n')).toMatch(/Não deu para ler: Portal Nacional/);
    expect(first.summary.length).toBeLessThanOrEqual(5);
    expect(first.sources.find((s) => s.id === 'moc')!.moc).toMatch(/NT 2098\.001/);

    // Notas: uma linha por nota técnica, com o código arrumado.
    expect(first.notes.map((n) => n.code)).toEqual([
      'NT 2098.001',
      'NT 2098.002',
      'NT 2098.003',
      'Ajuste SINIEF 99/2097',
    ]);

    // Calendário: data escrita na página entra; corrigida no painel fica; data inventada não.
    expect(await calendar('NT 2098.001')).toMatchObject({
      production_at: '2098-05-04',
      updated_by: 'daily',
    });
    expect(await calendar('NT 2098.002')).toMatchObject({
      production_at: '2098-03-01',
      updated_by: 'admin',
    });
    expect(await calendar('NT 2098.003')).toMatchObject({
      homolog_at: '2098-07-01',
      production_at: null,
      status: 'acompanhando',
      updated_by: 'daily',
    });
    expect(await calendar('Ajuste SINIEF 99/2097')).toBeUndefined();
    expect(first.calendar).toEqual(
      expect.arrayContaining([
        { code: 'NT 2098.001', field: 'producao', from: null, to: '2098-05-04' },
        { code: 'NT 2098.003', field: 'nova', from: null, to: '2098-07-01' },
      ]),
    );
    expect(first.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'NT 2098.002', value: '2098-06-01' }),
        expect.objectContaining({
          code: 'NT 2098.003',
          value: '2098-08-01',
          reason: 'a data não está escrita na página',
        }),
      ]),
    );

    // Um chamado por ação, sem restaurante, ligado à nota do calendário.
    expect(first.tickets).toHaveLength(1);
    const t = first.tickets[0]!;
    expect(t).toMatchObject({ title: ACTION, existing: false });
    const [row] = await ownerQuery<{
      tenant_id: string | null;
      source: string;
      urgency: string;
      description: string;
      opened_by_name: string;
    }>(
      `SELECT tenant_id, source, urgency, description, opened_by_name FROM platform_tickets WHERE id = $1`,
      [t.id],
    );
    expect(row).toMatchObject({
      tenant_id: null,
      source: 'emissor',
      urgency: 'high',
      opened_by_name: 'Leitura diária do emissor fiscal',
    });
    expect(row!.description).toContain('nunca muda código nem configuração sozinha');
    expect((await calendar('NT 2098.001'))!.ticket_id).toBe(t.id);

    // Gasto na fonte "emissor" de Tokens de IA, com a chave que pagou.
    const [use] = await ownerQuery<{ n: number; key_kind: string }>(
      `SELECT count(*)::int AS n, max(key_kind) AS key_kind FROM platform_ai_usage
        WHERE source = 'emissor' AND step = 'daily' AND ref = $1`,
      [`daily ${D1}`],
    );
    expect(use).toEqual({ n: 1, key_kind: 'owner' });
  });

  it('o chamado da leitura espera a aprovação na esteira e não aparece para restaurante', async () => {
    const id = first.tickets[0]!.id;
    // A triagem sem IA (chave fora) leva o chamado direto para a aprovação.
    await setKey(false);
    await ownerQuery(
      `UPDATE platform_tickets SET run_after = now() + interval '1 day'
        WHERE state = 'running' AND id <> $1`,
      [id],
    );
    await ownerQuery(
      `UPDATE platform_tickets SET run_after = now() - interval '1 second' WHERE id = $1`,
      [id],
    );
    await app.get(PipelineService).tick(1);
    await setKey(true);
    const [t] = await ownerQuery<{ state: string; stage: string }>(
      `SELECT state, stage FROM platform_tickets WHERE id = $1`,
      [id],
    );
    expect(t!.state).toBe('approval');
    // Quadro de Chamados: o chamado sem restaurante aparece como "Comandou".
    const board = (
      await http
        .get('/api/v1/platform/tickets')
        .set('Host', ADMIN_HOST)
        .set('Cookie', admin)
        .expect(200)
    ).body as { tickets: { id: string; tenant: unknown; source: string }[] };
    const card = board.tickets.find((x) => x.id === id)!;
    expect(card).toMatchObject({ tenant: null, source: 'emissor' });
    await http
      .get(`/api/v1/platform/tickets/${id}`)
      .set('Host', ADMIN_HOST)
      .set('Cookie', admin)
      .expect(200);
  });

  it('dia seguinte sem novidade: não chama a IA e ainda diz a fonte que não abriu', async () => {
    const r = (await daily.runOnce({ day: D2, trigger: 'agenda' }))!;
    expect(calls).toHaveLength(1);
    expect(r.ai.used).toBe(false);
    expect(r.ai.reason).toMatch(/Nada novo nas páginas oficiais/);
    expect(r.notes).toEqual([]);
    expect(r.tickets).toEqual([]);
    expect(r.summary.join('\n')).toMatch(/Não deu para ler: Portal Nacional/);
    expect(r.summary).not.toContain('Nada a fazer.');
    // A agenda não refaz o dia que já tem leitura.
    expect(await daily.runOnce({ day: D2, trigger: 'agenda' })).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('linha nova numa página chama a IA de novo; o chamado igual não é repetido', async () => {
    pages.portal_nacional = p('Informe: ambiente de homologação com instabilidade em 02/01/2098.');
    pages.nfe_avisos +=
      '<p>Prorrogada a NT 2098.001: produção agora em 04/05/2098 (sem mudança).</p>';
    const r = (await daily.runOnce({ day: D3, trigger: 'agenda' }))!;
    expect(calls).toHaveLength(2);
    expect(calls[1]!.user).toContain('Prorrogada a NT 2098.001');
    // A linha que já estava ontem não volta como novidade.
    expect(calls[1]!.user.split('<<<NOVIDADES')[1]).not.toContain('Pacote de schemas PL_099a');
    expect(r.summary.join('\n')).not.toMatch(/Não deu para ler/);
    expect(r.tickets).toEqual([
      expect.objectContaining({ id: first.tickets[0]!.id, existing: true }),
    ]);
    const [{ n }] = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM platform_tickets WHERE source = 'emissor'`,
    );
    expect(n).toBe(1);
  });

  it('IA fora do ar: o relatório diz o que conferir e a leitura não falha', async () => {
    aiDown = true;
    pages.nfce_legislacao += '<p>Convênio novo publicado sobre a NFC-e em 03/01/2098, leia.</p>';
    await ownerQuery(`DELETE FROM platform_fiscal_dailies WHERE day = $1`, [D3]);
    const r = (await daily.runOnce({ day: D3, trigger: 'agenda' }))!;
    aiDown = false;
    expect(r.ai.error).toBeTruthy();
    expect(r.summary.join('\n')).toMatch(/A IA não conseguiu ler as novidades/);
    expect(r.summary.join('\n')).toContain('Legislação da NFC-e');
  });

  it('tela: GET daily traz as leituras e as fontes; Ler agora refaz hoje e espera 10 minutos', async () => {
    const h = (await panel.get('/daily').expect(200)).body as {
      hour: number;
      scheduled: boolean;
      days: { day: string; status: string; report: DailyReport | null }[];
      sources: { id: string; ok: boolean | null; error: string | null; moc?: string | null }[];
    };
    expect(h.hour).toBe(7);
    expect(h.scheduled).toBe(false);
    expect(h.days.map((d) => d.day)).toEqual(expect.arrayContaining([D1, D2, D3]));
    expect(h.days.find((d) => d.day === D1)!.report!.tickets).toHaveLength(1);
    expect(h.sources.map((s) => s.id)).toEqual(FISCAL_SOURCES.map((s) => s.id));
    expect(h.sources.find((s) => s.id === 'moc')!.moc).toMatch(/NT 2098\.001/);

    // A novidade que a IA não leu ontem (fora do ar) é lida de novo: o texto só é guardado
    // depois que a IA leu.
    const before = calls.length;
    const run = (await panel.post('/daily/run').expect(200)).body as DailyReport;
    expect(calls.length).toBe(before + 1);
    expect(calls.at(-1)!.user).toContain('Convênio novo publicado sobre a NFC-e');
    expect(run.ai.used).toBe(true);
    expect(run.tickets).toEqual([expect.objectContaining({ existing: true })]);
    const again = await panel.post('/daily/run').expect(409);
    expect(again.body.message).toMatch(/Espere 10 minutos/);
    const [audit] = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM platform_audit_log WHERE action = 'fiscal.daily_run' AND admin_id = $1`,
      [adminId],
    );
    expect(audit!.n).toBe(1);
    // Ler de novo no mesmo dia, sem novidade: a IA não é chamada e o que a leitura anterior de
    // hoje achou (notas e chamados) continua no relatório.
    const same = (await daily.runOnce({ day: run.day, trigger: 'painel', force: true }))!;
    expect(calls.length).toBe(before + 1);
    expect(same.ai.reason).toMatch(/são da leitura anterior de hoje/);
    expect(same.notes.map((n) => n.code)).toEqual(run.notes.map((n) => n.code));
    expect(same.tickets).toEqual(run.tickets);
  });

  it('agenda: só a partir das 7h de Brasília, uma vez por dia', async () => {
    await daily.tick(new Date('2098-02-01T09:59:00Z')); // 6h59 em Brasília
    const none = await ownerQuery(`SELECT 1 FROM platform_fiscal_dailies WHERE day = '2098-02-01'`);
    expect(none).toHaveLength(0);
    await daily.tick(new Date('2098-02-01T10:01:00Z')); // 7h01
    await daily.tick(new Date('2098-02-01T13:00:00Z')); // 10h: o dia já tem leitura
    const [row] = await ownerQuery<{ status: string; trigger: string }>(
      `SELECT status, trigger FROM platform_fiscal_dailies WHERE day = '2098-02-01'`,
    );
    expect(row).toEqual({ status: 'done', trigger: 'agenda' });
  });
});

describe('Emissor fiscal › Pergunte à IA', () => {
  it('responde com o retrato do emissor, sem CPF, e-mail nem segredo, e com as fontes da pesquisa', async () => {
    const r = await panel
      .post('/ask', {
        question:
          'O cliente 529.982.247-25 (fulano@exemplo.com.br, 11 98765-4321) pediu nota: o que muda na NT 2026.005?',
      })
      .expect(200);
    const c = calls.at(-1)!;
    expect(c.system).toContain('Pergunte à IA');
    expect(c.web).toBe(true); // pergunta sobre norma usa a pesquisa na internet
    expect(c.user).toContain('<<<RETRATO');
    expect(c.user).toContain('Restaurante A eia'); // o restaurante entra pelo nome
    expect(c.user).toContain('[CPF]');
    expect(c.user).toContain('[e-mail]');
    for (const s of ['529.982.247-25', 'fulano@exemplo.com.br', '98765-4321']) {
      expect(c.raw).not.toContain(s);
    }
    noSecrets(c.raw);
    expect(r.body.item.question).not.toContain('529.982.247-25');
    expect(r.body.item.answer).toContain('NT 2026.005');
    expect(r.body.item.web).toBe(true);
    // Só links https sem usuário e senha.
    expect(r.body.item.citations).toEqual(['https://www.nfe.fazenda.gov.br/x']);
    expect(r.body.limit).toBe(20);
    expect(r.body.remaining).toBe(19);
    // Começou uma conversa nova, com a mensagem no título (já sem o CPF).
    expect(r.body.chat.id).toBe(r.body.item.chatId);
    expect(r.body.chat.title).toMatch(/^O cliente \[CPF\]/);
    expect(r.body.chat.count).toBe(1);

    const [use] = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM platform_ai_usage
        WHERE source = 'emissor' AND step = 'pergunta' AND admin_id = $1`,
      [adminId],
    );
    expect(use!.n).toBe(1);
  });

  it('pergunta sobre a SEFAZ de um estado vai sem pesquisa e com as regras do estado', async () => {
    await panel.post('/ask', { question: 'A SEFAZ do Paraná está no ar?' }).expect(200);
    const c = calls.at(-1)!;
    expect(c.web).toBe(false);
    expect(c.user).toMatch(/PR/);
  });

  it('sem a chave da IA responde 503 e não gasta a pergunta', async () => {
    await setKey(false);
    const r = await panel.post('/ask', { question: 'Quantas notas hoje?' }).expect(503);
    expect(r.body.message).toMatch(/Credenciais/);
    await setKey(true);
    const list = (await panel.get('/ask').expect(200)).body;
    expect(list.chats).toHaveLength(2);
    expect(list.remaining).toBe(18);
  });

  it('conversa: a IA lê as mensagens anteriores, e apagar só esconde', async () => {
    const first = (
      await panel.post('/ask', { question: 'Como está a SEFAZ de São Paulo?' }).expect(200)
    ).body;
    const chatId = first.chat.id as string;
    const next = (
      await panel.post('/ask', { question: 'E o que eu faço agora?', chatId }).expect(200)
    ).body;
    expect(next.chat.id).toBe(chatId);
    expect(next.chat.count).toBe(2);
    expect(next.chat.title).toBe('Como está a SEFAZ de São Paulo?');
    const c = calls.at(-1)!;
    // Sistema, a troca anterior (pergunta e resposta) e a mensagem nova com o retrato.
    expect(c.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(c.messages[1]!.content).toBe('Como está a SEFAZ de São Paulo?');
    expect(c.messages[1]!.content).not.toContain('RETRATO');
    expect(c.messages[2]!.content).toContain('NT 2026.005');
    expect(c.user).toContain('E o que eu faço agora?');
    // O estado citado antes na conversa entra nas regras do retrato.
    expect(c.user).toContain('SP · São Paulo:');

    const open = (await panel.get(`/ask/chats/${chatId}`).expect(200)).body;
    expect(open.items.map((i: { question: string }) => i.question)).toEqual([
      'Como está a SEFAZ de São Paulo?',
      'E o que eu faço agora?',
    ]);
    const list = (await panel.get('/ask').expect(200)).body;
    expect(list.chats[0].id).toBe(chatId); // a mais recente primeiro

    await panel.post(`/ask/chats/${chatId}/remove`, {}).expect(200);
    const after = (await panel.get('/ask').expect(200)).body;
    expect(after.chats.some((x: { id: string }) => x.id === chatId)).toBe(false);
    expect(after.remaining).toBe(list.remaining); // apagar não devolve a pergunta
    await panel.get(`/ask/chats/${chatId}`).expect(404);
    await panel.post('/ask', { question: 'continua?', chatId }).expect(404);
    await panel.get('/ask/chats/nao-e-id').expect(400);
  });

  it('limite de 20 perguntas por hora por pessoa', async () => {
    await ownerQuery(
      `INSERT INTO platform_fiscal_questions (admin_id, question, answer)
       SELECT $1, 'pergunta antiga ' || g, 'ok' FROM generate_series(1, 15) g`,
      [adminId],
    );
    await panel.post('/ask', { question: 'Qual a última leitura diária?' }).expect(200);
    const r = await panel.post('/ask', { question: 'E agora?' }).expect(429);
    expect(r.body.message).toMatch(
      /Limite de 20 perguntas por hora: dá para perguntar de novo às \d\d:\d\d/,
    );
    const list = (await panel.get('/ask').expect(200)).body;
    expect(list.remaining).toBe(0);
    expect(list.nextAt).toBeTruthy();
    // Pergunta vazia ou longa demais é recusada antes de tudo.
    await panel.post('/ask', { question: 'x' }).expect(400);
    await panel.post('/ask', { question: 'x'.repeat(1501) }).expect(400);
  });

  it('só o painel: 404 no endereço do restaurante e 401 sem a sessão do Super Admin', async () => {
    await http.get('/api/v1/platform/fiscal-emitter/daily').set('Host', HOST_A).expect(404);
    await http.get('/api/v1/platform/fiscal-emitter/ask').set('Host', ADMIN_HOST).expect(401);
    await http
      .post('/api/v1/platform/fiscal-emitter/ask')
      .set('Host', ADMIN_HOST)
      .set(CSRF)
      .send({ question: 'oi, tudo bem?' })
      .expect(401);
  });
});
