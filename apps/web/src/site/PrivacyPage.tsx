import { COMANDOU_PRIVACY_POLICY } from '@comandou/shared';
import { ArrowLeft } from 'lucide-react';
import { Mascot } from '../design-system';
import { PolicyText } from '../features/privacy/PolicyText';
import { SiteLink } from './fx';

/**
 * Política de privacidade do site do Comandou (`/privacidade`): o Comandou é o controlador de
 * quem visita o site, cria o restaurante ou fala com a gente; nos cardápios, o operador. O texto é
 * o `COMANDOU_PRIVACY_POLICY` do shared (mudou lá, muda aqui).
 */
export function PrivacyPage() {
  return (
    <div className="st-legal">
      <header className="st-legal__top">
        <SiteLink to="/" className="st-brand" aria-label="Comandou, voltar ao início">
          <Mascot size={26} badge />
          <span>Comandou</span>
        </SiteLink>
        <SiteLink to="/" className="st-legal__back">
          <ArrowLeft size={16} aria-hidden /> Voltar ao site
        </SiteLink>
      </header>
      <main className="st-legal__main">
        <h1>Política de privacidade</h1>
        <p className="st-legal__lead">
          Como o Comandou cuida dos dados de quem visita este site, cria um restaurante ou usa o
          sistema, de acordo com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018).
        </p>
        <PolicyText sections={COMANDOU_PRIVACY_POLICY} />
      </main>
    </div>
  );
}
