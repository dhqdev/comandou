import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router';
import { useOpenTenant } from '../open-tenant';
import type { MissingItem } from './types';

/** Caminho do campo no sistema do restaurante (o `?foco=` faz o campo piscar). */
export const fixPath = (focus: string) => `/fiscal/configuracao?foco=${encodeURIComponent(focus)}`;

/**
 * O que falta para o emissor do Comandou, cada item com o link do lugar onde se arruma: no
 * sistema do restaurante (abre já logado, direto no campo) ou em Credenciais (chave do servidor).
 */
export function MissingLinks({ tenantId, items }: { tenantId: string; items: MissingItem[] }) {
  const { open, busy, sheet } = useOpenTenant();
  if (!items.length) return <span>Nada</span>;
  return (
    <>
      <ul className="adm-missing">
        {items.map((p) => (
          <li key={p.key}>
            <span>Falta {p.text}</span>
            {p.focus ? (
              <button
                type="button"
                className="adm-missing__go"
                disabled={!!busy}
                title="Abre o sistema do restaurante já no campo, em Fiscal › Configuração › Emissor do Comandou"
                onClick={() => void open(tenantId, undefined, fixPath(p.focus!))}
              >
                {busy ? 'Abrindo…' : 'Arrumar no restaurante'} <ArrowUpRight size={13} />
              </button>
            ) : (
              <Link className="adm-missing__go" to="/credenciais#cred-integrations_key">
                Ver em Credenciais <ArrowUpRight size={13} />
              </Link>
            )}
          </li>
        ))}
      </ul>
      {sheet}
    </>
  );
}
