import { Inject, Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
} from '@nestjs/websockets';
import { parse as parseCookie } from 'cookie';
import type { Duplex } from 'node:stream';
import type { Server, Socket } from 'socket.io';
import { ENV, Env } from '../config/env';
import { classifyHost } from '../tenancy/host';
import { PLATFORM_COOKIE, PlatformAuthService } from './platform-auth';
import { PlatformDb, platformAudit } from './platform-db.service';
import { ServerAgentClient } from './server-agent.service';
import { verifyTerminalTicket } from './terminal-ticket';

/** Caminho do WebSocket: dentro de /api/v1/platform, onde o cookie do painel vale. */
export const TERMINAL_WS_PATH = '/api/v1/platform/terminal/ws';
const REVALIDATE_MS = 60_000;
/** Um colar grande chega em pedaços; acima disso por mensagem, recusa. */
const MAX_INPUT = 64 * 1024;

interface Live {
  agentId: string;
  upstream: Duplex;
  openedAt: number;
  bytesIn: number;
  timer: NodeJS.Timeout;
}

/**
 * Terminal da VM no Super Admin (0.358). Só no endereço do painel, com o cookie de uma sessão
 * válida E o ticket de uso único que o `POST /platform/server/terminal/ticket` dá depois do
 * código do autenticador. Cada socket abre um shell pelo agente (`ServerAgentClient.openTerminal`)
 * e só repassa bytes: o que é digitado vai cru para o shell, a saída volta crua. Abrir e fechar
 * ficam na auditoria (com o tempo e quanto foi digitado, nunca o conteúdo). A sessão é conferida
 * a cada minuto: sair do painel derruba o terminal.
 */
@WebSocketGateway({
  path: TERMINAL_WS_PATH,
  serveClient: false,
  cors: false,
  transports: ['websocket'],
  maxHttpBufferSize: 256 * 1024,
})
export class TerminalGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger('TerminalGateway');
  private readonly live = new Map<string, Live>();

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly auth: PlatformAuthService,
    private readonly agent: ServerAgentClient,
    private readonly db: PlatformDb,
  ) {}

  private hostOf(socket: Socket): string | undefined {
    const h = socket.handshake.headers;
    const fwd = this.env.TRUST_PROXY ? (h['x-forwarded-host'] as string | undefined) : undefined;
    return (fwd?.split(',')[0] ?? h.host)?.trim();
  }

  afterInit(server: Server) {
    server.use((socket, next) => {
      this.authenticate(socket)
        .then((ok) => (ok ? next() : next(new Error('unauthorized'))))
        .catch(() => next(new Error('unauthorized')));
    });
  }

  private async authenticate(socket: Socket): Promise<boolean> {
    if (!this.db.enabled || !this.env.INTEGRATIONS_KEY) return false;
    const host = this.hostOf(socket)?.replace(/:\d+$/, '');
    if (classifyHost(host, this.env.COMANDOU_BASE_DOMAIN).kind !== 'platform-admin') return false;
    const origin = socket.handshake.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).hostname !== host) return false;
      } catch {
        return false;
      }
    }
    const token = parseCookie(socket.handshake.headers.cookie ?? '')[PLATFORM_COOKIE];
    const admin = token ? await this.auth.validate(token) : null;
    if (!admin) return false;
    const ticket = (socket.handshake.auth as { ticket?: unknown } | undefined)?.ticket;
    if (!verifyTerminalTicket(this.env.INTEGRATIONS_KEY, ticket, admin.id, token!)) return false;
    socket.data.adminId = admin.id;
    socket.data.adminName = admin.name;
    socket.data.token = token;
    socket.data.ip = socket.handshake.address;
    return true;
  }

  private audit(socket: Socket, action: string, data: Record<string, unknown>) {
    return this.db
      .tx((c) =>
        platformAudit(c, {
          adminId: socket.data.adminId as string,
          action: `platform.server.${action}`,
          entity: 'server',
          data,
          ip: socket.data.ip as string,
        }),
      )
      .catch(() => undefined);
  }

  async handleConnection(socket: Socket) {
    if (!socket.data.adminId) return void socket.disconnect(true);
    const q = socket.handshake.query;
    const cols = Math.min(400, Math.max(20, Number(q.cols) || 80));
    const rows = Math.min(200, Math.max(5, Number(q.rows) || 24));
    let opened: { id: string; socket: Duplex };
    try {
      opened = await this.agent.openTerminal(cols, rows);
    } catch (e) {
      socket.emit('fail', (e as Error).message || 'Não deu para abrir o terminal');
      return void socket.disconnect(true);
    }
    if (socket.disconnected) return void opened.socket.destroy();
    const up = opened.socket;
    const timer = setInterval(() => {
      void this.auth
        .validate(socket.data.token as string)
        .then((a) => {
          if (!a) socket.disconnect(true);
        })
        .catch(() => undefined);
    }, REVALIDATE_MS);
    timer.unref();
    const live: Live = {
      agentId: opened.id,
      upstream: up,
      openedAt: Date.now(),
      bytesIn: 0,
      timer,
    };
    this.live.set(socket.id, live);
    await this.audit(socket, 'terminal_opened', { cols, rows });

    up.on('data', (chunk: Buffer) => socket.emit('out', chunk));
    up.on('close', () => {
      socket.emit('exit');
      socket.disconnect(true);
    });
    up.on('error', () => socket.disconnect(true));
    socket.on('in', (data: unknown) => {
      if (typeof data !== 'string' || data.length > MAX_INPUT) return;
      live.bytesIn += data.length;
      up.write(data);
    });
    socket.on('resize', (size: { cols?: unknown; rows?: unknown } | undefined) => {
      void this.agent
        .call('POST', `/v1/terminal/${encodeURIComponent(live.agentId)}/resize`, {
          cols: size?.cols,
          rows: size?.rows,
        })
        .catch(() => undefined);
    });
    socket.emit('ready');
  }

  handleDisconnect(socket: Socket) {
    const live = this.live.get(socket.id);
    if (!live) return;
    this.live.delete(socket.id);
    clearInterval(live.timer);
    live.upstream.destroy();
    void this.audit(socket, 'terminal_closed', {
      seconds: Math.round((Date.now() - live.openedAt) / 1000),
      typed: live.bytesIn,
    });
    this.logger.log(`terminal fechado (${socket.data.adminName as string})`);
  }
}
