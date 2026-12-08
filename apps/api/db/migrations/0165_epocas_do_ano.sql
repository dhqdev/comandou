-- 0165: Épocas do ano (0.367, pedido do David).
--
-- O sistema se enfeita sozinho 30 dias antes do Natal, Ano Novo, Carnaval, Páscoa, Dia das Mães,
-- Dia dos Namorados, Festa Junina, Dia dos Pais, Dia das Crianças e Black Friday, e sai no dia
-- seguinte (regras em packages/shared/src/seasons.ts). O Super Admin libera cada época:
--   - `platform_seasons`: o padrão da época para todos os restaurantes (nasce desligado);
--   - `tenant_seasons`: a escolha de um restaurante, que vence o padrão (sem linha = segue o padrão).
-- As chaves válidas são SEASON_KEYS do shared; a API confere antes de gravar.
-- Somente acrescenta tabelas.

CREATE TABLE platform_seasons (
  season      text PRIMARY KEY CHECK (season ~ '^[a-z][a-z-]{1,29}$'),
  default_on  boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES platform_admins(id) ON DELETE SET NULL
);

ALTER TABLE platform_seasons ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON platform_seasons TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_seasons TO comandou_platform;

CREATE TABLE tenant_seasons (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  season      text NOT NULL CHECK (season ~ '^[a-z][a-z-]{1,29}$'),
  enabled     boolean NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES platform_admins(id) ON DELETE SET NULL,
  PRIMARY KEY (tenant_id, season)
);

ALTER TABLE tenant_seasons ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON tenant_seasons TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_seasons TO comandou_platform;
