import { describe, expect, it } from 'vitest';
import { imageSize } from '../common/image-size';
import { aiPrompt, cleanPrompt, createPrompt, photoPrompts, scenePrompt } from './ai-prompts';
import { jsonOf, readCrop, readTips } from './item-ai';

describe('Melhorar a foto do item', () => {
  it('o retoque da IA fica nas faixas: números presos e textos curtos', () => {
    const t = readTips({
      score: 14,
      summary: '  Clareei   um pouco.  ',
      tips: ['Use a luz da janela', '', 7, 'Fotografe de 45°', 'Limpe a borda', 'Mais uma'],
      adjust: { brightness: 2, contrast: -9, saturation: 0.9, warmth: 'muito' },
      crop: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.95 },
      background: 'qualquer',
      cleanWorth: 'sim',
    });
    expect(t.score).toBe(10);
    expect(t.summary).toBe('Clareei um pouco.');
    expect(t.tips).toEqual(['Use a luz da janela', 'Fotografe de 45°', 'Limpe a borda']);
    expect(t.adjust).toEqual({ brightness: 0.2, contrast: -0.15, saturation: 0.25, warmth: 0 });
    expect(t.crop).toEqual({ x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.95 });
    expect(t.background).toBe('ok');
    expect(t.cleanWorth).toBe(false);
  });

  it('resposta vazia ou estragada vira um retoque neutro', () => {
    expect(readTips(jsonOf('não sei'))).toMatchObject({
      adjust: { brightness: 0, contrast: 0, saturation: 0, warmth: 0 },
      crop: null,
      tips: [],
      cleanWorth: false,
    });
    // Fundo bagunçado ou escuro: a foto profissional vale mesmo sem o modelo dizer.
    expect(readTips({ background: 'busy' }).cleanWorth).toBe(true);
    expect(readTips({ background: 'dark', cleanWorth: false }).cleanWorth).toBe(true);
    expect(jsonOf('```json\n{"score": 6}\n```')).toEqual({ score: 6 });
    expect(jsonOf('[1,2]')).toBeNull();
  });

  it('corte só quando tira sobra de verdade e não come a comida', () => {
    expect(readCrop({ x0: 0, y0: 0, x1: 1, y1: 1 })).toBeNull();
    expect(readCrop({ x0: 0.3, y0: 0.1, x1: 0.7, y1: 0.9 })).toBeNull();
    expect(readCrop({ x0: 0.9, y0: 0.05, x1: 0.1, y1: 0.95 })).toEqual({
      x0: 0.1,
      y0: 0.05,
      x1: 0.9,
      y1: 0.95,
    });
    expect(readCrop(null)).toBeNull();
    // Corte fechado (menos de 75% de um lado) dava zoom demais no feed do celular.
    expect(readCrop({ x0: 0.15, y0: 0.15, x1: 0.85, y1: 0.85 })).toBeNull();
  });

  it('o .md tem a leitura da foto e o pedido do fundo limpo, com o nome do item', () => {
    const { analysis, clean } = photoPrompts(aiPrompt('melhorar-foto'));
    expect(analysis).toContain('"adjust"');
    expect(analysis).not.toContain('{{item}}');
    expect(clean).toContain('{{item}}');
    expect(clean).not.toContain('##');
    const p = cleanPrompt(clean, 'Bife "acebolado"\ncom fritas');
    expect(p).toContain('Bife acebolado com fritas');
    expect(p).not.toContain('{{item}}');
  });

  it('o .md da foto criada pela IA leva o nome e a descrição do item, sem texto na foto', () => {
    const p = createPrompt(aiPrompt('criar-foto'), 'X-Bacon "duplo"', 'Pão, 2 carnes\ne bacon');
    expect(p).toContain('X-Bacon duplo');
    expect(p).toContain('Pão, 2 carnes e bacon');
    expect(p).not.toContain('{{');
    expect(p).not.toContain('# Criar');
    expect(p).toMatch(/sem texto/i);
    expect(createPrompt(aiPrompt('criar-foto'), 'Suco', '')).toContain('sem descrição');
  });
});

describe('Fundo da tela de entrada pela IA', () => {
  it('o .md leva o nome, o estilo e o formato, sem o cabeçalho e sem texto na foto', () => {
    const md = aiPrompt('criar-fundo-entrada');
    const wide = scenePrompt(md, 'Cantina "da Nona"\n', 'italiana, toalha xadrez', 'larga');
    expect(wide).toContain('Cantina da Nona');
    expect(wide).toContain('italiana, toalha xadrez');
    expect(wide).toContain('16:9');
    expect(wide).not.toContain('{{');
    expect(wide).not.toContain('# Criar');
    expect(wide).not.toContain('\n');
    expect(wide).toMatch(/sem texto/i);
    expect(wide).toMatch(/sem pessoas/i);
    const tall = scenePrompt(md, null, '', 'alta');
    expect(tall).toContain('9:16');
    expect(tall).toContain('o restaurante');
    expect(tall).toContain('restaurante aconchegante');
  });

  it('o estilo escrito pela pessoa não passa de 200 letras nem abre aspas', () => {
    const p = scenePrompt(aiPrompt('criar-fundo-entrada'), 'X', `"${'a'.repeat(400)}`, 'larga');
    expect(p).toContain(`"${'a'.repeat(200)}"`);
    expect(p).not.toContain('a'.repeat(201));
  });
});

describe('Tamanho da foto lido do arquivo', () => {
  it('PNG pelo cabeçalho IHDR', () => {
    const png = Buffer.alloc(33);
    png.writeUInt32BE(0x89504e47, 0);
    png.writeUInt32BE(0x0d0a1a0a, 4);
    png.writeUInt32BE(13, 8);
    png.write('IHDR', 12, 'latin1');
    png.writeUInt32BE(640, 16);
    png.writeUInt32BE(480, 20);
    expect(imageSize(png)).toEqual({ width: 640, height: 480 });
  });

  it('JPEG pelo quadro (SOF), pulando os blocos antes dele', () => {
    const app0 = [0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46];
    const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x00, 0x04, 0x00, 0x03, 0x01, 0x22, 0x00];
    const jpg = Buffer.from([0xff, 0xd8, ...app0, ...sof, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xd9]);
    expect(imageSize(jpg)).toEqual({ width: 1024, height: 768 });
    expect(imageSize(Buffer.from('não é foto'))).toBeNull();
  });
});
