import { ExternalLink } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import { CreationsPage } from './CreationsPage';
import { SiteAiPage } from './SiteAiPage';
import { SitePage } from './SitePage';
import { PageHead, Tabs } from './ui';

type Part = 'criacoes' | 'cadastro' | 'ia';

const PARTS: [Part, string][] = [
  ['criacoes', 'Criações'],
  ['cadastro', 'Cadastro pelo site'],
  ['ia', 'Site com IA'],
];

const partPath = (p: Part) => (p === 'criacoes' ? '/criacoes' : `/criacoes/${p}`);

/** Endereço do site público: o mesmo domínio do painel, sem o "admin.". */
const siteUrl = () =>
  `${window.location.protocol}//${window.location.hostname.replace(/^admin\./, '')}${
    window.location.port ? `:${window.location.port}` : ''
  }/`;

/**
 * Super Admin › Criações (0.342, pedido do David: "a aba de site vc pode colocar junto com
 * criações"): tudo do site público numa tela só. "Criações" (cada restaurante que começou pelo
 * site), "Cadastro pelo site" (ligar e limite por dia) e "Site com IA" (modelo e limites de
 * tokens). O endereço muda com a aba (/criacoes, /criacoes/cadastro e /criacoes/ia); os antigos
 * /site e /site/ia redirecionam.
 */
export function SiteArea() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const part: Part = pathname.startsWith('/criacoes/ia')
    ? 'ia'
    : pathname.startsWith('/criacoes/cadastro')
      ? 'cadastro'
      : 'criacoes';
  return (
    <>
      <PageHead
        page
        title="Criações"
        sub={<span>Quem cria o restaurante pelo site do Comandou</span>}
        actions={
          <a className="adm-action" href={siteUrl()} target="_blank" rel="noreferrer">
            <ExternalLink size={15} /> Abrir o site
          </a>
        }
      />
      <div className="adm-infra-tabs">
        <Tabs value={part} onChange={(p) => navigate(partPath(p))} items={PARTS} />
      </div>
      {part === 'criacoes' && <CreationsPage />}
      {part === 'cadastro' && <SitePage />}
      {part === 'ia' && <SiteAiPage />}
    </>
  );
}
