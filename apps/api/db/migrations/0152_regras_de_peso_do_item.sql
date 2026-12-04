-- 0152: regras de peso por item no cardápio online (pedido do David, 04/12: bolo por peso como no
-- sistema de um amigo). O cliente escolhe um tamanho pronto ("1 kg (até 10 fatias)") e, se o item
-- deixar, digita outro peso dentro do mínimo, do máximo e do passo. null = regra padrão (100 g a
-- 5 kg, de 50 em 50 g). O formato é conferido na API (`weightRules` em @comandou/shared).
-- Somente aditiva.

ALTER TABLE products
  ADD COLUMN weight_rules jsonb CHECK (weight_rules IS NULL OR jsonb_typeof(weight_rules) = 'object');
