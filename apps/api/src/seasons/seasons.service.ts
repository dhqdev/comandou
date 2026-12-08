import { Injectable, NotFoundException } from '@nestjs/common';
import { isSeasonKey, releasedSeasons, SEASON_KEYS, type SeasonKey } from '@comandou/shared';
import { PlatformDb, platformAudit } from '../platform/platform-db.service';
import type { Actor } from '../platform/platform.service';

type Choice = Partial<Record<SeasonKey, boolean>>;

/** Liberadas por restaurante, guardadas 60 s (o painel limpa ao mudar). */
const cache = new Map<string, { at: number; keys: SeasonKey[] }>();
const CACHE_MS = 60_000;

/**
 * Épocas do ano (0.367): quais o Super Admin liberou para cada restaurante. Quem decide qual
 * aparece hoje é a regra do shared (`pickSeason`), na tela; aqui só a liberação.
 * Padrão da época em `platform_seasons` (nasce desligado), escolha do restaurante em
 * `tenant_seasons` (vence o padrão). Sem o banco do painel, nenhuma época.
 */
@Injectable()
export class SeasonsService {
  constructor(private readonly db: PlatformDb) {}

  /** Épocas liberadas para o restaurante (para `/auth/me` e o cardápio). */
  async released(tenantId: string): Promise<SeasonKey[]> {
    if (!this.db.enabled) return [];
    const hit = cache.get(tenantId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.keys;
    const [defaults, overrides] = await Promise.all([
      this.db.query<{ season: string; on: boolean }>(
        `SELECT season, default_on AS on FROM platform_seasons`,
      ),
      this.db.query<{ season: string; on: boolean }>(
        `SELECT season, enabled AS on FROM tenant_seasons WHERE tenant_id = $1`,
        [tenantId],
      ),
    ]);
    const keys = releasedSeasons(toChoice(defaults), toChoice(overrides));
    cache.set(tenantId, { at: Date.now(), keys });
    return keys;
  }

  /** Tela do Super Admin: padrão de cada época e a escolha de cada restaurante. */
  async overview() {
    const [defaults, tenants, overrides] = await Promise.all([
      this.db.query<{ season: string; on: boolean; at: Date }>(
        `SELECT season, default_on AS on, updated_at AS at FROM platform_seasons`,
      ),
      this.db.query<{ id: string; slug: string; name: string; status: string }>(
        `SELECT id, slug, name, status FROM tenants
          WHERE status NOT IN ('requested', 'failed') ORDER BY name`,
      ),
      this.db.query<{ tenant_id: string; season: string; on: boolean }>(
        `SELECT tenant_id, season, enabled AS on FROM tenant_seasons`,
      ),
    ]);
    const byTenant = new Map<string, Choice>();
    for (const o of overrides) {
      if (!isSeasonKey(o.season)) continue;
      const c = byTenant.get(o.tenant_id) ?? {};
      c[o.season] = o.on;
      byTenant.set(o.tenant_id, c);
    }
    const def = toChoice(defaults);
    return {
      seasons: SEASON_KEYS.map((key) => ({ key, defaultOn: def[key] ?? false })),
      tenants: tenants.map((t) => {
        const choice = byTenant.get(t.id) ?? {};
        return {
          id: t.id,
          slug: t.slug,
          name: t.name,
          status: t.status,
          overrides: choice,
          released: releasedSeasons(def, choice),
        };
      }),
    };
  }

  /** Padrão da época para todos os restaurantes (os que têm escolha própria não mudam). */
  async setDefault(key: SeasonKey, on: boolean, a: Actor) {
    await this.db.tx(async (c) => {
      await c.query(
        `INSERT INTO platform_seasons (season, default_on, updated_at, updated_by)
         VALUES ($1, $2, now(), $3)
         ON CONFLICT (season) DO UPDATE
           SET default_on = EXCLUDED.default_on, updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [key, on, a.admin.id],
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'platform.season_default',
        entity: 'season',
        data: { season: key, on },
        ip: a.ip,
      });
    });
    cache.clear();
    return this.overview();
  }

  /**
   * Escolha de um restaurante: true libera, false tira, null volta a seguir o padrão.
   */
  async setTenant(key: SeasonKey, tenantId: string, enabled: boolean | null, a: Actor) {
    await this.db.tx(async (c) => {
      const [t] = (
        await c.query<{ id: string }>(`SELECT id FROM tenants WHERE id = $1`, [tenantId])
      ).rows;
      if (!t) throw new NotFoundException('Restaurante não encontrado');
      if (enabled === null)
        await c.query(`DELETE FROM tenant_seasons WHERE tenant_id = $1 AND season = $2`, [
          tenantId,
          key,
        ]);
      else
        await c.query(
          `INSERT INTO tenant_seasons (tenant_id, season, enabled, updated_at, updated_by)
           VALUES ($1, $2, $3, now(), $4)
           ON CONFLICT (tenant_id, season) DO UPDATE
             SET enabled = EXCLUDED.enabled, updated_at = now(), updated_by = EXCLUDED.updated_by`,
          [tenantId, key, enabled, a.admin.id],
        );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'platform.season_tenant',
        entity: 'tenant',
        entityId: tenantId,
        tenantId,
        data: { season: key, enabled },
        ip: a.ip,
      });
    });
    cache.delete(tenantId);
    return this.overview();
  }

  /** Mesma escolha para todos: grava o padrão e apaga as escolhas próprias da época. */
  async setAll(key: SeasonKey, on: boolean, a: Actor) {
    await this.db.tx(async (c) => {
      await c.query(`DELETE FROM tenant_seasons WHERE season = $1`, [key]);
      await c.query(
        `INSERT INTO platform_seasons (season, default_on, updated_at, updated_by)
         VALUES ($1, $2, now(), $3)
         ON CONFLICT (season) DO UPDATE
           SET default_on = EXCLUDED.default_on, updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [key, on, a.admin.id],
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'platform.season_all',
        entity: 'season',
        data: { season: key, on },
        ip: a.ip,
      });
    });
    cache.clear();
    return this.overview();
  }

  /** Para o Limpar cache do painel e os testes. */
  forget(tenantId?: string) {
    if (tenantId) cache.delete(tenantId);
    else cache.clear();
  }
}

function toChoice(rows: { season: string; on: boolean }[]): Choice {
  const out: Choice = {};
  for (const r of rows) if (isSeasonKey(r.season)) out[r.season] = r.on;
  return out;
}
