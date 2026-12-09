import { useSearchParams } from 'react-router';
import { HelpScope } from '../../design-system';
import { useAutoReload, useLoad } from '../OverviewPages';
import { Tabs } from '../ui';
import { AskTab } from './Ask';
import { CertificatesTab } from './Certificates';
import { EmitterConfigTab } from './EmitterConfig';
import { EMITTER_HELP, TAB_GUIDE } from './help';
import { OverviewTab, type PanelTab } from './Overview';
import { RejectionsTab } from './Rejections';
import { StatesTab } from './States';
import { TenantsTab } from './Tenants';
import type { FiscalPanel } from './types';
import { UpdatesTab } from './Updates';

const TABS: [PanelTab, string][] = [
  ['geral', 'Visão geral'],
  ['restaurantes', 'Restaurantes'],
  ['recusas', 'Recusas'],
  ['estados', 'Estados'],
  ['certificados', 'Certificados'],
  ['atualizacoes', 'Atualizações'],
  ['ia', 'Pergunte à IA'],
  ['config', 'Configuração'],
];

/**
 * Super Admin › Emissor fiscal: o emissor de NFC-e e NF-e do próprio Comandou (direto na SEFAZ)
 * e a Focus NFe lado a lado. Visão geral, Restaurantes e Certificados leem o mesmo retrato
 * (`GET /platform/fiscal-emitter/panel`, recarregado a cada 30 s com a tela à vista).
 */
export function EmitterPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('aba');
  const tab: PanelTab = TABS.some(([k]) => k === raw) ? (raw as PanelTab) : 'geral';
  const openId = params.get('r');
  const needsPanel = tab === 'geral' || tab === 'restaurantes' || tab === 'certificados';
  const panel = useLoad<FiscalPanel>(needsPanel ? '/platform/fiscal-emitter/panel' : null);
  useAutoReload(() => needsPanel && panel.reload(), 30_000);

  const go = (t: PanelTab, tenantId?: string) => {
    const next: Record<string, string> = {};
    if (t !== 'geral') next.aba = t;
    if (tenantId) next.r = tenantId;
    setParams(next, { replace: !tenantId });
  };

  return (
    <HelpScope dict={EMITTER_HELP}>
      <div className="adm-stack">
        <Tabs<PanelTab> value={tab} onChange={(t) => go(t)} items={TABS} />
        {/* "O que é esta aba?": fechado até tocar (key: abre fechado ao trocar de aba). */}
        <details key={tab} className="adm-guide">
          <summary>O que é esta aba?</summary>
          <div className="adm-guide__body">{TAB_GUIDE[tab]}</div>
        </details>
        {tab === 'geral' && (
          <OverviewTab data={panel.data} error={panel.error} reload={panel.reload} go={go} />
        )}
        {tab === 'restaurantes' && (
          <TenantsTab
            data={panel.data}
            error={panel.error}
            openId={openId}
            onOpen={(id) => go('restaurantes', id ?? undefined)}
            onChanged={panel.reload}
          />
        )}
        {tab === 'recusas' && <RejectionsTab onTenant={(id) => go('restaurantes', id)} />}
        {tab === 'estados' && <StatesTab />}
        {tab === 'certificados' && (
          <CertificatesTab data={panel.data} error={panel.error} reload={panel.reload} go={go} />
        )}
        {tab === 'atualizacoes' && <UpdatesTab />}
        {tab === 'ia' && <AskTab />}
        {tab === 'config' && <EmitterConfigTab />}
      </div>
    </HelpScope>
  );
}
