/**
 * Variáveis das respostas rápidas do WhatsApp (Sistema › WhatsApp › Respostas rápidas): na
 * conversa, `{cliente}` vira o primeiro nome do cliente, `{loja}` o nome da loja e `{link}` o
 * endereço do cardápio online.
 */
export const QUICK_REPLY_VARS = [
  { key: 'cliente', label: 'Nome do cliente', sample: 'Ana' },
  { key: 'loja', label: 'Nome da loja', sample: 'Sua Loja' },
  { key: 'link', label: 'Link do cardápio', sample: 'sualoja.comandou.app' },
] as const;

export type QuickReplyVar = (typeof QUICK_REPLY_VARS)[number]['key'];

/**
 * Troca as variáveis da resposta rápida. Variável sem valor some junto com a vírgula e o espaço
 * antes dela ("Oi, {cliente}!" sem nome vira "Oi!").
 */
export function fillQuickReply(
  body: string,
  vars: Partial<Record<QuickReplyVar, string | null | undefined>>,
): string {
  return body
    .replace(/,? ?\{(cliente|loja|link)\}/g, (all, k: QuickReplyVar) => {
      const v = vars[k]?.trim();
      if (!v) return '';
      return all.replace(`{${k}}`, k === 'cliente' ? v.split(/\s+/)[0]! : v);
    })
    .replace(/[ \t]+([!?.,])/g, '$1');
}

/** Resposta rápida: atalho ("/pix"), título que aparece na lista e o texto que vai. */
export interface QuickReplyDraft {
  shortcut: string;
  title: string;
  body: string;
}

/**
 * Respostas rápidas prontas do Comandou (0.304): entram uma vez em cada loja (e as que a loja já
 * tinha ficam); a tela oferece trazer de volta as que faltarem. Variáveis trocadas na hora de usar: {cliente} (primeiro nome de quem está na
 * conversa), {loja} (nome da loja) e {link} (cardápio online).
 */
export const DEFAULT_QUICK_REPLIES: readonly QuickReplyDraft[] = [
  {
    shortcut: 'oi',
    title: 'Boas-vindas',
    body: 'Oi, {cliente}! Tudo bem? Aqui é da {loja} 😊 Como posso te ajudar?',
  },
  {
    shortcut: 'cardapio',
    title: 'Cardápio e pedido online',
    body: 'Nosso cardápio completo está aqui: {link}\nÉ só escolher e fazer o pedido por lá, rapidinho 😉',
  },
  {
    shortcut: 'momento',
    title: 'Um momento',
    body: 'Só um minutinho, {cliente}, que já te respondo 🙏',
  },
  {
    shortcut: 'recebido',
    title: 'Pedido recebido',
    body: 'Recebemos seu pedido, {cliente}! ✅ Já está sendo preparado e te aviso por aqui quando sair.',
  },
  {
    shortcut: 'tempo',
    title: 'Tempo de entrega',
    body: 'Seu pedido já está na cozinha 🔥 A previsão é de *40 a 50 minutos* para chegar aí.',
  },
  {
    shortcut: 'saiu',
    title: 'Saiu para entrega',
    body: '{cliente}, seu pedido saiu para entrega e já já chega aí! 🛵',
  },
  {
    shortcut: 'pronto',
    title: 'Pronto para retirar',
    body: 'Seu pedido está pronto, {cliente}! Pode vir retirar no balcão 🛍️',
  },
  {
    shortcut: 'endereco',
    title: 'Confirmar endereço',
    body: 'Pode me confirmar o endereço de entrega completo, com número e um ponto de referência?',
  },
  {
    shortcut: 'pix',
    title: 'Chave Pix',
    body: 'Nossa chave Pix é: *(escreva a chave aqui)*\nAssim que pagar, me manda o comprovante por aqui, por favor 🙏',
  },
  {
    shortcut: 'fechado',
    title: 'Loja fechada',
    body: 'Oi, {cliente}! No momento estamos fechados 😴 Pode deixar sua mensagem que respondemos assim que abrirmos. O cardápio fica aqui: {link}',
  },
  {
    shortcut: 'obrigado',
    title: 'Agradecimento',
    body: 'Muito obrigado pela preferência, {cliente}! Bom apetite e até a próxima 😋',
  },
];
