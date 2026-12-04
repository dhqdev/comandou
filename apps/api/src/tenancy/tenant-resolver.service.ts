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
    const rows = await this.db.queryUnscoped<ResolvedTenant>(
      'SELECT id, slug, name, status FROM app_resolve_tenant($1, $2)',
      [slug, c.hostname],
    );
    const tenant = rows[0];
    if (tenant) return { ok: true, tenant };
    if (slug) {
      const alias = await this.db
        .queryUnscoped<{ slug: string | null }>('SELECT app_tenant_alias($1) AS slug', [slug])
        .catch(() => []);
      const now = alias[0]?.slug;
      if (now) return { ok: false, reason: 'renamed', from: slug, slug: now };
    }
    return { ok: false, reason: 'not-found' };
  }

  /** Endereço novo de um restaurante que foi para outra instalação (ou null). */
  async movedTo(tenantId: string): Promise<string | null> {
    const rows = await this.db
      .queryUnscoped<{ url: string | null }>('SELECT app_tenant_moved_to($1) AS url', [tenantId])
      .catch(() => []);
    return rows[0]?.url ?? null;
  }
}
