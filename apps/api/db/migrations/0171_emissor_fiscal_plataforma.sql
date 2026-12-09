-- 0171: emissor fiscal do Comandou, parte da plataforma (Etapa 5). Somente aditiva.
--
-- 1) tenant_fiscal_settings.own_series: série das notas do emissor do Comandou de cada
--    restaurante. Gravada pelo Super Admin na troca de emissor (a série da plataforma naquela
--    hora) e nunca pelo restaurante: o mesmo gatilho que guarda o provedor guarda a série.
-- 2) platform_fiscal_emitter: liga e desliga o emissor, provedor dos restaurantes novos, série e
--    o responsável técnico (grupo infRespTec da nota). Uma linha só.
-- 3) platform_fiscal_csrt: CSRT de cada estado que exige (cifrado com a INTEGRATIONS_KEY, nunca
--    volta à tela).
-- 4) O que o painel lê do banco do restaurante para a troca: numeração própria, notas em envio.

ALTER TABLE tenant_fiscal_settings
  ADD COLUMN own_series smallint NOT NULL DEFAULT 2 CHECK (own_series BETWEEN 1 AND 889);

CREATE OR REPLACE FUNCTION tenant_fiscal_provider_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'comandou_app' AND (
       (TG_OP = 'INSERT' AND (NEW.provider_nfce <> 'focus' OR NEW.provider_nfe <> 'focus'
                              OR NEW.own_series <> 2))
    OR (TG_OP = 'UPDATE' AND (NEW.provider_nfce IS DISTINCT FROM OLD.provider_nfce
                              OR NEW.provider_nfe IS DISTINCT FROM OLD.provider_nfe
                              OR NEW.own_series IS DISTINCT FROM OLD.own_series))) THEN
    RAISE EXCEPTION 'o emissor da nota fiscal só muda pelo Super Admin'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

GRANT SELECT (own_series, own_cert_updated_at, own_csc_homolog_set, own_csc_prod_set)
  ON tenant_fiscal_settings TO comandou_platform;
GRANT UPDATE (own_series) ON tenant_fiscal_settings TO comandou_platform;

GRANT SELECT (status, provider_status, number, series) ON fiscal_documents TO comandou_platform;

CREATE POLICY platform_read ON fiscal_numbering TO comandou_platform USING (true);
GRANT SELECT (tenant_id, kind, environment, series, next_number) ON fiscal_numbering TO comandou_platform;
CREATE POLICY platform_read ON fiscal_number_pool TO comandou_platform USING (true);
GRANT SELECT (tenant_id, kind, environment, series, number) ON fiscal_number_pool TO comandou_platform;

CREATE TABLE platform_fiscal_emitter (
  id               boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- Desligado: ninguém passa para o emissor do Comandou (quem já está segue emitindo).
  enabled          boolean NOT NULL DEFAULT false,
  -- Emissor dos restaurantes que configuram a nota fiscal pela primeira vez.
  default_provider text NOT NULL DEFAULT 'focus' CHECK (default_provider IN ('focus', 'comandou')),
  series           smallint NOT NULL DEFAULT 2 CHECK (series BETWEEN 1 AND 889),
  -- Responsável técnico (infRespTec): CNPJ do Comandou e o contato.
  resp_cnpj        text CHECK (resp_cnpj IS NULL OR resp_cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  resp_contact     text CHECK (resp_contact IS NULL OR length(resp_contact) BETWEEN 2 AND 60),
  resp_email       text CHECK (resp_email IS NULL OR length(resp_email) BETWEEN 6 AND 60),
  resp_phone       text CHECK (resp_phone IS NULL OR resp_phone ~ '^[0-9]{6,14}$'),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid REFERENCES platform_admins(id) ON DELETE SET NULL
);
INSERT INTO platform_fiscal_emitter DEFAULT VALUES;

ALTER TABLE platform_fiscal_emitter ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON platform_fiscal_emitter TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, UPDATE ON platform_fiscal_emitter TO comandou_platform;

CREATE TABLE platform_fiscal_csrt (
  uf         text PRIMARY KEY CHECK (uf ~ '^[A-Z]{2}$'),
  -- idCSRT: número que a SEFAZ deu junto com o código (1 ou 2 algarismos).
  csrt_id    text NOT NULL CHECK (csrt_id ~ '^[0-9]{1,2}$'),
  csrt_enc   bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES platform_admins(id) ON DELETE SET NULL
);
ALTER TABLE platform_fiscal_csrt ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON platform_fiscal_csrt TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_fiscal_csrt TO comandou_platform;
