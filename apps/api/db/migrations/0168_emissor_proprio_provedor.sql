-- Emissor fiscal próprio, parte 2: por onde cada nota sai e o que o emissor precisa do restaurante.
-- Nada muda para quem emite pela Focus NFe: tudo nasce 'focus' e as colunas novas ficam vazias.

-- ---------------------------------------------------------------- provedor de cada nota
-- Por onde a nota saiu. Fica fixo desde a criação: o papel do sistema não tem UPDATE nesta
-- coluna, então uma nota da Focus nunca vira do emissor próprio (nem o contrário) no meio do caminho.
ALTER TABLE fiscal_documents
  ADD COLUMN provider text NOT NULL DEFAULT 'focus' CHECK (provider IN ('focus','comandou')),
  -- Data e hora de emissão que foi dentro da nota do emissor próprio (conta o prazo da contingência).
  ADD COLUMN issued_at timestamptz;
GRANT UPDATE (issued_at) ON fiscal_documents TO comandou_app;
CREATE INDEX fiscal_documents_own_contingency_idx ON fiscal_documents(tenant_id, issued_at)
  WHERE provider = 'comandou' AND contingency AND contingency_settled_at IS NULL;

-- ---------------------------------------------------------------- provedor e dados do restaurante
-- provider_nfce / provider_nfe: por onde as próximas notas saem. Só o Super Admin troca (a trava
-- abaixo recusa a troca pelo papel do sistema do restaurante).
-- ibge_code: código do município do restaurante (cMun, 7 números), que vai na nota.
-- own_cert_*: certificado A1 (.pfx em base64) e a senha, cifrados com a INTEGRATIONS_KEY
-- (common/secret-box, contexto com o restaurante). Abertos só na memória na hora de assinar.
-- own_csc_*: CSC da NFC-e (id e código) por ambiente, cifrado do mesmo jeito.
-- own_paused_until: a SEFAZ respondeu "consumo indevido" (656): nada é enviado até esta hora.
ALTER TABLE tenant_fiscal_settings
  ADD COLUMN provider_nfce text NOT NULL DEFAULT 'focus' CHECK (provider_nfce IN ('focus','comandou')),
  ADD COLUMN provider_nfe text NOT NULL DEFAULT 'focus' CHECK (provider_nfe IN ('focus','comandou')),
  ADD COLUMN ibge_code text CHECK (ibge_code IS NULL OR ibge_code ~ '^[0-9]{7}$'),
  ADD COLUMN own_cert_enc bytea,
  ADD COLUMN own_cert_password_enc bytea,
  ADD COLUMN own_cert_valid_until timestamptz,
  ADD COLUMN own_cert_subject text CHECK (own_cert_subject IS NULL OR length(own_cert_subject) <= 200),
  ADD COLUMN own_cert_updated_at timestamptz,
  ADD COLUMN own_csc_homolog_enc bytea,
  ADD COLUMN own_csc_prod_enc bytea,
  ADD COLUMN own_paused_until timestamptz;
-- O que já foi enviado, sem abrir nada (o painel lê estas, nunca as cifradas).
ALTER TABLE tenant_fiscal_settings
  ADD COLUMN own_cert_set boolean GENERATED ALWAYS AS (own_cert_enc IS NOT NULL AND own_cert_password_enc IS NOT NULL) STORED,
  ADD COLUMN own_csc_homolog_set boolean GENERATED ALWAYS AS (own_csc_homolog_enc IS NOT NULL) STORED,
  ADD COLUMN own_csc_prod_set boolean GENERATED ALWAYS AS (own_csc_prod_enc IS NOT NULL) STORED;

CREATE FUNCTION tenant_fiscal_provider_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'comandou_app' AND (
       (TG_OP = 'INSERT' AND (NEW.provider_nfce <> 'focus' OR NEW.provider_nfe <> 'focus'))
    OR (TG_OP = 'UPDATE' AND (NEW.provider_nfce IS DISTINCT FROM OLD.provider_nfce
                              OR NEW.provider_nfe IS DISTINCT FROM OLD.provider_nfe))) THEN
    RAISE EXCEPTION 'o provedor da nota fiscal só muda pelo Super Admin'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tenant_fiscal_provider_guard BEFORE INSERT OR UPDATE ON tenant_fiscal_settings
  FOR EACH ROW EXECUTE FUNCTION tenant_fiscal_provider_guard();

-- ---------------------------------------------------------------- notas "a conferir"
-- A nota saiu, a SEFAZ não respondeu e nem a consulta pela chave respondeu: a venda saiu em
-- contingência com outro número e esta chave fica aqui até a SEFAZ dizer o que houve com ela.
-- Autorizada lá → cancelada por substituição; não existe → número inutilizado (ou só registrado
-- como pulado, onde o estado não tem inutilização).
CREATE TABLE fiscal_key_checks (
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  document_id  uuid NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('nfce','nfe')),
  environment  text NOT NULL CHECK (environment IN ('homologacao','producao')),
  access_key   text NOT NULL CHECK (access_key ~ '^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$'),
  series       integer NOT NULL CHECK (series BETWEEN 0 AND 999),
  number       integer NOT NULL CHECK (number BETWEEN 1 AND 999999999),
  attempts     integer NOT NULL DEFAULT 0,
  checked_at   timestamptz,
  -- substituida | inutilizada | pulada | nada (a SEFAZ já tinha recusado: número livre)
  resolution   text CHECK (resolution IN ('substituida','inutilizada','pulada','nada')),
  note         text CHECK (note IS NULL OR length(note) <= 500),
  resolved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id),
  FOREIGN KEY (tenant_id, document_id) REFERENCES fiscal_documents(tenant_id, id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, access_key)
);
CREATE INDEX fiscal_key_checks_open_idx ON fiscal_key_checks(tenant_id, created_at)
  WHERE resolved_at IS NULL;
ALTER TABLE fiscal_key_checks ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON fiscal_key_checks
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT ON fiscal_key_checks TO comandou_app;
GRANT UPDATE (attempts, checked_at, resolution, note, resolved_at) ON fiscal_key_checks TO comandou_app;

-- A varredura das notas paradas (papel do painel) também acha restaurante com chave a conferir
-- e nota em contingência ainda não transmitida; o Super Admin › Emissor fiscal lê os números.
CREATE POLICY platform_read ON fiscal_key_checks TO comandou_platform USING (true);
GRANT SELECT (tenant_id, kind, environment, series, number, attempts, checked_at, resolution,
              resolved_at, created_at) ON fiscal_key_checks TO comandou_platform;
GRANT SELECT (provider, issued_at, contingency, contingency_settled_at, kind, environment,
              sefaz_status, authorized_at, created_at) ON fiscal_documents TO comandou_platform;
-- O Super Admin troca o provedor (e tira a pausa do 656) pelo papel do painel, nunca pelo do restaurante.
CREATE POLICY platform_access ON tenant_fiscal_settings TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT (tenant_id, provider_nfce, provider_nfe, environment, enabled, cnpj, company, ibge_code,
              own_cert_valid_until, own_cert_subject, own_cert_set, own_csc_homolog_set,
              own_csc_prod_set, own_paused_until, contingency_offline)
  ON tenant_fiscal_settings TO comandou_platform;
GRANT UPDATE (provider_nfce, provider_nfe, own_paused_until) ON tenant_fiscal_settings TO comandou_platform;
