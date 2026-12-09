-- 0.384: notas recebidas (NF-e dos fornecedores) direto da SEFAZ, sem a Focus. O restaurante que
-- tem o certificado no Comandou busca na Distribuição de DF-e do Ambiente Nacional e manifesta
-- (ciência, confirmação, desconhecimento, operação não realizada) por evento assinado lá mesmo.

ALTER TABLE fiscal_received
  -- De onde veio a nota: da Focus (versão dela) ou da SEFAZ (NSU do Ambiente Nacional).
  ADD COLUMN source            text NOT NULL DEFAULT 'focus' CHECK (source IN ('focus','sefaz')),
  ADD COLUMN nsu               bigint CHECK (nsu IS NULL OR nsu >= 0),
  -- O nfeProc completo (gzip), quando a SEFAZ já liberou (depois da ciência).
  ADD COLUMN xml_gz            bytea,
  -- Protocolo e evento (gzip) da manifestação registrada no Ambiente Nacional.
  ADD COLUMN manifest_protocol text CHECK (manifest_protocol IS NULL OR manifest_protocol ~ '^[0-9]{1,20}$'),
  ADD COLUMN manifest_xml_gz   bytea;
-- O gzip já compacta: o Postgres guarda fora da linha sem tentar compactar de novo.
ALTER TABLE fiscal_received ALTER COLUMN xml_gz SET STORAGE EXTERNAL;
ALTER TABLE fiscal_received ALTER COLUMN manifest_xml_gz SET STORAGE EXTERNAL;

ALTER TABLE tenant_fiscal_settings
  -- Último NSU lido da Distribuição de DF-e e de qual "ambiente:CNPJ" ele é (trocar o ambiente
  -- ou o CNPJ recomeça do zero).
  ADD COLUMN received_nsu      bigint NOT NULL DEFAULT 0 CHECK (received_nsu >= 0),
  ADD COLUMN received_nsu_key  text CHECK (received_nsu_key IS NULL OR length(received_nsu_key) <= 40),
  -- Sem documento novo (137) ou consumo indevido (656): a SEFAZ pede uma hora até a próxima.
  ADD COLUMN received_next_at  timestamptz;
