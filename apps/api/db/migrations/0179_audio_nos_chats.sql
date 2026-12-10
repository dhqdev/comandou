-- 0179: nota de voz no chat da equipe e na conversa do cardápio (0.387).
--
-- Pedido do David: gravar áudio também no chat da equipe e na conversa com o cliente do cardápio
-- online, com o mesmo tratamento de som da caixa do WhatsApp e do Suporte (0.386).
-- Os arquivos das duas conversas passam a aceitar o tipo 'audio' e guardam a duração (a bolinha
-- do áudio mostra o tempo antes de tocar). O tipo do conteúdo já aceitava audio/* desde a 0160.
-- Somente amplia regras e acrescenta colunas.

-- Chat da equipe: o arquivo diz o que é (antes era sempre documento).
ALTER TABLE chat_files ADD COLUMN kind text NOT NULL DEFAULT 'document'
  CHECK (kind IN ('document','audio'));
ALTER TABLE chat_files ADD COLUMN seconds integer CHECK (seconds BETWEEN 0 AND 3600);

ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_file_kind_check;
ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_file_kind_check
  CHECK (file_kind IN ('document','audio'));

-- Conversa do cardápio.
ALTER TABLE store_chat_files DROP CONSTRAINT IF EXISTS store_chat_files_kind_check;
ALTER TABLE store_chat_files ADD CONSTRAINT store_chat_files_kind_check
  CHECK (kind IN ('image','video','document','audio'));
ALTER TABLE store_chat_files ADD COLUMN seconds integer CHECK (seconds BETWEEN 0 AND 3600);

ALTER TABLE store_chat_messages DROP CONSTRAINT IF EXISTS store_chat_messages_file_kind_check;
ALTER TABLE store_chat_messages ADD CONSTRAINT store_chat_messages_file_kind_check
  CHECK (file_kind IN ('image','video','document','audio'));
