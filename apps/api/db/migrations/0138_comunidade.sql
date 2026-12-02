-- 0138: Comunidade do cardápio (cardápio social, fase 2).
--
-- Pedido do David (02/12): o cardápio vira uma rede social. Cada cliente tem um perfil público
-- (@nome), posta fotos e vídeos (até 30 s) do que pediu com a nota, o que mais gostou e o que
-- menos gostou; os outros curtem, comentam, salvam e seguem. Os posts aparecem no Início (feed),
-- no item (fotos e opinião dos clientes) e no Assistir (a categoria em tela cheia). O post sai na
-- hora; a loja esconde, destaca e responde pelo painel (Loja online › Comunidade).
--
-- 1) community_settings: o que a loja liga e mostra (uma linha por restaurante; sem linha = os
--    padrões, com a comunidade desligada).
-- 2) community_profiles: o perfil público do cliente (@handle, nome que aparece, bio). Sai junto
--    com a conta (apagar a conta pela LGPD leva tudo: FK em cascata a partir de customers).
-- 3) community_posts (+ _media, _items): o post, as fotos ou vídeos e os itens marcados.
-- 4) community_likes, community_saves, community_comments (+ _likes), community_follows,
--    community_reports: curtir, salvar, comentar (a casa responde como a loja), seguir e denunciar.
-- 5) media.customer_id e store_videos.customer_id: foto e vídeo enviados por um cliente moram
--    nas mesmas tabelas das fotos da loja (mesma miniatura e cache), mas não contam no limite da
--    loja e saem com a conta do cliente.
-- Somente aditiva.

CREATE TABLE community_settings (
  tenant_id        uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
  enabled          boolean NOT NULL DEFAULT false,
  -- Quem posta: só quem já pediu na loja (padrão) ou qualquer conta.
  who_posts        text NOT NULL DEFAULT 'ordered' CHECK (who_posts IN ('ordered','account')),
  allow_video      boolean NOT NULL DEFAULT true,
  allow_comments   boolean NOT NULL DEFAULT true,
  allow_follow     boolean NOT NULL DEFAULT true,
  -- Onde aparece: feed no Início, fotos e opinião no item e o Assistir (categoria em tela cheia).
  show_feed        boolean NOT NULL DEFAULT true,
  show_on_item     boolean NOT NULL DEFAULT true,
  show_watch       boolean NOT NULL DEFAULT true,
  -- Pontos do programa de fidelidade por post de um pedido (uma vez por pedido; 0 = sem pontos).
  post_points      integer NOT NULL DEFAULT 20 CHECK (post_points BETWEEN 0 AND 1000),
  liked_tags       text[] NOT NULL DEFAULT ARRAY['Sabor','Ponto da carne','Chegou rápido','Bem servido','Bem embalado','Atendimento']
                   CHECK (cardinality(liked_tags) <= 16),
  disliked_tags    text[] NOT NULL DEFAULT ARRAY['Demorou','Chegou frio','Pouco molho','Faltou item','Preço']
                   CHECK (cardinality(disliked_tags) <= 16),
  -- Palavras que a loja não quer ver: post ou comentário com elas não sai.
  blocked_words    text[] NOT NULL DEFAULT '{}' CHECK (cardinality(blocked_words) <= 100),
  updated_by       uuid,
  updated_at       timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE community_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_settings
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE ON community_settings TO comandou_app;

CREATE TABLE community_profiles (
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  customer_id      uuid NOT NULL,
  handle           text NOT NULL CHECK (handle ~ '^[a-z0-9._]{3,24}$'),
  display_name     text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 40),
  bio              text CHECK (length(bio) <= 150),
  -- Até quando o cliente viu os avisos (curtidas, comentários, seguidores): a bolinha do sino.
  activity_seen_at timestamptz,
  -- Bloqueado pela loja: não posta, não comenta, e os posts dele somem.
  blocked_at       timestamptz,
  blocked_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, customer_id),
  UNIQUE (tenant_id, handle),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE CASCADE
);
ALTER TABLE community_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_profiles
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON community_profiles TO comandou_app;

CREATE TABLE community_posts (
  id               uuid NOT NULL DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  customer_id      uuid NOT NULL,
  -- Pedido de onde veio (selo "Pediu aqui" e os pontos, uma vez por pedido).
  order_id         uuid,
  channel          text CHECK (channel IN ('counter','table','delivery','pickup')),
  caption          text CHECK (length(caption) <= 500),
  rating           smallint CHECK (rating BETWEEN 1 AND 5),
  liked            text[] NOT NULL DEFAULT '{}' CHECK (cardinality(liked) <= 6),
  disliked         text[] NOT NULL DEFAULT '{}' CHECK (cardinality(disliked) <= 6),
  points           integer NOT NULL DEFAULT 0 CHECK (points >= 0),
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- Escondido pela loja (some do cardápio; o autor ainda vê no perfil dele, com o aviso).
  hidden_at        timestamptz,
  hidden_by        uuid,
  -- Destacado pela loja: fica no topo do feed.
  pinned_at        timestamptz,
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES community_profiles(tenant_id, customer_id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE SET NULL (order_id)
);
CREATE INDEX community_posts_feed_idx ON community_posts(tenant_id, created_at DESC) WHERE hidden_at IS NULL;
CREATE INDEX community_posts_author_idx ON community_posts(tenant_id, customer_id, created_at DESC);
CREATE INDEX community_posts_order_idx ON community_posts(tenant_id, order_id) WHERE order_id IS NOT NULL;
ALTER TABLE community_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_posts
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON community_posts TO comandou_app;

-- Foto e vídeo do cliente: nas mesmas tabelas das fotos da loja, marcadas com quem enviou.
ALTER TABLE media
  ADD COLUMN customer_id uuid,
  ADD FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE CASCADE;
CREATE INDEX media_customer_idx ON media(tenant_id, customer_id, created_at) WHERE customer_id IS NOT NULL;
ALTER TABLE store_videos
  ADD COLUMN customer_id uuid,
  ADD COLUMN duration_ms integer CHECK (duration_ms BETWEEN 1 AND 31000),
  ADD FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE CASCADE;
CREATE INDEX store_videos_customer_idx ON store_videos(tenant_id, customer_id, created_at) WHERE customer_id IS NOT NULL;

CREATE TABLE community_post_media (
  tenant_id        uuid NOT NULL,
  post_id          uuid NOT NULL,
  pos              smallint NOT NULL CHECK (pos BETWEEN 0 AND 5),
  -- A foto (ou a capa do vídeo, tirada no aparelho de quem postou).
  image_id         uuid NOT NULL,
  video_id         uuid,
  width            integer CHECK (width BETWEEN 1 AND 4096),
  height           integer CHECK (height BETWEEN 1 AND 4096),
  duration_ms      integer CHECK (duration_ms BETWEEN 1 AND 31000),
  PRIMARY KEY (tenant_id, post_id, pos),
  FOREIGN KEY (tenant_id, post_id) REFERENCES community_posts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, image_id) REFERENCES media(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, video_id) REFERENCES store_videos(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX community_post_media_image_idx ON community_post_media(tenant_id, image_id);
CREATE INDEX community_post_media_video_idx ON community_post_media(tenant_id, video_id) WHERE video_id IS NOT NULL;
ALTER TABLE community_post_media ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_post_media
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON community_post_media TO comandou_app;

CREATE TABLE community_post_items (
  tenant_id        uuid NOT NULL,
  post_id          uuid NOT NULL,
  product_id       uuid NOT NULL,
  PRIMARY KEY (tenant_id, post_id, product_id),
  FOREIGN KEY (tenant_id, post_id) REFERENCES community_posts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX community_post_items_product_idx ON community_post_items(tenant_id, product_id);
ALTER TABLE community_post_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_post_items
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON community_post_items TO comandou_app;

CREATE TABLE community_likes (
  tenant_id        uuid NOT NULL,
  post_id          uuid NOT NULL,
  customer_id      uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, post_id, customer_id),
  FOREIGN KEY (tenant_id, post_id) REFERENCES community_posts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES community_profiles(tenant_id, customer_id) ON DELETE CASCADE
);
CREATE INDEX community_likes_customer_idx ON community_likes(tenant_id, customer_id, created_at DESC);
ALTER TABLE community_likes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_likes
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON community_likes TO comandou_app;

CREATE TABLE community_saves (
  tenant_id        uuid NOT NULL,
  post_id          uuid NOT NULL,
  customer_id      uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, post_id, customer_id),
  FOREIGN KEY (tenant_id, post_id) REFERENCES community_posts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES community_profiles(tenant_id, customer_id) ON DELETE CASCADE
);
CREATE INDEX community_saves_customer_idx ON community_saves(tenant_id, customer_id, created_at DESC);
ALTER TABLE community_saves ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_saves
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON community_saves TO comandou_app;

CREATE TABLE community_comments (
  id               uuid NOT NULL DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  post_id          uuid NOT NULL,
  -- Quem escreveu: um cliente (perfil) ou a casa (pessoa da equipe respondendo como a loja).
  customer_id      uuid,
  staff_user_id    uuid,
  parent_id        uuid,
  body             text NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
  created_at       timestamptz NOT NULL DEFAULT now(),
  hidden_at        timestamptz,
  hidden_by        uuid,
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id),
  CHECK ((customer_id IS NULL) <> (staff_user_id IS NULL)),
  FOREIGN KEY (tenant_id, post_id) REFERENCES community_posts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES community_profiles(tenant_id, customer_id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, parent_id) REFERENCES community_comments(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX community_comments_post_idx ON community_comments(tenant_id, post_id, created_at);
CREATE INDEX community_comments_customer_idx ON community_comments(tenant_id, customer_id, created_at DESC)
  WHERE customer_id IS NOT NULL;
CREATE INDEX community_comments_parent_idx ON community_comments(tenant_id, parent_id) WHERE parent_id IS NOT NULL;
ALTER TABLE community_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_comments
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON community_comments TO comandou_app;

CREATE TABLE community_comment_likes (
  tenant_id        uuid NOT NULL,
  comment_id       uuid NOT NULL,
  customer_id      uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, comment_id, customer_id),
  FOREIGN KEY (tenant_id, comment_id) REFERENCES community_comments(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES community_profiles(tenant_id, customer_id) ON DELETE CASCADE
);
ALTER TABLE community_comment_likes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_comment_likes
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON community_comment_likes TO comandou_app;

CREATE TABLE community_follows (
  tenant_id        uuid NOT NULL,
  follower_id      uuid NOT NULL,
  followee_id      uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, follower_id, followee_id),
  CHECK (follower_id <> followee_id),
  FOREIGN KEY (tenant_id, follower_id) REFERENCES community_profiles(tenant_id, customer_id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, followee_id) REFERENCES community_profiles(tenant_id, customer_id) ON DELETE CASCADE
);
CREATE INDEX community_follows_followee_idx ON community_follows(tenant_id, followee_id, created_at DESC);
ALTER TABLE community_follows ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_follows
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON community_follows TO comandou_app;

CREATE TABLE community_reports (
  tenant_id        uuid NOT NULL,
  post_id          uuid NOT NULL,
  customer_id      uuid NOT NULL,
  reason           text NOT NULL CHECK (reason IN ('spam','ofensivo','falso','outro')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- A loja olhou a denúncia (manteve o post): sai da lista "Denunciados".
  resolved_at      timestamptz,
  PRIMARY KEY (tenant_id, post_id, customer_id),
  FOREIGN KEY (tenant_id, post_id) REFERENCES community_posts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES community_profiles(tenant_id, customer_id) ON DELETE CASCADE
);
CREATE INDEX community_reports_open_idx ON community_reports(tenant_id, post_id) WHERE resolved_at IS NULL;
ALTER TABLE community_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON community_reports
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON community_reports TO comandou_app;
