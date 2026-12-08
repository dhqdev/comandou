-- Modo "conta própria" da Focus NFe com um token por ambiente (tokenHomolog / tokenProd).
-- A tela Fiscal › Configuração grava só os tokens por ambiente, mas a regra antiga (0021) exigia o
-- token único (token_enc) para ativar no modo próprio: ativar dava "Algum valor está fora do
-- permitido". Agora qualquer um dos tokens do modo próprio serve; a API ainda confere se há
-- token para o ambiente escolhido (hasTokenFor) antes de gravar.
ALTER TABLE tenant_fiscal_settings DROP CONSTRAINT IF EXISTS tenant_fiscal_settings_enabled_check;
ALTER TABLE tenant_fiscal_settings ADD CONSTRAINT tenant_fiscal_settings_enabled_check CHECK (
  NOT enabled OR (
    cnpj IS NOT NULL AND (
      (mode = 'own' AND (token_enc IS NOT NULL OR token_homolog_enc IS NOT NULL OR token_prod_enc IS NOT NULL)) OR
      (mode = 'managed' AND (token_homolog_enc IS NOT NULL OR token_prod_enc IS NOT NULL))
    )
  )
);
