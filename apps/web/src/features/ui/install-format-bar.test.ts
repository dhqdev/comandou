import { afterEach, describe, expect, it, vi } from 'vitest';
import { installFormatBar } from './install-format-bar';

afterEach(() => {
  document.body.replaceChildren();
});

function field(format?: string) {
  const el = document.createElement('textarea');
  if (format) el.dataset.format = format;
  document.body.append(el);
  return el;
}
const bar = () => document.querySelector('.fmt-bar-host');

describe('barra de formatação do WhatsApp', () => {
  it('só entra na página no primeiro campo de mensagem, uma vez', async () => {
    installFormatBar();
    field().focus();
    await new Promise((r) => setTimeout(r, 50));
    expect(bar()).toBeNull();
    const message = field('wa');
    message.focus();
    await vi.waitFor(() => expect(bar()).not.toBeNull());
    message.blur();
    message.focus();
    await new Promise((r) => setTimeout(r, 50));
    expect(document.querySelectorAll('.fmt-bar-host')).toHaveLength(1);
  });
});
