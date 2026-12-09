import { Injectable } from '@nestjs/common';
import { ServerAgentClient } from '../platform/server-agent.service';
import { AgentStatus, AgentVm, servicesText, vmFindings, VmFinding, vmLine, vmText } from './tg-vm';

/** Serviço parado, memória cheia ou agente mudo só viram aviso depois de seguir assim. */
export const VM_CONFIRM_MS = 5 * 60_000;
const CACHE_MS = 15_000;

/**
 * A VM pelo agente do servidor (o mesmo de Infraestrutura › Servidor e › VM): situação, serviços
 * e os problemas para os avisos do Telegram.
 */
@Injectable()
export class TelegramVm {
  private cached: {
    at: number;
    status: AgentStatus | null;
    vm: AgentVm | null;
    error?: string;
  } | null = null;
  private readonly since = new Map<string, number>();

  constructor(private readonly agent: ServerAgentClient) {}

  get enabled() {
    return this.agent.enabled;
  }

  async read(fresh = false) {
    if (!fresh && this.cached && Date.now() - this.cached.at < CACHE_MS) return this.cached;
    if (!this.agent.enabled) return (this.cached = { at: Date.now(), status: null, vm: null });
    const [status, vm] = await Promise.allSettled([
      this.agent.call<AgentStatus>('GET', '/v1/status', undefined, 20_000),
      this.agent.call<AgentVm>('GET', '/v1/vm', undefined, 20_000),
    ]);
    this.cached = {
      at: Date.now(),
      status: status.status === 'fulfilled' ? status.value : null,
      vm: vm.status === 'fulfilled' ? vm.value : null,
      error: status.status === 'rejected' ? (status.reason as Error).message : undefined,
    };
    return this.cached;
  }

  private notInstalled() {
    return '🖥️ <b>Servidor (VM)</b>\n\nO agente do servidor não está instalado neste sistema (HOST_AGENT_URL). Rode o instalador da VM para ver CPU, memória, disco e serviços aqui.';
  }

  async text(): Promise<string> {
    if (!this.agent.enabled) return this.notInstalled();
    const r = await this.read(true);
    if (!r.status)
      return `🖥️ <b>Servidor (VM)</b>\n\n🔴 O agente do servidor não respondeu: ${r.error ?? 'sem resposta'}`;
    return vmText(r.status, r.vm);
  }

  async services(): Promise<string> {
    if (!this.agent.enabled) return this.notInstalled();
    const r = await this.read(true);
    if (!r.status)
      return `🐳 <b>Serviços</b>\n\n🔴 O agente do servidor não respondeu: ${r.error ?? 'sem resposta'}`;
    return servicesText(r.status);
  }

  /** Uma linha para o menu e o resumo do dia (null sem agente). */
  async line(): Promise<string | null> {
    if (!this.agent.enabled) return null;
    const r = await this.read();
    return r.status ? vmLine(r.status) : '🖥️ VM: 🔴 agente sem resposta';
  }

  /**
   * Problemas da VM para os avisos. O que pede confirmação só entra depois de VM_CONFIRM_MS
   * aparecendo em toda volta (uma atualização troca as réplicas e não acorda ninguém).
   */
  async findings(now = Date.now()): Promise<VmFinding[]> {
    if (!this.agent.enabled) return [];
    const r = await this.read(true);
    const all = vmFindings(r.status, r.vm, r.error);
    const seen = new Set(all.map((f) => f.key));
    for (const k of [...this.since.keys()]) if (!seen.has(k)) this.since.delete(k);
    return all.filter((f) => {
      if (!f.confirm) return true;
      const at = this.since.get(f.key) ?? now;
      this.since.set(f.key, at);
      return now - at >= VM_CONFIRM_MS;
    });
  }
}
