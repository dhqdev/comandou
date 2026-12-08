-- Emissor fiscal próprio (NFC-e e NF-e direto na SEFAZ), parte 1: numeração e guarda do XML.
-- Nada muda para quem emite pela Focus NFe: as tabelas novas só são usadas pelo emissor próprio.

-- ---------------------------------------------------------------- numeração própria
-- Uma sequência por restaurante, modelo, ambiente e série. O emissor próprio usa uma série só
-- dele (2 por padrão), para nunca repetir número da Focus (série 1). O número é pego na mesma
-- transação que grava a nota (chave e número gravados antes de enviar): o
-- INSERT … ON CONFLICT DO UPDATE trava a linha até o COMMIT, então duas vendas ao mesmo tempo
-- nunca levam o mesmo número.
CREATE TABLE fiscal_numbering (
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  kind         text NOT NULL CHECK (kind IN ('nfce','nfe')),
  environment  text NOT NULL CHECK (environment IN ('homologacao','producao')),
  series       integer NOT NULL CHECK (series BETWEEN 0 AND 999),
  -- Próximo número a usar (a nota tem até 9 algarismos).
  next_number  integer NOT NULL DEFAULT 1 CHECK (next_number BETWEEN 1 AND 1000000000),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind, environment, series)
);

-- Números que a SEFAZ recusou sem registrar (rejeição do lote ou da nota): voltam para a próxima
-- nota em vez de virarem buraco na sequência. Nota autorizada, denegada ou em duplicidade nunca
-- entra aqui (o número ficou registrado na SEFAZ).
CREATE TABLE fiscal_number_pool (
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  kind         text NOT NULL CHECK (kind IN ('nfce','nfe')),
  environment  text NOT NULL CHECK (environment IN ('homologacao','producao')),
  series       integer NOT NULL CHECK (series BETWEEN 0 AND 999),
  number       integer NOT NULL CHECK (number BETWEEN 1 AND 999999999),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind, environment, series, number)
);

-- ---------------------------------------------------------------- guarda do XML (5 anos)
-- A inutilização ganha a mesma chave (restaurante, id) das notas, para o XML apontar para ela
-- sem poder cruzar de restaurante.
ALTER TABLE fiscal_voids ADD CONSTRAINT fiscal_voids_tenant_id_id_key UNIQUE (tenant_id, id);

-- O XML de cada nota do emissor próprio fica no banco do restaurante (e vai junto nos backups):
-- a nota assinada antes de enviar, o nfeProc (nota + protocolo) depois de autorizada, os eventos
-- (procEventoNFe) e as inutilizações (procInutNFe). Guardado compactado (gzip) e nunca alterado:
-- o papel do sistema só lê e acrescenta. `keep_until` é o fim do prazo de guarda (5 anos contados
-- do primeiro dia do ano seguinte ao da nota).
CREATE TABLE fiscal_xml (
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  document_id  uuid,
  void_id      uuid,
  kind         text NOT NULL CHECK (kind IN ('signed','proc','event','void')),
  access_key   text CHECK (access_key IS NULL OR access_key ~ '^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$'),
  -- Evento: tipo (110111, 110112, 110110) e sequência.
  event_type   text CHECK (event_type IS NULL OR event_type ~ '^[0-9]{6}$'),
  sequence     integer CHECK (sequence IS NULL OR sequence BETWEEN 1 AND 99),
  xml_gz       bytea NOT NULL,
  sha256       bytea NOT NULL CHECK (length(sha256) = 32),
  size         integer NOT NULL CHECK (size > 0),
  keep_until   date NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id),
  FOREIGN KEY (tenant_id, document_id) REFERENCES fiscal_documents(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, void_id) REFERENCES fiscal_voids(tenant_id, id) ON DELETE RESTRICT,
  CHECK ((kind = 'void') = (void_id IS NOT NULL)),
  CHECK (kind = 'void' OR document_id IS NOT NULL),
  CHECK ((kind = 'event') = (event_type IS NOT NULL))
);
-- O gzip já compacta: o Postgres guarda fora da linha sem tentar compactar de novo.
ALTER TABLE fiscal_xml ALTER COLUMN xml_gz SET STORAGE EXTERNAL;
CREATE INDEX fiscal_xml_document_idx ON fiscal_xml(tenant_id, document_id, kind, created_at);
CREATE INDEX fiscal_xml_void_idx ON fiscal_xml(tenant_id, void_id) WHERE void_id IS NOT NULL;
-- Um nfeProc por nota e um XML por evento (repetir o mesmo evento não duplica a guarda).
CREATE UNIQUE INDEX fiscal_xml_one_proc ON fiscal_xml(tenant_id, document_id) WHERE kind = 'proc';
CREATE UNIQUE INDEX fiscal_xml_one_event
  ON fiscal_xml(tenant_id, document_id, event_type, sequence) WHERE kind = 'event';

ALTER TABLE fiscal_numbering ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_number_pool ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_xml ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON fiscal_numbering
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON fiscal_number_pool
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON fiscal_xml
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE ON fiscal_numbering TO comandou_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON fiscal_number_pool TO comandou_app;
GRANT SELECT, INSERT ON fiscal_xml TO comandou_app;
