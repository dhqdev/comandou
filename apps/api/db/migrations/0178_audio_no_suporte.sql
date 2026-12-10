-- 0178: nota de voz no Suporte (0.386).
--
-- Pedido do David: gravar áudio também na conversa entre o restaurante e a Comandou (aba Suporte
-- do sistema ↔ Super Admin › Conversas), com o mesmo tratamento de som da caixa do WhatsApp.
-- O arquivo da conversa passa a aceitar o tipo 'audio' e guarda a duração (a bolinha do áudio
-- mostra o tempo antes de tocar). O tipo do conteúdo já aceitava audio/* desde a 0160.
-- Somente amplia regras e acrescenta coluna.

ALTER TABLE platform_support_files DROP CONSTRAINT IF EXISTS platform_support_files_kind_check;
ALTER TABLE platform_support_files ADD CONSTRAINT platform_support_files_kind_check
  CHECK (kind IN ('image','video','document','audio'));
ALTER TABLE platform_support_files ADD COLUMN seconds integer CHECK (seconds BETWEEN 0 AND 3600);

ALTER TABLE platform_support_messages DROP CONSTRAINT IF EXISTS platform_support_messages_file_kind_check;
ALTER TABLE platform_support_messages ADD CONSTRAINT platform_support_messages_file_kind_check
  CHECK (file_kind IN ('image','video','document','audio'));
