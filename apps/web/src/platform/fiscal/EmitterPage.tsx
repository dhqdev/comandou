import { useSearchParams } from 'react-router';
import { Tabs } from '../ui';
import { EmitterConfigTab } from './EmitterConfig';

type Tab = 'config';
const TABS: [Tab, string][] = [['config', 'Configuração']];

/**
 * Super Admin › Emissor fiscal: o emissor de NFC-e e NF-e do próprio Comandou (direto na SEFAZ,
 * sem a Focus NFe). A troca de cada restaurante fica na aba Nota fiscal do restaurante.
 */
export function EmitterPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('aba');
  const tab: Tab = TABS.some(([k]) => k === raw) ? (raw as Tab) : 'config';
  return (
    <div className="adm-stack">
      <Tabs<Tab>
        value={tab}
        onChange={(t) => setParams(t === 'config' ? {} : { aba: t }, { replace: true })}
        items={TABS}
      />
      {tab === 'config' && <EmitterConfigTab />}
    </div>
  );
}
