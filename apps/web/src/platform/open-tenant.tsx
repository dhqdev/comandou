import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { Modal, useToast } from '../design-system';
import { api } from '../lib/api';
import type { SupportLink } from './types';

/** Domínio base, a partir de admin.<base>. */
export const baseDomain = () => window.location.hostname.replace(/^admin\./, '');
const port = () => (window.location.port ? `:${window.location.port}` : '');
export const tenantUrl = (slug: string, path = '/') =>
  `${window.location.protocol}//${slug}.${baseDomain()}${port()}${path}`;

/**
 * Abre o sistema do restaurante já logado (link de uso único, 2 min). A janela é aberta no
 * clique, antes da resposta da API, para o navegador não bloquear como pop-up.
 */
export function useOpenTenant() {
  const toast = useToast();
  const [fallback, setFallback] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** `path`: onde abrir no sistema do restaurante (ex.: `/fiscal/configuracao?foco=…`). */
  async function open(tenantId: string, userId?: string, path?: string) {
    const w = window.open('about:blank', '_blank');
    if (w) w.opener = null;
    setBusy(userId ?? tenantId);
    try {
      const r = await api<SupportLink>(`/platform/tenants/${tenantId}/access`, {
        method: 'POST',
        json: userId ? { userId } : {},
      });
      const go = path ? `?ir=${encodeURIComponent(path)}` : '';
      const url = tenantUrl(r.slug, `/suporte${go}#${r.token}`);
      if (w) w.location.href = url;
      else setFallback(url);
      toast(`Entrando como ${r.user.name}`, 'success');
    } catch (e) {
      w?.close();
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(null);
    }
  }
  const sheet = fallback && (
    <Modal open title="Abrir restaurante" onClose={() => setFallback(null)}>
      <p style={{ marginTop: 0 }}>
        O navegador bloqueou a nova aba. Toque para abrir (vale 2 min):
      </p>
      <a
        className="adm-action adm-action--primary"
        href={fallback}
        target="_blank"
        rel="noreferrer noopener"
        onClick={() => setFallback(null)}
      >
        <ExternalLink size={14} /> Abrir agora
      </a>
    </Modal>
  );
  return { open, busy, sheet };
}
