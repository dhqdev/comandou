# Emissor fiscal do Comandou

Guia completo do emissor de notas do próprio Comandou: a NFC-e (modelo 65, o cupom do caixa) e a
NF-e (modelo 55, a nota com destinatário) saem **direto para a SEFAZ do estado**, sem passar pela
Focus NFe. A Focus continua como está: quem emite por ela segue igual, e o restaurante só muda de
emissor quando o Super Admin trocar.

> **Situação hoje:** tudo pronto e testado contra a **SEFAZ simulada**. Nenhuma nota de verdade
> saiu ainda pelo emissor do Comandou: falta o que está em [Pendências](#pendências) (o principal
> é o CNPJ do Comandou e um restaurante parceiro com certificado para a homologação).

Guias vizinhos: [fiscal-guia.md](fiscal-guia.md) (a nota fiscal no Comandou como um todo, a Focus,
o cupom, os modelos de impressão), [tools/focus-simulada/README.md](../tools/focus-simulada/README.md)
(Focus e SEFAZ simuladas), [security.md](security.md) e [lgpd.md](lgpd.md).

## Índice

1. [Como funciona](#como-funciona)
2. [Cada peça e arquivo](#cada-peça-e-arquivo)
3. [Como ligar um restaurante](#como-ligar-um-restaurante)
4. [Como testar sem CNPJ](#como-testar-sem-cnpj)
5. [Como homologar com CNPJ real](#como-homologar-com-cnpj-real)
6. [Os 27 estados](#os-27-estados)
7. [Erros da SEFAZ e o que fazer](#erros-da-sefaz-e-o-que-fazer)
8. [Super Admin › Emissor fiscal](#super-admin--emissor-fiscal)
9. [Leitura diária e Pergunte à IA](#leitura-diária-e-pergunte-à-ia)
10. [Segurança](#segurança)
11. [LGPD: o Comandou passa a transmitir à SEFAZ](#lgpd-o-comandou-passa-a-transmitir-à-sefaz)
12. [Variáveis do servidor](#variáveis-do-servidor)
13. [Etapas entregues](#etapas-entregues)
14. [Pendências](#pendências)

## Como funciona

**Duas estradas, uma tela.** O caixa, o PDV, a comanda, a fila de notas, o cupom com QR Code, o
e-mail, o cancelamento, a carta de correção e a inutilização são os mesmos para os dois emissores.
O que muda é por onde a nota sai. Cada nota guarda a estrada dela (`fiscal_documents.provider`:
`focus` ou `comandou`), escolhida na hora em que nasce pela configuração do restaurante
(`tenant_fiscal_settings.provider_nfce` e `provider_nfe`), que só o Super Admin troca.

O caminho de uma NFC-e pelo emissor do Comandou:

1. **Venda paga** no caixa (ou "Emitir" na nota). O `FiscalService` monta a nota com as mesmas
   regras de sempre (`composeNote`: padrões fiscais, CFOP, CST/CSOSN, IBS/CBS, pagamentos,
   intermediador do iFood) e vê que o restaurante está no emissor do Comandou.
2. **Número e chave** saem da numeração própria (`guarda.ts`): série do restaurante (padrão 2),
   uma sequência por restaurante, modelo, ambiente e série, pega dentro da mesma transação que
   grava a nota. A chave de acesso de 44 posições é montada em `chave.ts` (aceita CNPJ com letras).
3. **XML 4.00** montado em `nfe-xml.ts` a partir do mesmo JSON que iria para a Focus, com o grupo do
   responsável técnico (o Comandou) e, onde o estado exige, o CSRT.
4. **Assinatura** com o certificado A1 do restaurante (`assinatura.ts`): o `.pfx` e a senha são
   abertos só na memória, naquele instante, e nunca gravados abertos.
5. **QR Code** (`qrcode.ts`): a **versão 3**, sem CSC, em homologação e em produção nos 27
   estados (NT 2025.001); a versão 2, com o CSC, só na contingência off-line. O CSC só é
   preciso para a nota sem internet. A aba Estados mostra a versão de cada ambiente.
   **NFC-e de entrega** (delivery, `indPres` 4): leva o CPF ou CNPJ e o endereço do cliente
   (rua, número, bairro, cidade e CEP), senão a SEFAZ recusa (788/1004); a nota diz o que falta.
   Também leva o **transportador** (o próprio restaurante, com frete `modFrete` 3, "transporte
   próprio por conta do remetente"), senão a SEFAZ recusa (786); balcão e mesa saem sem
   transportador e com frete 9, "sem ocorrência" (754 e 753). Regra conferida no validador do ACBr.
   **NF-e de devolução e de ajuste** saem com a forma de pagamento "90 - Sem pagamento" e valor
   zero (871).
6. **Envio** (`soap.ts` + `transporte.ts`): SOAP 1.2 com o certificado na conexão (TLS mútuo),
   um lote síncrono de uma nota (`indSinc=1`), até 20 segundos, para o endereço do estado
   (tabela `sefaz-enderecos.ts`, gerada do nfephp). Nunca desliga a conferência do certificado da
   SEFAZ.
7. **Resposta** (`retorno.ts` + `sefazOutcome` do shared):
   - **autorizada (100/150):** guarda o XML com o protocolo em `fiscal_xml` (compactado, com
     SHA-256, por 5 anos), imprime o cupom e manda o e-mail com o XML;
   - **recusada:** mostra o motivo em português (`explainFiscalError`) e o número volta para a
     próxima nota se a SEFAZ não o registrou;
   - **não respondeu:** consulta a chave antes de reenviar (nunca duas notas com o mesmo número).
     Se a SEFAZ já tem a nota, o emissor guarda a versão assinada que ela autorizou: o resumo
     (`digVal`) do protocolo diz qual, porque um reenvio com a mesma chave sai com outra hora e
     outra assinatura (`versaoAutorizada`, a mesma conferência do ACBr);
   - **SEFAZ parada ou fora do ar (108/109 ou sem conexão):** a NFC-e sai em **contingência
     off-line** com o mesmo número (precisa do CSC; Santa Catarina não aceita, rejeição 712) e é transmitida
     sozinha quando a SEFAZ volta, em até 24 horas; a NF-e vai pela SEFAZ de reserva (SVC);
   - **consumo indevido (656):** para de enviar daquele restaurante por 1 hora.
8. **Varredura** (`FISCAL_SWEEP_INTERVAL_SECONDS`, a cada 5 minutos): transmite a contingência,
   resolve número perdido (`fiscal_key_checks`) e reenfileira o que ficou para trás.

Cancelamento (110111), cancelamento por substituição (110112), carta de correção (110110, só NF-e)
e inutilização usam o mesmo caminho (`mensagens.ts`). Na Bahia, em São Paulo e no Acre o número
pulado não precisa mais ser inutilizado desde 01/11/2026 (Ajustes SINIEF 38 e 40/2026) e a SEFAZ
desligou o serviço em 11/11/2026: o número fica registrado e o Comandou não tenta inutilizar.

**Datas nunca fixas no código.** Regra que começa num dia (ex.: os campos do Simples da
NT 2026.005, em produção a partir de 14/12/2026) é lida do **calendário fiscal**
(`platform_fiscal_calendar`, linha com `emitter_key`) pelo `EmissorDaPlataforma.dataDeProducao`.
Mudou a data em Super Admin › Emissor fiscal › Atualizações, o emissor segue em até 1 minuto.

## Cada peça e arquivo

### API: o emissor (`apps/api/src/fiscal/emissor/`)

| Arquivo | O que faz |
| --- | --- |
| `emissor.service.ts` | `EmissorProprioService`: emitir, consultar, cancelar, carta de correção, inutilizar, transmitir a contingência, conferir chaves perdidas, consultar o status da SEFAZ e, como destinatário, buscar as notas recebidas (`distribuicao`) e manifestar (`manifestar`) no Ambiente Nacional. |
| `chave.ts` | Chave de acesso (44 posições, dígito verificador, CNPJ com letras) e o código aleatório da nota. |
| `nfe-xml.ts` | XML 4.00 da NFC-e e da NF-e: emitente, destinatário, itens, ICMS, PIS, COFINS, IPI, IBS/CBS, totais, pagamento, intermediador, responsável técnico e CSRT. Em homologação, o texto obrigatório de "sem valor fiscal". |
| `xml.ts` / `formatos.ts` | Montagem segura do XML (escape) e formatos de número e data. |
| `assinatura.ts` | Abre o `.pfx` (também os antigos em 3DES) na memória e assina (XMLDSig, RSA-SHA1). |
| `qrcode.ts` / `nfe.ts` | QR Code na versão do estado (v3, ou v2 com CSC) e v2 com CSC na contingência; lote síncrono e o `nfeProc` para guardar. |
| `mensagens.ts` | Consulta, status do serviço, cancelamento, substituição, carta de correção e inutilização. |
| `distribuicao.ts` | Notas recebidas sem a Focus (0.384): pedido da Distribuição de DF-e (`distDFeInt`, pelo último NSU ou pela chave), leitura do lote compactado (`lerDistribuicao`, `lerDocumento`: resumo, nota completa, cancelamento e carta de correção do fornecedor) e a manifestação do destinatário assinada (`manifestacaoAssinada`: ciência 210210, confirmação 210200, desconhecimento 210220, operação não realizada 210240, órgão 91). |
| `soap.ts` / `transporte.ts` | SOAP 1.2 (a Distribuição de DF-e, versão 1.01, leva o `nfeDadosMsg` dentro do `nfeDistDFeInteresse`) e a conexão com TLS mútuo; separa "não chegou" de "chegou e não respondeu" e diz o motivo da conexão que falhou (`common/net-problem.ts`). |
| `icp-brasil.ts` + `apps/api/assets/fiscal/icp-brasil.pem` | Cadeia da ICP-Brasil que vai junto com o Comandou (raízes v5, v10, v11, v12 e as autoridades SSL do SERPRO, Soluti e Certisign), somada às autoridades de sempre só na conexão com a SEFAZ e na leitura das páginas oficiais. Só vale o certificado cuja impressão digital está na lista do código (o teste confere). |
| `retorno.ts` | Lê a resposta (cStat, motivo, protocolo). |
| `contingencia.ts` | NFC-e off-line (tpEmis 9) e NF-e pela SVC (tpEmis 6/7); o que fazer quando não há resposta. |
| `guarda.ts` | Numeração própria com trava no banco e a guarda do XML por 5 anos (`fiscal_xml`). |
| `segredos.ts` | Contextos de cifra do certificado, da senha, do CSC e do CSRT (com o restaurante dentro). |
| `pendencias.ts` | O que falta para o restaurante emitir (a mesma regra na tela, na troca e antes de criar a nota). |
| `plataforma.ts` | `EmissorDaPlataforma`: configuração do Super Admin (ligado, emissor padrão, série, responsável técnico, CSRT) e as datas do calendário, com 1 minuto de cache. |
| `sefaz-status.service.ts` | Consulta a situação da SEFAZ de cada estado em uso (a cada 5 minutos). |

### API: o resto

| Onde | O que faz |
| --- | --- |
| `fiscal/fiscal.service.ts` | Decide a estrada pela coluna `provider` da nota e chama a Focus ou o emissor do Comandou. |
| `fiscal/fiscal-own.service.ts` | Rotas do restaurante `fiscal/own/*`: empresa, código IBGE, certificado e CSC. |
| `fiscal/fiscal-extra.service.ts` | Inutilizações (série do emissor do Comandou), notas recebidas e manifestação (direto na SEFAZ quando o restaurante tem o certificado no Comandou e emite por ele, ou não tem token da Focus: `viaSefaz`) e a busca de NCM. |
| `fiscal/danfe/` | DANFE em PDF da NF-e (0.384), montado do XML com o protocolo: `danfe-dados.ts` lê o nfeProc, `danfe-pdf.ts` desenha no leiaute do Anexo II do MOC (A4, canhoto, várias folhas, tarjas SEM VALOR FISCAL e CANCELADA) e `code128.ts` faz o código de barras da chave (também com letras). Rota `GET fiscal/documents/:id/danfe`, anexo no e-mail da NF-e e o PDF das notas recebidas. |
| `fiscal/ncm.service.ts` + `ncm-tabela.ts` | Tabela NCM oficial guardada no banco da plataforma (`platform_ncm`), baixada do Siscomex (`NCM_TABLE_URL`) na primeira busca e renovada a cada 30 dias; a descrição de cada NCM leva a da posição e dos níveis de cima. |
| `cnpj/cnpj.service.ts` | Consulta de CNPJ: CNPJá comercial, CNPJá aberto e, se os dois falharem, a BrasilAPI (0.384, `fromBrasilApi` no shared). A Focus só por último, com o Token Master. |
| `platform/platform-fiscal.service.ts` + `platform-fiscal.controller.ts` | Super Admin: configuração e troca de emissor por restaurante. |
| `platform/platform-fiscal-panel.service.ts` + `fiscal-panel.ts` | O painel (Visão geral, Restaurantes, Recusas, Estados, Certificados, calendário). |
| `platform/fiscal-ai/` | Leitura diária das 7h e Pergunte à IA ([abaixo](#leitura-diária-e-pergunte-à-ia)). As páginas oficiais são lidas por `source-reader.ts` (`readOfficialPage`: `safeFetch` com a cadeia da ICP-Brasil e o motivo de cada falha). |
| `platform-whatsapp/admin-checks.service.ts` | Avisos urgentes do emissor no WhatsApp do Super Admin (`fiscalIssues`). |
| `assets/ai/emissor/*.md` | O que a IA do emissor faz (leitura diária e Pergunte à IA). |

### Regras comuns (`packages/shared/src/`)

| Arquivo | O que tem |
| --- | --- |
| `sefaz-estados.ts` | Os 27 estados: código, quem autoriza, regras com fonte e data em que foram conferidas (`regrasDoEstado`, `resumoDosEstados`). |
| `sefaz-enderecos.ts` | Endereços de cada serviço por autorizador e ambiente, QR Code e consulta pela chave. Gerado da tabela do nfephp por `node tools/sefaz-estados/gerar.mjs` (não edite à mão; o teste confere). |
| `fiscal.ts` | CNPJ com letras, `explainFiscalError` (o que cada recusa quer dizer) e `sefazOutcome` (o que o emissor faz com cada código). |

### Telas

| Tela | Arquivo |
| --- | --- |
| Restaurante › Fiscal › Configuração › **Emissor do Comandou** | `apps/web/src/pages/fiscal/OwnEmitterTab.tsx` |
| Super Admin › **Emissor fiscal** (Visão geral, Restaurantes, Recusas, Estados, Certificados, Atualizações, Pergunte à IA, Configuração) | `apps/web/src/platform/fiscal/` |
| Super Admin › restaurante › aba **Nota fiscal** (troca de emissor) | `apps/web/src/platform/fiscal/EmitterSwitch.tsx` |

### SEFAZ simulada e testes

| Onde | O que é |
| --- | --- |
| `tools/focus-simulada/sefaz.mjs` | A SEFAZ simulada: recebe o SOAP assinado, confere assinatura, chave e ambiente, e responde com códigos de verdade. Também é o Ambiente Nacional (`/sefaz/AN/...`): notas de fornecedor postas com `addReceived`, a nota completa depois da ciência, o cancelamento do fornecedor (`cancelReceived`) e a espera de 1 hora depois do "nenhum documento" (137 → 656; `dfeWaitMs`). |
| `apps/api/test/fixtures/nfe-xsd/` | Schemas oficiais (XSD) para validar cada nota nos testes (`xmllint`). |
| `apps/api/test/emissor-apoio.ts` / `emissor-notas.ts` | Certificado de teste gerado na hora, conferência da assinatura (`xmlsec1`) e notas de exemplo (balcão, mesa, delivery com CPF e endereço, desconto, taxa de serviço, vários pagamentos, iFood, Simples e regime normal, IBS/CBS). |
| `apps/api/src/fiscal/emissor/*.test.ts` | Chave, XML contra o XSD, assinatura, QR Code, mensagens, retorno, transporte, contingência e a Distribuição de DF-e e a manifestação contra o XSD (`distribuicao.test.ts`). |
| `apps/api/src/fiscal/danfe/danfe.test.ts` | DANFE: código de barras, leitura do XML, folhas, tarjas e o texto do PDF (`pdftotext`, quando há). |
| `apps/api/src/fiscal/ncm-tabela.test.ts` + `test/ncm.e2e.test.ts` | Tabela NCM: leitura do JSON do Siscomex e o download por um servidor falso (arquivo errado não apaga a tabela guardada). |
| `apps/api/test/emissor-proprio.e2e.test.ts` | Venda → NFC-e → SEFAZ simulada → autorizada → cupom com QR → cancelamento; SEFAZ fora → contingência → transmitida depois; recusa, sem resposta, inutilização; NF-e com o DANFE em PDF na tela e no e-mail; notas recebidas direto da SEFAZ (busca, ciência, XML e PDF, cancelamento do fornecedor, espera de 1 hora). |
| `apps/api/test/emissor-guarda.e2e.test.ts` | Numeração e guarda do XML. |
| `apps/api/test/emissor-troca.e2e.test.ts` | Troca de emissor pelo Super Admin, bloqueios e Desfazer. |
| `apps/api/test/emissor-painel.e2e.test.ts` | O painel do Super Admin contra a SEFAZ simulada. |
| `apps/api/test/emissor-ia.e2e.test.ts` | Leitura diária e Pergunte à IA (páginas e IA falsas). |
| `apps/api/test/fiscal.e2e.test.ts` | Restaurante na Focus: os testes de antes do emissor, sem nenhuma mudança. |

### Banco (migrações, todas aditivas)

| Migração | O que criou |
| --- | --- |
| 0164 | CNPJ com letras |
| 0167 | Numeração própria (`fiscal_numbering`, `fiscal_number_pool`) e a guarda do XML (`fiscal_xml`) |
| 0168 | Estrada de cada nota (`fiscal_documents.provider`) e a escolha do restaurante (`provider_nfce`/`provider_nfe`, travadas para o restaurante) |
| 0171 | Configuração da plataforma (`platform_fiscal_emitter`, `platform_fiscal_csrt`) e a série do restaurante (`own_series`) |
| 0172 | Situação da SEFAZ (`platform_sefaz_status`), calendário fiscal (`platform_fiscal_calendar`) e avisos de certificado |
| 0173 | Leitura diária (`platform_fiscal_sources`, `platform_fiscal_dailies`), perguntas (`platform_fiscal_questions`) e chamados sem restaurante |
| 0174 | Calendário fiscal revisado (datas e fontes conferidas, a AIA da reforma tributária) |
| 0175 | Conversas do Pergunte à IA (`platform_fiscal_chats`, `platform_fiscal_questions.chat_id`; pergunta de até 1500 letras) |
| 0177 | Notas recebidas pela SEFAZ: `fiscal_received.source`, `nsu`, `xml_gz`, `manifest_protocol`, `manifest_xml_gz` e, em `tenant_fiscal_settings`, `received_nsu`, `received_nsu_key` (ambiente:CNPJ) e `received_next_at` (a espera de 1 hora) |
| 0178 | Tabela NCM oficial (`platform_ncm`, `platform_ncm_meta`) |

## Como ligar um restaurante

1. **Super Admin › Emissor fiscal › Configuração:** ligue o emissor do Comandou e confira a série
   (padrão 2; precisa ser diferente da que o restaurante usa na Focus) e o **responsável técnico**
   (CNPJ, contato, e-mail e telefone do Comandou; obrigatório em AL, AM, MS, PE, PR, SC e TO).
   No Paraná, cadastre também o **CSRT**.
2. **O restaurante**, em Fiscal › Configuração › **Emissor do Comandou**, preenche:
   - os dados da empresa (razão social, inscrição estadual, endereço, regime);
   - o código IBGE do município (pelo CEP);
   - o **certificado A1** (`.pfx`) e a senha: o Comandou confere senha, CNPJ e validade na hora e
     guarda cifrado;
   - o **CSC** da NFC-e (id e código), um por ambiente. Sem ele a nota sai, mas não em contingência.
   A tela mostra o que ainda falta (mesma lista que a troca confere).
3. **Super Admin › Restaurantes › o restaurante › aba Nota fiscal:** troque a NFC-e (e, se quiser,
   a NF-e) para o emissor do Comandou. A janela mostra o que muda ("As próximas NFC-e saem pelo
   emissor do Comandou, série 2, começando no número 1") e recusa quando há nota em envio ou em
   contingência, quando falta algo, quando a série é a mesma da Focus ou quando o estado exige
   responsável técnico ou CSRT ainda não cadastrado. A troca vai para o histórico do painel e tem
   **Desfazer**.
4. **Primeira nota:** faça uma venda de teste em **homologação** (ambiente de testes da SEFAZ) e
   confira em Super Admin › Emissor fiscal › Visão geral. As notas que já existiam terminam pelo
   emissor delas.

Restaurante novo pode nascer direto no emissor do Comandou: em Configuração, "Emissor dos
restaurantes novos" (vale só para quem ainda não tem nenhuma nota).

## Como testar sem CNPJ

Tudo roda contra a **SEFAZ simulada**, que responde como a SEFAZ de verdade, sem CNPJ, sem
certificado oficial e sem internet.

```bash
# 1. a simulada (Focus e SEFAZ no mesmo servidor, painel em http://localhost:4010)
node tools/focus-simulada/server.mjs
# ou, com Docker: docker compose --profile fiscal up -d

# 2. a API apontando para ela (no .env da API; a API recusa esta variável em produção)
SEFAZ_SIMULADA_URL=http://localhost:4010          # emissor do Comandou
FOCUS_NFE_URL_HOMOLOGACAO=http://localhost:4010   # opcional: os restaurantes que seguem na Focus
```

3. No restaurante de teste, preencha a aba Emissor do Comandou com **qualquer certificado `.pfx`
   que tenha o CNPJ do restaurante** e um CSC qualquer. Um certificado de teste sai com dois
   comandos (os testes automáticos geram o deles na hora, pelo `pfxDeTeste` de
   `apps/api/test/emissor-apoio.ts`):

   ```bash
   openssl req -x509 -newkey rsa:2048 -nodes -days 365 -keyout teste.key -out teste.crt \
     -subj "/CN=RESTAURANTE TESTE:12345678000195/C=BR"
   openssl pkcs12 -export -inkey teste.key -in teste.crt -out teste.pfx -passout pass:senha-teste
   ```

4. No Super Admin, ligue o emissor e troque o restaurante.
5. No painel da simulada (`localhost:4010`), escolha o que a SEFAZ faz: autorizar na hora, não
   responder, recusar (NCM 778 ou CPF 237), parada (108, contingência), consumo indevido (656),
   fora do ar ou serviço desativado. Os centavos do total também escolhem (tabela no
   [README da simulada](../tools/focus-simulada/README.md)).

Testes automáticos (rodam no CI a cada envio para a `main`):

```bash
cd apps/api
npx vitest run src/fiscal/emissor            # chave, XML contra o XSD, assinatura, QR, SOAP, retorno
npx vitest run test/emissor-proprio.e2e.test.ts test/emissor-troca.e2e.test.ts \
  test/emissor-painel.e2e.test.ts test/emissor-ia.e2e.test.ts test/fiscal.e2e.test.ts
node --test tools/focus-simulada/*.test.mjs  # a simulada (na raiz do repositório)
```

Os testes de XML precisam do `xmllint` e do `xmlsec1` (`apt-get install libxml2-utils xmlsec1`;
o CI instala os dois).

## Como homologar com CNPJ real

**Homologação** é o ambiente de testes da SEFAZ: a nota é de verdade para o sistema do estado, mas
sem valor fiscal. É a passagem obrigatória antes de produção. Roteiro:

### O que precisa estar pronto

1. **CNPJ do Comandou** cadastrado em Super Admin › Emissor fiscal › Configuração como
   responsável técnico (CNPJ, nome do contato, e-mail e telefone).
2. **Um restaurante parceiro** com CNPJ ativo, inscrição estadual ativa no estado, certificado
   **A1** (e-CNPJ) válido e regime tributário conhecido (com o contador dele).
3. **Credenciamento do restaurante como emissor de NFC-e** na SEFAZ do estado (no portal da
   SEFAZ, com o certificado do restaurante). Em alguns estados é automático para quem tem IE ativa;
   em outros é um pedido no portal. Confirme no portal do estado escolhido.
4. **CSC de homologação** (e depois o de produção) gerado no portal da SEFAZ do estado; nos
   estados marcados "CSC pelo serviço" na [tabela](#os-27-estados) ele também sai pelo serviço
   CscNFCe.
5. **Paraná:** o Comandou precisa estar cadastrado como responsável técnico na SEFAZ-PR e ter o
   **CSRT** (id e código) cadastrado em Configuração. Sem ele a SEFAZ-PR recusa a nota.
6. Servidor de produção com a `INTEGRATIONS_KEY`. A cadeia da ICP-Brasil, que várias SEFAZ usam
   no servidor delas, já vai junto com o Comandou (0.380); o `SEFAZ_CA_FILE` só é preciso se uma
   SEFAZ trocar para uma autoridade nova antes da próxima versão.

### Passo a passo da homologação

1. Restaurante em **homologação** (Fiscal › Configuração), dados e certificado preenchidos, CSC de
   homologação salvo.
2. Super Admin troca a NFC-e do restaurante para o emissor do Comandou.
3. Em **Emissor fiscal › Estados**, toque em **Conferir agora**: a SEFAZ do estado tem de aparecer
   "no ar" (isso já prova certificado, conexão e endereço).
4. Faça as vendas de teste, uma de cada: balcão, mesa, delivery com CPF e endereço, desconto, taxa
   de serviço, dois pagamentos, pedido do iFood (intermediador). Todas precisam voltar
   **autorizadas** (o primeiro item sai com "NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM
   VALOR FISCAL", como a regra pede).
5. Leia o QR Code do cupom com o celular: tem de abrir a consulta da SEFAZ do estado.
6. Cancele uma nota dentro de 30 minutos (com justificativa de 15 letras ou mais).
7. Contingência: com a internet do servidor cortada para a SEFAZ (ou o modo "fora do ar" se for
   possível simular), emita uma NFC-e: sai em contingência; ao voltar, é transmitida sozinha.
   (Não vale em SC.)
8. Inutilize um número pulado (onde o estado tem o serviço; AC, BA e SP não têm).
9. NF-e (se o restaurante usa): emita uma, faça uma carta de correção e cancele.
10. Confira em **Recusas** se sobrou alguma recusa sem explicação. Se sobrar, ela vira chamado.

Passou tudo, troque o restaurante para **produção**, salve o CSC de produção e acompanhe as
primeiras notas na Visão geral.

### O que muda por estado

| Estado | Atenção na homologação |
| --- | --- |
| **PR** | Responsável técnico **e CSRT** obrigatórios (sem o CSRT, recusa). NF-e cancela em até 7 dias. |
| **AL, AM, MS, PE, SC, TO** | Responsável técnico obrigatório (o CNPJ do Comandou tem de estar na Configuração). |
| **SC** | Sem contingência off-line da NFC-e (rejeição 712): com a SEFAZ fora, a nota espera e sai quando ela voltar. |
| **AC, BA, SP** | Número pulado não precisa ser inutilizado desde 01/11/2026 e o serviço saiu do ar em 11/11/2026: o número fica registrado, sem inutilizar. |
| **MT** | NF-e cancela só até 8 horas. |
| **RS, PR** | NF-e cancela em até 7 dias; **RO** 30 dias; **PI** 60 dias. |
| **AM, GO** | O CSC também sai pelo serviço CscNFCe, com o certificado do restaurante. |
| Todos | NFC-e cancela em até 30 minutos. Regras marcadas "a conferir" em Emissor fiscal › Estados precisam ser confirmadas com o contador do estado escolhido (substituição, prazo de inutilização, CSC de homologação separado). |

## Os 27 estados

Gerada de `packages/shared/src/sefaz-estados.ts` (a mesma tabela que o emissor usa e que a aba
Estados mostra, com a fonte e a data de cada regra). "SVRS"/"SVAN" = o estado usa a SEFAZ virtual;
"SVCAN"/"SVCRS" = a SEFAZ de reserva da NF-e quando a do estado cai.

| UF | Estado | NFC-e autorizada por | NF-e autorizada por | Contingência da NF-e | Cancelar NFC-e | Cancelar NF-e | Inutilização | Responsável técnico | CSRT | NFC-e off-line | CSC pelo serviço |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AC | Acre | SVRS | SVRS | SVCAN | 30 min | 24 h | **não tem** | aceito | não | sim, 24 h | não |
| AL | Alagoas | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | **exigido** | não | sim, 24 h | não |
| AM | Amazonas | AM | AM | SVCRS | 30 min | 24 h | tem | **exigido** | não | sim, 24 h | sim |
| AP | Amapá | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| BA | Bahia | SVRS | BA | SVCRS | 30 min | 24 h | **não tem** | aceito | não | sim, 24 h | não |
| CE | Ceará | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| DF | Distrito Federal | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| ES | Espírito Santo | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| GO | Goiás | GO | GO | SVCRS | 30 min | 24 h | tem | aceito | não | sim, 24 h | sim |
| MA | Maranhão | SVRS | SVAN | SVCRS | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| MG | Minas Gerais | MG | MG | SVCAN | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| MS | Mato Grosso do Sul | MS | MS | SVCRS | 30 min | 24 h | tem | **exigido** | não | sim, 24 h | não |
| MT | Mato Grosso | MT | MT | SVCRS | 30 min | 8 h | tem | aceito | não | sim, 24 h | não |
| PA | Pará | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| PB | Paraíba | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| PE | Pernambuco | SVRS | PE | SVCRS | 30 min | 24 h | tem | **exigido** | não | sim, 24 h | não |
| PI | Piauí | SVRS | SVRS | SVCAN | 30 min | 60 dias | tem | aceito | não | sim, 24 h | não |
| PR | Paraná | PR | PR | SVCRS | 30 min | 7 dias | tem | **exigido** | **exigido** | sim, 24 h | não |
| RJ | Rio de Janeiro | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| RN | Rio Grande do Norte | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| RO | Rondônia | SVRS | SVRS | SVCAN | 30 min | 30 dias | tem | aceito | não | sim, 24 h | não |
| RR | Roraima | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| RS | Rio Grande do Sul | RS | RS | SVCAN | 30 min | 7 dias | tem | aceito | não | sim, 24 h | não |
| SC | Santa Catarina | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | **exigido** | não | **não** | não |
| SE | Sergipe | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | aceito | não | sim, 24 h | não |
| SP | São Paulo | SP | SP | SVCAN | 30 min | 24 h | **não tem** | aceito | não | sim, 24 h | não |
| TO | Tocantins | SVRS | SVRS | SVCAN | 30 min | 24 h | tem | **exigido** | não | sim, 24 h | não |

Regra nova ou corrigida: mude em `sefaz-estados.ts` com a fonte e a data (`conferidoEm`), e o
teste `sefaz-estados.test.ts` confere. A aba Estados mostra quantas regras de cada estado ainda
estão "a conferir".

## Erros da SEFAZ e o que fazer

O texto que a tela mostra sai de `explainFiscalError` (`packages/shared/src/fiscal.ts`); o que o
emissor faz com cada código, de `sefazOutcome`. "Onde corrigir" é o que o painel de Recusas mostra.

| Código | O que a tela diz | O que fazer | Onde corrigir | O emissor do Comandou |
| --- | --- | --- | --- | --- |
| 108 | SEFAZ parada por alguns minutos | O serviço da SEFAZ do estado parou agora. A NFC-e sai em contingência e é transmitida sozinha quando a SEFAZ voltar. | Na nota: Atualizar ou emitir de novo | NFC-e em contingência off-line com o mesmo número; NF-e pela SVC |
| 109 | SEFAZ parada sem previsão de volta | O serviço da SEFAZ do estado está parado. A NFC-e sai em contingência e a NF-e vai pela SEFAZ de reserva (SVC). | Na nota: Atualizar ou emitir de novo | NFC-e em contingência off-line com o mesmo número; NF-e pela SVC |
| 110 | Uso denegado | A SEFAZ negou a nota por irregularidade de cadastro. O número foi consumido; fale com a contabilidade antes de emitir de novo. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | denegada: a nota não vale e o número fica usado |
| 114 | SEFAZ de reserva (SVC) não está ligada | A NF-e foi para a SEFAZ de reserva, mas o estado não ligou a reserva agora (ela só funciona quando a SEFAZ do estado avisa que caiu). Espere a SEFAZ do estado voltar e reemita. | Na nota: Atualizar ou emitir de novo | mostra o motivo e não reenvia sozinho |
| 129 | Envio em lote não aceito | A SEFAZ só aceita uma nota por vez, com a resposta na hora. Tente de novo; se continuar, fale com o suporte do Comandou. | Na nota: Atualizar ou emitir de novo | mostra o motivo e não reenvia sozinho |
| 204 | Nota já enviada antes | A SEFAZ já tem uma nota com este número (duplicidade). Use "Atualizar" para buscar a situação real antes de reenviar. | Na nota: Atualizar ou emitir de novo | consulta a chave antes de qualquer reenvio |
| 206 | Número inutilizado | Este número de nota foi inutilizado e não pode mais ser usado. Reemita para gerar com o próximo número. | Na nota: Atualizar ou emitir de novo | mostra o motivo e não reenvia sozinho |
| 213 | CNPJ do certificado diferente | O certificado digital é de outro CNPJ. Envie o certificado A1 da empresa emitente em Fiscal > Configuração. | Fiscal › Configuração: certificado digital A1 | mostra o motivo e não reenvia sozinho |
| 215 | Dados da nota fora do padrão | Algum campo foi enviado em formato que a SEFAZ não aceita. Confira os dados do cliente e dos itens e reemita. | No cardápio: dados fiscais dos itens (NCM, unidade) | mostra o motivo e não reenvia sozinho |
| 217 | Nota não encontrada na SEFAZ | A SEFAZ não tem esta nota. Se ela nunca foi autorizada, reemita; o número é reaproveitado. | Na nota: Atualizar ou emitir de novo | a nota não chegou: o emissor decide entre reenviar ou contingência |
| 218 | Nota já cancelada | A SEFAZ já tem esta nota como cancelada. Use "Atualizar" para trazer a situação. | Na nota: Atualizar ou emitir de novo | mostra o motivo e não reenvia sozinho |
| 225 | Dados da nota fora do padrão | Algum campo foi enviado em formato que a SEFAZ não aceita. Confira os dados do cliente e dos itens e reemita. | No cardápio: dados fiscais dos itens (NCM, unidade) | mostra o motivo e não reenvia sozinho |
| 230 | Inscrição estadual da empresa não cadastrada | A SEFAZ não reconhece a inscrição estadual do restaurante. Confira a IE em Fiscal > Configuração. | Fiscal › Configuração: dados da empresa, IE e CSC | mostra o motivo e não reenvia sozinho |
| 232 | IE do cliente não cadastrada | A inscrição estadual informada para o cliente não existe na SEFAZ. Corrija a IE ou marque o cliente como não contribuinte. | No pedido: dados do cliente (CPF/CNPJ, nome, endereço) | mostra o motivo e não reenvia sozinho |
| 233 | IE do cliente não bate com o CNPJ | A inscrição estadual do cliente pertence a outro CNPJ. Confira o CNPJ e a IE do destinatário. | No pedido: dados do cliente (CPF/CNPJ, nome, endereço) | mostra o motivo e não reenvia sozinho |
| 280 | Certificado digital inválido | Envie de novo o certificado A1 (.pfx) da empresa em Fiscal > Configuração. | Fiscal › Configuração: certificado digital A1 | mostra o motivo e não reenvia sozinho |
| 281 | Certificado digital vencido | O certificado A1 da empresa venceu. Compre ou renove o certificado e envie o novo arquivo em Fiscal > Configuração. | Fiscal › Configuração: certificado digital A1 | mostra o motivo e não reenvia sozinho |
| 297 | Assinatura digital não confere | A SEFAZ não aceitou a assinatura da nota. Envie de novo o certificado A1 em Fiscal > Configuração; se continuar, fale com o suporte do Comandou. | Fiscal › Configuração: certificado digital A1 | mostra o motivo e não reenvia sozinho |
| 301 | Uso denegado: situação do restaurante na SEFAZ | A SEFAZ negou a nota por irregularidade fiscal do emitente. Fale com a contabilidade: o número foi consumido e a nota não pode ser reemitida. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | denegada: a nota não vale e o número fica usado |
| 302 | Uso denegado: situação do cliente na SEFAZ | A SEFAZ negou a nota por irregularidade do destinatário. Emita sem o CNPJ do cliente ou fale com a contabilidade. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | denegada: a nota não vale e o número fica usado |
| 303 | Uso denegado: cliente não pode receber nota neste estado | A SEFAZ negou a nota porque o destinatário não está habilitado na UF. Fale com a contabilidade. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | denegada: a nota não vale e o número fica usado |
| 395 | Endereço do QR Code diferente do esperado pelo estado | O endereço de consulta que vai no QR Code da NFC-e não é o que a SEFAZ do estado espera. O suporte do Comandou corrige a tabela de endereços; a nota pode ser emitida de novo depois. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | mostra o motivo e não reenvia sozinho |
| 464 | CSC da NFC-e errado | O código de segurança (CSC) usado no QR Code não confere com o da SEFAZ. Confira o CSC e o identificador em Fiscal > Configuração. | Fiscal › Configuração: dados da empresa, IE e CSC | mostra o motivo e não reenvia sozinho |
| 539 | Nota já enviada com outros dados | Já existe uma nota com este número e dados diferentes. Use "Atualizar" para conferir; se precisar, inutilize o número. | Na nota: Atualizar ou emitir de novo | consulta a chave antes de qualquer reenvio |
| 590 | CST usado em empresa do Simples Nacional | Quem é do Simples usa CSOSN (3 dígitos, ex.: 102), não CST. Corrija o padrão fiscal dos itens. | Fiscal › Padrões: CST/CSOSN, CFOP e IBS/CBS | mostra o motivo e não reenvia sozinho |
| 591 | CSOSN usado em empresa fora do Simples | No regime normal o ICMS usa CST (2 dígitos, ex.: 00), não CSOSN. Corrija o padrão fiscal dos itens ou o regime em Fiscal > Configuração. | Fiscal › Padrões: CST/CSOSN, CFOP e IBS/CBS | mostra o motivo e não reenvia sozinho |
| 656 | SEFAZ bloqueou envios por uma hora | A SEFAZ entendeu que houve tentativas demais iguais (consumo indevido) e bloqueou este CNPJ por um tempo. O Comandou espera 1 hora antes de tentar de novo, sozinho. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | para de enviar daquele restaurante por 1 hora (Tirar a pausa no painel) |
| 702 | Estado não aceita NFC-e neste caso | A SEFAZ do estado não aceita NFC-e para esta venda (o estado ou o tipo de operação não usa NFC-e). Confira com a contabilidade se a venda deve sair em NF-e. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | mostra o motivo e não reenvia sozinho |
| 703 | Data de emissão no futuro | O relógio do servidor está adiantado em relação à SEFAZ. Aguarde alguns minutos e reemita. | Na nota: Atualizar ou emitir de novo | mostra o motivo e não reenvia sozinho |
| 704 | NFC-e com data de emissão atrasada | A NFC-e só pode ser enviada em até alguns minutos depois da emissão. Reemita: a nota sai com a hora atual. | Na nota: Atualizar ou emitir de novo | mostra o motivo e não reenvia sozinho |
| 712 | Estado não aceita NFC-e em contingência | A SEFAZ do estado não aceita a NFC-e emitida sem internet (contingência off-line). Espere a SEFAZ voltar e reemita. | Na nota: Atualizar ou emitir de novo | mostra o motivo e não reenvia sozinho |
| 754 | NFC-e de balcão com transportador | Só a NFC-e de entrega a domicílio leva os dados do transportador. Fale com o suporte do Comandou. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | mostra o motivo e não reenvia sozinho |
| 778 | NCM inexistente | Um dos itens tem um NCM que não existe na tabela da Receita. Corrija o NCM do item no cadastro do cardápio. | No cardápio: dados fiscais dos itens (NCM, unidade) | mostra o motivo e não reenvia sozinho |
| 786 | Falta o transportador na NFC-e de entrega | Na entrega a domicílio a SEFAZ exige os dados de quem leva o pedido. O emissor do Comandou já põe o próprio restaurante como transportador; se a nota saiu pela Focus, fale com o suporte do Comandou. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | mostra o motivo e não reenvia sozinho |
| 787 | Falta o CPF ou CNPJ do cliente | Venda de delivery é entrega a domicílio, e a SEFAZ exige a identificação do destinatário nesse caso. | No pedido: dados do cliente (CPF/CNPJ, nome, endereço) | mostra o motivo e não reenvia sozinho |
| 788 | Falta o endereço do cliente na entrega | Venda de delivery é entrega a domicílio, e a SEFAZ exige o endereço do cliente na NFC-e (rua, número, bairro, cidade e CEP). Complete o endereço do pedido e reemita. | No pedido: dados do cliente (CPF/CNPJ, nome, endereço) | mostra o motivo e não reenvia sozinho |
| 865 | Pagamentos menores que o total | A soma das formas de pagamento não fecha com o valor da nota. Confira os pagamentos do pedido. | No pedido: formas de pagamento | mostra o motivo e não reenvia sozinho |
| 869 | Troco calculado errado | O troco informado não confere com os pagamentos. Confira os pagamentos do pedido. | No pedido: formas de pagamento | mostra o motivo e não reenvia sozinho |
| 871 | Devolução precisa de "Sem pagamento" | Na NF-e de devolução ou de ajuste a forma de pagamento tem de ser "90 - Sem pagamento". Gere a devolução de novo pela nota original. | Na nota: Atualizar ou emitir de novo | mostra o motivo e não reenvia sozinho |
| 878 | Endereço da consulta pela chave diferente do esperado pelo estado | O endereço "Consulte pela chave de acesso" da NFC-e não é o que a SEFAZ do estado espera. O suporte do Comandou corrige a tabela de endereços; a nota pode ser emitida de novo depois. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | mostra o motivo e não reenvia sozinho |
| 972 | Falta o responsável técnico na nota | O estado exige os dados do responsável técnico (o Comandou) na nota. O suporte do Comandou já foi avisado; tente de novo mais tarde. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | mostra o motivo e não reenvia sozinho |
| 974 | CNPJ do responsável técnico diferente do cadastrado | O CNPJ do responsável técnico (o Comandou) na nota não é o que o estado tem cadastrado. O suporte do Comandou já foi avisado; tente de novo mais tarde. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | mostra o motivo e não reenvia sozinho |
| 975 | Falta o código CSRT do responsável técnico | O estado exige o código de segurança do responsável técnico (CSRT) na nota. O suporte do Comandou cadastra o CSRT do estado; tente de novo mais tarde. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | mostra o motivo e não reenvia sozinho |
| 976 | Código CSRT não cadastrado no estado | O identificador do CSRT da nota não existe no cadastro da SEFAZ do estado. O suporte do Comandou confere o CSRT; tente de novo mais tarde. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | mostra o motivo e não reenvia sozinho |
| 977 | Código CSRT revogado | O CSRT usado na nota foi revogado pela SEFAZ do estado. O suporte do Comandou cadastra um novo; tente de novo mais tarde. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | mostra o motivo e não reenvia sozinho |
| 978 | Código CSRT não confere | O código de conferência do CSRT (hashCSRT) não bate com o que a SEFAZ calculou: o CSRT cadastrado no Comandou é diferente do da SEFAZ. O suporte do Comandou confere; tente de novo mais tarde. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | mostra o motivo e não reenvia sozinho |
| 998 | Serviço da SEFAZ desativado | A SEFAZ desligou o serviço usado para esta nota. O suporte do Comandou foi avisado; enquanto isso, a nota pode ser emitida pela Focus. | Nada no Comandou: SEFAZ ou contabilidade do restaurante | avisa: o serviço não existe no estado |
| 1004 | Falta o endereço do cliente na entrega | Venda de delivery é entrega a domicílio, e a SEFAZ exige o endereço do cliente na NFC-e (rua, número, bairro, cidade e CEP). Complete o endereço do pedido e reemita. | No pedido: dados do cliente (CPF/CNPJ, nome, endereço) | mostra o motivo e não reenvia sozinho |
| 1115 | Falta o IBS/CBS nos itens | A SEFAZ pediu o grupo do IBS/CBS (CST e classificação tributária) nos itens. Essa regra da reforma tributária estava suspensa na maioria dos estados; se ela apareceu, preencha o IBS/CBS no padrão fiscal e reemita. | Fiscal › Padrões: CST/CSOSN, CFOP e IBS/CBS | mostra o motivo e não reenvia sozinho |

Código que não está na tabela aparece como **"A SEFAZ recusou a nota"** com o texto que a SEFAZ
mandou e, no painel de Recusas, como **"Sem explicação ainda"**. Recusa nova que se repete vira
explicação nova em `BY_CODE` (com teste) e, se a leitura diária achar a nota técnica, um chamado.

Problemas antes de chegar na SEFAZ:

| O que aparece | O que é | O que fazer |
| --- | --- | --- |
| "Falta ... para emitir pelo emissor do Comandou" | configuração incompleta (`pendenciasDoEmissor`) | completar em Fiscal › Configuração › Emissor do Comandou |
| Certificado vencido ou com outro CNPJ | o `.pfx` não serve | enviar o certificado novo (o painel avisa aos 30, 15 e 7 dias) |
| Sem resposta da SEFAZ | rede ou SEFAZ lenta | nada: o emissor consulta a chave e decide (adotar, reenviar ou contingência) |
| Pausa de 1 hora (656) | muitas consultas iguais | esperar ou **Tirar a pausa** na Visão geral, depois de corrigir a causa |

## Super Admin › Emissor fiscal

Tela `/emissor-fiscal`, uma aba por assunto (detalhes em
[fiscal-guia.md](fiscal-guia.md#super-admin--emissor-fiscal-0376)):

| Aba | Para quê |
| --- | --- |
| Visão geral | notas de hoje dos dois emissores, recusas de 24 horas contra a média, tempo até autorizar, contingência e os alertas com o botão que resolve |
| Restaurantes | cada restaurante com estado, emissor, certificado, CSC, última nota e último erro; tocar abre a troca de emissor |
| Recusas | recusas de hoje, 7 ou 30 dias agrupadas pelo código, com a explicação e onde corrigir |
| Estados | os 27 estados, a situação da SEFAZ (consultada a cada 5 minutos onde há restaurante) e as regras com a fonte |
| Certificados | todos os certificados por validade e o **Avisar o restaurante** |
| Atualizações | a leitura diária e o calendário fiscal que o emissor lê |
| Pergunte à IA | conversa (chat) com a IA para configurar e entender o emissor; as conversas ficam guardadas e podem ser apagadas |
| Configuração | liga e desliga, emissor dos restaurantes novos, série, responsável técnico, CSRT |

**Explicação de cada campo (0.381):** todo termo, coluna e quadro do painel tem o (?) com a
explicação em português simples (`platform/fiscal/help.tsx`: `EMITTER_HELP` e o "O que é esta
aba?" de cada aba, `TAB_GUIDE`). Termo novo na tela: uma linha no `EMITTER_HELP`.

**O que falta, com link (0.381):** a pendência do emissor vem com o lugar que resolve
(`listaDePendencias` em `emissor/pendencias.ts`, campo `missingItems` nas respostas, com o
`focus` = `data-search-id` do campo). No Super Admin o botão **Arrumar no restaurante** entra no
restaurante pelo suporte (`/suporte#token` com `?ir=/fiscal/configuracao?foco=...`, aceito só por
`supportTarget`) e o campo pisca; a chave do servidor leva a Credenciais.

Os alertas urgentes (SEFAZ fora, recusas acima do normal, certificado vencendo, contingência perto
das 24 horas, estado sem responsável técnico ou CSRT) também chegam pelo WhatsApp do Super Admin.

## Leitura diária e Pergunte à IA

Detalhe completo em [fiscal-guia.md](fiscal-guia.md#ia-do-emissor-fiscal-0377). Em resumo:

- **Todo dia às 7h** o Comandou lê as páginas oficiais (avisos, documentos e legislação do Portal
  SVRS, o MOC e, quando abre, o Portal Nacional) e compara com o dia anterior. Só chama a IA
  (chave do sistema, fonte "Emissor fiscal" em Tokens de IA) quando há linha nova.
- Entrega um **resumo de 5 linhas** ("Nada a fazer." ou o que fazer, do mais urgente), uma linha
  por nota técnica, os números do emissor, e **abre um chamado por ação** na esteira (espera a sua
  aprovação). Página que não abriu aparece pelo nome.
- As datas que encontrar atualizam o **calendário fiscal**, só se estiverem escritas numa página
  oficial e nunca por cima de uma data corrigida no painel. **A leitura nunca muda código nem
  configuração sozinha.**
- **Pergunte à IA** é uma conversa (0.381, migração 0175: `platform_fiscal_chats` e
  `platform_fiscal_questions.chat_id`): a IA recebe as últimas 6 trocas da conversa
  (`chatMessages`) e o retrato do emissor daquela hora, e responde com links para a aba, o
  restaurante (`?r=<id>`) ou o cartão de Credenciais que resolve. Pergunta sobre norma pesquisa
  na internet e mostra os links. Até 20 perguntas por hora por pessoa (apagar a conversa não
  devolve a cota). Rotas: `GET ask` (conversas), `GET ask/chats/:id`, `POST ask` (com `chatId`)
  e `POST ask/chats/:id/remove`.
- Nunca vão para a IA: certificado, senha, token, CSC, CSRT, CPF ou e-mail (o retrato não tem nem o
  CNPJ; da pergunta saem CPF, e-mail e telefone).
- A resposta é texto puro: o servidor tira negrito, título e crase que o modelo escreva
  (`plainAnswer`), e o `pergunte.md` traz os nomes reais das abas e botões, para a IA não citar
  botão que não existe.

### Página que "não abriu"

Desde a 0.380 a aba Atualizações diz o motivo de cada página que não abriu:

| Motivo na tela | O que é | O que fazer |
| --- | --- | --- |
| "certificado de segurança do site é de uma autoridade que o servidor não conhece" | o site usa uma autoridade fora da cadeia da ICP-Brasil que vai junto | troque o `icp-brasil.pem` (veja [Pendências](#pendências)) |
| "fechou a conexão no meio" ou "recusou o acesso (erro 403)" | bloqueio do site (muitas vezes de servidor fora do Brasil, ou de robô) | se continuar, veja "Servidor fora do Brasil" nas [Pendências](#pendências) |
| "não achou o endereço do site (DNS)" | o servidor não acha o nome do site | confira o DNS da VM (Infraestrutura) ou se o site mudou de endereço |
| "não respondeu a tempo" | o site demorou mais de 25 segundos | costuma passar sozinho no dia seguinte |
| "a página não existe mais (erro 404)" | o endereço mudou | atualize a lista em `platform/fiscal-ai/sources.ts` |

## Segurança

- **Certificado, senha, CSC e CSRT** só entram pelo formulário, cifrados com a `INTEGRATIONS_KEY`
  (AES-256-GCM, contexto com o restaurante: `segredos.ts`), abertos só na memória na hora de
  assinar ou conectar. Nunca em log, resposta, tela, histórico, e-mail, backup aberto ou prompt de
  IA. A tela só vê "enviado", a validade e o titular.
- **Conexão com a SEFAZ** sempre com TLS mútuo e a conferência do certificado do servidor ligada;
  `http://` só para a SEFAZ simulada, que a API recusa em produção.
- **Troca de emissor** só pelo Super Admin: o banco recusa o papel da aplicação
  (`tenant_fiscal_provider_guard`); a troca trava a linha, confere bloqueios e vai para o histórico
  antes de valer.
- **Nunca duas notas com o mesmo número:** número pego na transação que grava a nota; sem resposta,
  consulta antes de reenviar.
- **XML guardado** com SHA-256, só leitura e inserção para a aplicação, por 5 anos.
- **Painel e IA** só no endereço do Super Admin, com sessão; texto da SEFAZ limpo de CPF, CNPJ e
  e-mail antes de aparecer.

Revisões em [security.md](security.md) (0.370 a 0.377) e o checklist na skill
`comandou-seguranca`.

## LGPD: o Comandou passa a transmitir à SEFAZ

Com o restaurante no emissor do Comandou, **quem transmite a nota à SEFAZ é o próprio Comandou**,
no lugar da Focus NFe. O papel não muda: o restaurante é o **controlador** dos dados dos clientes
dele e o Comandou é o **operador**, que trata os dados por ordem do restaurante para cumprir uma
obrigação legal dele (art. 7º, II, da LGPD: a nota fiscal).

| O quê | Como fica |
| --- | --- |
| Dados que vão à SEFAZ | os mesmos de antes: itens, valores, pagamento e, quando o cliente pede, o **CPF** (e o endereço na NF-e ou na entrega, quando a regra exige) |
| Quem recebe | a SEFAZ do estado (ou a SVRS/SVAN, conforme a tabela); a Focus deixa de receber as notas desse restaurante |
| Onde fica guardado | XML no banco do restaurante (`fiscal_xml`), compactado, por 5 anos (prazo fiscal); notas e pagamentos nunca somem no pedido do titular (obrigação legal), mas a conta do cliente pode ser apagada |
| Segredos do restaurante | certificado, senha e CSC cifrados (acima) |
| Política de privacidade | o cardápio diz "a SEFAZ do estado, pelo Comandou ou pela Focus NFe" (`SUBPROCESSORS` em `packages/shared/src/privacy-policy.ts`) e [lgpd.md](lgpd.md) tem a mesma linha |

Antes do piloto em produção: o contrato com o restaurante precisa dizer que o Comandou transmite as
notas em nome dele (veja [Pendências](#pendências)).

## Variáveis do servidor

| Variável | Padrão | Para quê |
| --- | --- | --- |
| `INTEGRATIONS_KEY` | (obrigatória para o emissor) | cifra do certificado, senha, CSC e CSRT |
| `SEFAZ_SIMULADA_URL` | vazia | manda tudo para a SEFAZ simulada; **a API não sobe com ela em produção** |
| `SEFAZ_CA_FILE` | vazia | arquivo PEM com autoridades a mais para a SEFAZ (a cadeia da ICP-Brasil já vai junto desde a 0.380; use só para uma autoridade nova) |
| `SEFAZ_TIMEOUT_MS` | 20000 | tempo máximo de uma chamada à SEFAZ |
| `FISCAL_SWEEP_INTERVAL_SECONDS` | 300 | varredura: contingência, chaves perdidas, fila |
| `SEFAZ_STATUS_INTERVAL_SECONDS` | 300 | situação da SEFAZ dos estados em uso |
| `FISCAL_DAILY_INTERVAL_SECONDS` | 600 | de quanto em quanto tempo olha se é hora da leitura diária (roda uma vez por dia, a partir das 7h) |
| `NCM_TABLE_URL` | JSON da nomenclatura no Portal Único Siscomex | tabela NCM oficial que o servidor baixa e renova a cada 30 dias; vazia = não baixa (a busca fica com os NCM comuns do cardápio) |
| `BRASILAPI_URL` | `https://brasilapi.com.br` | reserva do CEP e, desde a 0.384, do CNPJ quando o CNPJá não responde |

As três últimas ficam em 0 nas cópias de versão fixa (`PINNED_ENV` do agente): só o sistema
principal roda as rotinas.

## Etapas entregues

O plano do emissor foi feito em 8 etapas, cada uma uma versão testada e enviada para a `main`.

| Etapa | Versão | O que entregou |
| --- | --- | --- |
| 1. CNPJ com letras | 0.362.0 | CNPJ e chave de acesso com letras em todo o sistema (banco, API, telas) |
| 2. Tabela dos 27 estados | 0.363.0 e 0.363.1 | endereços de cada SEFAZ e as regras de cada estado, com fonte e data |
| 3. Núcleo do emissor | 0.370.0 | chave, XML 4.00 contra o XSD, assinatura, QR Code, SOAP, respostas, numeração, eventos, contingência e guarda do XML |
| 4. SEFAZ simulada | 0.371.0 | emissor ligado ao caixa e testado de ponta a ponta contra a SEFAZ simulada, no CI |
| 5. Emissor por restaurante | 0.375.0 | aba Emissor do Comandou no restaurante e a troca pelo Super Admin, com bloqueios e Desfazer |
| 6. Painel do Super Admin | 0.376.0 | Emissor fiscal com 8 abas e os avisos pelo WhatsApp |
| 7. IA do emissor | 0.377.0 | leitura diária das 7h e Pergunte à IA |
| 8. Documentação | 0.378.0 | este guia, as pendências e a política de privacidade com o Comandou transmitindo à SEFAZ |
| Sem depender da Focus | 0.384.0 | DANFE em PDF da NF-e (tela, e-mail e notas recebidas), notas recebidas e manifestação direto no Ambiente Nacional, tabela NCM oficial guardada no Comandou, BrasilAPI como reserva do CNPJ, CNPJ do cadastro do restaurante já na empresa da nota e a Focus como opção na Configuração de quem emite só pelo Comandou |
| Ajustes depois da primeira olhada em produção | 0.380.0 | cadeia da ICP-Brasil junto com o Comandou, motivo de cada página que não abriu, Pergunte à IA em texto puro e sem botão inventado, campos de segredo que o navegador não preenche e textos da aba Estados e da Configuração |

## Pendências

Sempre em dia. **O que depende do David** vem primeiro; depois, o que falta no código.

### Para a primeira nota de verdade (o que o David precisa providenciar)

1. **CNPJ do Comandou.** Sem ele não há responsável técnico, e o grupo é obrigatório em 7 estados
   (AL, AM, MS, PE, PR, SC, TO) e necessário para homologar. Cadastre em Super Admin › Emissor
   fiscal › Configuração (CNPJ, contato, e-mail, telefone).
2. **Escolher o primeiro estado.** O que pede menos papéis é um estado que não exige responsável
   técnico nem CSRT e tem contingência off-line, como MG ou RJ (SP também, mas sem o serviço de
   inutilização). Paraná pede o CSRT; SC não tem contingência off-line. Veja a
   [tabela](#os-27-estados).
3. **Um restaurante parceiro nesse estado** com CNPJ ativo, inscrição estadual ativa, certificado
   **A1** válido, o **credenciamento de emissor de NFC-e** na SEFAZ do estado e o **CSC** de
   homologação e de produção (gerados no portal da SEFAZ com o certificado dele).
4. **Um contador desse estado** para confirmar: as regras da NFC-e de **entrega** (CPF e endereço
   do cliente pela regra nacional), o **cancelamento** (prazo e substituição) e o que estiver
   "a conferir" na aba Estados.
5. **Contrato e política de privacidade** revisados antes do piloto em produção: o contrato tem de
   dizer que o Comandou transmite as notas à SEFAZ em nome do restaurante (operador) e a política já
   cita a SEFAZ pelo Comandou.
6. **Paraná (se for o estado):** cadastro do Comandou como responsável técnico na SEFAZ-PR e o
   **CSRT** (id e código) em Configuração.
7. Fazer a [homologação](#como-homologar-com-cnpj-real) com o restaurante parceiro e só depois
   trocar para produção.

### Decisões para depois

- **Comandou como PAA** (NT 2026.001): aplicativo autorizado a emitir a **NF-e** de empresas do
  Simples e MEI **sem o certificado** delas. Não vale para a NFC-e. Acompanhando no calendário
  fiscal.

### O que falta no código (não impede a homologação, salvo onde dito)

| Pendência | Por quê | Impede? |
| --- | --- | --- |
| Cadeia da ICP-Brasil nova | a cadeia vai junto desde a 0.380 (coletada do ITI em 25/09/2026); se uma SEFAZ passar a usar uma autoridade que não está no arquivo, a aba Estados e a leitura diária mostram "autoridade que o servidor não conhece": troque o arquivo `assets/fiscal/icp-brasil.pem` e a lista do `icp-brasil.ts` (ou, na hora, aponte o `SEFAZ_CA_FILE`) | só se acontecer |
| Servidor fora do Brasil | algumas SEFAZ e portais recusam conexões de fora do Brasil; a leitura diária mostra "fechou a conexão no meio" ou "erro 403" quando isso acontece. Se aparecer, o servidor de produção precisa de uma saída pelo Brasil (região São Paulo ou Vinhedo) | pode impedir a emissão: confira na homologação |
| Pacote de schemas PL_010i nos testes | os testes validam contra o PL_010h; o PL_010i (homologação desde 07/12/2026) traz os grupos novos da reforma | não |
| `Id` dos eventos com CNPJ com letras | o XSD de hoje só aceita números no `Id` do evento; aguarda o schema novo da SEFAZ | só para restaurante com CNPJ de letras (CNPJ aberto desde 07/2026) |
| Validação do XSD em produção | os testes conferem cada formato contra o XSD oficial, mas em produção a nota não passa pelo XSD antes de sair (o `xmllint` não vai na imagem): quem recusa é a SEFAZ. O ACBr tem um validador próprio com as regras de recusa da SEFAZ; as que pegam restaurante e faltavam aqui (786, 754 e 871) entraram na 0.383 (veja a [comparação com o ACBr](emissor-acbr-comparacao.md)) | não |
| Endereços do QR Code e da consulta em alguns estados | a tabela veio do nfephp, com fonte e data; o ACBr usa outro endereço no QR Code em AM, BA, PE, RJ, RN, RR, SE e SP e na consulta pela chave em PB, RN e SP (o RN trocou `set.rn.gov.br` por `sefaz.rn.gov.br`). Se a SEFAZ recusar com 395 ou 878, troque o endereço em `sefaz-enderecos.ts` pelo da tabela do Portal da NFC-e do estado | confira na homologação do estado escolhido |
| Homologação da NFC-e no Amazonas | o ACBr usa `homnfce.sefaz.am.gov.br/nfce-services-nac/...` e o Comandou `.../nfce-services/...`; teste o status do serviço na aba Estados antes de homologar no AM | só no AM, só na homologação |
| QR Code versão 3 na contingência | hoje a contingência usa a versão 2 com o CSC, como a regra permite. Quando a versão 3 off-line for exigida, o ACBr serve de referência: `chave\|3\|tpAmb\|dia\|vNF\|tipo do documento do cliente\|documento\|` e a assinatura RSA-SHA1 desse texto com o certificado, em Base64 | não |
| Comissão do aplicativo de delivery fora da base do IBS/CBS | falta o dado da comissão por pedido | não |
| Eventos novos da reforma (NT 2026.011) | ainda não montados; com a data marcada, a leitura diária abre o chamado | não para a NFC-e de hoje |
| O que ainda passa pela Focus | desde a 0.384, só o que é de quem emite por ela: as notas, o DANFE e o e-mail dessas notas e o cadastro guiado da empresa (modo revenda). Restaurante no emissor do Comandou faz tudo sem a Focus (DANFE da NF-e, notas recebidas e manifestação, NCM, CNPJ). A consulta de CNPJ só cai na Focus se CNPJá e BrasilAPI falharem e houver o Token Master | não |
| Notas recebidas contra o Ambiente Nacional de verdade | o pedido e a manifestação passam no XSD oficial e na SEFAZ simulada, mas o envelope da Distribuição de DF-e (versão 1.01, diferente dos serviços 4.00) só se confirma de verdade no primeiro "Buscar notas novas" com o certificado do restaurante parceiro | confira na homologação |
| Busca automática das notas recebidas | hoje a busca é pelo botão; a SEFAZ só deixa uma busca por hora quando não há nota nova (a espera fica em `received_next_at` e a tela mostra até quando). Uma rotina de hora em hora pode vir depois | não |
| Tabela NCM vinda do Siscomex | o formato do JSON é o que o Portal Único publica; o download não deu para testar daqui (rede fechada). Na primeira busca de NCM em produção, confira `SELECT version, rows, last_error FROM platform_ncm_meta` (rows deve passar de 10 mil). Enquanto não baixa, a busca mostra os NCM comuns e, se o restaurante tiver token, os da Focus | não |
| Regras "a conferir" na aba Estados | substituição, prazo de inutilização, CSC de homologação separado | confirmar com o contador (item 4 acima) |
| Marcar as etapas no plano do Claude Docs | o plano e a pesquisa de 08/12/2026 não estão compartilhados com o Claude que fez o emissor: marque à mão pela tabela de [Etapas entregues](#etapas-entregues) ou compartilhe os dois documentos | não |
