-- 0145: tira as colunas dos webhooks de e-mail (n8n), sem uso desde a 0075.
--
-- Contrato, boas-vindas do teste e código de nova senha do cliente saem pela fila do próprio
-- Comandou (mail_outbox, Super Admin › E-mail: Resend, Cloudflare ou SMTP). Os endereços e os
-- segredos (cifrados) dos webhooks antigos ficavam guardados à toa; aqui eles somem do banco.

ALTER TABLE platform_contract_settings
  DROP COLUMN webhook_url,
  DROP COLUMN webhook_secret_enc;

ALTER TABLE platform_site_settings
  DROP COLUMN email_webhook_url,
  DROP COLUMN email_token_enc,
  DROP COLUMN customer_email_webhook_url,
  DROP COLUMN customer_email_token_enc;
