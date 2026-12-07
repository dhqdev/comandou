import { ForbiddenException } from '@nestjs/common';

/** Código da recusa para o visitante da demonstração (o app mostra a mensagem como veio). */
export const DEMO_BLOCKED = 'demo_blocked';

/** Sessão de visitante dura no máximo isto (horas) e nunca fica lembrada. */
export const VISITOR_SESSION_HOURS = 2;

/**
 * O que o visitante da demonstração (botão "Ver o sistema" do site, 0.357) não grava. Ele mexe à
 * vontade na operação (pedidos, mesas, caixa, cozinha, entregas, estoque, reservas, clientes,
 * financeiro), mas nada que tranque a demonstração para os próximos (senha, e-mail, equipe), gaste
 * dinheiro ou fale com gente de verdade (IA, WhatsApp, nota fiscal, pagamentos, aplicativos,
 * suporte do Comandou), apague dados de clientes ou mude o que aparece no cardápio público
 * (itens, categorias, fotos, loja online, comunidade, cupons, fidelidade).
 * Caminho sem o `/api/v1/` do começo; só vale para gravação (GET, HEAD e OPTIONS passam).
 */
const RULES: readonly (readonly [RegExp, string])[] = [
  [/^(account|users|auth\/password|staff-pay)(\/|$)/, 'mudar a conta, a senha ou a equipe'],
  [/^(subscription|domains|setup)(\/|$)/, 'mudar a assinatura ou o cadastro do restaurante'],
  [/^(messaging|birthdays|ai-agent|agenda\/settings)(\/|$)/, 'usar o WhatsApp'],
  [
    /^(chat\/ai|catalog-ai|menu-import|printing\/templates\/ai)(\/|$)/,
    'usar a inteligência artificial',
  ],
  [/^(channels|ifood|pagbank|online-pay)(\/|$)/, 'ligar aplicativos de delivery ou pagamentos'],
  [/^fiscal(\/|$)|^orders\/[^/]+\/(nfce|nfe|fiscal)/, 'emitir ou configurar nota fiscal'],
  [/^privacy(\/|$)/, 'apagar ou exportar dados de clientes'],
  [/^(help\/chat|support(?!\/chats))(\/|$)/, 'abrir chamados com o suporte do Comandou'],
  [/^(media|videos)(\/|$)/, 'enviar fotos ou vídeos'],
  [
    /^(categories|products|option-groups|options|menus|item-families|product-reviews|store|community|app-content|coupons|loyalty)(\/|$)/,
    'mudar o cardápio ou a loja online',
  ],
  [/^(print-agent|printing\/agents)(\/|$)/, 'ligar impressoras'],
];

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Caminho da rota sem o prefixo da API e sem a busca (`/api/v1/users/1?x` → `users/1`). */
export function routePath(url: string): string {
  return (url.split('?')[0] ?? '')
    .replace(/^\/api\/v\d+\//, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

/** O que o visitante tentou e não pode (texto para a mensagem), ou null se pode. */
export function visitorBlocked(method: string, url: string): string | null {
  if (SAFE.has(method.toUpperCase())) return null;
  const path = routePath(url);
  if (path === 'auth/logout') return null;
  for (const [re, what] of RULES) if (re.test(path)) return what;
  return null;
}

export function assertVisitorMay(
  u: { visitor?: boolean } | undefined,
  method: string,
  url: string,
): void {
  if (!u?.visitor) return;
  const what = visitorBlocked(method, url);
  if (what)
    throw new ForbiddenException({
      message: `No sistema de exemplo não dá para ${what}. Crie o seu restaurante grátis para usar tudo.`,
      code: DEMO_BLOCKED,
    });
}
