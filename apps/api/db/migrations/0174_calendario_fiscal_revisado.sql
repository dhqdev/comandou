-- Calendário fiscal revisado (revisão do emissor de 09/12/2026). Só corrige linhas que já existem
-- (as da leitura diária só mudam onde ela já as criou). updated_by = 'admin' segura as datas: a
-- leitura diária não troca data corrigida no painel.

-- Inutilização em AC, BA e SP: desde 01/11/2026 não precisa mais (Ajustes SINIEF 38 e 40/2026) e
-- em 11/11/2026 a SEFAZ desligou o serviço (NT 2023.002 v1.02). O calendário dizia 01/11.
UPDATE platform_fiscal_calendar
   SET production_at = '2026-11-11',
       what_changes = 'Desde 01/11/2026 o número pulado não precisa mais ser inutilizado nesses estados (Ajustes SINIEF 38 e 40/2026) e em 11/11/2026 a SEFAZ desligou o serviço (NT 2023.002 v1.02): o pedido de inutilização volta 404 ou rejeição 998.',
       comandou_change = 'O emissor não tenta inutilizar nesses estados (número pulado fica registrado).',
       source_url = 'https://www.sefaz.ba.gov.br/info-sefaz/fim-da-exigencia-de-inutilizacao-de-numeros-da-nf-e-e-da-nfc-e/',
       updated_by = 'admin',
       updated_at = now()
 WHERE code = 'Inutilização';

-- Eventos novos da reforma (NT 2026.011): são do crédito do IBS/CBS entre empresas (quem compra,
-- nota de débito, estorno de crédito). A venda do restaurante ao consumidor não usa nenhum.
UPDATE platform_fiscal_calendar
   SET status = 'nao_afeta',
       comandou_change = 'Os eventos novos são do crédito do IBS/CBS entre empresas (confirmar valores de nota de débito, estornar crédito, informar pagamento para liberar crédito). A NFC-e e a NF-e de venda do restaurante não usam nenhum deles. Volta para "precisa mudar" se o Comandou passar a registrar eventos de compra ou de crédito.',
       updated_by = 'admin',
       updated_at = now()
 WHERE code = 'NT 2026.011';

-- NT 2025.002 (a nota técnica do IBS/CBS, versão 1.60): a leitura diária criou como se fosse só o
-- campo de valor líquido, que é da NT 2026.008 (campos opcionais por enquanto).
UPDATE platform_fiscal_calendar
   SET title = 'IBS/CBS na NF-e e NFC-e (versão 1.60)',
       what_changes = 'Versão nova da nota técnica do IBS/CBS, junto com o pacote de schemas 010i. Traz os campos de valor líquido da NT 2026.008, opcionais por enquanto.',
       comandou_change = 'O emissor já monta o grupo IBS/CBS dos itens (validado no pacote 010h). Os campos de valor líquido são opcionais: nada a fazer agora; entram quando o pacote 010i entrar nos testes.',
       status = 'acompanhando',
       updated_by = 'admin',
       updated_at = now()
 WHERE code = 'NT 2025.002';

-- Valor líquido do produto (NT 2026.008 v1.02) e vinculação de pagamento (NT 2026.006): produção
-- confirmada para 14/12/2026; a leitura diária não gravou porque a página não escrevia a data.
UPDATE platform_fiscal_calendar
   SET production_at = COALESCE(production_at, '2026-12-14'),
       comandou_change = 'Campos novos opcionais (valor líquido unitário, do produto e total dos itens, sem os tributos). A nota do Comandou continua válida sem eles: nada a fazer agora.',
       source_url = COALESCE(source_url, 'https://inventti.com.br/reforma-tributaria-nt-2026-008-v1-02-confirma-producao-do-valor-liquido-na-nf-e-e-nfc-e-em-14-12-2026/'),
       updated_by = 'admin',
       updated_at = now()
 WHERE code = 'NT 2026.008';

UPDATE platform_fiscal_calendar
   SET production_at = COALESCE(production_at, '2026-12-14'),
       updated_by = 'admin',
       updated_at = now()
 WHERE code = 'NT 2026.006';

-- Pacote 010i: o que falta de verdade é trocar os arquivos de teste.
UPDATE platform_fiscal_calendar
   SET comandou_change = 'Falta trocar os schemas de teste (apps/api/test/fixtures/nfe-xsd) pelo pacote 010i, baixado do Portal SVRS: o servidor de construção do Comandou não abre o portal. Os campos novos do pacote são opcionais, então as notas de hoje devem seguir válidas; os testes confirmam quando o pacote entrar.',
       updated_by = 'admin',
       updated_at = now()
 WHERE code = 'PL_010i';

-- Simples Nacional (NT 2026.005): o que o emissor manda de verdade.
UPDATE platform_fiscal_calendar
   SET comandou_change = 'O emissor manda o cAtivSN 01 (revenda e produção própria, Anexo I: o caso do restaurante) em cada item, em homologação sempre e em produção a partir desta data. O tpRegimeIBSCBS e o grupo gTribSN só valem para quem optou pelo regime regular do IBS/CBS, opção que o cadastro do restaurante ainda não tem.',
       updated_by = 'admin',
       updated_at = now()
 WHERE code = 'NT 2026.005';
