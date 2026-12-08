# Focus NFe simulada

Uma Focus NFe de mentira para testar a nota fiscal do Comandou **sem CNPJ, sem certificado
digital e sem SEFAZ**. Ela responde as mesmas rotas da API v2 da Focus que o Comandou usa
(`apps/api/src/fiscal/focus.client.ts`), então o caixa, a fila, o cupom com QR Code, a recusa, a
contingência, o cancelamento, a inutilização e a NF-e funcionam como funcionariam com a Focus de
verdade. **Nenhuma nota daqui vale como nota fiscal**, e a simulação é só para desenvolvimento:
nunca aponte um servidor de produção para ela.

Quando houver um CNPJ de verdade (com certificado A1 e CSC), é só tirar a variável
`FOCUS_NFE_URL_HOMOLOGACAO` e trocar o token pelo de homologação da Focus.

## Como ligar

**Com Docker** (opção A do `docs/development.md`):

```bash
# no .env
FOCUS_NFE_URL_HOMOLOGACAO=http://focus-simulada:4010
INTEGRATIONS_KEY=...   # openssl rand -base64 32 (sem ela, o token não é salvo)

docker compose --profile fiscal up -d --build
```

**Sem Docker** (opção B):

```bash
node tools/focus-simulada/server.mjs
# em outro terminal, junto com as outras variáveis da API:
FOCUS_NFE_URL_HOMOLOGACAO=http://localhost:4010 INTEGRATIONS_KEY=... pnpm dev:api
```

O painel da simulação abre em **http://localhost:4010**.

## Como configurar o restaurante

1. Fiscal › Configuração › Empresa: escolha **"Use os tokens da sua própria conta na Focus NFe"**.
2. **CNPJ do emitente**: qualquer CNPJ válido serve, só com números (um gerado no 4devs, por exemplo) ou com letras (o exemplo da Receita `12.ABC.345/01DE-35`).
3. **Token de homologação**: qualquer texto (ex.: `simulado-homologacao`). Só começando com
   `errado` ou `invalido` a simulação recusa, para testar token errado.
4. Deixe o ambiente em **Homologação** e ative a emissão.
5. Dê NCM e código fiscal aos itens (Fiscal › Padrões fiscais), faça uma venda e pague no caixa.

O modo **"Sem conta na Focus"** (cadastro pelo Comandou) também funciona: aponte
`FOCUS_NFE_URL_PRODUCAO` para a simulação e cadastre qualquer texto como Token Master em Super
Admin › Credenciais. Qualquer arquivo serve de certificado; a senha `errada` é recusada.

## Escolhendo o que acontece

No painel, **Como responder as próximas notas**:

| Modo | O que a Focus simulada faz |
| --- | --- |
| Autorizar na hora | autoriza com chave de 44 números, protocolo e QR Code |
| Demorar | responde "processando" e autoriza depois de alguns segundos |
| SEFAZ recusa (NCM) | rejeição 778, para ver a explicação na tela e reemitir com o mesmo número |
| SEFAZ recusa (CPF) | rejeição 237 |
| Contingência offline | autoriza "pendente" até tocar **A SEFAZ voltou** |
| Focus fora do ar | erro 503: a nota fica na fila e é tentada de novo |

Atalho sem abrir o painel: os **centavos do total** da venda vencem o modo.

| Total terminado em | Resultado |
| --- | --- |
| ,91 | recusada (NCM inexistente) |
| ,92 | demora e autoriza |
| ,93 | contingência offline |
| ,94 | a Focus cai duas vezes e depois autoriza |
| ,95 | recusada (CPF inválido) |

Também no painel: **Recusar cancelamentos** (rejeição 501, fora do prazo), **Apagar as notas e
recomeçar a numeração**, a lista de notas com DANFE e XML e tudo o que o Comandou pediu.

O QR Code do cupom leva à consulta da simulação (`/consulta`), não ao site da SEFAZ.

## SEFAZ simulada (emissor do Comandou)

O mesmo servidor também faz o papel da **SEFAZ** para o emissor fiscal do próprio Comandou
(`apps/api/src/fiscal/emissor`), que fala direto com a SEFAZ sem passar pela Focus. Ele recebe o
SOAP 1.2 assinado (autorização, consulta, eventos, inutilização e status) em
`/sefaz/<autorizador>/<serviço>` e responde com os códigos de verdade (100, 104, 108, 135, 204,
217, 539, 656, 778…). Liga por uma variável da API, que **nunca vale em produção** (a API não
sobe com ela):

```bash
SEFAZ_SIMULADA_URL=http://localhost:4010   # no Docker: http://focus-simulada:4010
SEFAZ_TIMEOUT_MS=5000                      # opcional: prazo de resposta (padrão 20000)
```

O restaurante precisa estar no emissor do Comandou (provedor trocado pelo Super Admin), com
certificado A1, CSC, inscrição estadual e código IBGE em Fiscal › Configuração. Qualquer
certificado `.pfx` com o CNPJ do restaurante serve (os testes geram um na hora). O cupom leva o
QR Code para `/sefaz/consulta` da simulação.

No painel, **SEFAZ simulada** tem os modos:

| Modo | O que a SEFAZ simulada faz |
| --- | --- |
| Autorizar na hora | 100, com protocolo |
| Não responder | autoriza, mas segura a conexão (o emissor consulta antes de reenviar) |
| Recusar (NCM) / Recusar (CPF) | 778 / 237 |
| Parada (108) | a NFC-e sai em contingência off-line (mesmo número) até tocar **A SEFAZ voltou** |
| Consumo indevido (656) | o emissor para de enviar daquele restaurante por 1 hora |
| Fora do ar / Serviço desativado | 503 / 404: contingência, ou SVC na NF-e |

Os centavos do total valem aqui também (mesma tabela de cima). A lista mostra as notas, os
eventos e as inutilizações que chegaram; **Recusar cancelamentos** e **Apagar as notas da SEFAZ
simulada** também.

## Variáveis

| Variável | Padrão | Para quê |
| --- | --- | --- |
| `FOCUS_SIM_PORT` | `4010` | porta |
| `FOCUS_SIM_HOST` | `127.0.0.1` | endereço que escuta (`0.0.0.0` no Docker) |
| `FOCUS_SIM_PUBLIC_URL` | `http://localhost:4010` | endereço do DANFE e do QR Code no navegador |
| `FOCUS_SIM_UF` | `SP` | estado na chave de acesso |
| `FOCUS_SIM_DELAY_MS` | `6000` | espera do modo "Demorar" |
| `FOCUS_SIM_DATA` | (memória) | arquivo `.json` para guardar as notas entre reinícios |

## Por dentro

- `sim.mjs`: a regra, sem rede (`FocusSim.handle`). Rotas: emitir, consultar e cancelar NFC-e e
  NF-e, inutilização, carta de correção, e-mail, NCM, notas recebidas e manifestação, empresas
  e consulta de CNPJ.
- `pages.mjs`: o painel, o DANFE e a consulta.
- `sefaz.mjs`: a SEFAZ simulada, sem rede (`SefazSim.handle`): autorização síncrona, consulta,
  cancelamento, substituição, carta de correção e inutilização.
- `server.mjs`: o servidor HTTP, sem dependências.
- Testes: `node --test tools/focus-simulada/*.test.mjs` (a regra, a SEFAZ e o servidor),
  `apps/api/test/focus-simulada.e2e.test.ts` (o Comandou inteiro emitindo pela Focus simulada) e
  `apps/api/test/emissor-proprio.e2e.test.ts` (o emissor do Comandou contra a SEFAZ simulada:
  autorizar, cupom, XML, e-mail, cancelar, recusa, SEFAZ que não responde, contingência e
  inutilização). Mudou o que o Comandou manda ou lê da Focus ou da SEFAZ? Todos precisam
  continuar verdes.
