import { Inject, Injectable } from '@nestjs/common';
import { ENV, Env } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { classifyHost } from './host';
import { ResolvedTenant } from './tenant.types';

export type ResolveOutcome =
  | { ok: true; tenant: ResolvedTenant }
  | { ok: false; reason: 'invalid-host' | 'platform-host' | 'not-found' }
  /** Endereço antigo de um restaurante que trocou de endereço (0.324): `slug` é o de hoje. */
  | { ok: false; reason: 'renamed'; from: string; slug: string };

@Injectable()
export class TenantResolverService {
  /**
   * Endereço → restaurante, por poucos segundos (`TENANT_CACHE_MS`): era uma ida ao banco em toda
   * chamada da API. Só guarda restaurante no ar; suspenso, em mudança e não encontrado perguntam
   * sempre. Nome, endereço, domínio e situação trocados pelo sistema limpam na hora, em todas as
   * réplicas (`RealtimeService.forgetTenant`).
   */
  private readonly known = new Map<string, { tenant: ResolvedTenant; until: number }>();

  constructor(
    private readonly db: DatabaseService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async resolve(rawHost: string | undefined): Promise<ResolveOutcome> {
    const c = classifyHost(rawHost, this.env.COMANDOU_BASE_DOMAIN);
    if (c.kind === 'invalid') return { ok: false, reason: 'invalid-host' };
    if (c.kind === 'platform' || c.kind === 'platform-admin')
      return { ok: false, reason: 'platform-host' };
    const slug = c.kind === 'tenant-subdomain' ? c.slug : null;
    const hit = this.known.get(c.hostname);
    if (hit && hit.until > Date.now()) return { ok: true, tenant: { ...hit.tenant } };
    const rows = await this.db.queryUnscoped<ResolvedTenant>(
      'SELECT id, slug, name, status FROM app_resolve_tenant($1, $2)',
      [slug, c.hostname],
    );
    const tenant = rows[0];
    if (tenant) {
      this.remember(c.hostname, tenant);
      return { ok: true, tenant };
    }
    if (slug) {
      const alias = await this.db
        .queryUnscoped<{ slug: string | null }>('SELECT app_tenant_alias($1) AS slug', [slug])
        .catch(() => []);
      const now = alias[0]?.slug;
      if (now) return { ok: false, reason: 'renamed', from: slug, slug: now };
    }
    return { ok: false, reason: 'not-found' };
  }

  private remember(hostname: string, tenant: ResolvedTenant) {
    const ms = this.env.TENANT_CACHE_MS;
    if (!ms || tenant.status !== 'provisioned') return void this.known.delete(hostname);
    if (this.known.size >= 5_000) this.known.clear();
    this.known.set(hostname, { tenant: { ...tenant }, until: Date.now() + ms });
  }

  /** Algo do restaurante mudou (nome, endereço, situação, domínio): pergunta de novo ao banco. */
  forget(tenantId: string) {
    for (const [host, k] of this.known) if (k.tenant.id === tenantId) this.known.delete(host);
  }

  /** Endereço novo de um restaurante que foi para outra instalação (ou null). */
  async movedTo(tenantId: string): Promise<string | null> {
    const rows = await this.db
      .queryUnscoped<{ url: string | null }>('SELECT app_tenant_moved_to($1) AS url', [tenantId])
      .catch(() => []);
    return rows[0]?.url ?? null;
  }
}
