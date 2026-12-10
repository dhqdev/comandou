-- 0.385: dados do pagamento na nota fiscal (auditoria do emissor próprio, pedido do David).
--
-- * Cartão: a NFC-e leva o CNPJ da credenciadora (a empresa da maquininha), a bandeira (tBand) e o
--   código de autorização (cAut). CE, GO, MT, PB, RN e RS exigem esses dados (vinculação do
--   pagamento). A bandeira e a autorização são de cada pagamento (o caixa digita, ou vêm do
--   PagBank); a credenciadora é a da maquininha do restaurante, na configuração fiscal.
-- * Pix: 17 = Pix dinâmico (QR Code gerado a cada venda), 20 = Pix estático (chave ou QR fixo).
--   O Pix com comprovante (chave da loja) é sempre estático; o PagBank, sempre dinâmico; o Pix do
--   caixa segue a configuração fiscal do restaurante.
-- Somente aditiva. O papel da aplicação já tem INSERT em payments e UPDATE em
-- tenant_fiscal_settings na tabela inteira (0003 e 0005), o que cobre as colunas novas.

ALTER TABLE payments
  ADD COLUMN card_brand text CHECK (card_brand ~ '^[0-9]{2}$'),
  ADD COLUMN card_auth  text CHECK (card_auth ~ '^[0-9A-Za-z-]{1,40}$'),
  ADD COLUMN pix_kind   text CHECK (pix_kind IN ('static', 'dynamic')),
  ADD CONSTRAINT payments_card_data_ck CHECK (
    (card_brand IS NULL AND card_auth IS NULL) OR method IN ('credit', 'debit', 'pix')
  ),
  ADD CONSTRAINT payments_pix_kind_ck CHECK (pix_kind IS NULL OR method = 'pix');

ALTER TABLE tenant_fiscal_settings
  -- CNPJ da credenciadora da maquininha (Stone, Cielo, Rede, PagBank...), com ou sem letras.
  ADD COLUMN card_acquirer text CHECK (card_acquirer ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  -- Pix recebido no caixa: QR gerado a cada venda (dinâmico) ou chave/QR fixo (estático).
  ADD COLUMN pix_kind text NOT NULL DEFAULT 'dynamic' CHECK (pix_kind IN ('static', 'dynamic')),
  -- Pedir a bandeira e a autorização do cartão ao receber no caixa (ligado sozinho nos estados
  -- que exigem; aqui é a escolha do restaurante nos outros).
  ADD COLUMN card_details boolean NOT NULL DEFAULT false;
