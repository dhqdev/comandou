import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { logoAttachment, STORE_LOGO_CID } from './customer-mail.service';

const LOGO = join(__dirname, '..', '..', '..', 'web', 'public', 'site', 'food', 'logo.webp');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

describe('logo do restaurante no e-mail', () => {
  it('WebP vira PNG pequeno, embutido pelo cid', async () => {
    const a = await logoAttachment({ type: 'image/webp', bytes: readFileSync(LOGO) });
    expect(a?.contentType).toBe('image/png');
    expect(a?.contentId).toBe(STORE_LOGO_CID);
    expect(a!.data.subarray(0, 4).equals(PNG)).toBe(true);
    // Lado maior até 192 px (largura e altura no cabeçalho IHDR): aparece com 80 px, nítido.
    expect(Math.max(a!.data.readUInt32BE(16), a!.data.readUInt32BE(20))).toBeLessThanOrEqual(192);
  });

  it('sem logo ou com arquivo quebrado, o e-mail sai só com o nome', async () => {
    expect(await logoAttachment(null)).toBeNull();
    expect(
      await logoAttachment({ type: 'image/webp', bytes: Buffer.from('não é webp') }),
    ).toBeNull();
    expect(
      await logoAttachment({ type: 'image/svg+xml', bytes: Buffer.from('<svg/>') }),
    ).toBeNull();
  });
});
