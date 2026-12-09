# Bot do Telegram do Super Admin

Desde a 0.382 a aba **Telegram** do Super Admin (`admin.<domínio>/telegram`) ocupa o lugar do
WhatsApp no menu. Ela liga um bot do Telegram só do painel: um menu de botões com emojis para
consultar a VM e o sistema a qualquer hora, avisos na hora quando algo sai do normal e o resumo do
dia. As conversas do WhatsApp do painel seguem em `/whatsapp` (fora do menu) e o menu do admin
pelo WhatsApp continua funcionando (guia em [whatsapp.md](whatsapp.md)).

## Ligar o bot (uma vez)

1. No Telegram, abra o [@BotFather](https://t.me/BotFather) (o oficial tem o selo azul) e mande
   `/newbot`.
2. Escolha o nome que aparece nas conversas (ex.: *Comandou Painel*) e o usuário, terminando em
   `bot` (ex.: *comandou_painel_bot*).
3. Copie o token que ele responde (`123456789:AAH…`) e cole em **Super Admin › Credenciais ›
   Telegram**. O painel testa (`getMe`), guarda cifrado e, se o painel estiver em https, já liga o
   bot: `setWebhook`, os comandos do menu "/" (`setMyCommands`) e a descrição do bot.
4. Se não ligou sozinho (ex.: o painel estava em http), toque em **Conectar** na aba Telegram.
5. Toque em **Ligar meu Telegram**: aparece um QR Code e o link `t.me/<bot>?start=<código>`. Abra,
   toque em **Começar** no bot e pronto: chega o menu e os avisos passam a chegar ali.

O código vale 15 minutos e uma vez só. Cada Super Admin liga o próprio Telegram (dá para ligar
mais de um aparelho). Se o token vazar, mande `/revoke` para o BotFather e cole o novo em
Credenciais (o bot antigo some do painel até conectar de novo). `/setuserpic` no BotFather põe a
foto do bot.

## O menu

`/menu` (ou `/start`) abre o menu principal. Cada botão troca a tela **no mesmo balão**
(`editMessageText`), como um app; 🔄 Atualizar relê e 🏠 Menu volta.

| Botão | O que mostra |
| --- | --- |
| 📊 Resumo geral | o resumo do sistema (o mesmo do menu do WhatsApp, `PlatformWaChecks.summary`) e a linha da VM |
| 🚨 Problemas agora | a varredura geral (`PlatformWaChecks.issues`) mais os problemas da VM |
| 🖥️ Servidor (VM) | máquina, tempo ligada, CPU, carga, memória, discos com barrinha, rede, Docker, sistema e atualizações (agente do servidor `/v1/status` e `/v1/vm`) |
| 🐳 Serviços | cada serviço do Docker com réplicas rodando e o último erro |
| 🩺 Saúde do sistema | a saúde do painel (`PlatformWaChecks.health`) |
| 🗄️ Bancos | servidores de banco (`PlatformWaChecks.servers`) |
| 🏪 Restaurantes / 🔎 Buscar | lista paginada (8 por tela) e busca por nome; a ficha tem Visão geral, Movimento, Varredura, Equipe, Histórico, Banco e backup, Abrir no painel e Limpar o cache |
| 💾 Backups | a situação dos backups (`PlatformWaChecks.backups`) e os botões Fazer backup agora e Testar restauração |
| 🎉 Novos e testes | restaurantes novos e em teste (`PlatformWaChecks.newcomers`) |
| 💰 Cobrança | a cobrança (`PlatformWaChecks.billing`) |
| 🔔 Meus avisos | liga e desliga os avisos, o resumo e cada assunto, ali mesmo |
| ❓ Ajuda | como usar |

Comandos do "/": `/menu`, `/status`, `/vm`, `/servicos`, `/problemas`, `/backups`,
`/restaurantes`, `/avisos` e `/ajuda` (também aceita `/saude`, `/bancos`, `/cobranca` e `/novos`).
Texto que não é comando vira busca de restaurante.

Ações (backup agora, teste de restauração, limpar cache) pedem confirmação num segundo botão e
ficam no registro do painel (`telegram.menu_action`).

## Avisos e resumo do dia

A varredura roda a cada `PLATFORM_TG_ALERTS_SECONDS` (120 s; 0 desliga) com o bot ligado e
conectado. Ela junta:

- a varredura geral do painel (`PlatformWaChecks.issues`, as mesmas chaves do menu do WhatsApp:
  backups, sites, servidores de banco, serviços, suporte, chamados, cobrança, nota fiscal…);
- a VM (`tg-vm.ts`, `vmFindings`): disco ≥ 80% (atenção) e ≥ 90% (problema), memória ≥ 93%, carga
  de 5 min acima de 2× os núcleos, Docker sem leitura, serviço com menos réplicas que o pedido e o
  agente sem resposta. Memória, carga, serviços e agente só avisam depois de 5 minutos assim (uma
  atualização troca as réplicas e passaria por problema);
- restaurante novo nas últimas 24 h e a versão nova no ar (`app:version:<versão>`).

Cada problema tem uma chave estável (`platform_tg_alerts`): avisa uma vez quando aparece e manda
"✅ Voltou ao normal" quando some (só problema e atenção; novidade não "volta"). Se voltar em menos
de 6 h depois de resolvido, não avisa de novo (problema que pisca); depois disso, avisa. O assunto de cada chave sai de `topicOf` (`tg-menu.ts`): 🖥️ servidor, 💾
backups, 🏪 restaurantes, 🎉 novos, 💰 cobrança, 💬 suporte, 🧾 fiscal e 🚀 versões; cada conversa
escolhe os seus na tela ou no botão 🔔 Meus avisos.

O resumo do dia sai no horário de Brasília escolhido na tela (padrão 8 h) para as conversas com o
resumo ligado, uma vez por dia mesmo com várias réplicas (`last_summary_on`). **Mandar o resumo
agora** manda na hora.

Problema novo para o Telegram: se for da varredura geral, entra sozinho (um `add` em `issues()` de
`admin-checks.service.ts`); se for da VM, uma entrada em `vmFindings` com chave estável; se a chave
começar com um prefixo novo, ensine o assunto em `topicOf` (o teste `tg-menu.test.ts` confere).

## Segurança

- **Só quem o painel ligou.** Conversa desconhecida não recebe nada (só o `/start` ganha "este bot
  é do painel"); botão de conversa desconhecida responde "Sem acesso". A ligação é pelo código de
  uso único de 15 minutos, gravado com o Super Admin que o gerou (`platform_tg_link_codes`).
  Desligar o Super Admin (`disabled_at`) tira o acesso das conversas dele.
- **Webhook** em `admin.<domínio>/api/v1/platform/telegram/webhook/<pedaço sorteado>`, sem sessão
  e sem o cabeçalho anti-CSRF (o Telegram não manda): o pedaço do endereço tem de bater e o
  `X-Telegram-Bot-Api-Secret-Token` também (guardado só como sha256, comparado em tempo constante);
  300 chamadas por minuto. Conectar de novo sorteia outro pedaço e outro segredo.
- **Atualização repetida** (o Telegram reenvia quando a resposta demora) é ignorada pelo
  `update_id` (`platform_tg_updates`, guardado 1 dia).
- **Token** cifrado com a chave mestra (`platform_credentials`, nome `telegram_bot`, contexto
  `platform:telegram_bot`); nunca volta para a tela, só o final.
- O registro do bot (`platform_tg_log`, 30 dias) guarda só a primeira linha de cada mensagem.

## Onde fica o código

| Caminho | O que é |
| --- | --- |
| `apps/api/src/platform-telegram/tg-menu.ts` | puro: HTML do Telegram (`waToHtml`, `clipHtml`), botões e `callback_data` (`parseRoute`), teclados, comandos, assuntos (`topicOf`) |
| `apps/api/src/platform-telegram/tg-vm.ts` | puro: telas da VM e dos serviços e os problemas da VM (`vmFindings`) |
| `telegram.client.ts` | token (cifrado), chamadas à API de bots (`fetcher` trocável nos testes) |
| `telegram-bot.service.ts` | o que chega: `/start <código>`, comandos, busca, botões, telas e ações |
| `telegram-alerts.service.ts` | varredura, avisos, "voltou ao normal", resumo do dia e limpeza |
| `telegram.service.ts` + `telegram.controller.ts` | a tela, Credenciais › Telegram e o webhook |
| `apps/api/db/migrations/0176_bot_do_telegram.sql` | tabelas `platform_tg_*` |
| `apps/web/src/platform/TelegramPage.tsx` | a tela do Super Admin (prévia do menu num celular, quem recebe, passo a passo, registro) |

Testes: `tg-menu.test.ts`, `tg-vm.test.ts` e `apps/api/test/platform-telegram.e2e.test.ts` (Telegram
falso pelo `TelegramClient.fetcher`).
