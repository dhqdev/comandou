import { describe, expect, it } from 'vitest';
import {
  type AgentService,
  type AgentStatus,
  serviceOk,
  servicesText,
  size,
  uptime,
  vmFindings,
  vmLine,
  vmText,
} from './tg-vm';

const GB = 1024 ** 3;
const status = (
  over: Partial<AgentStatus['host']> = {},
  services: AgentService[] = [
    { name: 'comandou_api', desired: 2, running: 2, lastError: null },
    { name: 'comandou_migrate', desired: 1, running: 0, lastError: null, taskState: 'complete' },
  ],
): AgentStatus => ({
  at: new Date().toISOString(),
  host: {
    hostname: 'vm-1',
    uptimeSec: 3 * 86400 + 4 * 3600,
    cores: 4,
    load: [0.5, 0.6, 0.7],
    cpu: { percent: 23 },
    memory: { total: 8 * GB, available: 5 * GB },
    disks: [
      { mount: '/', total: 100 * GB, free: 60 * GB },
      { mount: '/boot', total: 500 * 1024 ** 2, free: 100 * 1024 ** 2 },
    ],
    network: { rxBps: 2048, txBps: null },
    ...over,
  },
  docker: { version: '27.0', containers: { total: 5, running: 5 }, services },
});

describe('bot do Telegram: VM', () => {
  it('tamanhos e tempo ligado', () => {
    expect(size(512)).toBe('512 B');
    expect(size(1536)).toBe('1,5 KB');
    expect(size(100 * GB)).toBe('100 GB');
    expect(uptime(3 * 86400 + 4 * 3600)).toBe('3 dias e 4 h');
    expect(uptime(90 * 60)).toBe('1 h 30 min');
    expect(uptime(120)).toBe('2 min');
  });

  it('serviço que terminou a tarefa conta como bem', () => {
    expect(
      serviceOk({ name: 'm', desired: 1, running: 0, lastError: null, taskState: 'complete' }),
    ).toBe(true);
    expect(serviceOk({ name: 'a', desired: 2, running: 1, lastError: null })).toBe(false);
    expect(serviceOk({ name: 'a', desired: 0, running: 0, lastError: null })).toBe(true);
  });

  it('monta a tela do servidor', () => {
    const t = vmText(status(), {
      info: { os: { name: 'Ubuntu', version: '24.04' }, updates: { total: 3, security: 1 } },
    });
    expect(t).toContain('vm-1');
    expect(t).toContain('3 dias e 4 h');
    expect(t).toContain('23');
    expect(t).not.toContain('/boot');
    expect(servicesText(status())).toContain('<code>api</code> 2/2');
    expect(servicesText(status())).toContain('<code>migrate</code> terminou');
    expect(vmLine(status())).toBe('🖥️ VM: CPU 23% · memória 38% · disco 40%');
  });

  it('sem problema, sem aviso', () => {
    expect(vmFindings(status(), null)).toEqual([]);
  });

  it('acha disco cheio, memória, carga e serviço parado', () => {
    const s = status(
      {
        load: [9, 9, 9],
        memory: { total: 8 * GB, available: 0.3 * GB },
        disks: [{ mount: '/', total: 100 * GB, free: 5 * GB }],
      },
      [{ name: 'comandou_api', desired: 2, running: 0, lastError: 'no suitable node' }],
    );
    const keys = vmFindings(s, { info: { reboot: { required: true } } }).map((f) => f.key);
    expect(keys).toEqual(['vm:disk:/', 'vm:mem', 'vm:load', 'vm:svc:comandou_api', 'vm:reboot']);
    const disk = vmFindings(
      status({ disks: [{ mount: '/', total: 100 * GB, free: 15 * GB }] }),
      null,
    );
    expect(disk).toMatchObject([{ key: 'vm:diskwarn:/', level: 'warn' }]);
  });

  it('agente sem resposta vira aviso a confirmar', () => {
    expect(vmFindings(null, null, 'ECONNREFUSED')).toMatchObject([
      { key: 'vm:agent', confirm: true },
    ]);
    expect(vmFindings(null, null)).toEqual([]);
  });
});
