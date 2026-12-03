-- 0142: a loja também posta na comunidade do cardápio (pedido do David, 02/12).
--
-- O Início do cardápio passa a ser só o feed: os posts dos clientes e os da própria loja (foto
-- de um prato novo, promoção, bastidores). O post da loja é feito por alguém da equipe pelo painel
-- (Loja online › Comunidade › Publicar como a loja) e aparece com o nome e a logo da loja.
--
-- Um post é de um cliente (customer_id) ou da loja (staff_user_id = quem publicou), nunca dos
-- dois, como os comentários (0138). A foto e o vídeo do post da loja moram nas tabelas da loja
-- (media e store_videos sem customer_id) e contam no limite dela.
-- Somente aditiva (o customer_id deixa de ser obrigatório).

ALTER TABLE community_posts ALTER COLUMN customer_id DROP NOT NULL;
ALTER TABLE community_posts ADD COLUMN staff_user_id uuid;
ALTER TABLE community_posts
  ADD CONSTRAINT community_posts_author_check CHECK ((customer_id IS NULL) <> (staff_user_id IS NULL));
CREATE INDEX community_posts_store_idx ON community_posts(tenant_id, created_at DESC)
  WHERE staff_user_id IS NOT NULL;
