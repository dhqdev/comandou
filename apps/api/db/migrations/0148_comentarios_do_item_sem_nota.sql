-- 0148: comentário do item sem estrelas e mais de um comentário por pessoa (pedido do David,
-- 03/12: "quando eu clico em enviar na conversa ele pede para eu clicar nas estrelas, isso não
-- precisa", e o texto ficava no campo porque cada envio trocava o comentário anterior).
--
-- product_reviews passa a guardar dois tipos de linha:
-- * a nota da pessoa (rating preenchido, no máximo uma por pessoa e item, com o texto opcional);
-- * comentários soltos (rating NULL, texto obrigatório), quantos a pessoa quiser.
-- A média e a contagem de notas olham só as linhas com rating.

ALTER TABLE product_reviews ALTER COLUMN rating DROP NOT NULL;
ALTER TABLE product_reviews
  ADD CONSTRAINT product_reviews_rating_or_comment CHECK (rating IS NOT NULL OR comment IS NOT NULL);
ALTER TABLE product_reviews DROP CONSTRAINT product_reviews_product_id_customer_id_key;
CREATE UNIQUE INDEX product_reviews_one_rating
  ON product_reviews(product_id, customer_id) WHERE rating IS NOT NULL;
