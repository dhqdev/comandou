# Emissor do Comandou comparado com o ACBr

Comparação feita em 09/12/2026, lendo o código do ACBr (SVN `trunk2`, revisão r49684) e os
repositórios do [Projeto ACBr no GitHub](https://github.com/Projeto-ACBr-Oficial), peça por peça
contra o emissor do Comandou (`apps/api/src/fiscal/emissor/`, guia em
[emissor-fiscal.md](emissor-fiscal.md)). O que mudou no código por causa dela saiu na **0.383.0**.

## Resumo

- **O caminho está certo.** O núcleo do emissor do Comandou faz o que o ACBr faz para a NFC-e e a
  NF-e de um restaurante: a mesma assinatura, o mesmo envio, o mesmo cuidado com nota sem resposta
  e os mesmos endereços de SEFAZ (183 iguais aos do ACBr; os 5 diferentes são da homologação da
  NFC-e no Amazonas).
- **"A API do ACBr é de graça" não é bem assim.** O código do ACBr é livre (LGPL), mas é em
  Pascal (Delphi/Lazarus). A biblioteca pronta para usar de outras linguagens (ACBrLib) tem a
  versão completa paga (PRO) e uma de testes com limites (DEMO). A **ACBr API** é um serviço na
  nuvem, pago por cota e crédito, do mesmo tipo da Focus: trocar uma pela outra não deixa o
  Comandou independente.
- **Melhor uso do ACBr para nós: lista de conferência.** O validador do ACBr tem as regras de
  recusa da SEFAZ escritas uma a uma. Lendo essas regras achamos três que pegam restaurante e que o
  Comandou não seguia (786, 871 e o resumo do protocolo); as três entraram na 0.383.
- **Desde a 0.384 o restaurante no emissor do Comandou não depende da Focus:** o DANFE em PDF da
  NF-e, as notas recebidas com a manifestação, a tabela completa de NCM e a consulta de CNPJ
  reserva (BrasilAPI) saem do próprio Comandou. A Focus fica como opção para quem quiser emitir
  por ela.

## O que é o ACBr de verdade

| Produto | O que é | Custo | Serve para o Comandou? |
| --- | --- | --- | --- |
| Código-fonte ACBr | componentes em Pascal (ACBrNFe, ACBrDFe…), no SVN do SourceForge, com fórum e comunidade grandes | livre (LGPL) | como **referência**: dá para ler as regras, não dá para rodar dentro da API em Node |
| ACBrLib | o mesmo código compilado em `.dll`/`.so`, com pacotes para outras linguagens (ACBrLib-Nodejs chama a biblioteca nativa por FFI) | PRO pago; DEMO com limites, só para testes | não: caixa-preta nativa dentro da API, com assinatura, travas e atualizações fora do nosso controle |
| ACBr API | serviço na nuvem (`acbr.api.br`) com SDK para Node (`acbrapi-sdk-node`), cobrado por cotas e créditos pré-pagos | pago | não: é outra Focus, com o mesmo problema de depender de terceiro por nota |

O repositório Docker do ACBr monta um PHP com a ACBrLib (DEMO baixada na hora, ou a PRO copiada
pelo assinante) para rodar os exemplos: valem as mesmas observações da ACBrLib.

**Licença.** O código do ACBr é LGPL. Ler para entender a regra é livre; copiar trecho para dentro
do Comandou traria obrigações da LGPL. O que fizemos: cada regra trazida foi escrita de novo a
partir do Manual de Orientação do Contribuinte e das notas técnicas, com o ACBr só como conferência
(os comentários no código dizem "regra conferida no validador do ACBr").

## Por que seguir com o emissor próprio

1. **Já funciona do jeito que um SaaS precisa:** vários restaurantes, fila, numeração no banco,
   contingência sozinha, XML guardado 5 anos com SHA-256, painel no Super Admin, avisos e IA. O
   ACBr é uma biblioteca para um programa instalado num computador: isso tudo teria de ser feito em
   volta dela do mesmo jeito.
2. **Tudo em TypeScript, testado no CI** contra o XSD oficial e contra a SEFAZ simulada. Uma
   biblioteca nativa não entra nesses testes do mesmo jeito.
3. **Sem custo por nota e sem terceiro no caminho.** É o motivo de sair da Focus; ACBrLib PRO e
   ACBr API trariam outro fornecedor.

## Peça por peça

| Peça | Comandou | ACBr | Situação |
| --- | --- | --- | --- |
| Chave de acesso, CNPJ com letras | sim (0.362) | sim | igual |
| XML 4.00 | montado em `nfe-xml.ts`, conferido contra o XSD oficial nos testes | gerador próprio, XSD na hora de enviar e um validador de regras de recusa | o ACBr confere mais **antes** de enviar; as regras que faltavam e pegam restaurante entraram na 0.383 |
| Assinatura | XMLDSig, C14N, RSA-SHA1, com o crypto do Node na memória (`assinatura.ts`) | igual, com OpenSSL/xmlsec | igual |
| QR Code | versão 3 na emissão normal; versão 2 com CSC na contingência | versões 2 e 3, inclusive a 3 na contingência (assinada com o certificado) | igual no que a regra exige hoje; o ACBr já tem a versão 3 da contingência pronta |
| Envio | SOAP 1.2, certificado na conexão, nota síncrona | igual (também tem o envio em lote, que o Comandou não precisa) | igual |
| Endereços das SEFAZ | tabela dos 27 estados gerada do nfephp | `ACBrNFeServicos.ini` | 183 iguais, 5 diferentes (homologação da NFC-e no AM). QR Code e consulta pela chave: 18 diferenças, a conferir na homologação (abaixo) |
| Nota sem resposta | consulta a chave antes de reenviar, adota o que a SEFAZ tem (204/539) | igual | igual; a conferência do resumo do protocolo entrou na 0.383 |
| Resumo do protocolo (`digVal`) | **0.383:** guarda a versão assinada que a SEFAZ autorizou | confere (`ValidarDigest`) | igual desde a 0.383 |
| Contingência | NFC-e off-line (tpEmis 9) com o mesmo número; NF-e pela SVC | também EPEC e formulário de segurança | o Comandou cobre o que um restaurante usa |
| Numeração e inutilização | no banco, com o número devolvido quando a SEFAZ não registrou | o programa cuida | o Comandou faz mais (vários restaurantes, sem número perdido) |
| Eventos | cancelamento, cancelamento por substituição, carta de correção | 52 tipos (manifestação, EPEC, comprovante de entrega, os da reforma tributária…) | faltam os da reforma (NT 2026.011, data ainda não marcada); **0.384:** a manifestação do destinatário (210200, 210210, 210220, 210240) direto no Ambiente Nacional |
| Notas recebidas (Distribuição DF-e) | **0.384:** direto no Ambiente Nacional (pelo NSU, com a espera de 1 hora; nota completa pela chave depois da ciência) | sim | igual |
| Consulta de cadastro na SEFAZ | não (CNPJá; **0.384:** BrasilAPI de reserva, a Focus só por último) | sim | a BrasilAPI não traz a inscrição estadual; a consulta na SEFAZ (`NfeConsultaCadastro`) pode vir depois |
| CSC pela SEFAZ (`AdministrarCSCNFCe`) | não: o restaurante digita o CSC | sim | não faz falta: poucos estados oferecem e o CSC só é preciso na contingência |
| Cupom da NFC-e (DANFCE) | texto de 42 colunas na impressora do caixa, com o QR Code | ESC/POS e PDF | igual; **0.383:** a observação das notas também sai no cupom, na mesma ordem do ACBr |
| DANFE em PDF da NF-e | **0.384:** próprio (`fiscal/danfe/`, leiaute do Anexo II do MOC) | sim (Fortes Report, FastReport) | igual |
| Guarda do XML | `fiscal_xml`, compactado, SHA-256, 5 anos | salva em pasta; guardar é do programa | o Comandou faz mais |
| Vários restaurantes, fila, painel, IA | sim | não (é biblioteca) | só no Comandou |

## O que achamos, do mais grave ao mais leve

| # | Achado | Gravidade | O que foi feito |
| --- | --- | --- | --- |
| 1 | **NFC-e de entrega sem transportador.** Com `indPres` 4 (entrega a domicílio) a SEFAZ exige o grupo do transportador com CNPJ/CPF e nome (rejeição 786). O Comandou mandava `modFrete` 9 sem transportador: toda NFC-e de delivery pelo emissor próprio voltaria recusada em produção | alta | **0.383:** a NFC-e de entrega sai com o próprio restaurante como transportador (`modFrete` 3, "transporte próprio por conta do remetente": CNPJ, razão social, IE quando tem, endereço, município e UF). Balcão e mesa seguem com `modFrete` 9 e sem transportador (754 e 753). A SEFAZ simulada passou a recusar 786 e 754 |
| 2 | **Devolução com a forma de pagamento da venda.** NF-e de devolução (e de ajuste) tem de ir com "90 - Sem pagamento" e valor zero (rejeição 871, NT 2016.002); a devolução levava os pagamentos da venda original | alta | **0.383:** `composeNote` põe "90 - Sem pagamento" quando a finalidade é 3 ou 4, testado até o XML contra o XSD |
| 3 | **Nota reenviada com outra assinatura.** Quando a SEFAZ demora, o emissor consulta a chave e, se ela não tem a nota, reenvia com a mesma chave e outra hora (outra assinatura). Se a primeira chegou nesse meio-tempo, a SEFAZ autoriza a primeira, e o Comandou guardava a última junto com o protocolo: o XML do cliente e do contador ficaria diferente do autorizado | média | **0.383:** ao adotar a nota, o emissor escolhe a versão assinada cujo resumo bate com o `digVal` do protocolo (`versaoAutorizada`). Se nenhuma bater, fica a mais nova e o log avisa |
| 4 | **Endereços do QR Code e da consulta diferentes dos do ACBr** em AM, BA, PE, RJ, RN, RR, SE e SP (QR Code) e em PB, RN e SP (consulta pela chave). A SEFAZ recusa se o endereço não for o cadastrado (395 e 878). Não dá para saber quem está certo sem testar: o ACBr às vezes guarda o endereço antigo, e o RN trocou de domínio (`set.rn.gov.br` → `sefaz.rn.gov.br`) | média | explicações novas para 395 e 878; conferir na homologação do estado escolhido e trocar em `sefaz-enderecos.ts` se a SEFAZ recusar |
| 5 | **Homologação da NFC-e no Amazonas** em outro caminho no ACBr (`nfce-services-nac`) | baixa | anotado nas pendências; testar o status do serviço na aba Estados antes |
| 6 | **Observação das notas fora do cupom.** O texto de "Observação em todas as notas" vai na nota (`infCpl`), mas não aparecia no cupom impresso; o DANFCE do ACBr imprime | baixa | **0.383:** sai no cupom depois do QR Code e antes dos tributos |
| 7 | **Sem validação das regras antes de enviar em produção.** O ACBr confere o XSD e dezenas de regras de recusa antes de mandar; o Comandou confere nos testes e confia na SEFAZ em produção | baixa | segue nas pendências. As regras que pegam restaurante já estão na montagem da nota (entrega, pagamento, troco, devolução) |
| 8 | **QR Code versão 3 na contingência.** A regra ainda aceita a versão 2 com CSC | baixa | sem mudança; o jeito do ACBr ficou anotado nas pendências para quando for exigida |

Regras do validador do ACBr (`ACBrNFe.ValidarRegrasdeNegocio.pas`) conferidas contra o Comandou:
383, 559, 610, 629, 725, 753, 754, 766, 786, 865, 866, 869, 871 e 899 já são seguidas (786 e 871
desde a 0.383); 395 e 878 dependem dos endereços do achado 4.

## O que falta para tirar a Focus de vez

Em ordem do que mais pesa:

1. **Homologar com um restaurante de verdade** (lista em
   [emissor-fiscal.md › Pendências](emissor-fiscal.md#pendências)): é onde os achados 4 e 5 se
   confirmam.
2. ~~Notas recebidas e manifestação~~, ~~DANFE em PDF da NF-e~~, ~~tabela completa de NCM~~ e
   ~~consulta de CNPJ reserva~~: feitos na 0.384 (guia em
   [emissor-fiscal.md](emissor-fiscal.md)). Falta confirmar a Distribuição de DF-e no Ambiente
   Nacional de verdade na homologação.
3. **Eventos da reforma tributária** quando a NT 2026.011 tiver data (a leitura diária abre o
   chamado).

## Próximos passos sugeridos

- Escolher o estado do piloto e homologar; na primeira nota de entrega, conferir que a SEFAZ aceita
  o restaurante como transportador e os endereços do QR Code e da consulta.
- Na homologação, apertar "Buscar notas novas" com o certificado do restaurante e conferir a
  primeira resposta do Ambiente Nacional (0.384).
- Validar a nota contra o XSD também em produção, se a imagem da API puder levar o `xmllint` (ou um
  validador em JavaScript).

## Fontes

- Código do ACBr, SVN do SourceForge, `trunk2`, revisão r49684:
  `Fontes/ACBrDFe/ACBrNFe/` (`ACBrNFe.pas`, `ACBrNFeWebServices.pas`, `ACBrNFeServicos.ini`,
  `Base/ACBrNFe.ValidarRegrasdeNegocio.pas`, `Base/ACBrNFe.Conversao.pas`) e o DANFCE em ESC/POS
  (`DANFE/NFCe/EscPos/ACBrNFeDANFeESCPOS.pas`).
- [Projeto ACBr no GitHub](https://github.com/Projeto-ACBr-Oficial): ACBrLib-Nodejs (edições PRO e
  DEMO da ACBrLib), acbrapi-sdk-node (cotas e créditos da [ACBr API](https://www.acbr.api.br)) e
  Docker.
- Rejeição 786: [Oobj](https://oobj.com.br/bc/rejeicao-786-nfce-como-resolver/),
  [Webmania](https://ajuda.webmania.com.br/pt-BR/articles/12681269-rejeicao-786-nfc-e-de-entrega-a-domicilio-sem-dados-do-transportador),
  [Buscador NCM](https://buscadorncm.com.br/nfe/rejeicoes/786).
- Rejeição 754: [Oobj](https://oobj.com.br/bc/rejeicao-754-nfce-como-resolver),
  [Buscador NCM](https://buscadorncm.com.br/nfe/rejeicoes/754).
- Campo `modFrete` e grupo `transporta`:
  [Buscador NCM](https://buscadorncm.com.br/nfe/tags-xml/modfrete),
  [transporta](https://buscadorncm.com.br/nfe/tags-xml/transporta).
- Indicador de presença na entrega:
  [Receita Estadual do RS](https://atendimento.receita.rs.gov.br/como-deve-ser-preenchido-o-campo-de-indicador-de-presenca-indpres)
  e o [fórum do ACBr](https://www.projetoacbr.com.br/forum/topic/22300-nfc-e-com-taxa-de-entrega-no-frete-sefaz-rj/).
