-- 0170: Tela de entrada com personagens 3D retirada (0.372.1, pedido do David: "volte como estava
-- antes"). A 0169 criou as colunas e fica no histórico (migração aplicada não se apaga); aqui elas
-- saem. Nenhuma versão em uso depende delas: o login voltou a ser o da 0.371.0.
ALTER TABLE tenant_store_settings
  DROP COLUMN IF EXISTS login_bg_image_id,
  DROP COLUMN IF EXISTS login_bg_tall_image_id,
  DROP COLUMN IF EXISTS login_mascots,
  DROP COLUMN IF EXISTS login_title,
  DROP COLUMN IF EXISTS login_text,
  DROP COLUMN IF EXISTS menu_login_title,
  DROP COLUMN IF EXISTS menu_login_text;
