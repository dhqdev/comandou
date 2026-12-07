import { describe, expect, it } from 'vitest';
import { assertVisitorMay, routePath, visitorBlocked } from './demo-visitor';

describe('travas do visitante da demonstração', () => {
  it('lê o caminho sem o prefixo nem a busca', () => {
    expect(routePath('/api/v1/users/12?x=1')).toBe('users/12');
    expect(routePath('/api/v1/chat/ai/messages/')).toBe('chat/ai/messages');
  });

  it('leitura sempre passa', () => {
    expect(visitorBlocked('GET', '/api/v1/users')).toBeNull();
    expect(visitorBlocked('HEAD', '/api/v1/account')).toBeNull();
  });

  it('a operação passa', () => {
    for (const url of [
      '/api/v1/orders',
      '/api/v1/orders/1/payments',
      '/api/v1/tabs/1/close',
      '/api/v1/cash/sessions',
      '/api/v1/stock/movements',
      '/api/v1/reservations',
      '/api/v1/customers',
      '/api/v1/chat/conversations/1/messages',
      '/api/v1/support/chats/1/messages',
      '/api/v1/orders/1/print',
      '/api/v1/auth/logout',
    ])
      expect(visitorBlocked('POST', url), url).toBeNull();
  });

  it('o que tranca, gasta ou aparece no cardápio público é travado', () => {
    for (const url of [
      '/api/v1/auth/password',
      '/api/v1/account',
      '/api/v1/users/1/pin',
      '/api/v1/subscription/cancel',
      '/api/v1/domains',
      '/api/v1/messaging/send',
      '/api/v1/ai-agent/settings',
      '/api/v1/chat/ai/messages',
      '/api/v1/catalog-ai/photo/create',
      '/api/v1/printing/templates/ai',
      '/api/v1/menu-import/site-page',
      '/api/v1/channels/stores',
      '/api/v1/fiscal/settings',
      '/api/v1/orders/1/nfce',
      '/api/v1/privacy/phone/erase',
      '/api/v1/help/chat',
      '/api/v1/support',
      '/api/v1/media',
      '/api/v1/products/1',
      '/api/v1/categories',
      '/api/v1/store/settings',
      '/api/v1/community/posts',
      '/api/v1/coupons',
    ])
      expect(visitorBlocked('POST', url), url).not.toBeNull();
  });

  it('só recusa sessão de visitante', () => {
    expect(() => assertVisitorMay({}, 'POST', '/api/v1/account')).not.toThrow();
    expect(() => assertVisitorMay({ visitor: true }, 'POST', '/api/v1/account')).toThrow(
      /sistema de exemplo/,
    );
  });
});
