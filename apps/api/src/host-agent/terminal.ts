import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { hostname as osHostname } from 'node:os';
import type { Duplex } from 'node:stream';
import { DockerClient } from './docker';

/** Rótulo dos contêineres do terminal: na subida do agente, os que sobraram são derrubados. */
export const TERMINAL_LABEL = 'comandou.terminal';
/** No máximo estes terminais abertos ao mesmo tempo. */
export const TERMINAL_MAX = 3;
/** Sem nada digitado por este tempo, o terminal fecha sozinho. */
export const TERMINAL_IDLE_MS = 30 * 60_000;

/** O shell da VM: bash de login se existir (senão sh), na pasta do root. */
const SHELL =
  'cd ~ 2>/dev/null; if command -v bash >/dev/null 2>&1; then exec bash -l; fi; exec sh -l';
/**
 * Entra nos espaços da VM (montagens, nome, rede, processos) pelo PID 1 do host, com o
 * `nsenter` do próprio host; sem ele, fica no chroot do disco da VM.
 */
const ENTER =
  'if command -v nsenter >/dev/null 2>&1; then exec nsenter -t 1 -m -u -i -n -p -- /bin/sh -c "$CMD_SHELL"; fi; exec /bin/sh -c "$CMD_SHELL"';

export const clampSize = (cols: unknown, rows: unknown) => ({
  cols: Math.min(400, Math.max(20, Math.trunc(Number(cols)) || 80)),
  rows: Math.min(200, Math.max(5, Math.trunc(Number(rows)) || 24)),
});

/** Corpo do `POST /containers/create` do terminal (puro, testado). */
export function terminalContainer(image: string, size: { cols: number; rows: number }) {
  return {
    Image: image,
    User: '0',
    Cmd: ['chroot', '/host', '/bin/sh', '-c', ENTER],
    Env: [
      'TERM=xterm-256color',
      'HOME=/root',
      'LANG=C.UTF-8',
      `COLUMNS=${size.cols}`,
      `LINES=${size.rows}`,
      `CMD_SHELL=${SHELL}`,
    ],
    Tty: true,
    OpenStdin: true,
    StdinOnce: false,
    AttachStdin: true,
    AttachStdout: true,
    AttachStderr: true,
    Labels: { [TERMINAL_LABEL]: '1' },
    HostConfig: {
      Privileged: true,
      PidMode: 'host',
      NetworkMode: 'host',
      IpcMode: 'host',
      UTSMode: 'host',
      AutoRemove: true,
      Binds: ['/:/host'],
    },
  };
}

interface Session {
  container: string;
  stream: Duplex;
  idle?: NodeJS.Timeout;
}

/**
 * Terminal da VM (Super Admin › Infraestrutura › Terminal, 0.358, pedido do David: "acesso
 * completo ao terminal"). Cada terminal é um contêiner privilegiado, com o PID, a rede e o disco
 * do host, que entra na VM pelo `nsenter`; o agente liga o stdin/stdout dele (attach do Docker)
 * ao socket que a API abriu. Fechar o socket derruba o contêiner (AutoRemove apaga).
 */
export class TerminalHost {
  private sessions = new Map<string, Session>();
  private image?: Promise<string>;

  constructor(private readonly docker: DockerClient) {}

  get count() {
    return this.sessions.size;
  }

  /** A imagem do próprio agente (já está na VM: nada a baixar). */
  private ownImage(): Promise<string> {
    this.image ??= this.docker
      .call<{ Config?: { Image?: string }; Image?: string }>(
        'GET',
        `/containers/${encodeURIComponent(osHostname())}/json`,
      )
      .then((c) => {
        const img = process.env.AGENT_TERMINAL_IMAGE || c.Config?.Image || c.Image;
        if (!img) throw new Error('não achei a imagem do agente');
        return img;
      })
      .catch((e: Error) => {
        this.image = undefined;
        throw e;
      });
    return this.image;
  }

  /** Derruba terminais que ficaram de uma subida anterior do agente. */
  async sweep() {
    const list = await this.docker
      .call<{ Id: string }[]>(
        'GET',
        `/containers/json?all=1&filters=${encodeURIComponent(JSON.stringify({ label: [TERMINAL_LABEL] }))}`,
      )
      .catch(() => []);
    for (const c of list) await this.kill(c.Id);
  }

  private async kill(container: string) {
    await this.docker.call('POST', `/containers/${container}/kill`).catch(() => undefined);
    await this.docker.call('DELETE', `/containers/${container}?force=1`).catch(() => undefined);
  }

  /** Abre um terminal e devolve o id e o fluxo de bytes (entrada e saída do shell). */
  async open(cols: unknown, rows: unknown): Promise<{ id: string; stream: Duplex }> {
    if (this.sessions.size >= TERMINAL_MAX)
      throw new Error(`Já há ${TERMINAL_MAX} terminais abertos: feche um antes`);
    const size = clampSize(cols, rows);
    const id = randomBytes(9).toString('base64url');
    const created = await this.docker.call<{ Id: string }>(
      'POST',
      `/containers/create?name=comandou-terminal-${id.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      terminalContainer(await this.ownImage(), size),
    );
    try {
      const stream = await this.attach(created.Id);
      await this.docker.call('POST', `/containers/${created.Id}/start`);
      await this.docker
        .call('POST', `/containers/${created.Id}/resize?h=${size.rows}&w=${size.cols}`)
        .catch(() => undefined);
      const s: Session = { container: created.Id, stream };
      this.sessions.set(id, s);
      this.touch(id);
      stream.on('close', () => void this.close(id));
      stream.on('error', () => void this.close(id));
      return { id, stream };
    } catch (e) {
      await this.kill(created.Id);
      throw e;
    }
  }

  /** Algo foi digitado: renova o prazo de fechar sozinho. */
  touch(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    if (s.idle) clearTimeout(s.idle);
    s.idle = setTimeout(() => void this.close(id), TERMINAL_IDLE_MS);
    s.idle.unref();
  }

  async resize(id: string, cols: unknown, rows: unknown) {
    const s = this.sessions.get(id);
    if (!s) throw new Error('terminal não encontrado');
    const size = clampSize(cols, rows);
    await this.docker.call(
      'POST',
      `/containers/${s.container}/resize?h=${size.rows}&w=${size.cols}`,
    );
    return size;
  }

  async close(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    this.sessions.delete(id);
    if (s.idle) clearTimeout(s.idle);
    s.stream.destroy();
    await this.kill(s.container);
  }

  async closeAll() {
    await Promise.all([...this.sessions.keys()].map((id) => this.close(id)));
  }

  /** `POST /containers/{id}/attach` com Upgrade: o Docker devolve o socket cru (TTY). */
  private attach(container: string): Promise<Duplex> {
    return new Promise((resolve, reject) => {
      const req = request({
        socketPath: this.docker.socketPath,
        path: `/v1.43/containers/${container}/attach?stream=1&stdin=1&stdout=1&stderr=1`,
        method: 'POST',
        headers: { Connection: 'Upgrade', Upgrade: 'tcp' },
      });
      req.on('upgrade', (_res, socket, head) => {
        if (head.length) socket.unshift(head);
        resolve(socket);
      });
      req.on('response', (res) => {
        res.resume();
        reject(new Error(`Docker ${res.statusCode}: attach recusado`));
      });
      req.on('error', reject);
      req.end();
    });
  }
}
