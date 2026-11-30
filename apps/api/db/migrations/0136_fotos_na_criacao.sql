-- 0136: fotos dos itens enviadas na conversa de criar o restaurante (comandou.com/criar).
--
-- Pedido do David (0.286): "durante o processo de criação do site preciso que vc dê a opção do
-- cliente colocar as fotos do item do cardápio". A foto já reduzida no navegador (até 600 KB)
-- fica aqui, ligada ao rascunho da conversa, e o combinado do cadastro aponta para ela
-- (`foto:<id>`). No cadastro ela vira a foto do item no rascunho do restaurante; o rascunho
-- apagado leva as fotos junto. O logo redesenhado pela IA na mesma conversa ("quando vc pegar a
-- logo dele, usa a ia para deixar a logo mais bonita") fica aqui também, com `kind = 'logo'`.
-- Somente aditiva.

CREATE TABLE site_creation_photos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  generation_id  uuid NOT NULL REFERENCES site_ai_generations(id) ON DELETE CASCADE,
  kind           text NOT NULL DEFAULT 'item' CHECK (kind IN ('item', 'logo')),
  mime           text NOT NULL CHECK (mime IN ('image/webp', 'image/jpeg', 'image/png')),
  data           bytea NOT NULL CHECK (length(data) BETWEEN 1 AND 614400),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX site_creation_photos_generation_idx ON site_creation_photos(generation_id);
ALTER TABLE site_creation_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON site_creation_photos TO comandou_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, DELETE ON site_creation_photos TO comandou_platform;
