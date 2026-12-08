-- 0169: tela de entrada do restaurante (0.372): a foto de fundo do login do sistema e do login
-- do cardápio, os personagens 3D e as frases.
--
-- login_bg_image_id: foto deitada (computador e tablet deitado). Sem ela, a cena padrão.
-- login_bg_tall_image_id: foto em pé (celular). Sem ela, vale a deitada recortada no meio.
-- login_mascots: mostra os personagens 3D (Touco, a cloche, a batata e o hambúrguer).
-- login_title/login_text: frase do login do sistema (o fim vai na cor da loja).
-- menu_login_title/menu_login_text: frase do login do cardápio (cliente).
-- Somente aditiva.

ALTER TABLE tenant_store_settings
  ADD COLUMN login_bg_image_id      uuid,
  ADD COLUMN login_bg_tall_image_id uuid,
  ADD COLUMN login_mascots          boolean NOT NULL DEFAULT true,
  ADD COLUMN login_title            text CHECK (char_length(login_title) <= 60),
  ADD COLUMN login_text             text CHECK (char_length(login_text) <= 140),
  ADD COLUMN menu_login_title       text CHECK (char_length(menu_login_title) <= 60),
  ADD COLUMN menu_login_text        text CHECK (char_length(menu_login_text) <= 140),
  ADD FOREIGN KEY (tenant_id, login_bg_image_id) REFERENCES media(tenant_id, id)
    ON DELETE SET NULL (login_bg_image_id),
  ADD FOREIGN KEY (tenant_id, login_bg_tall_image_id) REFERENCES media(tenant_id, id)
    ON DELETE SET NULL (login_bg_tall_image_id);
