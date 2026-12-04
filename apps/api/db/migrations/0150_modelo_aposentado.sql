-- 0150: o OpenRouter tirou o Gemini 2.5 Flash do ar (dezembro de 2026) e a criação do restaurante
-- pelo site parou de responder ("Escrevendo…" e depois erro, pedido do David em 04/12). Troca o
-- modelo salvo pelo de hoje, o Gemini 3.5 Flash Lite, no site com IA e na leitura do cardápio.
-- Desde a 0.324 as chamadas também levam modelos de reserva, então um modelo que sair do ar de novo
-- não derruba a criação.

UPDATE platform_site_ai_settings SET model = 'google/gemini-3.5-flash-lite'
 WHERE model = 'google/gemini-2.5-flash';
ALTER TABLE platform_site_ai_settings ALTER COLUMN model SET DEFAULT 'google/gemini-3.5-flash-lite';

UPDATE platform_ai_settings SET import_model = 'google/gemini-3.5-flash-lite'
 WHERE import_model = 'google/gemini-2.5-flash';
UPDATE platform_ai_settings SET model = 'google/gemini-3.5-flash-lite'
 WHERE model = 'google/gemini-2.5-flash';
UPDATE platform_ai_settings SET whatsapp_model = 'google/gemini-3.5-flash-lite'
 WHERE whatsapp_model = 'google/gemini-2.5-flash';
ALTER TABLE platform_ai_settings ALTER COLUMN import_model SET DEFAULT 'google/gemini-3.5-flash-lite';
