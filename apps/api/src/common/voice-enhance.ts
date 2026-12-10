import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { ENV, type Env } from '../config/env';

/**
 * Nota de voz com som de estúdio (0.386, pedido do David). Todo áudio gravado na caixa do
 * WhatsApp e no Suporte passa pelo `assets/audio/voice_enhance.py` (Python: noisereduce,
 * scipy e pyloudnorm, com o ffmpeg para abrir e fechar o arquivo) antes de ser guardado: menos
 * ruído, voz mais clara, silêncio do começo e do fim cortado e o mesmo volume em todo áudio.
 *
 * O tratamento nunca impede o envio: Python ou ffmpeg faltando, demora acima do prazo, fila
 * cheia ou qualquer erro devolvem `null` e a rota guarda o áudio como veio. O programa roda com
 * ambiente limpo (nenhum segredo da API vai junto) e o Python em modo isolado (`-I`).
 */

export const VOICE_SCRIPT = join(__dirname, '..', '..', 'assets', 'audio', 'voice_enhance.py');

/** Tipo conferido no conteúdo → formato que o programa abre (nunca a detecção do ffmpeg). */
export const VOICE_FORMATS: Record<string, string> = {
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/mp4': 'mp4',
  'audio/mpeg': 'mp3',
};

/** Áudios esperando a vez: passou disso, vai o original (ninguém espera minutos). */
const MAX_WAITING = 8;
const MAX_OUTPUT = 24 * 1024 * 1024;

export interface EnhancedVoice {
  data: Buffer;
  mime: 'audio/ogg';
  seconds: number;
  stats: Record<string, unknown>;
}

export interface EnhanceRun {
  command: string;
  script: string;
  timeoutMs: number;
}

/** Linha `@@stats {...}` que o programa escreve no fim do stderr. */
export function readStats(stderr: string): Record<string, unknown> | null {
  const line = stderr
    .split('\n')
    .reverse()
    .find((l) => l.startsWith('@@stats '));
  if (!line) return null;
  try {
    const v = JSON.parse(line.slice(8)) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Roda o programa uma vez. Rejeita com o motivo (a rota manda o original). */
export function runEnhancer(data: Buffer, format: string, run: EnhanceRun): Promise<EnhancedVoice> {
  return new Promise((resolve, reject) => {
    const python = /^python/i.test(basename(run.command));
    const child = spawn(run.command, [...(python ? ['-I'] : []), run.script, '--format', format], {
      stdio: ['pipe', 'pipe', 'pipe'],
      // Só o que o programa precisa: os segredos da API ficam de fora.
      env: {
        PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
        HOME: tmpdir(),
        TMPDIR: tmpdir(),
        LANG: 'C.UTF-8',
        OMP_NUM_THREADS: '1',
        OPENBLAS_NUM_THREADS: '1',
        MKL_NUM_THREADS: '1',
        PYTHONDONTWRITEBYTECODE: '1',
      },
    });
    const out: Buffer[] = [];
    let outSize = 0;
    let err = '';
    let settled = false;
    const finish = (e: Error | null, v?: EnhancedVoice) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (e) {
        child.kill('SIGKILL');
        reject(e);
      } else resolve(v!);
    };
    const timer = setTimeout(
      () => finish(new Error(`passou de ${Math.round(run.timeoutMs / 1000)} s`)),
      run.timeoutMs,
    );
    child.on('error', (e) => finish(e));
    child.stdout.on('data', (c: Buffer) => {
      outSize += c.length;
      if (outSize > MAX_OUTPUT) return finish(new Error('saída grande demais'));
      out.push(c);
    });
    child.stderr.on('data', (c: Buffer) => {
      err = (err + c.toString('utf8')).slice(-8000);
    });
    child.on('close', (code) => {
      const stats = readStats(err);
      const ogg = Buffer.concat(out);
      if (code !== 0 || !stats?.ok)
        return finish(
          new Error(String(stats?.error ?? (err.trim().slice(-300) || `código ${code}`))),
        );
      if (ogg.length < 64 || ogg.subarray(0, 4).toString('latin1') !== 'OggS')
        return finish(new Error('saída não é OGG'));
      const seconds = Number(stats.seconds);
      finish(null, {
        data: ogg,
        mime: 'audio/ogg',
        seconds: Number.isFinite(seconds) && seconds > 0 ? Math.max(1, Math.round(seconds)) : 1,
        stats,
      });
    });
    child.stdin.on('error', () => undefined); // programa que saiu antes de ler tudo
    child.stdin.end(data);
  });
}

@Injectable()
export class VoiceEnhancer {
  private readonly log = new Logger('VoiceEnhancer');
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  /** Python ou o programa não existem nesta instalação: para de tentar até reiniciar. */
  private missing = false;

  constructor(@Inject(ENV) private readonly env: Env) {}

  get enabled() {
    return this.env.VOICE_ENHANCE === 'on' && !this.missing;
  }

  /**
   * Nota de voz tratada (OGG/Opus) ou `null` para guardar a original. `mime` é o tipo que a
   * rota já conferiu no conteúdo.
   */
  async enhance(data: Buffer, mime: string): Promise<EnhancedVoice | null> {
    const format = VOICE_FORMATS[mime];
    if (!this.enabled || !format || !data.length) return null;
    if (this.running >= this.env.VOICE_ENHANCE_CONCURRENCY && this.waiting.length >= MAX_WAITING)
      return null;
    await this.slot();
    const started = Date.now();
    try {
      const r = await runEnhancer(data, format, {
        command: this.env.VOICE_ENHANCE_COMMAND,
        script: this.env.VOICE_ENHANCE_SCRIPT ?? VOICE_SCRIPT,
        timeoutMs: this.env.VOICE_ENHANCE_TIMEOUT_SECONDS * 1000,
      });
      this.log.log(
        `áudio tratado em ${Date.now() - started} ms: ${JSON.stringify({ in: data.length, out: r.data.length, ...r.stats })}`,
      );
      return r;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        this.missing = true;
        this.log.warn(
          `${this.env.VOICE_ENHANCE_COMMAND} não encontrado: os áudios vão sem o tratamento`,
        );
      } else this.log.warn(`áudio vai sem tratamento: ${(e as Error).message}`);
      return null;
    } finally {
      this.release();
    }
  }

  private slot(): Promise<void> {
    if (this.running < this.env.VOICE_ENHANCE_CONCURRENCY) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise((r) => this.waiting.push(r));
  }

  private release() {
    const next = this.waiting.shift();
    if (next) next();
    else this.running--;
  }
}

/** Global: a caixa do WhatsApp e o Suporte (módulos diferentes) usam o mesmo tratamento. */
@Global()
@Module({ providers: [VoiceEnhancer], exports: [VoiceEnhancer] })
export class VoiceEnhanceModule {}
