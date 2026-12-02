-- 0141: reações do WhatsApp na caixa de conversas (pedido do David, 02/12).
--
-- O cliente (ou a loja, pelo celular) põe um emoji numa mensagem: a reação fica na própria
-- mensagem, uma por lado da conversa, como no WhatsApp: {"customer": "👍", "store": "❤️"}.
-- Tirar a reação apaga a chave. Reação nunca vira mensagem nova nem chega à IA.
-- Somente aditiva.

ALTER TABLE wa_messages
  ADD COLUMN reactions jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(reactions) = 'object' AND octet_length(reactions::text) <= 300);
