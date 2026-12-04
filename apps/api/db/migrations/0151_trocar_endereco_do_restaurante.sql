-- 0151: trocar o endereço (subdomínio) do restaurante pelo Super Admin (pedido do David, 04/12:
-- "no admin ter como alterar o subdomínio dele, colocar outro nome ou melhorar isso").
-- O endereço antigo fica guardado e continua levando ao novo: QR Code das mesas, link na bio e
-- app instalado no celular do cliente não quebram. O banco do restaurante não muda de nome.

CREATE TABLE tenant_slug_aliases (
  slug        text PRIMARY KEY CHECK (slug ~ '^[a-z0-9](?:[a-z0-9]|-(?!-)){1,38}[a-z0-9]$'),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tenant_slug_aliases_tenant_idx ON tenant_slug_aliases (tenant_id);
-- Só a plataforma lê e grava; a app usa app_tenant_alias (security definer).
ALTER TABLE tenant_slug_aliases ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON tenant_slug_aliases TO comandou_platform USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, DELETE ON tenant_slug_aliases TO comandou_platform;
GRANT UPDATE (slug) ON tenants TO comandou_platform;

-- Endereço antigo → o endereço de hoje do restaurante (null se não é de ninguém).
CREATE FUNCTION app_tenant_alias(p_slug text)
  RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT t.slug FROM tenant_slug_aliases a JOIN tenants t ON t.id = a.tenant_id
     WHERE a.slug = p_slug AND t.slug <> p_slug
     LIMIT 1
  $$;
REVOKE ALL ON FUNCTION app_tenant_alias(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_tenant_alias(text) TO comandou_app;

-- O Traefik (quando monta um roteador por restaurante) também precisa do endereço antigo, senão
-- ele nem chega na API para mandar ao novo.
CREATE OR REPLACE FUNCTION app_tenant_slugs()
  RETURNS TABLE (slug text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT s FROM (
      SELECT t.slug::text AS s FROM tenants t WHERE t.status IN ('provisioned', 'suspended')
      UNION
      SELECT a.slug FROM tenant_slug_aliases a JOIN tenants t ON t.id = a.tenant_id
       WHERE t.status IN ('provisioned', 'suspended') AND a.slug <> t.slug
    ) x ORDER BY s
  $$;
