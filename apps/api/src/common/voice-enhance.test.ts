import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { testEnv } from '../../test/env';
import { readStats, runEnhancer, VOICE_SCRIPT, VoiceEnhancer } from './voice-enhance';
import { existsSync } from 'node:fs';

const FAKE = join(__dirname, '..', '..', 'test', 'fake-voice-enhancer.mjs');
const OGG = (s: string) => Buffer.concat([Buffer.from('OggS'), Buffer.from(s)]);

const enhancer = (o: Record<string, string> = {}) =>
  new VoiceEnhancer(
    testEnv({
      VOICE_ENHANCE: 'on',
      VOICE_ENHANCE_COMMAND: process.execPath,
      VOICE_ENHANCE_SCRIPT: FAKE,
      ...o,
    }),
  );

describe('tratamento da nota de voz (0.386)', () => {
  it('o programa de verdade mora em assets/audio', () => {
    expect(existsSync(VOICE_SCRIPT)).toBe(true);
  });

  it('lê a última linha de números do programa', () => {
    expect(readStats('aviso qualquer\n@@stats {"ok":true,"seconds":2}\n')).toEqual({
      ok: true,
      seconds: 2,
    });
    expect(readStats('@@stats {quebrado')).toBeNull();
    expect(readStats('nada')).toBeNull();
  });

  it('devolve a nota tratada em OGG, com a duração arredondada', async () => {
    const r = await enhancer().enhance(OGG('voz'), 'audio/mp4');
    expect(r).toMatchObject({ mime: 'audio/ogg', seconds: 7 });
    expect(r!.data.subarray(0, 4).toString()).toBe('OggS');
    expect(r!.data.toString('latin1')).toContain('TRATADO:mp4');
  });

  it('qualquer problema devolve null (vai o original)', async () => {
    const e = enhancer();
    expect(await e.enhance(OGG('FALHA'), 'audio/ogg')).toBeNull();
    expect(await e.enhance(OGG('NAOOGG'), 'audio/ogg')).toBeNull();
    // Tipo que não é nota de voz nem chama o programa.
    expect(await e.enhance(OGG('voz'), 'video/mp4')).toBeNull();
    expect(await enhancer({ VOICE_ENHANCE: 'off' }).enhance(OGG('voz'), 'audio/ogg')).toBeNull();
    // Ainda funciona depois das falhas.
    expect(await e.enhance(OGG('voz'), 'audio/ogg')).not.toBeNull();
  });

  it('demorou além do prazo: para o programa e segue', async () => {
    const t = Date.now();
    await expect(
      runEnhancer(OGG('DEMORA'), 'ogg', {
        command: process.execPath,
        script: FAKE,
        timeoutMs: 300,
      }),
    ).rejects.toThrow(/passou de/);
    expect(Date.now() - t).toBeLessThan(5000);
  });

  it('sem Python na instalação: desliga até reiniciar', async () => {
    const e = enhancer({ VOICE_ENHANCE_COMMAND: '/nao/existe/python3' });
    expect(await e.enhance(OGG('voz'), 'audio/ogg')).toBeNull();
    expect(e.enabled).toBe(false);
  });

  it('o programa não recebe os segredos da API', async () => {
    process.env.INTEGRATIONS_KEY_DO_TESTE = 'segredo';
    try {
      const r = await enhancer().enhance(OGG('AMBIENTE'), 'audio/ogg');
      const keys = JSON.parse(r!.data.toString('latin1').split('TRATADO:ogg')[1]!) as string[];
      expect(keys).not.toContain('INTEGRATIONS_KEY_DO_TESTE');
      expect(keys).not.toContain('DATABASE_URL');
      expect(keys).toContain('PATH');
    } finally {
      delete process.env.INTEGRATIONS_KEY_DO_TESTE;
    }
  });

  it('vários áudios ao mesmo tempo esperam a vez (2 por vez)', async () => {
    const e = enhancer({ VOICE_ENHANCE_CONCURRENCY: '2' });
    const all = await Promise.all(
      [1, 2, 3, 4, 5].map((i) => e.enhance(OGG(`voz${i}`), 'audio/ogg')),
    );
    expect(all.every((r) => r?.seconds === 7)).toBe(true);
  });
});
