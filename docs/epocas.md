# Épocas do ano

Enfeites discretos nas principais datas do Brasil, no app da equipe e no cardápio do cliente
(0.367, pedido do David: "nada muito exagerado mas em lugares específicos"). Cada época aparece
sozinha **30 dias antes** e sai **no dia seguinte** ao fim dela, e só nos restaurantes em que o
Super Admin liberou.

## As datas

Regras em `packages/shared/src/seasons.ts` (`SEASONS`, `seasonDates`), testadas em
`seasons.test.ts`. Datas móveis saem da Páscoa (algoritmo de Meeus, `easterSunday`).

| Época | Data | Peso |
| --- | --- | --- |
| Carnaval | sábado a terça (Páscoa − 50 a Páscoa − 47) | 80 |
| Páscoa | domingo de Páscoa | 70 |
| Dia das Mães | 2º domingo de maio | 65 |
| Dia dos Namorados | 12/06 | 50 |
| Festa Junina | 24/06 a 29/06 (São João a São Pedro) | 40 |
| Dia dos Pais | 2º domingo de agosto | 60 |
| Dia das Crianças | 12/10 | 55 |
| Black Friday | sexta depois da 4ª quinta de novembro | 30 |
| Natal | 24/12 a 25/12 | 100 |
| Ano Novo | 31/12 a 01/01 | 90 |

**Janela:** de `início − 30 dias` (`LEAD_DAYS`) até o último dia da data. No dia seguinte ela
some. O dia é o do aparelho (fuso do navegador, `localDay`); a API só manda quais estão
liberadas, quem escolhe a do dia é a tela.

## Quando as datas se encontram

Só **uma** época aparece por vez (`pickSeason`):

1. Vence a que **acontece primeiro** (menos dias até começar; a que está acontecendo conta 0).
2. Empate: vence a de **maior peso** (tabela acima).
3. A seguinte não some: aparece escrita embaixo da saudação ("Depois: Ano Novo em 31/12").

Exemplos: de 25/11 a 24/12 mostra o Natal (e "Depois: Ano Novo"); no dia 26/12 já é o Ano Novo.
Em 2026 a Black Friday fica até 27/11 e o Natal entra no dia 28. Em maio/junho o Dia dos
Namorados vem antes da Festa Junina.

## Onde aparece

| Lugar | Componente | Aparelho |
| --- | --- | --- |
| Tela Hoje, logo abaixo do topo | `SeasonGreeting garland` (saudação, contagem, dica de venda e guirlanda) | celular |
| Tela Hoje, primeiro bloco da coluna da esquerda | `SeasonGreeting garland compact` (compacta no tablet em pé) | tablet |
| Barra de cima do PDV | `SeasonChip` (pílula com ícone e contagem; abaixo de 1279px só o ícone, a dica no `title`) | notebook |
| Logo do restaurante no menu lateral/trilho | `SeasonMark` (selo pequeno: gorro, chapéu de palha, orelhas…) | todos |
| Uma vez por dia, ao abrir o app da equipe | `SeasonSky` (chuva curta: neve, confete, corações…, some em 7 s) | todos |
| Cardápio do cliente, topo do início | `SeasonMark` no ícone do dia + `SeasonGarland` embaixo do topo | todos |
| Cardápio do cliente, uma vez por dia | `SeasonSky` | todos |

Tudo vive em `apps/web/src/features/seasons/`:

- `season.tsx`: `SeasonProvider` (calcula a época do dia a partir das liberadas; refaz a cada 10
  min), `useSeason`, `SeasonIcon` (48×48), `SeasonBadge` (24×24), `SeasonMark`, `SeasonGreeting`,
  `SeasonChip`, `SeasonGarland` (cordão medido com `ResizeObserver`, um gomo a cada ~190px;
  bandeirinhas na Festa Junina seguem o ângulo da corda) e `SeasonSky` (partículas em posições
  fixas pela razão áurea; `contained` para a prévia do Super Admin).
- `season-art.tsx`: o desenho de cada época (`SEASON_ART`): cores fixas, ícone, selo, enfeites da
  guirlanda e a partícula da chuva. As cores de época são fixas (como cor de dado), não seguem a
  marca do restaurante.
- `seasons.css` (prefixo `ssn-`): posições do selo por época e as animações.

### Regras de movimento

- Só `transform` nas animações (nunca opacidade em laço, que faz o Safari do iPhone piscar a
  tela). O teste `season.test.tsx` lê o CSS e falha se uma `@keyframes ssn-*` mexer em outra coisa.
- Toda animação fica dentro de `@media (prefers-reduced-motion: no-preference)`; com "reduzir
  movimento" os enfeites ficam parados e a chuva não aparece.
- Enfeite nunca recebe toque (`pointer-events: none`) e é `aria-hidden`; a saudação é uma
  `section` com `aria-label`.
- Peça animada do SVG usa a classe `ssn-m-*` e não tem `transform` próprio (o CSS usa
  `transform-box: fill-box`).

## Liberar no Super Admin

**Super Admin › Épocas do ano** (`apps/web/src/platform/SeasonsPage.tsx`):

- Aba **Épocas**: um cartão por época, na ordem em que vêm, com a prévia no Celular, Tablet ou
  Notebook (escolha em cima), "Ver a chuva", a situação (Na tela agora, Espera a vez, Em N dias),
  **Liberado para todos** (padrão) e quantos restaurantes estão com ela.
- Aba **Por restaurante**: busca, filtro por época e uma pílula por época em cada restaurante. A
  escolha do restaurante vence o padrão (bolinha na pílula); **Seguir o padrão** apaga as escolhas
  dele; "igualar" no cartão da época apaga as escolhas de todos para aquela época.

Tudo começa **desligado**: nada aparece até liberar.

### API e banco

- Migração `0165_epocas_do_ano.sql`: `platform_seasons` (padrão de cada época) e
  `tenant_seasons` (escolha por restaurante), ambas do banco do painel com RLS
  `platform_all TO comandou_platform`.
- `apps/api/src/seasons/`: `SeasonsService` (`released(tenantId)` com cache de 60 s, limpo a cada
  mudança) e `PlatformSeasonsController` (`GET /platform/seasons`, `PUT /platform/seasons/:key`,
  `PUT /platform/seasons/:key/all`, `PUT /platform/seasons/:key/tenants/:tenantId` com
  `enabled: true | false | null`). Cada mudança vai para o registro do painel
  (`platform.season_default`, `platform.season_all`, `platform.season_tenant`).
- O `/auth/me` e o cardápio (`GET /store`) mandam `seasons` (as liberadas); falhou a leitura, vai
  vazio e nada quebra.
- Teste: `apps/api/test/seasons.e2e.test.ts`.

## Ver uma época antes da data

Em qualquer tela do app ou do cardápio, acrescente `?epoca=<chave>` no endereço (`natal`,
`ano-novo`, `carnaval`, `pascoa`, `maes`, `namorados`, `junina`, `pais`, `criancas`,
`black-friday`). Vale até fechar a aba e mostra a época mesmo sem estar liberada; `?epoca=nenhuma`
volta ao normal. A demonstração (`/experimente?epoca=natal`) é o jeito mais rápido de ver.

## Época nova

1. Chave em `SEASON_KEYS` e os textos/peso em `SEASONS` (`seasons.ts`), data em `seasonDates`,
   caso no teste.
2. Desenho em `SEASON_ART` (`season-art.tsx`) e a posição do selo em `seasons.css`
   (`.ssn-mark[data-season='…']`). O teste confere que toda época tem desenho.
3. A tela do Super Admin e a API pegam a lista sozinhas.
