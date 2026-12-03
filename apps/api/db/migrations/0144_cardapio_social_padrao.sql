-- 0.313: o cardápio no estilo de rede social vira o único (pedido do David, 03/12: "deixaremos
-- como padrão esse novo modelo de cardápio"). Some a escolha entre o Início antigo e o novo
-- (tenant_store_settings.social_home) e a chave de ligar a comunidade (community_settings.enabled):
-- todo cardápio online abre no Início com o feed, e a loja só ajusta o que os clientes podem fazer
-- nele (quem posta, vídeos, comentários, seguir) na aba Comunidade.

ALTER TABLE tenant_store_settings DROP COLUMN social_home;
ALTER TABLE community_settings DROP COLUMN enabled;
