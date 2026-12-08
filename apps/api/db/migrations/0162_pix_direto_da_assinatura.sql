-- 0162: Pix direto da assinatura (0.358, pedido do David).
--
-- O restaurante paga a mensalidade por um Pix na chave do Comandou, sem passar pelo Asaas: o
-- Super Admin cadastra em Cobrança a chave, o nome e a cidade que vão no QR Code (o mesmo
-- copia-e-cola do cardápio, `pixBrCode` do shared). Quando o restaurante toca "Já paguei", fica
-- um aviso em `billing_pix_reports` para o Super Admin conferir no banco e dar baixa (a mesma baixa
-- à mão de sempre: fatura em aberto ou a próxima mensalidade prevista).
-- Somente acrescenta colunas e uma tabela.

ALTER TABLE platform_billing_settings
  ADD COLUMN pix_enabled  boolean NOT NULL DEFAULT false,
  ADD COLUMN pix_key_type text CHECK (pix_key_type IN ('cpf', 'cnpj', 'phone', 'email', 'random')),
  ADD COLUMN pix_key      text CHECK (length(pix_key) <= 77),
  ADD COLUMN pix_name     text CHECK (length(pix_name) <= 25),
  ADD COLUMN pix_city     text CHECK (length(pix_city) <= 15);

GRANT UPDATE (pix_enabled, pix_key_type, pix_key, pix_name, pix_city)
  ON platform_billing_settings TO comandou_platform;

CREATE TABLE billing_pix_reports (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- Fatura em aberto que o Pix pagou (sem fatura: a próxima mensalidade prevista).
  invoice_id    uuid REFERENCES billing_invoices(id) ON DELETE SET NULL,
  amount        numeric(12, 2) NOT NULL CHECK (amount >= 0),
  due_date      date,
  txid          text NOT NULL CHECK (length(txid) <= 25),
  reported_by   text NOT NULL CHECK (length(reported_by) <= 160),
  reported_at   timestamptz NOT NULL DEFAULT now(),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  decided_at    timestamptz,
  decided_by    uuid REFERENCES platform_admins(id) ON DELETE SET NULL
);
-- Um aviso esperando por restaurante: tocar duas vezes não cria dois.
CREATE UNIQUE INDEX billing_pix_reports_pending ON billing_pix_reports (tenant_id)
  WHERE status = 'pending';
CREATE INDEX billing_pix_reports_tenant ON billing_pix_reports (tenant_id, reported_at DESC);

ALTER TABLE billing_pix_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON billing_pix_reports TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON billing_pix_reports TO comandou_platform;
