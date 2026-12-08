import { lazy, Suspense } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Skeleton } from '../design-system';
import { BackupsPage } from './BackupsPage';
import { DbServersPage } from './DbServersPage';
import { MigrationsPage } from './MigrationsPage';
import { ServerPage } from './ServerPage';
import { VmPage } from './VmPage';
import { Tabs } from './ui';

// O terminal (xterm) só baixa quando a aba abre.
const TerminalPage = lazy(() =>
  import('./TerminalPage').then((m) => ({ default: m.TerminalPage })),
);

type Part = 'servidor' | 'vm' | 'terminal' | 'bancos' | 'backups' | 'migracoes';

const PARTS: [Part, string][] = [
  ['servidor', 'Servidor'],
  ['vm', 'VM'],
  ['terminal', 'Terminal'],
  ['bancos', 'Bancos'],
  ['backups', 'Backups'],
  ['migracoes', 'Migrações'],
];

export const infraPath = (p: Part) => (p === 'servidor' ? '/servidor' : `/servidor/${p}`);

/**
 * Infraestrutura: Servidor, VM, Terminal (0.358), Bancos, Backups e Migrações numa tela só, cada um na sua aba. O
 * endereço muda com a aba (/servidor, /servidor/vm, /servidor/bancos, /servidor/backups, /servidor/migracoes),
 * então dá para voltar e compartilhar.
 */
export function InfraPage() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const part: Part = pathname.startsWith('/servidor/vm')
    ? 'vm'
    : pathname.startsWith('/servidor/terminal')
      ? 'terminal'
      : pathname.startsWith('/servidor/bancos')
        ? 'bancos'
        : pathname.startsWith('/servidor/backups')
          ? 'backups'
          : pathname.startsWith('/servidor/migracoes')
            ? 'migracoes'
            : 'servidor';
  return (
    <>
      <div className="adm-infra-tabs">
        <Tabs value={part} onChange={(p) => navigate(infraPath(p))} items={PARTS} />
      </div>
      {part === 'servidor' && <ServerPage />}
      {part === 'vm' && <VmPage />}
      {part === 'terminal' && (
        <Suspense fallback={<Skeleton variant="page" />}>
          <TerminalPage />
        </Suspense>
      )}
      {part === 'bancos' && <DbServersPage />}
      {part === 'backups' && <BackupsPage />}
      {part === 'migracoes' && <MigrationsPage />}
    </>
  );
}
