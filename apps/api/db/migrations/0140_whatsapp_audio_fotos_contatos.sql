-- 0140: caixa do WhatsApp, segunda parte (pedido do David, 02/12).
--
-- 1) A IA ouve o áudio do cliente e pode responder em áudio (Assistente de IA): a transcrição
--    fica na própria mensagem (wa_messages.transcript), para a equipe ler na conversa. Ligados por
--    padrão: listen_audio (ouvir) e voice_reply (responder com áudio quem mandou áudio).
-- 2) Foto do perfil do cliente no WhatsApp (wa_avatars): uma por conversa, buscada no gateway e
--    guardada por alguns dias. `data` vazio = o cliente não tem foto ou esconde de quem não está
--    na agenda dele (não pergunta de novo a cada mensagem).
-- 3) Contatos importados do celular da loja (wa_contacts): a agenda que o WhatsApp sincroniza com
--    o aparelho conectado, para começar uma conversa com qualquer um deles.
-- 4) Respostas rápidas com título e as prontas do Comandou (wa_inbox_settings.quick_seeded: as
--    prontas entram uma vez só; apagar todas não traz de volta).
-- Apagar o cliente pela LGPD apaga a foto e o contato dele (PrivacyService, pela chave do telefone).
-- Somente aditiva.

ALTER TABLE wa_messages ADD COLUMN transcript text CHECK (length(transcript) <= 4000);

ALTER TABLE ai_agent_settings
  ADD COLUMN listen_audio boolean NOT NULL DEFAULT true,
  ADD COLUMN voice_reply boolean NOT NULL DEFAULT true;

CREATE TABLE wa_avatars (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  chat_key    text NOT NULL CHECK (chat_key ~ '^[0-9]{5,20}$'),
  phone       text CHECK (phone ~ '^[0-9]{8,20}$'),
  data        bytea CHECK (data IS NULL OR octet_length(data) BETWEEN 1 AND 524288),
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, chat_key)
);

CREATE TABLE wa_contacts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  phone        text NOT NULL CHECK (phone ~ '^[0-9]{8,20}$'),
  name         text CHECK (length(name) <= 100),
  jid          text NOT NULL CHECK (jid ~ '^[0-9]{5,20}@(s\.whatsapp\.net|lid)$'),
  imported_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, phone)
);
CREATE INDEX wa_contacts_name ON wa_contacts (tenant_id, lower(name));

ALTER TABLE wa_quick_replies ADD COLUMN title text CHECK (length(title) <= 60);

CREATE TABLE wa_inbox_settings (
  tenant_id     uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
  quick_seeded  boolean NOT NULL DEFAULT false,
  contacts_at   timestamptz
);

ALTER TABLE wa_avatars ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_inbox_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON wa_avatars
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON wa_contacts
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON wa_inbox_settings
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON wa_avatars TO comandou_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON wa_contacts TO comandou_app;
GRANT SELECT, INSERT, UPDATE ON wa_inbox_settings TO comandou_app;
