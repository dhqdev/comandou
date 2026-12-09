/**
 * Leitura da VM para o bot do Telegram: o que o agente do servidor devolve em /v1/status e
 * /v1/vm vira texto (HTML do Telegram) e avisos. Puro, testado em tg-vm.test.ts.
 */
import { bar, escapeHtml, usageDot } from './tg-menu';

export interface AgentService {
  name: string;
  desired: number | null;
  running: number;
  lastError: string | null;
  taskState?: string | null;
  updateState?: string | null;
}

export interface AgentStatus {
  at: string;
  host: {
    hostname: string;
    uptimeSec: number;
    cores: number;
    load: [number, number, number];
    cpu: { percent: number | null; steal?: number };
    memory: {
      total: number;
      available: number;
      used?: number;
      swapTotal?: number;
      swapUsed?: number;
    };
    disks: { mount: string; total: number; free: number }[];
    network: { rxBps: number | null; txBps: number | null };
  };
  docker:
    | { error: string }
    | {
        version: string;
        containers?: { total: number; running: number };
        services: AgentService[];
      };
}

export interface AgentVm {
  installed?: boolean;
  info?: {
    os?: { name?: string; version?: string; kernel?: string };
    reboot?: { required?: boolean };
    updates?: { total?: number; security?: number };
  } | null;
}

const nf = (n: number, d = 1) => n.toLocaleString('pt-BR', { maximumFractionDigits: d });

export function size(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  if (v < 1024) return `${v} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let x = v / 1024;
  let i = 0;
  while (x >= 1024 && i < u.length - 1) {
    x /= 1024;
    i++;
  }
  return `${nf(x, x < 10 ? 1 : 0)} ${u[i]}`;
}

export const rate = (bps: number | null) => (bps == null ? '—' : `${size(bps)}/s`);

export function uptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} ${d === 1 ? 'dia' : 'dias'}${h ? ` e ${h} h` : ''}`;
  if (h) return `${h} h${m ? ` ${m} min` : ''}`;
  return `${m} min`;
}

/** Serviço de execução única que já terminou bem (o migrate): 0 de 1 é o normal. */
const finished = (s: AgentService) => s.running === 0 && s.taskState === 'complete';
export const serviceOk = (s: AgentService) =>
  s.desired === 0 || finished(s) || s.desired === null || s.running >= s.desired;

const memPct = (m: AgentStatus['host']['memory']) =>
  m.total ? ((m.total - m.available) / m.total) * 100 : 0;
const diskPct = (d: { total: number; free: number }) =>
  d.total ? ((d.total - d.free) / d.total) * 100 : 0;
/** Discos que interessam: os de verdade (sem os de sistema minúsculos). */
const realDisks = (s: AgentStatus) => s.host.disks.filter((d) => d.total > 1024 ** 3).slice(0, 4);

/** Tela 🖥️ Servidor (VM). */
export function vmText(s: AgentStatus, vm: AgentVm | null): string {
  const h = s.host;
  const cpu = h.cpu.percent;
  const mp = memPct(h.memory);
  const lines = [
    `🖥️ <b>Servidor (VM)</b> · <code>${escapeHtml(h.hostname)}</code>`,
    `⏱️ Ligado há ${uptime(h.uptimeSec)}`,
    '',
    `<b>🧠 Processador</b> ${cpu == null ? 'sem leitura' : `${usageDot(cpu, 75, 90)} ${nf(cpu, 0)}%`}`,
    ...(cpu == null ? [] : [bar(cpu)]),
    `Carga ${h.load.map((l) => nf(l, 2)).join(' · ')} em ${h.cores} ${h.cores === 1 ? 'núcleo' : 'núcleos'}`,
    '',
    `<b>🧮 Memória</b> ${usageDot(mp, 85, 93)} ${nf(mp, 0)}%`,
    bar(mp),
    `${size(h.memory.total - h.memory.available)} de ${size(h.memory.total)} · ${size(h.memory.available)} livres`,
    ...(h.memory.swapTotal
      ? [`Swap: ${size(h.memory.swapUsed ?? 0)} de ${size(h.memory.swapTotal)}`]
      : []),
  ];
  for (const d of realDisks(s)) {
    const p = diskPct(d);
    lines.push(
      '',
      `<b>💽 Disco ${escapeHtml(d.mount)}</b> ${usageDot(p)} ${nf(p, 0)}%`,
      bar(p),
      `${size(d.free)} livres de ${size(d.total)}`,
    );
  }
  lines.push('', `<b>🌐 Rede</b> ⬇️ ${rate(h.network.rxBps)} · ⬆️ ${rate(h.network.txBps)}`);
  if ('error' in s.docker)
    lines.push('', `🐳 Docker: 🔴 sem leitura (${escapeHtml(s.docker.error.slice(0, 120))})`);
  else {
    const bad = s.docker.services.filter((x) => !serviceOk(x));
    lines.push(
      '',
      `<b>🐳 Docker</b> ${escapeHtml(s.docker.version)} · ${bad.length ? `🔴 ${bad.length} serviço(s) com problema` : `✅ ${s.docker.services.length} serviços no ar`}`,
    );
  }
  const info = vm?.info;
  if (info) {
    const os = [info.os?.name, info.os?.version].filter(Boolean).join(' ');
    const up = info.updates?.total ?? 0;
    const sec = info.updates?.security ?? 0;
    lines.push(
      '',
      `<b>🧩 Sistema</b> ${escapeHtml(os || 'Linux')}${info.os?.kernel ? ` · kernel ${escapeHtml(info.os.kernel)}` : ''}`,
      up
        ? `📦 ${up} ${up === 1 ? 'atualização' : 'atualizações'} do sistema${sec ? ` (${sec} de segurança)` : ''}`
        : '📦 Sistema em dia',
      ...(info.reboot?.required ? ['⚠️ A VM pede para reiniciar (Infraestrutura › VM)'] : []),
    );
  }
  return lines.join('\n');
}

/** Tela 🐳 Serviços: um por linha, os com problema primeiro. */
export function servicesText(s: AgentStatus): string {
  if ('error' in s.docker)
    return `🐳 <b>Serviços</b>\n\n🔴 Docker sem leitura: ${escapeHtml(s.docker.error.slice(0, 200))}`;
  const list = [...s.docker.services].sort(
    (a, b) => Number(serviceOk(a)) - Number(serviceOk(b)) || a.name.localeCompare(b.name),
  );
  const short = (n: string) => n.replace(/^comandou[_-]/, '');
  return [
    `🐳 <b>Serviços do Comandou</b> · ${list.filter(serviceOk).length} de ${list.length} ok`,
    ...(s.docker.containers
      ? [`${s.docker.containers.running} de ${s.docker.containers.total} contêineres rodando`]
      : []),
    '',
    ...list.map((x) => {
      const icon =
        x.desired === 0 ? '⚪' : finished(x) ? '✅' : serviceOk(x) ? '🟢' : x.running ? '🟡' : '🔴';
      const count =
        x.desired === 0
          ? 'desligado'
          : finished(x)
            ? 'terminou'
            : `${x.running}/${x.desired ?? '∞'}`;
      const err =
        !serviceOk(x) && x.lastError ? `\n   <i>${escapeHtml(x.lastError.slice(0, 120))}</i>` : '';
      const upd =
        x.updateState && x.updateState !== 'completed'
          ? ` · atualização ${escapeHtml(x.updateState)}`
          : '';
      return `${icon} <code>${escapeHtml(short(x.name))}</code> ${count}${upd}${err}`;
    }),
  ].join('\n');
}

/** Uma linha para o resumo do dia e o menu. */
export function vmLine(s: AgentStatus): string {
  const cpu = s.host.cpu.percent;
  const disk = realDisks(s).reduce((m, d) => Math.max(m, diskPct(d)), 0);
  return `🖥️ VM: CPU ${cpu == null ? '—' : `${nf(cpu, 0)}%`} · memória ${nf(memPct(s.host.memory), 0)}% · disco ${nf(disk, 0)}%`;
}

export interface VmFinding {
  key: string;
  level: 'bad' | 'warn' | 'info';
  text: string;
  alert: boolean;
  /** Serviço parado só vira aviso depois de seguir assim (uma atualização troca as réplicas). */
  confirm?: boolean;
}

/** Problemas da VM agora. Chave estável enquanto o problema dura. */
export function vmFindings(
  s: AgentStatus | null,
  vm: AgentVm | null,
  agentError?: string,
): VmFinding[] {
  const out: VmFinding[] = [];
  if (!s) {
    if (agentError)
      out.push({
        key: 'vm:agent',
        level: 'bad',
        text: `Agente do servidor não responde (${agentError.slice(0, 100)})`,
        alert: true,
        confirm: true,
      });
    return out;
  }
  for (const d of realDisks(s)) {
    const p = diskPct(d);
    if (p >= 90)
      out.push({
        key: `vm:disk:${d.mount}`,
        level: 'bad',
        text: `Disco ${d.mount} quase cheio: ${Math.round(p)}% (${size(d.free)} livres)`,
        alert: true,
      });
    else if (p >= 80)
      out.push({
        key: `vm:diskwarn:${d.mount}`,
        level: 'warn',
        text: `Disco ${d.mount} em ${Math.round(p)}% (${size(d.free)} livres)`,
        alert: true,
      });
  }
  const mp = memPct(s.host.memory);
  if (mp >= 93)
    out.push({
      key: 'vm:mem',
      level: 'warn',
      text: `Memória da VM em ${Math.round(mp)}% (${size(s.host.memory.available)} livres)`,
      alert: true,
      confirm: true,
    });
  if (s.host.load[1] > s.host.cores * 2)
    out.push({
      key: 'vm:load',
      level: 'warn',
      text: `VM sobrecarregada: carga ${nf(s.host.load[1], 1)} em ${s.host.cores} núcleos (5 min)`,
      alert: true,
      confirm: true,
    });
  if ('error' in s.docker)
    out.push({
      key: 'vm:docker',
      level: 'bad',
      text: 'Docker sem leitura no servidor',
      alert: true,
      confirm: true,
    });
  else
    for (const x of s.docker.services.filter((y) => !serviceOk(y)))
      out.push({
        key: `vm:svc:${x.name}`,
        level: x.running ? 'warn' : 'bad',
        text: `Serviço ${x.name} com ${x.running} de ${x.desired} rodando${x.lastError ? ` (${x.lastError.slice(0, 80)})` : ''}`,
        alert: true,
        confirm: true,
      });
  if (vm?.info?.reboot?.required)
    out.push({ key: 'vm:reboot', level: 'info', text: 'A VM pede para reiniciar', alert: false });
  return out;
}
