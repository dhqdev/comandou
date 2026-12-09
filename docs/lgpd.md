# LGPD e proteção de dados

Como o Comandou trata dados pessoais segundo a Lei Geral de Proteção de Dados (Lei nº 13.709/2018)
e os regulamentos da ANPD. Este guia junta o que está espalhado em [segurança](security.md),
[operação](operations.md#retenção-de-dados-lgpd) e no contrato
(`apps/api/src/platform/contracts/contract-template.ts`, cláusula "Proteção de dados pessoais").

> Não é parecer jurídico. Serve para mostrar o que o sistema faz e o que cabe a cada um. Antes de
> vender em escala, peça a um advogado para revisar as políticas e o contrato.

## Quem é quem

| Dado | Controlador (decide) | Operador (trata por ordem) |
| --- | --- | --- |
| Clientes do restaurante (cardápio, pedidos, WhatsApp, reservas, comunidade) | o **restaurante** | o **Comandou** |
| Equipe do restaurante (nome, e-mail, PIN, sessões, dias trabalhados, pagamentos) | o **restaurante** | o **Comandou** |
| Quem cria o restaurante, o dono, a cobrança, o suporte e quem visita o site | o **Comandou** | — |

O contrato (art. 39 da LGPD) diz que o Comandou só trata os dados para executar o serviço, nunca
para finalidade própria, venda ou anúncio, ajuda o restaurante nos pedidos dos titulares e apaga ou
devolve os dados no fim do contrato.

## Políticas de privacidade (art. 9º)

| Onde | Quem fala | De onde vem o texto |
| --- | --- | --- |
| `/pedir/privacidade` em cada restaurante | o restaurante, com a razão social e o CNPJ do cadastro | `storePrivacyPolicy` (`packages/shared/src/privacy-policy.ts`) + `GET /store/privacy` |
| `/privacidade` no site (`comandou.com`) | o Comandou | `COMANDOU_PRIVACY_POLICY` (mesmo arquivo) |

A política do cardápio se monta sozinha com o que a loja usa de verdade (`PrivacyFactsService`):
entrega, conta, WhatsApp, atendente com IA, fidelidade, pagamento online, nota fiscal e parabéns.
Parte desligada não aparece. CPF de dono pessoa física nunca sai, só o CNPJ.

Links: Criar conta no cardápio, Conta › Privacidade e dados, Conta › Sobre, rodapé do site e o
formulário de criar o restaurante.

**Mudou o que o sistema guarda, um fornecedor ou um prazo?** Mude o texto no `privacy-policy.ts`,
a data `PRIVACY_POLICY_UPDATED`, a lista de fornecedores (`SUBPROCESSORS`) e este guia. O teste
`privacy-policy.test.ts` confere as partes obrigatórias.

## O que guardamos, para quê e por qual base legal

| Dado | Para quê | Base legal (art. 7º) |
| --- | --- | --- |
| Nome, celular, itens, observação e pagamento do pedido | preparar, entregar, cobrar e avisar | V, execução do contrato |
| Endereço e ponto no mapa | entregar e calcular a taxa | V |
| Conta do cardápio (nome, celular, senha embaralhada; e-mail, CPF, aniversário, foto, endereços, favoritos se a pessoa quiser) | manter a conta | V |
| CPF na nota | emitir a nota fiscal | II, obrigação legal |
| Pedidos, pagamentos e notas guardados por 5 anos | lei fiscal | II |
| Sessões (data, navegador, IP) e tentativas erradas de entrar | proteger a conta e evitar fraude | IX, legítimo interesse, e X, proteção do crédito |
| Promoções pelo WhatsApp | marketing | I, consentimento (`customers.marketing_opt_in`, desmarcável em Meus dados) |
| Parabéns de aniversário | relacionamento | I, consentimento: só com a data informada pela pessoa, e `birthday_opt_out` desliga |
| Posts, fotos, vídeos, comentários da comunidade | mostrar aos outros clientes | V; a pessoa publica e apaga quando quer |
| Conversa com o atendente de IA no WhatsApp | responder e montar o pedido | V; ação (reserva, pedido) só depois do SIM da pessoa, e ela pode pedir uma pessoa |
| Dados do dono e da cobrança (Comandou) | contrato, cobrança e suporte | V, II e IX |

Nada de dado sensível (art. 11): o sistema não pede saúde, religião, biometria nem nada parecido.
Observação de alergia que o cliente escreve no pedido é dele, vai só para a cozinha e sai com o
resto quando ele apaga.

## Direitos do titular (art. 18) no sistema

| Direito | Cliente do cardápio | Equipe do restaurante |
| --- | --- | --- |
| Confirmar e acessar | Conta › Privacidade e dados › **Baixar meus dados** (JSON) | o dono atende pela ficha do cliente ou pelo telefone (Clientes › **Pedido LGPD**) |
| Corrigir | Conta › Meus dados | ficha do cliente |
| Portabilidade | o mesmo arquivo JSON | o mesmo |
| Apagar | **Apagar minha conta** (senha + APAGAR) | botão Apagar na ficha ou pelo telefone |
| Saber com quem compartilha | a política de privacidade | a política |
| Revogar consentimento | desmarcar promoções e parabéns em Meus dados | ficha do cliente |
| Reclamar à ANPD | citado na política (gov.br/anpd) | — |

Apagar é **só** a função `app_privacy_erase` (migração 0122) + o que o `PrivacyService.erase`
completa (caixa do WhatsApp, foto e contato importado). A pessoa é achada pela conta e pelo telefone
(`app_phone_key`: DDD + 8 últimos dígitos). Pedidos, pagamentos e notas ficam com "Cliente
removido", sem telefone, endereço e CPF (o CPF só fica com nota autorizada). Pedido em andamento,
valor em aberto, Pix a devolver ou reserva marcada travam e a tela diz o porquê. Cada atendimento
fica em `privacy_requests` (sem dado pessoal) e no histórico.

**Tabela nova com dado de cliente** (nome, telefone, e-mail, endereço, CPF, conversa, foto, post):
FK `ON DELETE CASCADE` para `customers` ou `community_profiles`, **ou** uma linha no
`app_privacy_erase`/`PrivacyService.erase`, **e** uma parte no `export`, **e** um caso no
`test/privacy.e2e.test.ts`. Conferência de 2026-12-06: toda tabela com `customer_id` cai em
cascata ou vira `SET NULL` com o nome trocado; telefone solto (`wa_chats`, `wa_contacts`,
`wa_avatars`, `message_outbox`, `customer_phone_codes`, `store_chats`, `ai_customer_chats`,
`reservations`, `agenda_events`, `orders`) sai pela chave do telefone.

Prazo de resposta: a política promete até 15 dias (art. 19, II).

## Fornecedores (suboperadores) e transferência internacional

Lista viva em `SUBPROCESSORS` (`packages/shared/src/privacy-policy.ts`), mostrada nas duas políticas.

| Fornecedor | O que recebe | Onde |
| --- | --- | --- |
| Servidores do Comandou | tudo (banco de cada restaurante separado) | nuvem contratada |
| Backblaze B2 | backups **cifrados antes de sair** (age) | EUA ou UE |
| Resend | e-mail (destinatário, assunto, corpo) | EUA |
| OpenStreetMap (Nominatim, Photon), ViaCEP, BrasilAPI | endereço ou CEP, sem nome nem telefone | Brasil e UE |
| PagBank | pagamento online (nome, CPF e e-mail digitados na hora; o cartão vai direto para ele) | Brasil |
| SEFAZ do estado, pelo emissor do Comandou ou pela Focus NFe | dados da nota (CPF quando pedido; endereço na NF-e e na entrega quando a regra pede). No emissor do Comandou (0.370 em diante) é o próprio Comandou que transmite, e a Focus deixa de receber as notas daquele restaurante ([emissor-fiscal.md](emissor-fiscal.md#lgpd-o-comandou-passa-a-transmitir-à-sefaz)) | Brasil |
| WhatsApp (Meta), por QR Code | mensagens e códigos | EUA e outros |
| OpenRouter e o provedor do modelo | texto da conversa com a IA (sem CPF nem e-mail); no assistente da equipe, nada de telefone, e-mail ou CPF de cliente | EUA e outros |
| Asaas | cobrança da assinatura do restaurante | Brasil |
| Aplicativos de delivery ligados (iFood, 99Food, Keeta, Rappi, aiqfome) | pedidos daquele aplicativo | Brasil e outros |

Transferência para fora do Brasil (art. 33): o contrato obriga o Comandou a usar uma das hipóteses
do art. 33 (cláusulas-padrão da Resolução CD/ANPD nº 19/2024 ou equivalente). **Pendente:** guardar
os termos de cada fornecedor (DPA) numa pasta do painel.

## Segurança (art. 46)

Resumo; os detalhes e os testes ficam em [security.md](security.md).

- Banco próprio por restaurante e RLS em toda tabela (o banco recusa ler outro restaurante).
- HTTPS em tudo; backups cifrados; tokens, chaves e sessões do WhatsApp cifrados no banco.
- Senhas com scrypt; tokens só como hash; cookies `httpOnly` e `secure`.
- Permissão por função (o entregador não vê o que o gerente vê) e auditoria das ações.
- Painel do Comandou com senha + código do autenticador; ação que não volta pede o código de novo.
- Logs sem senha, cookie nem token (o pino mascara).
- Certificado A1, senha e CSC do restaurante (emissor fiscal do Comandou) cifrados, abertos só na
  memória na hora de assinar, nunca em log, tela, histórico, backup aberto ou IA.
- Limpeza automática: sessões (90 dias), idempotência (30), posição do entregador (30),
  corpo dos eventos dos aplicativos (90).

## Incidente de segurança (art. 48)

A Resolução CD/ANPD nº 15/2024 pede comunicação **em até 3 dias úteis** à ANPD e aos titulares
quando o incidente pode trazer risco ou dano relevante.

1. Siga [operations.md › Suspeita de vazamento ou invasão](operations.md#suspeita-de-vazamento-ou-invasão)
   (não apague nada, revogue sessões, gire segredos).
2. Descubra o que vazou, de quais restaurantes e de quantas pessoas (auditoria, logs, `backup_runs`).
3. Dado de cliente de restaurante: avise o restaurante na hora (ele é o controlador e comunica os
   clientes dele); o Comandou ajuda com o texto e os números.
4. Dado do próprio Comandou (donos, cobrança, site): o Comandou comunica a ANPD pelo formulário do
   gov.br e as pessoas afetadas.
5. Registre o incidente (o que, quando, quem, o que foi feito), mesmo sem comunicar: a ANPD pode
   pedir o registro por 5 anos.

## Encarregado (DPO)

Pelo art. 41 e a Resolução CD/ANPD nº 2/2022, agente de pequeno porte pode não indicar encarregado,
mas precisa de um canal para os titulares. Hoje o canal é o suporte do sistema e o contato do site.
**Pendente:** indicar o encarregado do Comandou (nome e e-mail) quando a empresa crescer, e pôr na
política do site.

## O que ainda falta

- Pedidos de titular da **equipe** do restaurante (nome, e-mail, IP das sessões) seguem manuais,
  pelo suporte.
- **Backups** guardam o dado apagado até a cópia vencer (`retention_days`, 30 por padrão).
- Termos (DPA) dos fornecedores de fora do Brasil guardados num lugar só.
- Encarregado nomeado.
- Revisão das duas políticas e do contrato por um advogado.
- **Emissor fiscal do Comandou:** antes do piloto em produção, o contrato com o restaurante tem de
  dizer que o Comandou transmite as notas à SEFAZ em nome dele (operador). Lista completa em
  [emissor-fiscal.md](emissor-fiscal.md#pendências).
