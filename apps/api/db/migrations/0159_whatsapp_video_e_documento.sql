-- 0159: vídeo e qualquer documento na caixa de conversas do WhatsApp (0.351).
--
-- Pedido do David: "importar todo tipo de arquivos dentro do chat do WhatsApp" e ver foto e vídeo
-- por ali. Até aqui wa_media guardava só áudio, foto e figurinha. Agora guarda também vídeo
-- (MP4/MOV) e documento (PDF, Word, Excel, ZIP...), com o nome do arquivo para mostrar e baixar.
-- O tipo continua saindo do conteúdo (vídeo pela assinatura) ou de uma lista fixa pelo nome
-- (documento); documento é servido sempre como download, nunca aberto no endereço do sistema
-- (só o PDF abre no leitor do navegador). Somente amplia a regra do tipo e acrescenta a coluna.

ALTER TABLE wa_media DROP CONSTRAINT IF EXISTS wa_media_mime_check;
ALTER TABLE wa_media ADD CONSTRAINT wa_media_mime_check
  CHECK (mime ~ '^(audio|image|video|application|text)/[a-z0-9.+-]{1,80}$');
ALTER TABLE wa_media ADD COLUMN file_name text CHECK (length(file_name) BETWEEN 1 AND 120);
