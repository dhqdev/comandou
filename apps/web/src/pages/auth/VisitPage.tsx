import { useEffect, useState } from 'react';
import { Alert, Spinner } from '../../design-system';
import { api } from '../../lib/api';
import { siteOrigin } from '../../lib/site-origin';

/**
 * /visitar: o botão "Ver o sistema" do site (0.357) cai aqui, no endereço da demonstração. Abre uma
 * sessão de visitante (sem senha, travada para o que é perigoso) e entra no sistema. Em restaurante
 * que não é a demonstração a API responde 404 e a pessoa volta ao site.
 */
export function VisitPage() {
  const [error, setError] = useState(false);
  useEffect(() => {
    window.history.replaceState(null, '', '/visitar');
    api('/auth/demo', { method: 'POST' })
      .then(() => window.location.replace('/'))
      .catch(() => setError(true));
  }, []);
  return (
    <div style={{ maxWidth: 480, margin: '15vh auto', padding: 16 }}>
      {error ? (
        <Alert tone="danger">
          O sistema de exemplo não está disponível agora.{' '}
          <a href={siteOrigin()}>Voltar para o site</a>
        </Alert>
      ) : (
        <Spinner label="Abrindo o sistema de exemplo" />
      )}
    </div>
  );
}
