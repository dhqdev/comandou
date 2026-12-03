-- 0143: foto grande reduzida (1080 px).
--
-- O post do item no Início e a foto grande da tela do item baixavam a original (até 1600 px,
-- ~150–400 KB) para uma tela de celular de ~400 px. Agora pedem a versão de 1080 px (WebP), bem
-- mais leve e ainda nítida em tela de alta densidade. A original continua no zoom.
-- Somente amplia o CHECK (nenhuma linha existente muda).

ALTER TABLE media_thumbs DROP CONSTRAINT IF EXISTS media_thumbs_width_check;
ALTER TABLE media_thumbs ADD CONSTRAINT media_thumbs_width_check CHECK (width IN (320, 640, 1080));
