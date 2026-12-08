/**
 * Identificador de restaurante (slug) usado no subdomínio: <slug>.comandou.com
 * Regras: 3–40 caracteres, letras minúsculas, dígitos e hífen; não começa/termina com hífen;
 * sem hífens duplos; não pode ser um nome reservado da plataforma.
 */
export const RESERVED_SLUGS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'painel',
  'status',
  'mail',
  'smtp',
  'ftp',
  'cdn',
  'static',
  'assets',
  'traefik',
  'portainer',
  'grafana',
  'docs',
  'help',
  'ajuda',
  'suporte',
  'blog',
  'login',
  'auth',
  'billing',
  'super',
  'superadmin',
  'root',
  'dev',
  'staging',
  'test',
]);

const SLUG_RE = /^[a-z0-9](?:[a-z0-9]|-(?!-)){1,38}[a-z0-9]$/;

export function validateTenantSlug(slug: string): { ok: true } | { ok: false; reason: string } {
  if (typeof slug !== 'string') return { ok: false, reason: 'slug ausente' };
  if (!SLUG_RE.test(slug)) {
    return { ok: false, reason: 'use 3 a 40 caracteres: letras minúsculas, números e hífen' };
  }
  if (RESERVED_SLUGS.has(slug)) return { ok: false, reason: 'identificador reservado' };
  return { ok: true };
}

/**
 * Endereço do restaurante criado pelo site, a partir do nome, sem hífen (pedido do David,
 * 08/12/2026): "Dogueria do Chris" -> "dogueriadochris". Fica em 30 letras para sobrar espaço ao
 * número que a API acrescenta quando o endereço já existe (dogueriadochris2). Nome vazio -> ''.
 */
export function trialSlugOf(name: string): string {
  let s = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 30);
  if (!s) return '';
  if (s.length < 3) s = `restaurante${s}`;
  if (!validateTenantSlug(s).ok) s = `meu${s}`.slice(0, 34);
  return s;
}

export const TENANT_STATUSES = [
  'requested',
  'provisioning',
  'provisioned',
  'failed',
  'recovering',
  'suspended',
  'moving',
  'deleting',
  'migrated',
] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

/** Apenas tenants provisionados aceitam login e operação. */
export function tenantAcceptsTraffic(status: TenantStatus): boolean {
  return status === 'provisioned';
}
