-- 0139: caixa de conversas do WhatsApp dentro do sistema (Sistema › WhatsApp).
--
-- Pedido do David (02/12): "colocar toda a parte de mensageria dentro do sistema: a pessoa
-- responde pelo nosso app e vê a IA conversando", no estilo do WhatsApp, com respostas rápidas,
-- emojis e áudio (mandar e receber).
--
-- 1) wa_chats: uma linha por conversa. `chat_key` é a mesma chave da IA (ai_customer_chats.phone):
--    o número do cliente quando o WhatsApp informa, senão os dígitos do JID (@lid). `jid` é para
--    onde responder.
-- 2) wa_messages: tudo o que passa na conversa: o que o cliente mandou, o que a IA respondeu, os
--    avisos de pedido, o que a equipe mandou pelo sistema e o que alguém respondeu pelo próprio
--    celular da loja (author).
-- 3) wa_media: o áudio, a foto ou a figurinha de uma mensagem (até 16 MB). Sai com a mensagem.
-- 4) wa_quick_replies: respostas rápidas da loja ("/pix", "/horario").
-- Apagar o cliente pela LGPD apaga as conversas dele (PrivacyService, pela chave do telefone).
-- Somente aditiva.

CREATE TABLE wa_chats (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  chat_key      text NOT NULL CHECK (chat_key ~ '^[0-9]{5,20}$'),
  jid           text NOT NULL CHECK (jid ~ '^[0-9]{5,20}@(s\.whatsapp\.net|lid)$'),
  phone         text CHECK (phone ~ '^[0-9]{8,20}$'),
  name          text CHECK (length(name) <= 100),
  last_at       timestamptz NOT NULL DEFAULT now(),
  last_preview  text NOT NULL DEFAULT '' CHECK (length(last_preview) <= 200),
  last_author   text CHECK (last_author IN ('customer','ai','staff','phone','system')),
  unread        integer NOT NULL DEFAULT 0 CHECK (unread >= 0),
  -- Última mensagem do cliente: o WhatsApp só deixa marcar como lida a partir dela.
  last_in_wa_id text CHECK (length(last_in_wa_id) <= 128),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, chat_key)
);
CREATE INDEX wa_chats_last ON wa_chats (tenant_id, last_at DESC);

CREATE TABLE wa_media (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  mime        text NOT NULL CHECK (mime ~ '^(audio|image)/[a-z0-9.+-]{1,40}$'),
  bytes       integer NOT NULL CHECK (bytes BETWEEN 1 AND 16777216),
  seconds     integer CHECK (seconds BETWEEN 0 AND 3600),
  data        bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE wa_messages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  chat_id       uuid NOT NULL REFERENCES wa_chats(id) ON DELETE CASCADE,
  direction     text NOT NULL CHECK (direction IN ('in','out')),
  -- customer = o cliente; ai = a IA; staff = alguém da equipe pelo sistema; phone = alguém pelo
  -- celular da loja; system = aviso automático (pedido aceito, saiu para entrega, aniversário).
  author        text NOT NULL CHECK (author IN ('customer','ai','staff','phone','system')),
  staff_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  kind          text NOT NULL DEFAULT 'text'
                CHECK (kind IN ('text','image','audio','video','document','sticker','location','contact','other')),
  body          text NOT NULL DEFAULT '' CHECK (length(body) <= 4000),
  media_id      uuid REFERENCES wa_media(id) ON DELETE SET NULL,
  wa_id         text CHECK (length(wa_id) <= 128),
  status        text NOT NULL CHECK (status IN ('received','sent','failed')),
  error         text CHECK (length(error) <= 300),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK ((direction = 'in') = (author = 'customer'))
);
-- A mesma mensagem do WhatsApp (repetição do gateway) não entra duas vezes.
CREATE UNIQUE INDEX wa_messages_wa_id ON wa_messages (chat_id, wa_id) WHERE wa_id IS NOT NULL;
CREATE INDEX wa_messages_chat ON wa_messages (chat_id, created_at DESC);
CREATE INDEX wa_messages_media ON wa_messages (media_id) WHERE media_id IS NOT NULL;

-- Apagar a mensagem (ou a conversa inteira) leva o arquivo dela junto.
CREATE FUNCTION app_wa_media_gone() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    IF OLD.media_id IS NOT NULL THEN
      DELETE FROM wa_media WHERE id = OLD.media_id;
    END IF;
    RETURN NULL;
  END $$;
CREATE TRIGGER wa_messages_media_gone AFTER DELETE ON wa_messages
  FOR EACH ROW EXECUTE FUNCTION app_wa_media_gone();

CREATE TABLE wa_quick_replies (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  -- Atalho digitado depois da barra ("pix" → "/pix").
  shortcut    text NOT NULL CHECK (shortcut ~ '^[a-z0-9_-]{1,24}$'),
  body        text NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  position    integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, shortcut)
);

ALTER TABLE wa_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_quick_replies ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON wa_chats
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON wa_media
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON wa_messages
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON wa_quick_replies
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON wa_chats TO comandou_app;
GRANT SELECT, INSERT, DELETE ON wa_media TO comandou_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON wa_messages TO comandou_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON wa_quick_replies TO comandou_app;
