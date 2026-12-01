-- 0137: Início do app do cliente no estilo de rede social (fase 1 do cardápio social).
--
-- Pedido do David (01/12): o cardápio ganha um início no jeito de um app com banner e vídeo,
-- Salão/Delivery e atalhos, e tudo o que é novo fica no controle do admin.
--
-- 1) tenant_store_settings.social_home: liga o Início novo (`/pedir` vira o início e o cardápio
--    vai para `/pedir/cardapio`). Desligado, o cardápio segue como sempre.
-- 2) store_videos: vídeos curtos dos banners (até 20 MB cada, como os da conversa). Ficam no
--    banco do restaurante e são públicos (o cardápio mostra), no mesmo jeito das fotos.
-- 3) store_banners ganha video_id (o vídeo toca no lugar da imagem, que vira a capa), o período
--    no ar (starts_at/ends_at, vazio = sempre) e para quem aparece no Início novo (audience:
--    todos, só Salão ou só Delivery).
-- Somente aditiva.

ALTER TABLE tenant_store_settings
  ADD COLUMN social_home boolean NOT NULL DEFAULT false;

CREATE TABLE store_videos (
  id            uuid NOT NULL DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  content_type  text NOT NULL CHECK (content_type IN ('video/mp4','video/webm','video/quicktime')),
  bytes         bytea NOT NULL,
  size          integer NOT NULL CHECK (size BETWEEN 1 AND 20971520),
  width         integer CHECK (width BETWEEN 1 AND 8192),
  height        integer CHECK (height BETWEEN 1 AND 8192),
  created_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id)
);
-- Sem compressão: o vídeo já vem comprimido e o pedaço pedido (Range) sai por substring direto.
ALTER TABLE store_videos ALTER COLUMN bytes SET STORAGE EXTERNAL;
CREATE INDEX store_videos_age_idx ON store_videos(tenant_id, created_at);
ALTER TABLE store_videos ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON store_videos
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON store_videos TO comandou_app;

ALTER TABLE store_banners
  ADD COLUMN video_id  uuid,
  ADD COLUMN starts_at timestamptz,
  ADD COLUMN ends_at   timestamptz,
  ADD COLUMN audience  text NOT NULL DEFAULT 'all' CHECK (audience IN ('all','salao','delivery')),
  ADD FOREIGN KEY (tenant_id, video_id) REFERENCES store_videos(tenant_id, id) ON DELETE SET NULL (video_id),
  ADD CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at);
