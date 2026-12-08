import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { CLEANUP_TARGETS, CleanupTarget, HostAgent } from './agent';

const same = (a: string, b: string) =>
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

function send(res: ServerResponse, status: number, body: unknown) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length;
    if (size > 4096) throw Object.assign(new Error('corpo grande demais'), { status: 413 });
    chunks.push(c);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('JSON inválido'), { status: 400 });
  }
}

/**
 * HTTP do agente. Toda rota (menos /healthz) exige `Authorization: Bearer <AGENT_TOKEN>`.
 * As ações são as de baixo, mais o terminal da VM (0.358): `GET /v1/terminal` com Upgrade vira
 * o fluxo cru do shell (ver `TerminalHost`); só a API, com o token, chega aqui.
 */
export function agentServer(agent: HostAgent, token: string): Server {
  if (token.length < 24) throw new Error('AGENT_TOKEN precisa de pelo menos 24 caracteres');
  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://agente');
      const path = url.pathname;
      if (req.method === 'GET' && path === '/healthz') return send(res, 200, { ok: true });
      const auth = req.headers.authorization ?? '';
      if (!auth.startsWith('Bearer ') || !same(auth.slice(7), token))
        return send(res, 401, { message: 'não autorizado' });

      if (req.method === 'GET' && path === '/v1/status')
        return send(res, 200, await agent.status());
      if (req.method === 'GET' && path === '/v1/disk')
        return send(res, 200, await agent.diskUsage());
      if (req.method === 'POST' && path === '/v1/cleanup') {
        const body = (await readJson(req)) as { targets?: unknown };
        const targets = Array.isArray(body.targets)
          ? body.targets.filter((t): t is CleanupTarget =>
              (CLEANUP_TARGETS as readonly string[]).includes(String(t)),
            )
          : [];
        if (!targets.length) return send(res, 400, { message: 'escolha o que limpar' });
        return send(res, 200, { results: await agent.cleanup(targets) });
      }
      if (path === '/v1/update') {
        if (req.method === 'GET')
          return send(res, 200, { job: agent.updater.current(), now: new Date().toISOString() });
        if (req.method === 'POST') {
          const body = (await readJson(req)) as { version?: unknown };
          try {
            return send(res, 202, { job: await agent.updater.start(String(body.version ?? '')) });
          } catch (e) {
            return send(res, 400, { message: (e as Error).message });
          }
        }
      }
      // Destravar: larga a atualização parada e continua na mesma versão de onde ficou.
      if (path === '/v1/update/resume' && req.method === 'POST') {
        const body = (await readJson(req)) as { version?: unknown };
        try {
          const v = body.version === undefined ? undefined : String(body.version);
          return send(res, 202, { job: await agent.updater.resume(v) });
        } catch (e) {
          return send(res, 400, { message: (e as Error).message });
        }
      }
      // Versões antigas lado a lado (versions.ts): listar, garantir no ar e tirar do ar.
      if (path === '/v1/versions' && req.method === 'GET')
        return send(res, 200, { versions: await agent.versions.list() });
      const vm = /^\/v1\/versions\/(v\d+\.\d+\.\d+)$/.exec(path);
      if (vm) {
        try {
          if (req.method === 'POST')
            return send(res, 200, { version: await agent.versions.ensure(vm[1]!) });
          if (req.method === 'DELETE') return send(res, 200, await agent.versions.remove(vm[1]!));
        } catch (e) {
          return send(res, 400, { message: (e as Error).message });
        }
      }
      // VM (ajudante do systemd, scripts/vm.sh): situação, pedidos e registro de cada trabalho.
      if (path === '/v1/vm' && req.method === 'GET') return send(res, 200, await agent.vm.info());
      if (path === '/v1/vm/actions' && req.method === 'POST') {
        const body = (await readJson(req)) as { action?: unknown; targets?: unknown };
        try {
          const targets = Array.isArray(body.targets) ? body.targets.map(String) : [];
          return send(res, 202, await agent.vm.request(String(body.action ?? ''), targets));
        } catch (e) {
          return send(res, 400, { message: (e as Error).message });
        }
      }
      const jm = /^\/v1\/vm\/jobs\/([a-z0-9-]{8,40})$/.exec(path);
      if (jm && req.method === 'GET') {
        try {
          return send(res, 200, await agent.vm.job(jm[1]!));
        } catch (e) {
          return send(res, 404, { message: (e as Error).message });
        }
      }
      // Componentes (Postgres, Redis, Traefik...) com versões e compilação nova da mesma tag.
      if (path === '/v1/components' && req.method === 'GET')
        return send(res, 200, await agent.components.list(url.searchParams.get('fresh') === '1'));
      const cm = /^\/v1\/components\/([a-zA-Z0-9][a-zA-Z0-9_.-]{0,120})\/update$/.exec(path);
      if (cm && req.method === 'POST') {
        try {
          return send(res, 202, await agent.components.update(cm[1]!));
        } catch (e) {
          return send(res, 400, { message: (e as Error).message });
        }
      }
      const tr = /^\/v1\/terminal\/([A-Za-z0-9_-]{8,20})\/resize$/.exec(path);
      if (tr && req.method === 'POST') {
        const body = (await readJson(req)) as { cols?: unknown; rows?: unknown };
        try {
          agent.terminal.touch(tr[1]!);
          return send(res, 200, await agent.terminal.resize(tr[1]!, body.cols, body.rows));
        } catch (e) {
          return send(res, 404, { message: (e as Error).message });
        }
      }
      const m = /^\/v1\/services\/([^/]+)\/(restart|logs)$/.exec(path);
      if (m) {
        const name = decodeURIComponent(m[1]!);
        if (req.method === 'POST' && m[2] === 'restart')
          return send(res, 200, await agent.restartService(name));
        if (req.method === 'GET' && m[2] === 'logs')
          return send(
            res,
            200,
            await agent.serviceLogs(name, Number(url.searchParams.get('tail'))),
          );
      }
      send(res, 404, { message: 'rota não encontrada' });
    })().catch((e: Error & { status?: number }) => {
      if (!res.headersSent) send(res, e.status ?? 502, { message: e.message });
    });
  });
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) =>
    terminalUpgrade(agent, token, req, socket, head),
  );
  return server;
}

const refuse = (socket: Duplex, status: string, msg: string) => {
  const body = JSON.stringify({ message: msg });
  socket.end(
    `HTTP/1.1 ${status}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
  );
};

/**
 * Terminal da VM: a API pede `GET /v1/terminal?cols=&rows=` com Upgrade e o token; a resposta
 * 101 traz o id (`X-Terminal-Id`, para o resize) e, dali em diante, o socket é o próprio shell.
 */
function terminalUpgrade(
  agent: HostAgent,
  token: string,
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
) {
  const url = new URL(req.url ?? '/', 'http://agente');
  const auth = req.headers.authorization ?? '';
  if (!auth.startsWith('Bearer ') || !same(auth.slice(7), token))
    return refuse(socket, '401 Unauthorized', 'não autorizado');
  if (url.pathname !== '/v1/terminal' || req.method !== 'GET')
    return refuse(socket, '404 Not Found', 'rota não encontrada');
  socket.on('error', () => socket.destroy());
  agent.terminal
    .open(url.searchParams.get('cols'), url.searchParams.get('rows'))
    .then(({ id, stream }) => {
      if (socket.destroyed) return void agent.terminal.close(id);
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: comandou-terminal\r\nConnection: Upgrade\r\nX-Terminal-Id: ${id}\r\n\r\n`,
      );
      if (head.length) stream.write(head);
      socket.on('data', () => agent.terminal.touch(id));
      socket.pipe(stream);
      stream.pipe(socket);
      const end = () => void agent.terminal.close(id).then(() => socket.destroy());
      socket.on('close', end);
      stream.on('close', end);
    })
    .catch((e: Error) => refuse(socket, '503 Service Unavailable', e.message));
}
