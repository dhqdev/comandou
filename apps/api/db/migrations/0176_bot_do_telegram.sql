-- 0.382: Super Admin › Telegram (pedido do David: "receber todo tipo de status da VM e da aplicação
-- por um bot do Telegram"). O token do bot fica em platform_credentials ('telegram_bot'); aqui
-- ficam o webhook, as conversas ligadas (cada uma de um Super Admin), os avisos já mandados e um
-- registro curto do que entrou e saiu.

CREATE TABLE platform_tg_settings (
  id               boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled          boolean NOT NULL DEFAULT true,
  -- Hora do resumo do dia (Brasília); NULL = sem resumo.
  summary_hour     smallint DEFAULT 8 CHECK (summary_hour BETWEEN 0 AND 23),
  last_summary_on  date,
  bot_id           bigint,
  bot_username     text CHECK (length(bot_username) <= 64),
  bot_name         text CHECK (length(bot_name) <= 128),
  -- Pedaço aleatório do endereço do webhook e o sha256 do segredo que o Telegram manda no
  -- cabeçalho X-Telegram-Bot-Api-Secret-Token (o segredo em si nunca é guardado).
  hook             text CHECK (hook ~ '^[A-Za-z0-9_-]{16,64}$'),
  secret_hash      bytea,
  webhook_url      text,
  connected_at     timestamptz,
  last_update_at   timestamptz,
  last_error       text CHECK (length(last_error) <= 500),
  last_error_at    timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_tg_settings (id) VALUES (true);

-- Conversa do Telegram ligada a um Super Admin (pelo código de uso único gerado no painel).
CREATE TABLE platform_tg_chats (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id      bigint NOT NULL UNIQUE,
  admin_id     uuid NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
  name         text CHECK (length(name) <= 128),
  username     text CHECK (length(username) <= 64),
  alerts       boolean NOT NULL DEFAULT true,
  summary      boolean NOT NULL DEFAULT true,
  -- Assuntos dos avisos que esta conversa recebe (lista em tg-menu.ts, TG_TOPICS).
  topics       text[] NOT NULL DEFAULT ARRAY['servidor','backups','restaurantes','novos','cobranca','suporte','fiscal','versoes'],
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz
);

CREATE TABLE platform_tg_link_codes (
  code       text PRIMARY KEY CHECK (code ~ '^[A-Za-z0-9]{8,32}$'),
  admin_id   uuid NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);

-- Aviso já mandado (uma vez por chave). `resolved_at`: o problema sumiu e o "voltou ao normal" saiu.
CREATE TABLE platform_tg_alerts (
  key         text PRIMARY KEY CHECK (length(key) <= 120),
  topic       text NOT NULL,
  level       text NOT NULL,
  text        text NOT NULL CHECK (length(text) <= 400),
  sent_at     timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

-- Atualizações do Telegram já tratadas (o webhook pode chegar repetido ou em duas réplicas).
CREATE TABLE platform_tg_updates (
  update_id bigint PRIMARY KEY,
  at        timestamptz NOT NULL DEFAULT now()
);

-- Registro curto do que entrou e saiu (só a primeira linha, até 160 letras), 30 dias.
CREATE TABLE platform_tg_log (
  id        bigserial PRIMARY KEY,
  chat_id   bigint,
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  kind      text NOT NULL CHECK (length(kind) <= 20),
  summary   text NOT NULL DEFAULT '' CHECK (length(summary) <= 160),
  ok        boolean NOT NULL DEFAULT true,
  error     text CHECK (length(error) <= 300),
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_tg_log_at_idx ON platform_tg_log(at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['platform_tg_settings','platform_tg_chats','platform_tg_link_codes',
                           'platform_tg_alerts','platform_tg_updates','platform_tg_log'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY platform_all ON %I TO comandou_platform USING (true) WITH CHECK (true)', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO comandou_platform', t);
  END LOOP;
END $$;
GRANT USAGE ON SEQUENCE platform_tg_log_id_seq TO comandou_platform;
