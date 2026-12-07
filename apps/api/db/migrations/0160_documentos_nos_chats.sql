-- 0160: qualquer arquivo nos outros chats do sistema (0.353).
--
-- Pedido do David: depois do WhatsApp (0.351), mandar qualquer tipo de arquivo (PDF, Word, Excel,
-- ZIP...) também no chat da equipe, na conversa com o cliente do cardápio e no Suporte (restaurante
-- ↔ Super Admin › Conversas).
--
-- Documento nunca vai para a tabela `media` (fotos públicas da loja, servidas sem login):
--  * chat da equipe: tabela nova `chat_files`, presa à conversa (só quem participa baixa);
--  * conversa com o cliente e Suporte: as tabelas privadas de arquivo que essas conversas já têm
--    (`store_chat_files`, `platform_support_files`) passam a aceitar o tipo 'document', com o nome
--    do arquivo. O tipo continua saindo do conteúdo (PDF pela assinatura) ou de uma lista fixa pelo
--    nome; documento é servido sempre como download (o PDF abre no leitor do navegador).
-- Somente amplia regras e acrescenta tabela/colunas.

-- ---------------------------------------------------------------- conversa com o cliente
ALTER TABLE store_chat_files DROP CONSTRAINT IF EXISTS store_chat_files_kind_check;
ALTER TABLE store_chat_files ADD CONSTRAINT store_chat_files_kind_check
  CHECK (kind IN ('image','video','document'));
ALTER TABLE store_chat_files DROP CONSTRAINT IF EXISTS store_chat_files_content_type_check;
ALTER TABLE store_chat_files ADD CONSTRAINT store_chat_files_content_type_check
  CHECK (content_type ~ '^(image|video|audio|application|text)/[a-z0-9.+-]{1,80}$');
ALTER TABLE store_chat_files ADD COLUMN file_name text CHECK (length(file_name) BETWEEN 1 AND 120);
ALTER TABLE store_chat_messages DROP CONSTRAINT IF EXISTS store_chat_messages_file_kind_check;
ALTER TABLE store_chat_messages ADD CONSTRAINT store_chat_messages_file_kind_check
  CHECK (file_kind IN ('image','video','document'));

-- ---------------------------------------------------------------- Suporte (painel)
ALTER TABLE platform_support_files DROP CONSTRAINT IF EXISTS platform_support_files_kind_check;
ALTER TABLE platform_support_files ADD CONSTRAINT platform_support_files_kind_check
  CHECK (kind IN ('image','video','document'));
ALTER TABLE platform_support_files DROP CONSTRAINT IF EXISTS platform_support_files_content_type_check;
ALTER TABLE platform_support_files ADD CONSTRAINT platform_support_files_content_type_check
  CHECK (content_type ~ '^(image|video|audio|application|text)/[a-z0-9.+-]{1,80}$');
ALTER TABLE platform_support_files ADD COLUMN file_name text CHECK (length(file_name) BETWEEN 1 AND 120);
ALTER TABLE platform_support_messages DROP CONSTRAINT IF EXISTS platform_support_messages_file_kind_check;
ALTER TABLE platform_support_messages ADD CONSTRAINT platform_support_messages_file_kind_check
  CHECK (file_kind IN ('image','video','document'));

-- ---------------------------------------------------------------- chat da equipe
CREATE TABLE chat_files (
  id               uuid NOT NULL DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL,
  conversation_id  uuid NOT NULL,
  content_type     text NOT NULL
                   CHECK (content_type ~ '^(image|video|audio|application|text)/[a-z0-9.+-]{1,80}$'),
  file_name        text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 120),
  bytes            bytea NOT NULL,
  size             integer NOT NULL CHECK (size BETWEEN 1 AND 16777216),
  uploaded_by      uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, conversation_id)
    REFERENCES chat_conversations(tenant_id, id) ON DELETE CASCADE
);
-- O arquivo fica fora da linha (não pesa nas leituras da tabela).
ALTER TABLE chat_files ALTER COLUMN bytes SET STORAGE EXTERNAL;
CREATE INDEX chat_files_age_idx ON chat_files(tenant_id, created_at);

ALTER TABLE chat_messages ADD COLUMN file_id uuid;
-- Fica mesmo depois que o arquivo sai (limite de espaço): a tela mostra "arquivo apagado".
ALTER TABLE chat_messages ADD COLUMN file_kind text CHECK (file_kind = 'document');
ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_file_fk
  FOREIGN KEY (tenant_id, file_id) REFERENCES chat_files(tenant_id, id) ON DELETE SET NULL (file_id);
CREATE INDEX chat_messages_file_idx ON chat_messages(file_id) WHERE file_id IS NOT NULL;
-- Mensagem só com o arquivo vale (antes: texto ou foto).
ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_check;
ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_check
  CHECK (system OR deleted_at IS NOT NULL OR length(body) > 0 OR image_id IS NOT NULL
         OR file_kind IS NOT NULL);

ALTER TABLE chat_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON chat_files
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON chat_files TO comandou_app;
