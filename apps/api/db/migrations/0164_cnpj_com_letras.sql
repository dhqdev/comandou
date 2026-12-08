-- CNPJ com letras (NT conjunta 2025.001 e NT 2026.004): desde 31/07/2026 a Receita dá CNPJ novo com
-- 12 letras ou números (raiz e ordem) e 2 dígitos verificadores, sempre números. As travas antigas
-- só aceitavam 14 números e recusariam o restaurante, o cliente ou o fornecedor com o CNPJ novo.
-- Só afrouxa a regra: todo valor que passava continua passando e nenhum dado muda. Letra só
-- maiúscula (a API normaliza com normalizeDocument antes de gravar).
--
-- A chave de acesso de 44 posições também pode ter letras no lugar do CNPJ do emitente (posições 7
-- a 20); por isso a trava das notas recebidas de fornecedores muda junto.
--
-- As novas travas entram NOT VALID e são validadas em seguida: as linhas que já existem passavam
-- na regra antiga, que é mais apertada que a nova.

ALTER TABLE tenant_fiscal_settings DROP CONSTRAINT IF EXISTS tenant_fiscal_settings_cnpj_check;
ALTER TABLE tenant_fiscal_settings ADD CONSTRAINT tenant_fiscal_settings_cnpj_check
  CHECK (cnpj IS NULL OR cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$') NOT VALID;
ALTER TABLE tenant_fiscal_settings VALIDATE CONSTRAINT tenant_fiscal_settings_cnpj_check;

ALTER TABLE tenant_profiles DROP CONSTRAINT IF EXISTS tenant_profiles_document_check;
ALTER TABLE tenant_profiles ADD CONSTRAINT tenant_profiles_document_check
  CHECK (document ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$') NOT VALID;
ALTER TABLE tenant_profiles VALIDATE CONSTRAINT tenant_profiles_document_check;

ALTER TABLE platform_contract_settings
  DROP CONSTRAINT IF EXISTS platform_contract_settings_provider_document_check;
ALTER TABLE platform_contract_settings ADD CONSTRAINT platform_contract_settings_provider_document_check
  CHECK (provider_document ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})?$') NOT VALID;
ALTER TABLE platform_contract_settings
  VALIDATE CONSTRAINT platform_contract_settings_provider_document_check;

ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_document_check;
ALTER TABLE customers ADD CONSTRAINT customers_document_check
  CHECK (document IS NULL OR document ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$') NOT VALID;
ALTER TABLE customers VALIDATE CONSTRAINT customers_document_check;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_tax_document_check;
ALTER TABLE orders ADD CONSTRAINT orders_tax_document_check
  CHECK (tax_document IS NULL OR tax_document ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$') NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_tax_document_check;

ALTER TABLE fiscal_received DROP CONSTRAINT IF EXISTS fiscal_received_access_key_check;
ALTER TABLE fiscal_received ADD CONSTRAINT fiscal_received_access_key_check
  CHECK (access_key ~ '^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$') NOT VALID;
ALTER TABLE fiscal_received VALIDATE CONSTRAINT fiscal_received_access_key_check;
