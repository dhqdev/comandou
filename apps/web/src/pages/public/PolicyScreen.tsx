import { storePrivacyPolicy, type PrivacyFacts } from '@comandou/shared';
import { useEffect, useState } from 'react';
import { Skeleton } from '../../design-system';
import { PolicyText } from '../../features/privacy/PolicyText';
import { api } from '../../lib/api';
import { useStore } from './context';
import { ScreenHeader } from './ui';

let facts: Promise<PrivacyFacts> | null = null;

/**
 * Política de privacidade do cardápio (`/pedir/privacidade`, LGPD art. 9º). A loja é a
 * controladora; o texto sai de `storePrivacyPolicy` com o que ela usa de verdade
 * (`GET /store/privacy`). Pública: aberta pelo Criar conta, pela Privacidade e dados e pelo Sobre.
 */
export function PolicyScreen() {
  const { account } = useStore();
  const [f, setF] = useState<PrivacyFacts | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    facts ??= api<PrivacyFacts>('/store/privacy');
    facts
      .then((x) => live && setF(x))
      .catch(() => {
        facts = null;
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="sf-wrap sf-page app-page pv-page">
      <ScreenHeader
        title="Política de privacidade"
        back={account?.customer ? '/pedir/conta/privacidade' : '/pedir/conta'}
      />
      {failed ? (
        <p className="form-hint app-failed">
          Não deu para carregar agora. Confira a internet e tente de novo em instantes.
        </p>
      ) : f ? (
        <div className="app-card pv-card">
          <PolicyText sections={storePrivacyPolicy(f)} />
        </div>
      ) : (
        <Skeleton variant="detail" />
      )}
    </div>
  );
}
