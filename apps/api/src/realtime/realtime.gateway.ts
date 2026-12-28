import { Inject, Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { parse as parseCookie } from 'cookie';
import type { RedisClientType } from 'redis';
import type { Server, Socket } from 'socket.io';
import { PERSONAL_ROLES, tenantAcceptsTraffic } from '@comandou/shared';
import { SESSION_COOKIE, SessionService } from '../auth/session.service';
import { ENV, Env } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { chatForCookies, chatRoom, GUEST_COOKIE } from '../store-chat/store-chat.service';
import { CUSTOMER_COOKIE } from '../store/customers.service';
import { TenantResolverService } from '../tenancy/tenant-resolver.service';
import { PlatformDb } from '../platform/platform-db.service';
import {
  ChangeMarks,
  driversRoom,
  RealtimeService,
  tenantAllRoom,
  tenantRoom,
  userRoom,
} from './realtime.service';

const REVALIDATE_MS = 60_000;

/** A marca de um restaurante parado some depois de um dia (a tela recarrega e a marca recomeça). */
const MARK_TTL_S = 86_400;

/**
 * Último "algo mudou" de cada restaurante no Redis, para todas as réplicas. Usa a mesma conexão que
 * publica os eventos: o Redis grava a marca antes de repassar o aviso, então quem conecta no meio
 * ou recebe o evento ou lê a marca nova.
 */
class RedisChangeMarks implements ChangeMarks {
  constructor(private readonly redis: RedisClientType) {}

  private key(tenantId: string) {
    return `rt:mudou:${tenantId}`;
  }

  touch(tenantId: string, at: number) {
    this.redis.set(this.key(tenantId), String(at), { EX: MARK_TTL_S }).catch(() => undefined);
  }

  async idleMs(tenantId: string) {
    const at = Number(await this.redis.get(this.key(tenantId)));
    if (at) return Math.max(0, Date.now() - at);
    // Sem marca (Redis reiniciado ou um dia parado): não dá para saber agora; começa a contar.
    await this.redis.set(this.key(tenantId), String(Date.now()), { EX: MARK_TTL_S, NX: true });
    return null;
  }
}

/**
 * WebSocket em /api/ws (mesmo host do restaurante; o Traefik roteia junto com /api).
 * Autenticação no handshake: Host → tenant, cookie de sessão → usuário DESTE tenant.
 * O socket entra somente na sala do próprio tenant. A sessão é revalidada periodicamente:
 * logout, revogação ou suspensão do restaurante desconectam o socket.
 */
@WebSocketGateway({
  path: '/api/ws',
  serveClient: false,
  cors: false,
  transports: ['websocket', 'polling'],
})
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger('RealtimeGateway');
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly realtime: RealtimeService,
    private readonly resolver: TenantResolverService,
    private readonly sessions: SessionService,
    private readonly db: DatabaseService,
    @Inject(ENV) private readonly env: Env,
    platformDb: PlatformDb,
  ) {
    // Onde fica o banco do restaurante (guardado alguns segundos por réplica).
    realtime.onCacheClear((tenantId) => {
      db.router.forget(tenantId);
      resolver.forget(tenantId);
      platformDb.router?.forget(tenantId);
    });
  }

  /** Quando o painel mandou limpar o cache pela última vez (o aparelho confere ao conectar). */
  private async cacheEpoch(tenantId: string): Promise<string | null> {
    const rows = await this.db
      .queryUnscoped<{ at: Date | null }>('SELECT app_tenant_cache_epoch($1) AS at', [tenantId])
      .catch(() => []);
    return rows[0]?.at ? new Date(rows[0].at).toISOString() : null;
  }

  async afterInit(server: Server) {
    this.realtime.attach(server);
    if (this.env.REDIS_URL) {
      const { createAdapter } = await import('@socket.io/redis-adapter');
      const { createClient } = await import('redis');
      const pub = createClient({ url: this.env.REDIS_URL });
      const sub = pub.duplicate();
      await Promise.all([pub.connect(), sub.connect()]);
      server.adapter(createAdapter(pub, sub));
      this.realtime.useMarks(new RedisChangeMarks(pub as unknown as RedisClientType));
      this.logger.log('adapter Redis ativo');
    }
    server.use((socket, next) => {
      this.authenticate(socket)
        .then((ok) => (ok ? next() : next(new Error('unauthorized'))))
        .catch(() => next(new Error('unauthorized')));
    });
  }

  private hostOf(socket: Socket): string | undefined {
    const h = socket.handshake.headers;
    const fwd = this.env.TRUST_PROXY ? (h['x-forwarded-host'] as string | undefined) : undefined;
    return (fwd?.split(',')[0] ?? h.host)?.trim();
  }

  private async authenticate(socket: Socket): Promise<boolean> {
    const outcome = await this.resolver.resolve(this.hostOf(socket));
    if (!outcome.ok || !tenantAcceptsTraffic(outcome.tenant.status)) return false;
    const origin = socket.handshake.headers.origin;
    if (origin) {
      try {
        const host = this.hostOf(socket)?.replace(/:\d+$/, '');
        if (new URL(origin).hostname !== host) return false;
      } catch {
        return false;
      }
    }
    const cookies = parseCookie(socket.handshake.headers.cookie ?? '');
    const token = cookies[SESSION_COOKIE];
    const user = token ? await this.sessions.validate(outcome.tenant.id, token) : null;
    if (!user) return this.authenticateCustomer(socket, outcome.tenant.id, cookies);
    // O entregador e o contador não entram na sala da loja (pedidos, caixa, posição dos outros
    // motoboys): só na própria, onde chegam as corridas do entregador (despacho na hora, com o
    // som) e o chat.
    socket.data.personal = PERSONAL_ROLES.includes(user.role);
    socket.data.driver = user.role === 'driver';
    socket.data.tenantId = outcome.tenant.id;
    socket.data.userId = user.id;
    socket.data.token = token;
    socket.data.host = this.hostOf(socket);
    return true;
  }

  /**
   * Cliente do cardápio online (sem login da equipe): só entra na sala da própria conversa com a
   * loja, pelo cookie da conta ou de visitante. Não recebe nenhum evento da operação.
   */
  private async authenticateCustomer(
    socket: Socket,
    tenantId: string,
    cookies: Record<string, string | undefined>,
  ): Promise<boolean> {
    const account = cookies[CUSTOMER_COOKIE];
    const guest = cookies[GUEST_COOKIE];
    const chatId = await chatForCookies(this.db, tenantId, account, guest);
    if (!chatId) return false;
    socket.data.tenantId = tenantId;
    socket.data.chatId = chatId;
    socket.data.account = account;
    socket.data.guest = guest;
    socket.data.host = this.hostOf(socket);
    return true;
  }

  private async customerConnection(socket: Socket, tenantId: string) {
    const chatId = socket.data.chatId as string;
    await socket.join([chatRoom(tenantId, chatId), tenantAllRoom(tenantId)]);
    socket.emit('ready', { chat: true, cacheEpoch: await this.cacheEpoch(tenantId) });
    // A cada minuto: a conversa ainda é deste aparelho (saiu da conta) e a loja segue ativa.
    const timer = setInterval(() => {
      Promise.all([
        chatForCookies(
          this.db,
          tenantId,
          socket.data.account as string | undefined,
          socket.data.guest as string | undefined,
        ),
        this.resolver.resolve(socket.data.host as string | undefined),
      ])
        .then(([c, t]) => {
          if (c !== chatId || (t.ok && !tenantAcceptsTraffic(t.tenant.status)))
            socket.disconnect(true);
        })
        .catch(() => undefined);
    }, REVALIDATE_MS);
    timer.unref();
    this.timers.set(socket.id, timer);
  }

  async handleConnection(socket: Socket) {
    const tenantId = socket.data.tenantId as string | undefined;
    if (!tenantId) {
      socket.disconnect(true);
      return;
    }
    if (socket.data.chatId) return this.customerConnection(socket, tenantId);
    const own = userRoom(tenantId, socket.data.userId as string);
    const all = tenantAllRoom(tenantId);
    // Só o entregador entra na sala das corridas (sinal para recarregar a aba Entregas).
    const rooms = socket.data.personal ? [own, all] : [tenantRoom(tenantId), own, all];
    if (socket.data.driver) rooms.push(driversRoom(tenantId));
    await socket.join(rooms);
    // `idleMs`: há quanto tempo algo mudou neste restaurante. A tela que acabou de carregar não
    // baixa tudo de novo se nada mudou desde então (apps/web/src/lib/realtime-fresh.ts). Lido depois
    // de entrar na sala: mudança nova chega como evento.
    const [cacheEpoch, idleMs] = await Promise.all([
      this.cacheEpoch(tenantId),
      this.realtime.idleMs(tenantId),
    ]);
    socket.emit('ready', { tenantId, cacheEpoch, idleMs });
    // A cada minuto: sessão ainda válida e restaurante ainda ativo (suspenso desconecta).
    const timer = setInterval(() => {
      Promise.all([
        this.sessions.validate(tenantId, socket.data.token as string),
        this.resolver.resolve(socket.data.host as string | undefined),
      ])
        .then(([u, t]) => {
          if (!u || (t.ok && !tenantAcceptsTraffic(t.tenant.status))) socket.disconnect(true);
        })
        .catch(() => undefined);
    }, REVALIDATE_MS);
    timer.unref();
    this.timers.set(socket.id, timer);
  }

  /**
   * Medidor de conexão do topo do app: o aparelho pergunta e mede quanto demorou a volta.
   * Não lê nada nem devolve dado (só sockets já autenticados chegam aqui).
   */
  @SubscribeMessage('rtt')
  rtt() {
    return 1;
  }

  handleDisconnect(socket: Socket) {
    const t = this.timers.get(socket.id);
    if (t) clearInterval(t);
    this.timers.delete(socket.id);
  }
}
