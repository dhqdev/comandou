-- 0.381: Super Admin › Emissor fiscal › Pergunte à IA vira conversa (pedido do David: "tipo uma
-- aba de conversa mesmo"). Cada pergunta continua uma linha de platform_fiscal_questions (o
-- limite por hora conta por ali); a conversa junta as perguntas e a IA lê as anteriores.

CREATE TABLE platform_fiscal_chats (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id    uuid NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
  title       text NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  -- "Apagar conversa" só esconde: as perguntas seguem contando no limite da hora.
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_fiscal_chats_admin_idx ON platform_fiscal_chats(admin_id, updated_at DESC);
ALTER TABLE platform_fiscal_chats ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON platform_fiscal_chats TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_fiscal_chats TO comandou_platform;

ALTER TABLE platform_fiscal_questions
  ADD COLUMN chat_id uuid REFERENCES platform_fiscal_chats(id) ON DELETE CASCADE;
CREATE INDEX platform_fiscal_questions_chat_idx ON platform_fiscal_questions(chat_id, created_at);

-- As perguntas de antes viram uma conversa cada (mesmo id, para não precisar de mapa).
INSERT INTO platform_fiscal_chats (id, admin_id, title, created_at, updated_at)
SELECT id, admin_id, left(question, 80), created_at, created_at
  FROM platform_fiscal_questions WHERE chat_id IS NULL;
UPDATE platform_fiscal_questions SET chat_id = id WHERE chat_id IS NULL;

-- Mensagem da conversa pode ser maior que a pergunta solta (500 → 1500 letras).
ALTER TABLE platform_fiscal_questions DROP CONSTRAINT platform_fiscal_questions_question_check;
ALTER TABLE platform_fiscal_questions
  ADD CONSTRAINT platform_fiscal_questions_question_check CHECK (length(question) BETWEEN 1 AND 1500);
