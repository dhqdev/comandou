-- 0156: WhatsApp na hora e Cancelar na conversa de criar o restaurante (comandou.com/criar).
--
-- Pedido do David (0.349): "no momento que eu falei que quero conectar o WhatsApp ele não gerou
-- o QR Code" e "coloque um botão de cancelar, que vai dar rollback e excluir tudo".
--
-- O QR Code do WhatsApp só existe para um restaurante, e o restaurante só nasce no fim da
-- conversa. Por isso a conversa reserva o id do restaurante que vai nascer: o WhatsApp conecta
-- nesse id na hora e o cadastro cria o restaurante com ele (`restaurant_id`, de propósito sem o
-- nome tenant_id: não é dado do restaurante, fica só no banco central). Reserva que não virou
-- restaurante em 3 horas é desligada pela varredura do site (`released_at`).
--
-- O Cancelar antes do cadastro apaga o rascunho da IA (e as fotos, em cascata): o papel do
-- painel ganha DELETE em site_ai_generations. Somente aditiva.

CREATE TABLE site_wa_reservations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash     bytea NOT NULL UNIQUE,
  ip             text CHECK (length(ip) <= 64),
  restaurant_id  uuid,
  released_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX site_wa_reservations_open_idx ON site_wa_reservations(created_at)
  WHERE restaurant_id IS NULL AND released_at IS NULL;
CREATE INDEX site_wa_reservations_ip_idx ON site_wa_reservations(ip, created_at DESC);
ALTER TABLE site_wa_reservations ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON site_wa_reservations TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON site_wa_reservations TO comandou_platform;

GRANT DELETE ON site_ai_generations TO comandou_platform;
