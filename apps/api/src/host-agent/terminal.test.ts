import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import type { HostAgent } from './agent';
import { agentServer } from './server';
import { clampSize, TERMINAL_LABEL, terminalContainer } from './terminal';

describe('terminal da VM', () => {
  it('contêiner privilegiado com o PID, a rede e o disco do host, que some ao sair', () => {
    const c = terminalContainer('ghcr.io/dhqdev/comandou-api:v1', { cols: 100, rows: 30 });
    expect(c.HostConfig).toMatchObject({
      Privileged: true,
      PidMode: 'host',
      NetworkMode: 'host',
      AutoRemove: true,
      Binds: ['/:/host'],
    });
    expect(c.Cmd.slice(0, 2)).toEqual(['chroot', '/host']);
    expect(c.Cmd.join(' ')).toContain('nsenter -t 1');
    expect(c.Labels[TERMINAL_LABEL]).toBe('1');
    expect(c.Tty && c.OpenStdin).toBe(true);
    expect(c.Env).toContain('TERM=xterm-256color');
  });

  it('tamanho da tela dentro dos limites', () => {
    expect(clampSize('abc', undefined)).toEqual({ cols: 80, rows: 24 });
    expect(clampSize(9999, 1)).toEqual({ cols: 400, rows: 5 });
    expect(clampSize(120.7, 40)).toEqual({ cols: 120, rows: 40 });
  });

  it('o Upgrade do terminal sem o token é recusado e não abre nada', async () => {
    let opened = 0;
    const agent = {
      terminal: {
        open: () => {
          opened += 1;
          return Promise.reject(new Error('não devia abrir'));
        },
      },
    } as unknown as HostAgent;
    const server = agentServer(agent, 'x'.repeat(32));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    const status = await new Promise<number>((resolve) => {
      const req = request({
        host: '127.0.0.1',
        port,
        path: '/v1/terminal',
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'comandou-terminal',
          Authorization: 'Bearer errado',
        },
      });
      req.on('response', (res) => resolve(res.statusCode ?? 0));
      req.on('upgrade', () => resolve(101));
      req.end();
    });
    server.close();
    expect(status).toBe(401);
    expect(opened).toBe(0);
  });
});
