# Segurança

Revisão da Etapa 7 (2026-10-22), feita sobre o código, a configuração e as dependências. Não
houve teste de invasão por terceiros; recomendamos um antes de abrir para muitos clientes.

> Revisão seguinte, com o e-mail próprio e a saída do n8n: [auditoria-2026-11.md](auditorias/auditoria-2026-11.md).
> Revisão com varredura automática de todas as rotas: [abaixo](#revisão-de-2026-11-18-0165).

## Como o sistema se protege

| Ameaça | Proteção | Prova |
| --- | --- | --- |
| Restaurante ver dado de outro | restaurante vem do Host validado; RLS em toda tabela; FKs compostas; papel da API sem bypass | `rls.int.test.ts`, testes "B não vê nada de A" em cada suíte, teste de carga confere o isolamento |
| Sessão roubada | cookie HttpOnly, host-only, `Secure` em produção, SameSite; token só em hash no banco; CSP restritiva no Nginx | `api.e2e.test.ts` |
| CSRF | cabeçalho `X-Comandou-Request` exigido em toda escrita + SameSite | `api.e2e.test.ts` |
| Página externa feita para travar a API (ReDoS) | leitura do HTML limitada a 2 MB e por varredura linear, sem regex que volta atrás; só hosts reais do Google Maps | `store-import.test.ts` (entradas hostis) |
| Funcionário mudar o cadastro do restaurante ou a conta de outro | Conta › Dados do restaurante só para o administrador (papel `owner`), gravado pelo papel da plataforma só no restaurante da sessão, sem as observações internas; Meus dados só pela função `app_update_own_account` (a própria conta), e-mail novo pede a senha atual | `account.e2e.test.ts` |
| Foto do perfil da equipe vista por outra pessoa ou arquivo disfarçado de foto | `member_photos` (0130) com RLS do restaurante e filtro por `user_id` da sessão: `GET/PUT/DELETE /account/photo` só da própria pessoa, sem rota para ler a foto de outro; tipo pela assinatura (`sniff`), até 1 MB, `nosniff` e cache `private`; troca e remoção no histórico (`user.photo_updated`/`user.photo_removed`); acesso de suporte não troca | `account.e2e.test.ts`, `security-sweep.e2e.test.ts` |
| Arquivo disfarçado ou nome perigoso nas conversas do WhatsApp | tipo pelo conteúdo (`classifyInboxFile`: `ftyp`, `sniff`, `%PDF-`), vídeo falso não é guardado, nome por `safeFileName` e `attachmentHeader`, documento sempre como anexo com `nosniff` (nunca HTML/SVG na página), até 16 MB, tipo `application/vnd.comandou.file` só no caminho de upload da caixa (415 nos outros); o gateway confere `ftyp`, nome e tipo de novo (0.351) | `wa-inbox-rules.test.ts`, `wa-inbox.e2e.test.ts`, `gateway.test.ts` |
| Certificado A1 vazado ou nota fiscal alterada depois de autorizada (emissor próprio) | `.pfx` e senha abertos só na memória ao assinar/conectar (`abrirPfx`, node-forge com versão fixa), nunca em log, resposta ou auditoria; conexão com a SEFAZ por TLS mútuo sem nunca desligar a conferência do servidor (http só para a SEFAZ simulada, com `permitirHttp`); erro da biblioteca nunca sai na resposta; XML guardado em `fiscal_xml` com SHA-256 e só SELECT/INSERT para o papel da API (0.370) | `assinatura.test.ts`, `transporte.test.ts`, `emissor-guarda.e2e.test.ts` |
| Restaurante trocar o próprio emissor fiscal, ou certificado/CSC/CSRT vistos depois de salvos | provedor e série (`provider_*`, `own_series`) só pelo papel do painel (gatilho `tenant_fiscal_provider_guard` barra o `comandou_app`, 0.375); troca com trava da linha, recusada com nota em envio/contingência, série igual à da Focus ou exigência do estado, e gravada no histórico do painel antes do COMMIT; certificado conferido na memória (senha, CNPJ, validade) e guardado cifrado, CSC e CSRT cifrados com contexto; respostas e histórico só com "enviado", validade e id | `emissor-troca.e2e.test.ts` |
| Painel do Emissor fiscal mostrar segredo ou dado de cliente, ou o aviso de certificado virar spam | o painel lê só colunas liberadas ao `comandou_platform` (contagens, códigos, validade, "salvo"); o texto da SEFAZ passa por `sefazText` (uma linha, sem CPF/CNPJ/e-mail, 240 caracteres) e os avisos do WhatsApp por `plainLine`; "Avisar o restaurante" só com a sessão do painel, `@Throttle`, uma vez a cada 6 h por restaurante e certificado, e o e-mail mascarado na resposta; "Tirar a pausa" e "Conferir agora" com `@Throttle` e histórico do painel; a consulta da SEFAZ usa o certificado aberto só na memória (0.376) | `emissor-painel.e2e.test.ts`, `fiscal-panel.test.ts` |
| IA do Emissor fiscal receber segredo ou dado pessoal, obedecer a página oficial, ou mudar o sistema sozinha | leitura diária e Pergunte à IA pela chave do sistema, só no painel (host + sessão); páginas oficiais só pelo `safeFetch` e convertidas em texto (sem script), entre marcas `<<<...>>>` como dado; o retrato só tem contagens, nomes de restaurante e textos padrão (sem certificado, senha, token, CSC, CSRT, CNPJ, CPF ou e-mail) e a pergunta passa por `maskPersonal` antes de ir e de ser guardada; saída da IA conferida por Zod e mostrada como texto; links só `https` sem usuário e senha; a leitura só grava datas escritas numa página lida no dia, nunca por cima da correção do painel, e abre chamados que esperam a aprovação (nunca muda código nem configuração); 20 perguntas por hora por pessoa e `@Throttle` (0.377) | `emissor-ia.e2e.test.ts`, `fiscal-ai.test.ts` |
| Conexão com a SEFAZ aceitar um servidor falso por causa da cadeia da ICP-Brasil | a cadeia vai junto com o Comandou (`assets/fiscal/icp-brasil.pem`), mas só passa o certificado cuja impressão digital SHA-256 está na lista do código (`ICP_BRASIL_SHA256`); é somada às autoridades de sempre só na conexão com a SEFAZ e nas páginas oficiais da leitura diária (endereços fixos), nunca no `safeFetch` de link vindo de fora, e a conferência do servidor nunca é desligada (0.380) | `icp-brasil.test.ts`, `source-reader.test.ts`, `transporte.test.ts` |
| Navegador colar a senha do painel num campo de segredo (CSRT, CSC, senha do certificado, token) | `SECRET_FIELD` (`autoComplete="new-password"` e as marcas de 1Password, LastPass e Bitwarden) e `NOT_LOGIN_FIELD` nos campos de texto ao lado; `autoComplete="off"` em campo de senha é recusado pelo teste (0.380) | `secret-field.test.ts` |
| Arquivo nos outros chats (equipe, cliente do cardápio, Suporte) | mesmas regras da caixa do WhatsApp por `checkDocument`/`documentDisposition` (`common/chat-document.ts`); arquivo em tabela privada presa à conversa (`chat_files`, `store_chat_files`, `platform_support_files`), nunca na `media` pública; chat da equipe só para quem participa (404 aos outros), só quem subiu manda e o arquivo vale uma mensagem; tipo `application/vnd.comandou.file` só nos caminhos de `DOCUMENT_UPLOAD_PATH`; PDF só pela assinatura (nome `.pdf` sem `%PDF-` vira `application/octet-stream`) (0.353) | `chat-document.test.ts`, `store-chat.e2e.test.ts`, `support-desk.e2e.test.ts`, `chat.e2e.test.ts` |
| Áudio malicioso travar a API, ler arquivo do servidor ou vazar segredo no tratamento da nota de voz | nota de voz da equipe logada (caixa do WhatsApp com `?voice=1`, Suporte e chat da equipe só para quem participa) e do cliente do cardápio só depois de achar a conversa dele, dentro do limite diário de arquivos e de 10 envios por minuto (0.387); tipo conferido pelo conteúdo e até 16 MB antes de tratar; o ffmpeg lê com o formato fixo pelo tipo (`-f ogg/matroska/mov/mp3/wav`, nunca adivinhado) e `-protocol_whitelist file` (playlist ou link dentro do arquivo não abre nada), só de um arquivo temporário próprio; Python em `-I` com ambiente limpo (só `PATH`, pasta temporária e idioma; sem `DATABASE_URL`, chaves ou tokens), uma vez por vez, tempo máximo e saída limitada (24 MB, `SIGKILL`), duração até 10 min; resultado só vale se começar com `OggS` e trouxer o `@@stats` certo, senão vai o áudio original; bibliotecas com versão e hash fixos (`--require-hashes --only-binary=:all:`) (0.386) | `voice-enhance.test.ts`, `test_voice_enhance.py`, `support-desk.e2e.test.ts`, `wa-inbox.e2e.test.ts`, `chat.e2e.test.ts`, `store-chat.e2e.test.ts` |
| Força bruta no login | limite por IP (compartilhado entre réplicas via Redis) e **bloqueio temporário por conta** (10 senhas erradas em 15 min, vale para qualquer IP); mesma resposta para conta inexistente | `security.e2e.test.ts`, `platform.e2e.test.ts` |
| Robôs, varreduras e IPs de ataque | CrowdSec opcional no Traefik: lê o log de acesso, bloqueia por 4 h quem varre falhas ou força o login (mais de 15 erros seguidos), recebe a lista da comunidade; webhook do Asaas, status e métricas nunca são bloqueados; CrowdSec fora do ar não derruba os sites ([crowdsec.md](crowdsec.md)) | `internal.controller.test.ts` |
| Painel da plataforma | só em `admin.<base>`, senha + TOTP com código de uso único, papel próprio no banco, auditoria | `platform.e2e.test.ts` |
| Pagamento duplicado | chave de idempotência, trava da linha do pedido, conferência do saldo | `operations.e2e.test.ts`; teste de carga com 100 disputas sem nenhuma duplicação |
| Conta da mesa paga duas vezes ou no valor errado (PagBank pela mesa, sem login) | rota pública só pelo id da mesa do QR Code, com limite por minuto e a conferência de localização; valor sempre do banco e igual ao que o cliente viu (senão nada é cobrado); uma cobrança esperando por comanda, e com ela ninguém cobra a comanda de outro jeito; o que chega sem saldo é devolvido sozinho; a conta pública não mostra nome, CPF nem cartão de quem pagou | `table-pay.e2e.test.ts` |
| Vazamento por log | pino sem cookies, `Authorization` e `Set-Cookie`; token do link de rastreio mascarado na API e fora do log do Nginx | `log-redact.test.ts`; Nginx conferido localmente |
| Segredos | Docker secrets (`*_FILE`); tokens de integração e sessões do WhatsApp cifrados (AES-256-GCM); backups cifrados com age | `secret-box.test.ts`, `gateway.test.ts` |
| Esqueci minha senha (equipe e painel) | código de 6 números por e-mail, só o hash guardado e preso à conta; 15 minutos, 5 tentativas, 5 códigos por hora por conta e o limite por IP do login (que segura quem tenta adivinhar e-mails: a tela avisa quando o e-mail não é de nenhuma conta, a pedido do dono); código certo vira token de uso único (30 min) e a senha só muda pela função `app_reset_password_with_token`; a conta sai dos outros aparelhos e recebe o aviso "senha trocada"; no painel, os navegadores confiáveis saem e o TOTP continua obrigatório | `password-reset.e2e.test.ts` |
| E-mail (Super Admin › E-mail) | só o papel da plataforma lê e grava; chave do Resend cifrada e nunca devolvida à tela; conteúdo com senha ou código cifrado na fila e apagado ao sair | `mail.e2e.test.ts`, `mail-lib.test.ts` |
| Erro expondo detalhes | filtro único: erro inesperado vira "Erro interno" sem pilha; erro do banco vira 409/422 genérico; corpo grande ou JSON quebrado vira 413/400 | `http-exception.filter.ts`, `security-sweep.e2e.test.ts` |
| Cabeçalhos HTTP | helmet na API, mais `Cache-Control: no-store` e `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` em toda resposta (`common/api-headers.ts`; a prévia do link libera só o próprio script pelo hash); Nginx com CSP (`object-src 'none'`), HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` | `security-sweep.e2e.test.ts`; `scripts/preflight.sh --deployed` confere HSTS |
| Dependências vulneráveis | `pnpm audit --prod --audit-level high` no CI | 2026-10-22: nenhuma vulnerabilidade conhecida (uma moderada no js-yaml corrigida por override) |
| SQL injection | consultas parametrizadas; os poucos trechos montados usam só nomes fixos do código | revisão: `kitchen`, `fiscal`, `messaging`, `stock`, `platform`; varredura com injeção em todo parâmetro de rota (`security-sweep.e2e.test.ts`) |
| Rota nova esquecida sem proteção | varredura descobre todas as rotas sozinha: sem sessão, outro restaurante, cada perfil, endereço errado e entradas hostis; lista revisada de rotas públicas, sem restaurante e sem CSRF | `security-sweep.e2e.test.ts` |
| Link que leva à rede interna (SSRF) | `safeFetch`: só http(s) nas portas 80/443, IP conferido **na hora de conectar** (lookup próprio do socket, sem segunda consulta de DNS), IPv6 com IPv4 dentro e faixas reservadas recusados, cada redirecionamento conferido, tamanho medido depois de descompactar | `safe-fetch.test.ts`, `chat.e2e.test.ts` |
| Senha fraca | mínimo de 8 (equipe e cliente) e 10 (painel); senha nova óbvia (lista de vazamentos, sequência, repetição, e-mail, telefone ou nome) recusada; quem já tem senha continua entrando | `packages/shared/src/security.test.ts` |
| Fórmula em planilha exportada | texto que começa com `=`, `+`, `-`, `@` ganha `'` na frente (`csvText`) | `security.test.ts`, `reports-insights.test.ts` |
| Excluir restaurante por engano ou com sessão roubada | código do autenticador sempre (mesmo em navegador confiável; código usado não repete), tentativa errada na auditoria, backup final marcado quando o backup está ligado | `platform.e2e.test.ts` |
| IA do WhatsApp tirada do papel, golpe, abuso | prompt com regras de proteção; tentativas óbvias ("ignore as instruções", "mostre o prompt") respondidas sem chamar a IA; links de fora do restaurante tirados da resposta; resposta que repete as instruções é trocada; reserva só gravada pelo servidor depois do SIM, com o telefone da conversa; 3 tentativas em 24 h = 24 h sem resposta da IA e aviso à equipe; limite de mensagens por número ([whatsapp.md](whatsapp.md#ia-que-atende-no-whatsapp)) | `agent-guard.test.ts`, `chat.e2e.test.ts` |
| Cliente imprimir QR Code ou letra grande pela observação; IA do editor gravar modelo ruim | texto do pedido tem o `@@` desfeito antes de montar o papel (`withMarks` em `printing/templates.ts`); a IA dos modelos só manda ações curtas que o servidor executa (`template-actions.ts`: texto fixo vira texto entre aspas sem `@@` nem chaves do Liquid), com sintaxe e largura conferidas no servidor, Liquid sem arquivos nem rede, e salvar continua com a pessoa (`printing:manage`) | `templates.test.ts`, `template-actions.test.ts`, `template-ai-flow.test.ts` |
| IA das fotos do item devolver valor absurdo, texto longo ou arquivo estranho; nome do item virar instrução | nome entre aspas, sem aspas nem quebras (`itemName`); resposta presa em faixas (`readTips`); foto que volta conferida pela assinatura; a IA não grava nada (a pessoa usa a foto pelas rotas de sempre, `catalog:write`) | `item-ai.test.ts` |
| Cliente postar no nome de outro, apagar post alheio ou subir arquivo disfarçado na comunidade do cardápio | rotas `/store/community/*` (0.301): ler é público, mas postar, curtir, comentar, salvar, seguir e denunciar conferem o cookie do cliente a cada chamada, com limite por minuto; corpo pelo Zod, ids por uuid, dono no SQL (`customer_id` da sessão; só o autor apaga o post e o autor do comentário ou o dono do post apaga o comentário); foto pela assinatura (`sniff`, 3 MB) e vídeo MP4/MOV pela assinatura e pela duração lida no próprio arquivo (`mp4DurationMs`, até 30 s, 20 MB); foto e vídeo do cliente ficam fora da memória do servidor e fora do limite da loja; 5 denúncias escondem o post até a loja olhar; tudo do cliente sai com a conta (FK em cascata a partir de `customers`) e entra no "baixar meus dados" | `community.e2e.test.ts`, `mp4-duration.test.ts`, `security-sweep.e2e.test.ts` |
| Dados pessoais guardados demais | limpeza automática de sessões, chaves de idempotência e posição do entregador | `security.e2e.test.ts` |
| Pedido de titular (LGPD) mal atendido ou usado para apagar dado de outra pessoa | o cliente baixa e apaga só a conta do cookie, apagar pede a senha (conta no bloqueio do login) e a palavra APAGAR; a equipe só com `customers:manage` (dono e gerente), telefone no corpo e nunca na URL; apagar é a função `app_privacy_erase` (0122), que filtra pelo restaurante em todo comando, trava com pedido em andamento, valor em aberto, Pix a devolver ou reserva marcada, e mantém pedidos, pagamentos e notas sem nome, telefone, endereço e CPF (o CPF só fica com nota autorizada); o registro `privacy_requests` não guarda dado pessoal | `privacy.e2e.test.ts`, `security-sweep.e2e.test.ts` |
| Dono de um restaurante tomar a conta que a pessoa usa em outro (mesmo banco) | conta compartilhada não ganha PIN (409) nem entra por PIN (403); trocar a própria senha de conta compartilhada pede a senha atual, conferida de novo no banco (`app_set_own_password`, migração 0101) | `pin-login.e2e.test.ts`, `backoffice.e2e.test.ts` |
| Visitante do "Ver o sistema" trancar a demonstração, gastar dinheiro ou falar com gente de verdade | `POST /auth/demo` (público, 10/min) só abre no restaurante que a subida criou como demonstração (`platform.demo_created`, migração 0161; outro endereço dá 404), sessão nova marcada `visitor`, até 2 h e nunca lembrada; o `SessionGuard` recusa toda gravação da lista de `demo-visitor.ts` com 403 `demo_blocked` (senha, e-mail, equipe, assinatura, WhatsApp, IA, credenciais e pagamentos, aplicativos, nota fiscal, LGPD, suporte, fotos, cardápio público, impressoras) | `demo-visitor.test.ts`, `demo-visitor.e2e.test.ts`, `security-sweep.e2e.test.ts` |
| Administrador agir em nome de alguém da equipe pela prévia (Equipe › Abrir) | a prévia do app do entregador é só leitura (`GET deliveries/preview/:userId`, só `users:manage`), não cria sessão e a tela não manda GPS nem pega ou conclui corrida | `waiter-delivery.e2e.test.ts` |
| Adivinhar PIN com muitas tentativas ao mesmo tempo | contagem, conferência e registro do erro na mesma transação, uma por vez por restaurante (`pg_advisory_xact_lock`) | `pin-login.e2e.test.ts` |
| Adivinhar PIN pelo aparelho, ou travar a equipe toda de fora | PIN novo de 6 números; erros contam por aparelho (`cm_pdev` → `pin_devices`) e, para aparelho que nunca entrou, no restaurante (0116) | `pin-login.e2e.test.ts` |
| Ligar a loja de aplicativo de outro restaurante pelo código | loja sem prova de dono fica sem `approved_at` até o Super Admin aprovar; polling, ações e cardápio exigem a aprovação (0116) | `channels.e2e.test.ts`, `custom-od.e2e.test.ts` |
| Cadastrar o celular de outra pessoa no cardápio | com o WhatsApp da loja, a conta só nasce com o código enviado ao número (`customer_phone_codes`, 0116) | `customer-signup-code.e2e.test.ts` |
| Acesso de suporte virar acesso permanente | suporte não troca senha, PIN nem e-mail de login nem cria acesso/dono (`assertNotSupport`); a sessão dura até 2 horas | `platform.e2e.test.ts` |
| Senha trocada num restaurante e a antiga ainda entrar nos outros | gatilho `users_password_changed_revoke` encerra as sessões nos outros restaurantes (0116) | `pin-login.e2e.test.ts` |
| Contador ver o resto da loja ou mexer na nota | papel `accountant` só com `fiscal:read` (ver e baixar notas, XMLs e inutilizações; sem emitir, cancelar nem configurar); fora da sala de tempo real da loja e da dos entregadores (`PERSONAL_ROLES`), então não recebe pedido, caixa nem mesa | `security-sweep.e2e.test.ts`, `operations.e2e.test.ts`, `e2e/accountant.spec.ts` |
| Terminal da VM (Super Admin › Infraestrutura › Terminal) virar porta de entrada | socket só no endereço do painel, com origem conferida, o cookie do Super Admin **e** o passe que o `POST /platform/server/terminal/ticket` dá depois do código do autenticador (HMAC com a `INTEGRATIONS_KEY`, preso ao admin e à sessão, 60 s, uso único); código errado vai para a auditoria; sessão conferida a cada minuto; abrir e fechar auditados com o tempo e quanto foi digitado, nunca o conteúdo; no agente, token, até 3 terminais e 30 min parado fecha | `terminal-ticket.test.ts`, `terminal.test.ts`, `platform-terminal.e2e.test.ts` |
| Restaurante liberar a assinatura sozinho pelo Pix direto | o "Já paguei" (`POST /subscription/pix/report`, `plan:read`, 6/min, recusado ao visitante) só cria um aviso (um pendente por restaurante); só o Super Admin dá baixa (`confirm`) e a chave Pix só se cadastra no painel, com histórico | `billing-pix.e2e.test.ts`, `security-sweep.e2e.test.ts` |
| Segredo parar no log | log da requisição só com campos conhecidos (sem query), URL mascarada e cabeçalhos com segredo ocultos (`httpLogOptions`) | `log-redact.test.ts` |

## Achados desta revisão e o que foi feito

| # | Achado | Gravidade | Situação |
| --- | --- | --- | --- |
| S1 | Limite de login por IP ficava em memória: com 2 réplicas, o limite efetivo dobrava | Média | Corrigido: contador no Redis, com volta ao contador local se o Redis cair |
| S2 | Sem bloqueio por conta: um atacante com vários IPs podia testar senhas sem limite | Média | Corrigido: bloqueio temporário por e-mail (restaurante e painel) |
| S3 | Token do link público de rastreio aparecia no log de acesso da API e do Nginx | Baixa | Corrigido (falta o Traefik: ver [operação](operations.md#monitoramento)) |
| S4 | Sem HSTS nas páginas servidas pelo Nginx | Baixa | Corrigido |
| S5 | `js-yaml` 5.4.0 (via `@nestjs/swagger`, usado só fora de produção) com falha moderada | Baixa | Corrigido por override para 5.4.1 |
| S6 | Sessões, chaves de idempotência e posição do entregador ficavam para sempre | Baixa (LGPD) | Corrigido: limpeza a cada 6 h |
| S7 | Listar pedidos de um restaurante grande lia a tabela inteira (risco de lentidão geral) | Média (disponibilidade) | Corrigido: índice; 1,7 s → 9 ms com 1 milhão de pedidos |

## Revisão de 2026-11-18 (0.165)

Guiada pelo OWASP Top 10:2025, OWASP ASVS 5.0 e OWASP Top 10 para LLM, com a skill
`comandou-seguranca` (`.claude/skills/comandou-seguranca/`). Feita no código e rodando a API com
Postgres e Redis reais: a varredura `security-sweep.e2e.test.ts` mandou cerca de 6 mil
requisições pelas 671 rotas (sem login, outro restaurante, garçom, cozinha, entregador, painel,
site e entradas hostis).

| # | Achado | Gravidade | Situação |
| --- | --- | --- | --- |
| V1 | **SSRF por IPv6**: o Node escreve `[::ffff:169.254.169.254]` como `::ffff:a9fe:a9fe`, e a conferência de rede interna só reconhecia a forma com pontos. Um link assim passava como "site público" no cardápio por link, nas fotos por link e no **site com IA da página pública (sem login)**. Com IPv6 ligado no servidor, chegaria nos metadados da nuvem ou em serviços internos. | Alta | Corrigido: IPv6 lido grupo a grupo; IPv4 dentro do IPv6 (mapeado, compatível, NAT64, 6to4, Teredo) e faixas de documentação recusados |
| V2 | **DNS rebinding**: o DNS era consultado uma vez para conferir e outra pelo `fetch` para conectar; um domínio com resposta trocada entre as duas chegava na rede interna. | Média | Corrigido: o socket usa o lookup que confere (uma consulta só) |
| V3 | Gzip medido antes de descompactar: uma página pequena podia virar centenas de MB na memória. | Baixa | Corrigido: o limite vale para o conteúdo já descompactado |
| V4 | Respostas da API sem `Cache-Control`: dado de cliente e caixa podia ficar no cache do navegador ou de um proxy. | Baixa | Corrigido: `no-store` em toda resposta (fotos e modelos 3D seguem com cache próprio) |
| V5 | Respostas da API sem CSP; a prévia do link é HTML com script. | Baixa | Corrigido: CSP fechada em toda resposta; a prévia libera só o próprio script pelo hash; prévias de e-mail sem script |
| V6 | Corpo JSON acima de 256 KB virava **500 "Erro interno"** (agora qualquer erro do leitor do corpo vira 4xx). | Baixa | Corrigido: 413/400 com mensagem própria |
| V7 | Rota interna do WhatsApp conferia o formato antes do token (dizia o que esperava a quem não tinha o token). | Baixa | Corrigido: token primeiro, 404 igual a rota inexistente |
| V8 | Planilhas de produtos e DRE: nome que começa com `=` virava fórmula (nome pode vir do iFood ou da importação por IA). | Baixa | Corrigido (`csvText`) |
| V9 | Senha do cliente com 6 caracteres e senhas óbvias aceitas em todo lugar (R2 da auditoria). | Média | Corrigido |
| V10 | Excluir restaurante sem o código do autenticador (R1 da auditoria). | Média | Corrigido |
| V11 | Ferramentas de build (`workbox-build`) com `glob`, `minimatch` e `serialize-javascript` vulneráveis. | Baixa (só build) | Corrigido por override; `picomatch` (via `unplugin-swc`, só testes) ainda sem versão corrigida |

O que foi conferido e **não** tinha falha: isolamento entre restaurantes em todas as rotas,
permissões por perfil, rotas do painel fora do endereço do restaurante, cookies (HttpOnly,
SameSite, host-only, sem fixação de sessão, sair invalida), CSRF por cabeçalho e Origin, Host
estranho, poluição de protótipo, upload (assinatura do arquivo, `nosniff`), tokens públicos
(16 a 32 bytes aleatórios), PIN com limite por restaurante, WebSocket, saída da IA (JSON validado,
sem HTML), links clicáveis só http(s), `pnpm audit --prod` limpo.

Aceitos (registrados): o teste de "Sites" do painel faz um GET sem a proteção de rede interna,
mas só no caminho fixo `/api/v1/health/site` de domínios já verificados e mostra só o código HTTP;
o PIN de 4 números é guardado como hash rápido (quem roubar o banco descobre os PINs, que só
valem com o limite por restaurante).

## Revisão de 2026-11-23 (0.236, conta da mesa pelo PagBank)

Rotas novas `POST /store/table/:tableId/pay/{pix,card,cancel}` (`@Public`, na lista revisada da
varredura): limite de 10, 6 e 10 por minuto por IP; a mesa vem do QR Code (mesma exceção revisada
da 0.235) e o chamado segue a conferência de localização; o corpo passa pelo Zod (CPF com dígito,
e-mail, nome, valor em texto decimal); CPF e e-mail não são gravados no Comandou. Gerar o Pix trava
a comanda por no máximo 10 minutos, e qualquer um na mesa pode soltar ("Pagar de outro jeito");
um Pix solto e pago depois é achado pela conferência e devolvido se a conta já foi paga.

## Revisão de 2026-12-02 (0.301, comunidade do cardápio)

26 rotas públicas novas em `/store/community/*` (na lista revisada da varredura). Leitura (feed,
item, Assistir, perfis, post) é pública e só mostra o que está visível: post escondido pela loja e
autor pausado somem, e o autor ainda vê o próprio post com o aviso. Escrita só com o cookie do
cliente conferido em cada chamada (`CustomersService.resolve`), limite por minuto por rota (posts
10/min, envio de vídeo 6/min) e limites no banco por cliente (20 posts e 80 arquivos por dia, 60
comentários por hora). Arquivo pela assinatura; o vídeo tem a duração lida no `mvhd` do próprio
MP4/MOV (o aparelho confere antes, mas a palavra final é do servidor). Pontos por post só com
pedido do próprio cliente, não cancelado e dos últimos 60 dias, uma vez por pedido (trava
`pg_advisory_xact_lock` + conferência no extrato). Moderação (`/community/*`) só com
`settings:manage` e cada ação no histórico (`community.*`). Foto de cliente não entra na
`MediaMemory` (apagada, some na hora). LGPD: perfil, posts, comentários, curtidas, seguidores e
arquivos saem com a conta (cascata a partir de `customers`) e vão no export.

## Revisão de 2026-12-06 (0.339, partes do sistema na assinatura)

Cada parte que o Super Admin tira do valor único (Preço → quadrados) é recusada pela API, não só
escondida no app: o `BillingGuard` (último guard global) lê o `@PlanModule` do controlador ou do
método e responde 403 `plan_module_off` para a parte desligada, inclusive em GET e nas rotas
públicas da parte (reservas e cupons do cardápio). A lista de partes desligadas vem do plano da
assinatura viva, pelo papel da plataforma, com cache de 30 s que a gravação do plano limpa. O
cardápio do cliente aplica o mesmo no servidor (`StoreService.withModules`: loja desligada, sem
entrega; `storeRules`: sem reservas, pontos e cupons; pedido com cupom ou recompensa sem a parte
dá 422). Rotas de webhook e OAuth dos aplicativos (`@SkipTenant`) ficam de fora de propósito: a
parte desligada não tem loja ligada, e o webhook não tem sessão. Teste:
`test/plan-modules.e2e.test.ts` (A sem as partes, B com tudo). A logo do restaurante no e-mail do
cliente vai como anexo embutido (PNG refeito no servidor a partir da imagem já conferida pela
assinatura no envio), nunca como link para fora.

## Revisão de 2026-12-06 (0.341, LGPD)

Conferência de toda tabela com dado de cliente contra o apagar e o exportar: as ligadas por
`customer_id` caem em cascata (conta, endereços, sessões, comunidade, fotos, vídeos, pontos,
aniversário, links de entrada) ou ficam com `SET NULL` e o nome trocado (pedidos, reservas, notas,
cupons usados); as ligadas só pelo telefone saem pela chave `app_phone_key`. Nova rota pública
`GET /store/privacy` (limite 30/min, na lista da varredura): devolve só o nome da loja, a razão
social, o CNPJ (CPF de dono pessoa física nunca sai), endereço e WhatsApp públicos da loja e quais
partes ela usa, para montar a política de privacidade do cardápio. Políticas, papéis, fornecedores
e o roteiro de incidente em [lgpd.md](lgpd.md).

## Revisão de 2026-12-06 (0.346, papéis da equipe e contador)

Papel novo **Contador** (`accountant`, migração 0155) com a permissão nova `fiscal:read`, que dono
e gerente também têm. As 10 rotas de leitura do fiscal aceitam `fiscal:read`; emitir, cancelar,
inutilizar, buscar na SEFAZ e a configuração seguem com `fiscal:emit`/`fiscal:manage`. Revisão de
todos os papéis: a varredura passou a conferir o 403 também do caixa, do PDV e do contador em toda
rota fora das permissões deles (antes: garçom, cozinha e entregador). Achado e corrigido antes de
sair: sem o `PERSONAL_ROLES`, o contador entraria na sala de tempo real da loja e receberia os
avisos de pedido; e a sala das corridas passou a ser só do entregador. Na tela, os links de
acesso de cozinha, PDV e caixa diziam "e-mail e senha", mas esses papéis entram pelo PIN desde a
0.326.

## Revisão de 2026-12-07 (0.349, WhatsApp e Cancelar na criação)

Quatro rotas públicas novas em `public/site`, todas no endereço do site, com CSRF e limite por IP.
`POST whatsapp` (8 a cada 10 min) cria a reserva de id com no máximo 3 abertas por IP em 3
horas; o token é `randomBytes(32)` e só o SHA-256 fica no banco. `GET whatsapp/:token` (40/min)
só lê a situação da própria reserva. `POST cancel` (10 a cada 10 min) só apaga rascunhos cujo
token de rascunho a pessoa tem (hash) e que ainda não viraram restaurante. `POST
trials/:token/cancel` (30 a cada 10 min) só vale com o token da criação, nas primeiras 2 horas,
e usa o mesmo excluir do Super Admin (fila `tenant_db_jobs`, auditado) sem backup, a pedido do
dono. Reserva usada não serve para outro restaurante (`restaurant_id` gravado no uso). A
mensalidade própria (`price_override`) só o papel da plataforma grava (GRANT só na coluna),
auditada. Prova: `site-cancel.e2e.test.ts` e a varredura.

## Revisão de 2026-12-07 (0.350, Restaurantes com servidor e backups)

Três rotas novas do painel, todas atrás do `PlatformHostGuard` + `PlatformSessionGuard` (404 no
endereço do restaurante, 401 sem a sessão do Super Admin) e com `ParseUUIDPipe`: `GET
sites/:id` (conferência de um restaurante só, pelo mesmo `probeSite` de fora), `GET
tenants/:id/backups` (lista sem segredo: chave do arquivo, tamanho, situação e teste) e `POST
tenants/:id/backups/run` (202, `@Throttle` 10/min, corpo pelo `BackupRunRequest`). O pedido só
grava uma linha em `tenant_backup_requests` (papel da plataforma com SELECT/INSERT/DELETE, RLS
`platform_all`), recusa sem destino configurado (422) e grava `tenant.backup_requested` /
`tenant.restore_test_requested` no histórico. Quem roda é o serviço de backup, com a trava de
sempre (`withJobLock`). Nada destrutivo: "Restaurar" um backup pelo painel não foi feito. Prova:
`platform.e2e.test.ts` (Status dos sites e Backup no Backblaze B2) e `backup.int.test.ts`.

## Revisão de 2026-12-07 (0.351, arquivos nas conversas do WhatsApp)

A caixa do WhatsApp passou a guardar e mandar vídeo e qualquer documento. O tipo vem sempre do
conteúdo (`classifyInboxFile`: assinatura `ftyp`, `sniff`, `%PDF-`); a extensão só escolhe o tipo
de um documento que não é imagem nem vídeo, e o que não bate com o tipo da mensagem é descartado.
O nome passa por `safeFileName` (sem pasta, caracteres de controle, `<>:"|?*` nem ponto no começo,
até 120) e sai no `Content-Disposition` pelo `attachmentHeader` (ASCII + `filename*` UTF-8).
Documento sempre como anexo (PDF inline com o nome), com `nosniff`; HTML e SVG nunca inline. O tipo
próprio do upload (`application/vnd.comandou.file`, até 16 MB) só é lido no caminho
`/messaging/inbox/uploads` (415 nos outros, provado no e2e contra `/store/chat/files`). O gateway
confere de novo: vídeo com `ftyp`, nome e tipo do documento por expressão fixa. Prova:
`wa-inbox-rules.test.ts`, `wa-inbox.e2e.test.ts` e `gateway.test.ts`.

## Revisão de 2026-12-07 (0.352, erros claros e login por e-mail)

O filtro de erros da API troca mensagens padrão (inglês, caminho da rota, nome de exceção) por
frases por situação (`friendlyHttpMessage`), sem mudar os códigos; erro 500 segue sem detalhe. Na
tela, `friendlyText` esconde texto técnico em avisos e quadros. O login do cliente aceita o e-mail
da conta (único por restaurante, sem diferença de maiúsculas), com o mesmo bloqueio por tentativas
erradas contado por e-mail e a mesma resposta para conta inexistente. Prova:
`friendly-errors.test.ts`, `customer-reset-email.e2e.test.ts`, `friendly-error.test.ts`.

## Revisão de 2026-12-07 (0.353, arquivos nos outros chats)

Chat da equipe, conversa com o cliente do cardápio e Suporte (restaurante ↔ Super Admin) passaram a
aceitar qualquer documento, com as regras da 0.351 num lugar só (`common/chat-document.ts`):
`checkDocument` confere o tipo de envio, o tamanho (16 MB) e tira o tipo do conteúdo por
`classifyInboxFile`; `documentDisposition` monta o anexo. Cada chat tem a sua rota de upload
(`/chat/conversations/:id/documents`, `/store/chat/documents`, `/support/chats/:id/documents`,
`/help/chat/documents`, `/platform/support/:tenantId/documents`), e o tipo cru só é lido nelas
(`DOCUMENT_UPLOAD_PATH` no `bootstrap.ts`; 415 nos outros caminhos). Documento nunca vai para a
tabela pública `media`: o chat da equipe ganhou `chat_files` (RLS por restaurante, FK para a
conversa, conferência de participante no download e no upload, só quem subiu usa o arquivo e só
numa mensagem, apagar a mensagem apaga o arquivo, limite de 512 MB por restaurante com os mais
antigos saindo e a mensagem mostrando "arquivo apagado"); a conversa do cardápio e o Suporte
usam as tabelas privadas que já tinham, agora com `file_name`. A rota pública `POST
/store/chat/documents` exige o cookie da conversa e tem limite de 10 por minuto. Achado na
revisão: um arquivo com nome `.pdf` sem a assinatura `%PDF-` ganhava o tipo PDF pela extensão (e
PDF sai sem CSP para abrir no leitor); agora PDF só pela assinatura, também na caixa do WhatsApp.
O nome do arquivo entra no exportar da LGPD da conversa. Prova: `chat-document.test.ts`,
`store-chat.e2e.test.ts`, `support-desk.e2e.test.ts`, `chat.e2e.test.ts` e a varredura.

## Revisão de 2026-12-07 (0.357, visitante na demonstração)

O botão "Ver o sistema" do site passou a entrar na Fumaça Burger de verdade, sem senha, pela rota
pública `POST /auth/demo` (`@Throttle` 10/min, na lista revisada da varredura). Cuidados: só abre
no restaurante que a própria subida criou como demonstração (`app_demo_tenant`, pela entrada
`platform.demo_created` do histórico do painel e `status = 'provisioned'`; um restaurante de
verdade com o mesmo endereço dá 404); a conta é a do primeiro gerente ativo
(`app_demo_visitor_user`), nunca a do dono; a sessão nasce nova (sem fixação), marcada `visitor`
(migração 0161), dura no máximo 2 horas, nunca é lembrada, não marca dia trabalhado e grava
`auth.demo_visitor`. Toda gravação do visitante passa pelo `assertVisitorMay` no `SessionGuard`,
que recusa com 403 `demo_blocked` o que trancaria a demonstração (senha, e-mail, equipe,
assinatura), gastaria dinheiro ou falaria com gente de fora (IA, WhatsApp, nota fiscal, pagamentos,
aplicativos, suporte), apagaria dados de clientes (LGPD) ou mudaria o cardápio público (itens,
fotos, loja online, comunidade, cupons, fidelidade) e as impressoras. Rota nova desse tipo entra
na lista. Prova: `demo-visitor.test.ts`, `demo-visitor.e2e.test.ts` e a varredura.

## Revisão de 2026-12-08 (0.358, terminal da VM e Pix direto)

**Terminal da VM.** Acesso completo à VM como root pelo painel, a pedido do David. É o ponto mais
sensível do sistema, então tem três travas em série: (1) o socket.io em
`/api/v1/platform/terminal/ws` (dentro do caminho do cookie `cm_admin`, só transporte WebSocket)
recusa fora do endereço do painel (`classifyHost`), com origem de outro host ou sem a sessão do
Super Admin; (2) exige o passe de `POST /platform/server/terminal/ticket`, que só sai com o código
do autenticador (`confirmCode`, mesmo em navegador confiável; erro gravado como
`platform.server.terminal_denied`), assinado com a `INTEGRATIONS_KEY`, preso ao admin e ao hash da
sessão, válido 60 s e de uso único; (3) a API fala com o agente pela rede interna com o token dele.
A sessão é conferida a cada minuto (sair do painel derruba o terminal). No agente, cada terminal é
um contêiner privilegiado com o PID, a rede e o disco do host (entra pelo `nsenter`), no máximo 3,
fecha depois de 30 min parado e os que sobram são derrubados quando o agente sobe. A auditoria
guarda `terminal_opened` e `terminal_closed` com o tempo e quantos caracteres foram digitados,
nunca o conteúdo (senhas coladas no terminal não vão para o banco). Prova:
`terminal-ticket.test.ts`, `host-agent/terminal.test.ts`, `platform-terminal.e2e.test.ts`.

**Pix direto da assinatura.** Rotas do restaurante `GET /subscription/pix` e
`POST /subscription/pix/report` (`plan:read`, a segunda com 6/min; o visitante da demonstração já
é recusado em `subscription`). O código Pix é montado no servidor pelo `pixBrCode` com o valor da
fatura aberta ou da mensalidade (nunca um valor vindo do navegador). O "Já paguei" só cria um aviso
(`billing_pix_reports`, um pendente por restaurante); a baixa (30 dias) é sempre do Super Admin,
auditada. Chave, nome e cidade só se cadastram no painel (`platform.billing_pix_updated`). Prova:
`billing-pix.e2e.test.ts` e a varredura.

## Revisão de 2026-12-09 (0.377, IA do Emissor fiscal)

Rotas novas só do painel (`PlatformHostGuard` + `PlatformSessionGuard`, 404 no endereço do
restaurante e 401 sem a sessão, conferido pela varredura): `GET /platform/fiscal-emitter/daily`,
`POST daily/run` (2/min e no máximo a cada 10 minutos, gravado como `fiscal.daily_run`),
`GET ask` e `POST ask` (10/min, 20 por hora por pessoa contadas no banco, pergunta de 3 a 500
letras). As páginas oficiais chegam só pelo `safeFetch` (3 MB, cortadas, 25 s), viram texto sem
script nem estilo e vão para a IA entre marcas, como dado; as marcas `<<<`/`>>>` e caracteres de
controle são tirados antes. A IA não decide nada sozinha: a resposta passa por Zod, as datas só
entram no calendário se estiverem escritas numa página lida no dia e nunca por cima de
`updated_by = 'admin'`, e as ações viram chamados sem restaurante (`source = 'emissor'`, migração
0173 com CHECK que só deixa chamado sem restaurante para essa fonte) que esperam a aprovação. O
retrato do Pergunte à IA sai das leituras do painel (contagens, nomes, códigos e textos padrão) e
nunca tem certificado, senha, token, CSC, CSRT, CNPJ, CPF ou e-mail; a pergunta passa por
`maskPersonal` (CPF, e-mail, telefone e sequências de 11 dígitos) antes de ir e de ser guardada.
Links da pesquisa na internet só `https`, sem usuário e senha, abertos com `noopener noreferrer`.
Prova: `emissor-ia.e2e.test.ts` (confere no corpo enviado à IA falsa que nada disso aparece) e
`fiscal-ai.test.ts`.

## Revisão de 2026-12-09 (0.380, ajustes do Emissor fiscal em produção)

Na primeira olhada em produção, o campo do CSRT (Super Admin › Emissor fiscal › Configuração)
apareceu preenchido pelo navegador com a senha do painel: o Chrome ignora `autoComplete="off"` em
campo de senha e trata o campo de texto anterior como usuário. Salvar mandaria a senha do painel
como CSRT (cifrada, mas no lugar errado). Correção: `SECRET_FIELD`/`NOT_LOGIN_FIELD`
(`lib/secret-field.ts`) nos sete campos de segredo (CSRT, CSC, senha do certificado nas duas
telas, tokens da Focus do restaurante e token do GitHub) e o teste `secret-field.test.ts`, que
falha se um campo de senha voltar com `autoComplete="off"`.

As páginas oficiais do Portal SVRS e do Portal Nacional não abriam: usam certificado da
ICP-Brasil, que não vem no Node. A cadeia oficial (raízes v5, v10, v11, v12 e as autoridades SSL
do SERPRO, Soluti e Certisign, do arquivo do ITI coletado em 25/09/2026) vai junto, presa pela
impressão digital de cada certificado (trocar o arquivo sem mudar a lista não muda nada), e só
para endereços fixos do código. O motivo da falha de conexão sai em texto fixo com o código do
Node (`net-problem.ts`), nunca a mensagem da biblioteca. O Pergunte à IA passou a tirar marcas de
markdown da resposta (`plainAnswer`) e o texto da IA lista só os botões que existem.

## Riscos que continuam

- **Bloqueio por conta pode ser usado para incomodar**: quem sabe o e-mail de alguém consegue
  bloquear a conta por 15 minutos errando a senha. É o preço do S2; o dono do restaurante pode
  entrar com outro usuário administrador.
- **WhatsApp por QR Code (Baileys)** não é oficial e o número pode ser banido (decisão do dono).
- **Sem teste de invasão externo** e sem programa de divulgação de falhas. A varredura automática
  ajuda, mas não substitui uma pessoa de fora tentando invadir.
- **Pedidos de titular da equipe do restaurante (LGPD)** (nome, e-mail, IP das sessões) ainda são
  atendidos manualmente; os do cliente do cardápio têm tela desde a 0.255.
- **Backups** guardam o dado apagado até a regra de ciclo de vida do bucket descartá-los.
- **Licença** do código ainda não definida.
