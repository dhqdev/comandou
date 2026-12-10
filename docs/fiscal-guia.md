# Guia fiscal do Comandou, em linguagem simples

Este guia explica quais papéis e notas um restaurante emite, quais vão para o governo e o que o
Comandou já faz em cada caso. Ele serve para quem não é da área fiscal. Na dúvida, a palavra final
é da contabilidade do restaurante, porque as regras mudam um pouco de estado para estado.

## Como o Comandou fala com o governo

A nota chega à SEFAZ (a secretaria da fazenda de cada estado) por um de dois caminhos, escolhido por
restaurante no Super Admin:

- **Focus NFe** (o caminho de sempre): uma empresa que recebe os dados da venda, assina com o
  certificado digital do restaurante, manda para a SEFAZ e devolve a resposta.
- **Emissor do Comandou** (desde a 0.371): o próprio Comandou monta o XML, assina e transmite
  direto para a SEFAZ do estado. Guia completo, com a tabela dos estados, os erros, a homologação e
  o que falta para a primeira nota de verdade: [emissor-fiscal.md](emissor-fiscal.md).

O caminho pela Focus é este (o do emissor do Comandou é o mesmo, trocando a Focus pela SEFAZ):

1. A venda é paga no caixa, ou a comanda da mesa é fechada.
2. O Comandou monta a nota (itens, impostos, forma de pagamento, CPF se o cliente pediu) e guarda no
   banco antes de mandar. Assim nada se perde se a internet cair.
3. Uma fila manda a nota para a Focus. Se a Focus não responder, a fila tenta de novo com a mesma
   referência, então a nota **nunca sai duplicada**.
4. A SEFAZ autoriza ou recusa. Se recusar, a tela explica o motivo em português e diz onde corrigir.
5. Autorizada, o cupom sai na impressora do caixa com o QR Code, e o XML fica guardado.

Para isso o restaurante precisa de três coisas, todas pedidas na tela Fiscal > Empresa: o
**certificado digital A1** (arquivo .pfx), o **CSC** (um código que o restaurante gera no site da
SEFAZ, usado no QR Code da NFC-e) e a **inscrição estadual**.

## Testar sem CNPJ: a Focus simulada (0.359)

A SEFAZ só aceita nota de um CNPJ de verdade com certificado digital, até no ambiente de teste.
Para ver o fluxo inteiro antes disso, o Comandou tem uma **Focus NFe simulada**
(`tools/focus-simulada`, só para desenvolvimento): ela responde como a Focus, autoriza, recusa,
entra em contingência e cancela, com um painel em `http://localhost:4010` para escolher o que
acontece. Liga com `docker compose --profile fiscal up -d` e
`FOCUS_NFE_URL_HOMOLOGACAO=http://focus-simulada:4010`; no restaurante, conta própria, qualquer
CNPJ (com ou sem letras) e qualquer token. Passo a passo em
[tools/focus-simulada/README.md](../tools/focus-simulada/README.md).

Corrigido junto (migração 0163): no modo "conta própria", ativar a emissão só com o token de
homologação (o campo da tela) dava "Algum valor está fora do permitido", porque a regra do banco
ainda pedia o token antigo, de um campo só.

## CNPJ com letras (0.362)

Desde julho de 2026 a Receita dá CNPJ com letras nas 12 primeiras posições (exemplo oficial:
**12.ABC.345/01DE-35**); os 2 últimos seguem números. O dígito é a mesma conta de antes
(módulo 11, pesos 2 a 9 da direita para a esquerda), só que cada posição vale o código da letra
menos 48 (A = 17, B = 18…). A chave de acesso da nota usa a mesma regra e pode ter letras onde
vai o CNPJ (NT conjunta 2025.001 e NT 2026.004).

No código, tudo passa por `packages/shared/src/fiscal.ts`:

- `normalizeDocument` tira pontos, barra e traço e deixa em maiúsculas. **Nunca use
  `replace(/\D/g, '')` em campo que pode ter CNPJ**: tira as letras.
- `CNPJ_PATTERN`, `DOCUMENT_PATTERN` e `ACCESS_KEY_PATTERN` são as mesmas regras das `CHECK` do
  banco (migração 0164); `isValidCnpj`/`isValidDocument` conferem o dígito; `formatDocument`
  mostra com pontos; `normalizeAccessKey` tira o `NFe` da frente da chave.
- Na API, `cnpjText`, `optionalCnpj`, `optionalDocument` e `optionalAccessKey` de
  `common/schemas.ts`. Na tela, `maskCnpj`/`maskDocument` e o teclado `DOCUMENT_KEYBOARD`
  (`lib/br-format.ts`): campo que aceita CNPJ abre o teclado com letras no celular.

Teste: `apps/api/test/cnpj-letras.e2e.test.ts`, `packages/shared/src/fiscal.test.ts` e
`apps/web/src/lib/br-format.test.ts`.

## Tabela dos 27 estados (0.363)

Para o emissor próprio falar direto com a SEFAZ, o Comandou guarda os endereços de cada estado
(autorização, consulta, eventos, inutilização, status, QR Code e consulta da NFC-e, SVC da NF-e) e
as regras de cada um. Os endereços vêm da tabela pública do nfephp, refeita por
`node tools/sefaz-estados/gerar.mjs` e conferida pelo CI; as regras (prazo de cancelamento,
inutilização, responsável técnico, CSRT, contingência offline, CSC) ficam em
`packages/shared/src/sefaz-estados.ts`, cada uma com a fonte e a data da conferência. Pela pesquisa
das SEFAZ de 08/12/2026: NFC-e cancela em até 30 minutos; NF-e em 24 horas (MT 8, PR e RS 168, RO
720, PI 1440); AC, BA e SP não têm mais inutilização desde 01/11/2026; AL, AM, MS, PE, PR, SC e TO
exigem o responsável técnico; o PR exige o CSRT; a contingência off-line é transmitida em até 24
horas (SC não aceita, rejeição 702, a conferir). O que ainda está "a conferir" aparece assim no
Super Admin, e o emissor segue sempre a resposta da SEFAZ. Detalhes em
[tools/sefaz-estados/README.md](../tools/sefaz-estados/README.md).

## Núcleo do emissor próprio (0.370)

> Guia de uso e operação do emissor do Comandou, de ponta a ponta:
> [emissor-fiscal.md](emissor-fiscal.md). As seções abaixo contam o que entrou em cada versão.

O emissor próprio monta, assina e envia a NFC-e (modelo 65) e a NF-e (modelo 55) direto para a
SEFAZ, sem a Focus. Nesta versão só o núcleo existe (funções puras e o banco): nenhum restaurante
muda de provedor, e quem emite pela Focus segue igual. Tudo em `apps/api/src/fiscal/emissor/`:

| Arquivo | O que faz |
| --- | --- |
| `chave.ts` | Chave de acesso de 44 posições (aceita CNPJ com letras) e o cNF sorteado. |
| `nfe-xml.ts` | XML 4.00 a partir do mesmo JSON que vai para a Focus (`composeNote`): emitente, destinatário, itens com ICMS (CST e CSOSN), PIS, COFINS, IPI (só NF-e), IBS/CBS com classificação e redução, totais, pagamento, intermediador (iFood), informações e responsável técnico com o CSRT. Campos do Simples da NT 2026.005 em homologação já, em produção a partir de 14/12/2026. A taxa de serviço (gorjeta) sai da base do IBS/CBS, mas fica no valor da nota. |
| `assinatura.ts` | Abre o certificado A1 (`.pfx`, também os antigos em 3DES) só na memória e assina (XMLDSig, RSA-SHA1). O XML já sai na forma canônica. |
| `qrcode.ts` / `nfe.ts` | QR Code versão 3 na emissão normal; versão 2 com o CSC na contingência. Lote síncrono de uma nota (`indSinc=1`) e o `nfeProc` para guardar. |
| `mensagens.ts` | Consulta pela chave, situação do serviço, cancelamento (110111), cancelamento por substituição (110112), carta de correção (110110, só NF-e, até 20) e inutilização. |
| `soap.ts` / `transporte.ts` | SOAP 1.2 com o certificado na conexão (TLS mútuo), 20 segundos no máximo, sem nunca desligar a conferência do certificado da SEFAZ. Separa "não chegou lá" (fora do ar) de "chegou e não respondeu" (consultar antes de reenviar). |
| `retorno.ts` | Lê a resposta (cStat, motivo, protocolo) e recorta o protocolo como veio. O significado de cada cStat, em português, fica em `explainFiscalError` e `sefazOutcome` do shared. |
| `contingencia.ts` | NFC-e off-line (tpEmis 9, exceto SC), transmitida com a mesma chave em até 24 horas e sem cancelar antes de autorizada; NF-e pela SVC do estado (tpEmis 6 ou 7). Sem resposta da SEFAZ: consulta pela chave e decide entre adotar, reenviar ou contingência. |
| `guarda.ts` | Numeração própria (série 2, uma sequência por restaurante, modelo, ambiente e série, com trava no banco; número recusado sem registro volta para a próxima nota) e a guarda do XML compactado por 5 anos (`fiscal_xml`, migração 0167). Fiscal › Exportar XMLs já entrega o XML dessas notas. |

Os testes conferem cada nota, evento e inutilização contra o XSD oficial (`xmllint`, pacote
PL_010h em `apps/api/test/fixtures/nfe-xsd/`) e a assinatura com uma ferramenta independente
(`xmlsec1`), com um certificado de teste gerado na hora. Pendências desta parte: o pacote PL_010i,
o `Id` de evento com CNPJ com letras (o XSD de hoje só aceita números), a validação do XSD em
produção, o QR Code 3 da contingência e a comissão do aplicativo fora da base do IBS/CBS (falta
o dado). A cadeia da ICP-Brasil vai junto com o Comandou desde a 0.380 (`fiscal/emissor/icp-brasil.ts`);
o `SEFAZ_CA_FILE` ficou só para uma autoridade nova.

## Emissor próprio ligado ao sistema (0.371)

Desde a 0.371 o emissor próprio emite de verdade pelo mesmo caminho das notas da Focus: o caixa,
a fila, o cupom com QR Code, o e-mail, o cancelamento, a carta de correção, a inutilização da
série 2 e a contingência. Cada nota guarda **por onde saiu** (`provider`: Focus ou Comandou), e
quem já emite pela Focus continua igual: o restaurante só passa para o emissor do Comandou quando o
Super Admin trocar (veja a seção seguinte).

| Situação | O que o emissor do Comandou faz |
| --- | --- |
| SEFAZ autoriza | guarda o XML com o protocolo, imprime o cupom e manda o e-mail com o XML anexado |
| SEFAZ recusa | mostra o motivo; o número volta para a próxima nota quando a SEFAZ não o registrou |
| SEFAZ não responde | consulta a chave antes de reenviar (nunca duas notas com o mesmo número) |
| SEFAZ parada ou fora do ar | NFC-e em contingência off-line com o mesmo número (precisa do CSC); NF-e pela SVC |
| Consumo indevido (656) | para de enviar daquele restaurante por 1 hora |
| Estado sem inutilização (AC, BA, SP) | a tela explica que não precisa: o número pulado fica registrado |

Para testar sem CNPJ: `SEFAZ_SIMULADA_URL` apontando para a SEFAZ simulada
([tools/focus-simulada/README.md](../tools/focus-simulada/README.md)); o teste
`apps/api/test/emissor-proprio.e2e.test.ts` passa por tudo isso a cada envio para a `main`.

## Emissor do Comandou por restaurante (0.375)

**O restaurante deixa pronto, o Super Admin troca.** Em Fiscal › Configuração aparece a aba
**Emissor do Comandou** quando o Super Admin liga o emissor (ou o restaurante já está nele). Ali o
restaurante preenche:

| O quê | Como entra | O que a tela mostra depois |
| --- | --- | --- |
| Dados da empresa | o mesmo formulário da Focus, mas guardado só no Comandou (`PUT fiscal/own/company`); empresa cadastrada na Focus pelo Comandou usa os dados da aba Empresa | os dados |
| Município (código IBGE) | pelo CEP da empresa ou digitado (`PUT fiscal/own/ibge`); código de outro estado é recusado | o código |
| Certificado A1 | arquivo + senha (`PUT fiscal/own/certificate`): aberto na memória para conferir senha, CNPJ e validade, guardado cifrado | "Enviado, válido até…" |
| CSC da NFC-e | id + código por ambiente (`PUT fiscal/own/csc`), cifrado | "Salvo" |

Certificado, senha e CSC **nunca voltam** (nem na tela, nem no histórico, nem para a IA).
Certificado em uso pelo emissor do Comandou não pode ser removido, só trocado.

**Super Admin › Emissor fiscal › Configuração** (`/emissor-fiscal`): liga e desliga o emissor do
Comandou (desligado, ninguém passa para ele; quem já está segue emitindo), o **emissor dos
restaurantes novos** (vale para quem salva a configuração da nota pela primeira vez; ninguém que
já emitia muda), a **série** das notas (1 a 889, padrão 2), o **responsável técnico** (exigido em
AL, AM, MS, PE, PR, SC e TO) e o **CSRT** de cada estado que exige (PR), cifrado.

**Troca de emissor** (Super Admin › restaurante › aba **Nota fiscal**): NFC-e e NF-e separadas. A
janela diz o que muda ("As próximas NFC-e saem pelo emissor do Comandou, série 2, começando no
número 1"). A troca é recusada quando:

- há nota sendo enviada ou em contingência esperando a SEFAZ (espere terminar);
- falta algo no restaurante (empresa, município, certificado) ou o certificado venceu;
- a série da Focus do restaurante é a mesma do emissor do Comandou;
- o estado exige responsável técnico ou CSRT e a plataforma ainda não tem;
- o emissor do Comandou está desligado.

Sem o CSC a troca passa, com o aviso de que a NFC-e não sai em contingência off-line. As notas que
já existiam terminam pelo emissor delas; o **Desfazer** volta pelo mesmo caminho. Cada troca vai
para o histórico do painel (`fiscal_emitter.provider_changed`, com a prévia). A série fica gravada
no restaurante (`own_series`, migração 0171) e só o Super Admin muda (o banco recusa o restaurante).

O detalhe da nota mostra **Enviada: pelo emissor do Comandou / pela Focus NFe**.

Teste: `apps/api/test/emissor-troca.e2e.test.ts`.

## Super Admin › Emissor fiscal (0.376)

O painel do emissor (`/emissor-fiscal`) acompanha a Focus e o emissor do Comandou lado a lado. Lê
todos os bancos (central e próprios) pelo papel do painel, só pelas colunas liberadas: nada cifrado
e nada de cliente. Visão geral, Restaurantes e Certificados usam o mesmo retrato
(`GET /platform/fiscal-emitter/panel`, guardado 30 s; a tela recarrega a cada 30 s).

| Aba | O que mostra |
| --- | --- |
| **Visão geral** | notas de hoje por emissor (autorizadas e recusadas), recusas das últimas 24 h contra a média da semana, tempo médio até autorizar, contingência sem transmitir e os **alertas**, cada um com o botão que resolve (conferir a SEFAZ, avisar o restaurante, tirar a pausa, abrir o restaurante ou a configuração) |
| **Restaurantes** | estado, emissor da NFC-e e da NF-e, validade do certificado, CSC, última nota e último erro; tocar abre o painel com a **troca de emissor** (a mesma da aba Nota fiscal do restaurante) |
| **Recusas** | as recusas de hoje, 7 ou 30 dias agrupadas pelo código da SEFAZ: quantas, de quais restaurantes, a explicação e onde corrigir (`explainFiscalError`). Código que o Comandou não explica aparece como **Sem explicação ainda**, com o texto da SEFAZ de exemplo (cortado e sem CPF, CNPJ ou e-mail) |
| **Estados** | os 27 estados com a situação da SEFAZ, o tempo de resposta, quantos restaurantes de cada emissor e todas as regras, cada uma com a fonte e se já foi conferida; **Conferir agora** consulta na hora |
| **Certificados** | todos os certificados A1 com validade conhecida (do emissor do Comandou e da Focus), com as faixas de 30, 15 e 7 dias e **Avisar o restaurante** (e-mail ao dono e mensagem no Suporte, no máximo a cada 6 horas, gravado em `platform_fiscal_cert_notices`) |
| **Atualizações** | a **leitura diária** (0.377, abaixo) e o calendário fiscal (`platform_fiscal_calendar`): notas técnicas com as datas de homologação e produção, o que muda, o que o Comandou faz e o chamado ligado; **Corrigir** muda data, situação e chamado |
| **Pergunte à IA** | (0.377, abaixo) pergunta livre sobre o emissor, respondida com o retrato daquela hora |
| **Configuração** | liga e desliga, emissor dos restaurantes novos, série, responsável técnico, CSRT e o atalho para o token da Focus em Credenciais |

**Situação da SEFAZ** (`SefazStatusService`): a cada `SEFAZ_STATUS_INTERVAL_SECONDS` (300, 0
desliga; só no sistema principal) consulta o serviço de status (NfeStatusServico) dos estados,
modelos e ambientes em que há restaurante no emissor do Comandou, com o certificado de um deles
(restaurante pausado pelo 656 fica de fora). Grava em `platform_sefaz_status`: no ar, devagar
(mais de 5 s), fora do ar (108/109 ou sem resposta) ou serviço desativado, com desde quando caiu.

**Datas que o emissor lê:** a linha do calendário com `emitter_key` decide a data. Hoje,
`simples_rtc` (NT 2026.005, campos do Simples no IBS/CBS) vale a partir da data de produção
dessa linha; mudar a data em Atualizações muda o emissor em até 1 minuto. A data fixa no código
(`SIMPLES_RTC_PADRAO`) só vale se a tabela não abrir.

**Avisos no WhatsApp do Super Admin** (os alertas marcados como urgentes): SEFAZ de um estado fora
do ar, recusas acima do normal (pelo menos 5 em 24 h e o dobro da média), certificado em uso
vencendo (30, 15 e 7 dias) ou vencido, contingência sem transmitir há 20 horas e estado que exige
responsável técnico ou CSRT sem cadastro. Chaves na tabela de [whatsapp.md](whatsapp.md).

**Tirar a pausa:** quando a SEFAZ responde 656 (consumo indevido), o emissor para de enviar
daquele restaurante por 1 hora. O botão **Tirar a pausa** da Visão geral libera na hora
(`POST /platform/fiscal-emitter/tenants/:id/unpause`, gravado no histórico do painel).

Teste: `apps/api/test/emissor-painel.e2e.test.ts` (contra a SEFAZ simulada) e
`apps/api/src/platform/fiscal-panel.test.ts` (alertas, recusas e certificados).

## IA do Emissor fiscal (0.377)

Duas partes, as duas pela **chave do sistema** (Super Admin › Credenciais › OpenRouter · chave do
sistema; sem ela, a dos restaurantes) e com o gasto na fonte **Emissor fiscal** de Tokens de IA
(`platform_ai_usage.source = 'emissor'`, etapas `daily` e `pergunta`). O texto do que a IA faz
fica em `apps/api/assets/ai/emissor/daily.md` e `pergunte.md` (mudar o jeito da IA = editar o
.md; o teste `src/platform/fiscal-ai/fiscal-ai.test.ts` confere as partes). Código em
`apps/api/src/platform/fiscal-ai/` e tabelas da migração 0173 (só do painel).

### Leitura diária (7h, Brasília)

`FiscalDailyService` olha a cada `FISCAL_DAILY_INTERVAL_SECONDS` (600; 0 desliga; fixado em 0 nas
cópias pelo `PINNED_ENV`) e, a partir das 7h, roda uma vez por dia (`platform_fiscal_dailies`, uma
linha por dia; a linha `running` trava outra réplica e libera depois de 20 minutos).

1. **Baixa as páginas oficiais** (`sources.ts`, sempre pelo `safeFetch`): Avisos da NF-e e da
   NFC-e, Documentos da NF-e e Legislação da NFC-e do Portal SVRS, a página do MOC (a linha
   "atualizado até a NT ...") e, quando abre, os informes do Portal Nacional.
2. **Compara com a leitura anterior** (`platform_fiscal_sources`: texto e hash por fonte). Só as
   linhas novas contam (`newLines`); a primeira leitura pega o começo de cada página.
3. **Sem linha nova e sem MOC novo, a IA não é chamada**: o resumo sai só dos números.
4. **Com novidade**, a IA recebe as linhas novas (como dado, entre marcas), os números e o
   calendário, e devolve o resumo, as notas técnicas e até 3 ações em JSON (`readDaily` confere).
   O texto novo da página só é guardado **depois** que a IA leu: se ela falhar ou faltar a chave,
   a leitura seguinte vê a mesma novidade.

O relatório (Atualizações › Leitura diária) tem:

- **Resumo de até 5 linhas**: "Nada a fazer." ou o que fazer, do mais urgente. Página que não abriu
  sempre aparece pelo nome ("Não deu para ler: ...") e tira o "Nada a fazer.".
- **Uma linha por nota técnica**: o que muda, NFC-e, NF-e ou as duas, datas de homologação e
  produção, o que muda no Comandou e a fonte.
- **Números**: recusas das últimas 24 h contra a média de 7 dias (e os códigos que mais apareceram),
  SEFAZ fora do ar, certificados vencendo, contingência e a diferença entre a Focus e o Comandou
  (com pelo menos 10 notas de cada: 5 pontos de recusa a mais, ou 5 s mais lento).
- **Calendário**: as datas que a leitura achou entram em `platform_fiscal_calendar` **só se
  estiverem escritas numa página lida no dia** e **nunca por cima de uma data corrigida no painel**
  (`updated_by = 'admin'`). Nota nova entra como "acompanhando" (até 8 por dia). O que ficou de
  fora aparece com o motivo. O emissor lê as datas dessa tabela; data nunca fica fixa no código.
- **Chamados**: cada ação vira um chamado na esteira (`TicketsService.createInternal`: sem
  restaurante, `source = 'emissor'`), que **espera a aprovação** como o do cliente. Chamado igual
  ainda aberto não é repetido; o chamado fica ligado à nota do calendário.

**Ler agora** (no máximo a cada 10 minutos, gravado no histórico do painel como
`fiscal.daily_run`) refaz a leitura de hoje; se nada mudou desde a das 7h, o que ela achou continua
no relatório. **A leitura nunca muda código nem configuração**: só datas do calendário e chamados
que esperam você.

### Pergunte à IA

Aba própria do Emissor fiscal. A pessoa pergunta ("por que a Fumaça teve recusa hoje?", "a SEFAZ de
SP está no ar?", "o que muda em 14/12?") e a IA responde com o **retrato do emissor naquela hora**
(`FiscalAskService.snapshot`): notas de hoje por emissor, recusas agrupadas de hoje e de 7 dias,
contingência, restaurantes com nota ligada (nome, estado, emissor, o que falta), SEFAZ por estado,
as regras dos estados citados e dos que têm restaurante, a última leitura diária e o calendário.

- Pergunta sobre norma (NT, schema, MOC, ajuste, convênio, reforma...) usa a pesquisa na internet
  do OpenRouter (`web`, 3 resultados) e a resposta mostra os links (só `https`, sem usuário e senha).
- **Nunca vão para a IA**: certificado, senha, token, CSC, CSRT, CPF ou e-mail. O retrato só tem
  contagens, nomes de restaurante e textos padrão (nem o CNPJ vai); da pergunta saem CPF, e-mail e
  telefone (`maskPersonal`) antes de enviar e de guardar.
- **Limite**: 20 perguntas por hora por pessoa (contadas em `platform_fiscal_questions`, guardadas
  por 90 dias) e 10 por minuto por endereço.

Testes: `apps/api/test/emissor-ia.e2e.test.ts` (páginas oficiais e IA falsas, sem internet) e
`apps/api/src/platform/fiscal-ai/fiscal-ai.test.ts`.

## O que vai para o governo

| Documento | Para que serve | No Comandou |
| --- | --- | --- |
| **NFC-e** (modelo 65) | É o "cupom fiscal" de hoje. Sai em toda venda ao consumidor final: balcão, mesa, delivery, retirada. | Pronto. Por pedido ou pela comanda inteira, automática ao pagar (opcional), com CPF na nota. |
| **NF-e** (modelo 55) | Nota "grande", com destinatário identificado. Usada quando uma empresa compra (evento, marmitas para firma), em devolução ou em venda para outro estado. | Pronto. Nasce como rascunho, você confere o destinatário e emite. |
| **Cancelamento** | Desfaz uma nota autorizada. NFC-e: em geral até 30 minutos. NF-e: até 24 horas. | Pronto, com justificativa de 15 caracteres ou mais. |
| **Inutilização** | Avisa a SEFAZ que um número de nota foi pulado e não será usado. | Pronto (Fiscal > Inutilizar). |
| **Carta de correção** | Corrige um detalhe de uma NF-e (não serve para valor nem para NFC-e). | Pronto. |
| **Contingência offline** | Se a SEFAZ estiver fora do ar, a NFC-e sai mesmo assim e é mandada depois (prazo de 24 horas). | **Novo nesta versão.** Veja abaixo. |
| **Notas recebidas** | Notas que os fornecedores emitem contra o CNPJ do restaurante. A "manifestação" confirma que a compra aconteceu. | Pronto (Fiscal > Recebidas). |

O antigo **ECF** (a impressora fiscal com bobina lacrada) e o **SAT** de São Paulo foram trocados
pela NFC-e, que não precisa de equipamento especial: basta uma impressora térmica comum. Em São
Paulo a troca do SAT pela NFC-e ainda está em andamento, então confirme com a contabilidade a data
que vale para o seu CNPJ.

**NFS-e** (nota de serviço, da prefeitura) não é usada pelo restaurante na venda de comida. A taxa
de serviço (os 10% do garçom) entra na própria NFC-e como "outras despesas", e é assim que o
Comandou faz.

## Acesso do contador (0.346)

Em Equipe dá para criar a pessoa com o perfil **Contador** (`accountant`, só `fiscal:read`). Ela
entra com e-mail e senha pelo link de Equipe › Copiar link (abre em `/fiscal`) e só vê o Fiscal:
notas emitidas e recebidas, inutilizações e **Exportar XMLs** (um .zip por período, com as
canceladas numa pasta separada). Não emite, não cancela, não mexe na configuração e não vê pedidos,
caixa, clientes nem o financeiro. Rota nova de leitura do fiscal aceita `fiscal:read`; a que emite,
cancela ou configura, nunca.

**Desde a 0.388** o contador também tem `fiscal:rules`: vê e muda os **Padrões fiscais** (criar,
editar, ligar itens e NCMs) e o quadro **Reforma tributária** da mesma tela
(`GET/PUT fiscal/tax-reform`). Certificado, CSC, ambiente de produção, emitir e cancelar seguem só
com o dono e o gerente (`fiscal:manage`/`fiscal:emit`).

## Cartão e Pix na nota (0.385)

A nota diz como o cliente pagou. No cartão, a SEFAZ quer saber **quem passou o cartão** (o CNPJ da
empresa da maquininha, a "credenciadora"), a **bandeira** e o **código de autorização** que sai no
comprovante. Em CE, GO, MT, PB, RN e RS isso é obrigatório (vinculação do pagamento); nos outros
estados vai quando o Comandou sabe.

- **Pago pelo PagBank do Comandou** (cardápio, mesa, conta): a nota sai completa sozinha, como
  pagamento integrado.
- **Maquininha do caixa**: o dono escolhe a empresa da maquininha em Fiscal › Configuração › NFC-e
  › **Pagamentos na nota**. Nos estados que exigem (ou se o dono ligar), o Fechar conta pergunta a
  **Bandeira** e o **Código de autorização** ao receber no cartão.
- **Pix**: QR Code gerado na hora com o valor (maquininha ou sistema) é o **Pix dinâmico**, código
  17. QR Code fixo no balcão ou chave Pix digitada é o **Pix estático**, código 20. O dono escolhe
  qual é o do caixa; Pix com comprovante (cardápio e mesa) sai sempre como 20.

## IBS e CBS para o regime normal (0.385)

IBS e CBS são os impostos novos da reforma tributária. Para empresa do **regime normal** o
preenchimento é obrigatório desde 03/08/2026 (em 2026 com alíquotas de teste, sem pagar). A SEFAZ
ainda aceita a nota sem eles (a rejeição 1115 não tem data em produção), então o Comandou **avisa e
não barra**: Padrões fiscais mostra quais padrões estão sem IBS/CBS e o assistente IA aponta em
Problemas agora. O comum é CST 000 e classificação 000001 (bar e restaurante: CST 200 e 200047);
confirme com a contabilidade.

**Quando a SEFAZ marcar a data (0.388):** o Super Admin põe a data de produção na linha
`ibscbs_obrigatorio` do calendário fiscal (Emissor fiscal). Daí em diante (e sempre em homologação)
a nota do regime normal sem IBS/CBS vira erro antes de enviar, com o padrão que falta
(`ibsCbsRequired` do shared), sem atualização do sistema.

## Reforma tributária no Simples Nacional (0.388)

A partir de 14/12/2026 (NT 2026.005) a nota do Simples leva campos novos: o **regime do IBS/CBS**
(`tpRegimeIBSCBS`; vazio = pelo DAS, o comum), a **atividade do Simples** em cada item (`cAtivSN`,
01 para restaurante) e as **alíquotas do IBS e da CBS do Simples** (`gTribSN`), que o contador
calcula pela faixa do DAS. Tudo em Fiscal › Padrões fiscais › Reforma tributária. Sem a alíquota da
CBS a nota sai sem o `gTribSN` (a SEFAZ aceita; a cobrança começa em 2027). MEI não leva nada disso.
O emissor segue a tabela de preenchimento da NT (`regraSimplesRtc` em `nfe-xml.ts`).

## DANFE em PDF da NF-e (0.388)

A NF-e do emissor do Comandou ganhou o DANFE em PDF (A4, com canhoto, código de barras da chave e
várias folhas quando tem muitos itens): botão na nota (`GET fiscal/documents/:id/danfe`) e anexo no
e-mail junto com o XML. Nota cancelada sai com a marca CANCELADA; homologação, com "SEM VALOR
FISCAL". Código em `emissor/danfe.ts` e `emissor/code128.ts`.

## O que NÃO vai para o governo

Estes papéis são só do restaurante e o cliente. Eles precisam ter escrito **"não é documento
fiscal"** quando parecem uma conta:

- **Comprovante de fechamento / conferência de conta**: o papel que o cliente confere antes de pagar.
  No Comandou ele aparece na tela ao fechar a mesa ou a comanda, com pré-visualização e o botão
  Imprimir, e o formato é personalizável (veja "Modelos de impressão").
- **Comanda da cozinha e do bar**: o pedido que sai em cada setor.
- **Comprovante da maquininha de cartão**: quem emite é a maquininha ou o banco.
- **Fechamento de caixa, sangria e suprimento**: controle interno.
- **Recibo de entrega e acerto do entregador**: controle interno.

## Contingência offline (novo)

Quando a SEFAZ do estado sai do ar, antes a nota ficava parada e o caixa ficava sem cupom. Agora a
Focus emite a NFC-e em **contingência offline**:

- O cupom sai com os avisos obrigatórios **"EMITIDA EM CONTINGÊNCIA"** e **"Pendente de
  autorização"**, em duas vias: uma para o cliente e uma que fica no estabelecimento.
- A nota vale para o cliente na hora. A Focus manda para a SEFAZ sozinha quando ela voltar, e o
  Comandou acompanha por até cerca de 18 horas, dentro do prazo de 24 horas.
- Na lista de notas aparece "contingência pendente". O botão **Atualizar** consulta na hora.
- Enquanto está pendente, a nota **não pode ser cancelada** (regra da SEFAZ). Depois que a SEFAZ
  recebe, o cancelamento volta a funcionar normalmente.
- Se a SEFAZ recusar a nota ao receber, ela aparece como recusada, com o motivo, e é só corrigir e
  emitir de novo. O número é o mesmo.
- **Santa Catarina não aceita** NFC-e em contingência offline, então lá ela fica desligada.

A opção fica em Fiscal > Configuração, ligada por padrão. Ela é enviada para a Focus no próximo
"Salvar" da tela Empresa. No modo "token próprio", quem liga é o próprio restaurante, no painel da
Focus.

## O que o cupom da NFC-e precisa ter (já sai assim)

Nome, CNPJ, inscrição estadual e endereço do restaurante. Os itens com quantidade, valor unitário e
total. Os totais, os descontos e os acréscimos. A forma de pagamento. A chave de acesso em blocos
de 4 números, com o site de consulta. O CPF do consumidor, ou "consumidor não identificado".
Número, série, protocolo e data de autorização. O QR Code. Os tributos aproximados (Lei
12.741/2012). Em homologação, sai "sem valor fiscal". O final do cupom é livre: o restaurante pode
pôr agradecimento, Wi-Fi ou redes sociais em **Impressão > Modelos de impressão > Rodapé do cupom
fiscal**. O corpo do cupom não muda, porque o leiaute é obrigatório.

## Modelos de impressão (o "Jinja" do Comandou)

Em **Impressão > Modelos de impressão** o restaurante muda o formato de quatro papéis: a
conferência de conta, a via de entrega, a comanda da cozinha e o rodapé do cupom fiscal. A
linguagem é a **Liquid**, que funciona do mesmo jeito que o Jinja. Desde a 0.226 o padrão é no
estilo cupom (logo e nome grande no topo, campos em coluna, observação em destaque, tabela de itens
e total grande):

```liquid
{% if loja.logo %}{{ loja.logo }}
{% endif %}{{ loja.nome | upcase | grande: "centro" }}
{{ "=" | traco }}
{% assign num = "#" | append: pedido.numero %}{{ "PEDIDO:" | campo: num | negrito }}
{{ "DATA:" | campo: pedido.data }}
{% for item in itens %}{{ item.quantidade_formatada | coluna: 6 | append: item.nome | linha: item.total_formatado, 42, 6 }}
{% endfor %}{{ "TOTAL:" | linha: totais.total_formatado, 21 | grande }}
```

- `{{ ... }}` mostra um dado e `{% for %}` / `{% if %}` fazem listas e condições.
- Ajudantes da bobina: `dinheiro`, `linha` (texto à esquerda e valor à direita, com largura e recuo
  opcionais), `campo` (rótulo e valor em coluna), `coluna`, `centro`, `traco`, `quebra`, `recuo`
  (quebra com as linhas de baixo recuadas, para nome comprido de item; 0.274) e `qtd`.
- Estilo (a linha inteira): `negrito`, `grande` (largura e altura duplas, 21 colunas) e a logo da
  Loja online por `loja.logo`. No texto saem como marcas no começo da linha (`@@N@@`, `@@G@@`,
  `@@LOGO@@`, além do `@@QR@@` da NFC-e), definidas em `packages/shared/src/print-marks.ts`; o
  aplicativo Comandou Impressão 1.11+ troca por ESC/POS (`ESC E`, `GS !`, `GS v 0`). Aplicativo
  mais antigo recebe o papel sem as marcas (`plainPrintText` no `claim`). Texto que vem do cliente
  tem o `@@` desfeito antes de montar o papel, para ninguém imprimir QR Code pela observação.
- **Editor visual** (0.278, pedido do David: "tipo um Canva"): a aba abre no modo **Visual**, ao
  lado do **Código**. O papel vira uma lista de partes (logo, nome, endereço e telefone da loja,
  número, data, mesa, cliente, endereço de entrega, observação, itens, totais, pagamentos, CPF,
  texto livre, linha, espaço e QR Code com link). Tocar numa parte do papel (ou da lista) escolhe;
  a barra de cima muda o **tamanho** (normal, 42 letras por linha; grande, 21 e sempre em negrito),
  o **negrito**, as **maiúsculas**, o **alinhamento** e o desenho da linha (traço, duplo,
  pontinho, estrela…); a coluna da direita muda o texto, o rótulo ("DATA:") e as opções (itens com
  ou sem preço, complementos, observação do item, cabeçalho). Arrastar na lista muda a ordem (a
  logo vai para o topo, para o fim ou para onde quiser), o olho esconde sem apagar, e há Desfazer e
  Refazer (Ctrl+Z). **Estilos prontos**: Clássico (igual ao padrão do Comandou), Moderno (tudo no
  meio, linhas de pontinhos), Econômico (sem logo, gasta menos papel) e Destaque (número e total
  grandes). A impressora térmica tem uma letra só: não há escolha de fonte, e a tela diz isso.
  Por dentro, `packages/shared/src/print-layout.ts` (`compileLayout`) transforma as partes no
  mesmo Liquid do modo código e guarda as partes num comentário no começo do modelo
  (`{% comment %}comandou-visual …{% endcomment %}`, lido por `readLayout`); a API, a impressora e a
  IA não mudam. A prévia do visual vai com uma linha de marca antes de cada parte (`\uE000` + id,
  tirada por `splitLayoutPreview`) para saber de qual parte é cada linha; isso nunca vai para a
  impressora. Modelo escrito no código, ou mudado no código ou pela IA depois do visual, abre no
  visual como está, com a opção de começar de um estilo pronto ou voltar às partes de antes.
  O teste `apps/api/src/printing/print-layout.test.ts` confere que todo estilo monta, cabe na
  bobina, volta para o visual e que o Clássico imprime igual ao padrão. Filtro novo para o QR
  Code: `{{ "https://…" | qrcode }}`; `direita` e `esquerda` agora alinham cada linha de um texto
  que já passou pelo `quebra`.
- **Prévia em tempo real** (0.274): o papel ao lado do editor muda enquanto se digita (espera
  0,35 s depois da última tecla), com o último pedido de verdade (diz qual: "Com o último pedido
  (#123)") e já com negrito, letra grande e logo. Modelo com erro mostra o erro e deixa a última
  prévia boa apagada embaixo. Papel com mudança não salva ganha uma bolinha na aba; o Salvar só
  acende quando há o que salvar; **Voltar ao padrão** desfaz.
- **Conversa com a IA** no canto da tela (botão "Montar o papel com IA" e "Montar com IA" no
  cartão; `features/printing/PrintTemplates.tsx`). Primeiro a pessoa escolhe o papel (Conferência, Via de
  entrega, Cozinha, Rodapé fiscal) e ele fica marcado na conversa; trocar a aba do editor troca o
  papel da conversa junto. A mudança aparece **só na aba Prévia**, com as linhas que mudaram
  piscando (`paper-diff.ts`); a conversa não repete o papel, e a mensagem traz **Salvar** e
  **Desfazer**/**Refazer**. No celular e no tablet a conversa é uma folha embaixo (dá para
  diminuir) e a prévia vem antes do código. Com a IA desligada, a conversa abre dizendo o porquê.
- **Como a IA trabalha (0.274)**: ela não escreve o modelo inteiro. Responde um JSON curto com
  **ações** (`adicionar_texto`, `remover` um dado ou um texto, `logo`, `trocar` um trecho, `padrao`
  e, só para refazer tudo, `reescrever`) e o servidor executa (`printing/template-actions.ts`),
  confere sintaxe e largura e devolve o modelo novo já com a prévia. Resposta que não serve volta
  para a IA com o problema (uma segunda chance, `template-ai-flow.ts`). As instruções ficam em
  `apps/api/assets/ai/impressao/instrucoes.md` e as **skills** (pedidos comuns: frase no fim,
  Wi-Fi, tirar dado, destaques, itens grandes, sem preço, endereço do motoboy…) em
  `apps/api/assets/ai/impressao/skills/*.md`, um arquivo por skill, com o exemplo de ação que o
  teste `template-skills.test.ts` aplica nos modelos padrão. Pedido que a IA errou vira skill
  nova. Raciocínio desligado e provedores mais rápidos (`reasoning: false`, `fast` no
  `OpenRouterClient.complete`): antes o DeepSeek pensava antes de responder, o pensamento comia o
  limite de tokens e a resposta chegava cortada ("Não consegui montar a mudança agora"). Nada é
  salvo pela IA. Usa a chave, o modelo e o limite do assistente do restaurante (uso gravado como
  `print_template`).
- Um modelo com erro não chega a ser salvo. Se mesmo assim algo der errado na hora de imprimir, sai
  o modelo padrão, para o caixa nunca ficar sem papel.
- Liquid foi escolhida no lugar do Jinja de verdade (que é do Python) porque roda no nosso servidor
  em JavaScript e foi feita para o cliente escrever modelo **sem conseguir rodar código**: ela não
  lê arquivos nem acessa a rede. Ainda assim limitamos o tamanho, o tempo e a memória de cada
  impressão.

## O que foi revisado na comunicação com a Focus

- Emissão, consulta, cancelamento, inutilização, carta de correção, e-mail e notas recebidas usam as
  rotas certas da API v2 da Focus.
- Referência fixa por nota: reenviar nunca duplica, e uma nota recusada é reemitida com o mesmo
  número.
- Queda da Focus ou da internet: a nota fica "processando" e é consultada, nunca reemitida às cegas.
- Delivery sai como "entrega a domicílio" e exige CPF e endereço, que é o que a SEFAZ pede
  (rejeição 787). Isso é checado antes de enviar.
- Cartão e Pix dinâmico levam o grupo do cartão e "Outros" leva a descrição, que é o que evita as
  recusas mais comuns. Desde a 0.385 o grupo vai completo (veja "Cartão e Pix na nota").
- Campos da reforma tributária (IBS e CBS, alíquotas de teste de 2026) já entram na nota.
- Corrigido nesta versão: a mensagem de cancelamento recusado às vezes vinha vazia.
- Novo nesta versão: contingência offline, com duas vias e sem permitir cancelar antes da hora.

## Auditoria de regras e campos (0.181.1)

Conferido contra o MOC, as notas técnicas 2023.003 (CFOP da NFC-e) e 2025.002 (IBS/CBS) e a tabela
oficial de cClassTrib. O que agora é barrado **antes** de ir para a SEFAZ, com a explicação na tela:

- NFC-e com CFOP fora da lista aceita (5101, 5102, 5103, 5104, 5115, 5405, 5656, 5667, 5933; 5949
  só em RS, SP, ES e AM, para gorjeta; 5403 só no CE). Rejeição 725.
- NFC-e com CSOSN 101, 201, 202, 203 ou CST 10, 30, 51, 70 (regras 382 e 386).
- CST 00, 10, 20 e 70 do ICMS sem alíquota; CST 20 e 70 sem redução da base; PIS/COFINS 01 e 02
  sem alíquota.
- Item com ICMS-ST (CST 10, 30, 60, 70; CSOSN 201, 202, 203, 500) sem CEST (rejeição 806).
- IBS/CBS sem classificação, ou CST 200 com classificação sem redução conhecida.

Corrigido:

- NFC-e manda o destinatário sempre como não contribuinte (indicador 9, sem IE): rejeição 789.
- NF-e de delivery não usa mais a presença "4" (só da NFC-e, rejeição 794): vai "2" (internet) ou
  "9" (outros).
- NF-e interestadual: 5405 vira 6404 (não existe 6405); para não contribuinte, 5101 vira 6107 e
  5102 vira 6108.
- IBS/CBS com CST 200: a nota leva a redução (`pRedAliq`) e a alíquota efetiva (`pAliqEfet`), e o
  valor sai da alíquota efetiva. A lista tinha o 200030 como "alimentos", mas ele é de dispositivos
  médicos; entraram 200047 (bares e restaurantes, 40%), 200034 (Anexo VII, 60%) e 410019 (gorjeta).
- Nota denegada (301/302) não é mais reemitida com o mesmo número: o número fica gasto, não aparece
  como "pulado" para inutilizar, e a venda pode receber uma nota nova.

Intermediador (0.192.1): pedido do iFood (`channel_orders`) sai com `indicador_intermediario = 1`,
`cnpj_intermediario` (14.380.200/0001-21, em `INTERMEDIARY_CNPJS`) e `id_intermediario` (o código
da loja no iFood). Os outros aplicativos entram na lista quando o CNPJ deles for conferido; até lá
saem sem o grupo, como antes. NF-e de pedido de aplicativo vai com presença 2 (internet).

Ainda em aberto (precisa de decisão ou da contabilidade): CNPJ dos outros aplicativos como
intermediador, DIFAL na NF-e interestadual para consumidor final, crédito do Simples no CSOSN 101 e
a taxa de serviço como base do ICMS. O Pix estático como forma 20 entrou na 0.385.

Auditoria das integrações (0.198.1): nota parada em "processando" depois de reemitir uma NF-e,
nota de homologação reaproveitada em produção e cupom impresso duas vezes foram corrigidos. Os
pontos que seguem em aberto estão em [auditoria-integracoes-2026-11.md](auditorias/auditoria-integracoes-2026-11.md).
