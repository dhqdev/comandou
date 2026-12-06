import { FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, Card, TextField, useToast, Skeleton } from '../design-system';
import { CheckField } from '../features/ui/forms';
import { api } from '../lib/api';
import { useLoad } from './OverviewPages';
import { Section, Tag } from './ui';

interface SiteSettings {
  signupEnabled: boolean;
  /** Dias de teste do plano em que o restaurante do site nasce (Super Admin › Preço). */
  trialDays: number;
  trialPlan: string | null;
  dailyLimit: number;
  /** O envio de e-mail (Super Admin › E-mail) está configurado. */
  emailReady: boolean;
  siteUrl: string;
}

/**
 * Super Admin › Criações › Cadastro pelo site: o cadastro pelo comandou.com (ligado, limite por
 * dia; os dias de teste são os do plano, em Preço) e o e-mail de boas-vindas. Os testes criados
 * ficam na aba Criações (a tabela repetida saiu na 0.342).
 */
export function SitePage() {
  const { data, error, reload } = useLoad<{ settings: SiteSettings }>('/platform/site');
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      {!data ? (
        <Card>
          <Skeleton variant="form" />
        </Card>
      ) : (
        <SettingsForm settings={data.settings} onSaved={reload} />
      )}
    </>
  );
}

function SettingsForm({ settings, onSaved }: { settings: SiteSettings; onSaved(): void }) {
  const toast = useToast();
  const [f, setF] = useState({
    signupEnabled: settings.signupEnabled,
    dailyLimit: String(settings.dailyLimit),
  });
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/platform/site/settings', {
        method: 'PUT',
        json: {
          signupEnabled: f.signupEnabled,
          dailyLimit: Number(f.dailyLimit) || 40,
        },
      });
      toast('Site salvo', 'success');
      onSaved();
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Section title="Cadastro pelo site">
        <Card>
          <form className="cm-form" onSubmit={save}>
            <div className="cm-form__block">
              <CheckField
                label="Aceitar cadastros pelo site"
                description="Se desligar, o site continua no ar, mas o botão de criar teste fica fechado."
                checked={f.signupEnabled}
                onChange={(v) => setF({ ...f, signupEnabled: v })}
              />
            </div>
            <div className="cm-field">
              <span className="cm-label">Tempo de teste</span>
              <p className="adm-site-trial">
                {settings.trialDays > 0 ? (
                  <strong>
                    {settings.trialDays} {settings.trialDays === 1 ? 'dia' : 'dias'}
                  </strong>
                ) : (
                  <strong className="adm-site-trial__off">Sem teste</strong>
                )}{' '}
                <Link to="/planos">Mudar em Preço</Link>
              </p>
              <span className="cm-hint">
                {settings.trialDays > 0
                  ? 'O mesmo tempo do sistema todo. Passou disso sem fechar, o restaurante é suspenso (nada é apagado).'
                  : 'O plano está sem dias de teste: o botão de criar no site fica fechado até colocar.'}
              </span>
            </div>
            <TextField
              label="Limite de cadastros por dia"
              inputMode="numeric"
              hint="Proteção contra abuso. Cada pessoa também só tenta 6 vezes por hora."
              value={f.dailyLimit}
              onChange={(e) => setF({ ...f, dailyLimit: e.target.value.replace(/\D/g, '') })}
            />
            <h3 className="cm-form__section">E-mail de boas-vindas</h3>
            <div className="cm-form__block">
              <p className="adm-site-trial" style={{ margin: 0 }}>
                {settings.emailReady ? (
                  <Tag level="ok">Envio configurado</Tag>
                ) : (
                  <Tag level="warn">Envio não configurado</Tag>
                )}{' '}
                <Link to={settings.emailReady ? '/email/modelos' : '/email'}>
                  {settings.emailReady
                    ? 'Ver e testar em E-mail › Modelos'
                    : 'Configurar em E-mail'}
                </Link>
              </p>
              <span className="cm-hint">
                Quem cria o teste recebe o login por e-mail. Sem envio configurado, o login aparece
                só na tela do site.
              </span>
            </div>
            <div className="cm-form__block" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button type="submit" loading={busy}>
                Salvar
              </Button>
              <a
                className="cm-btn cm-btn--secondary"
                href="/api/v1/platform/site/email-preview"
                target="_blank"
                rel="noreferrer"
              >
                Ver o e-mail de boas-vindas
              </a>
            </div>
          </form>
        </Card>
      </Section>
    </>
  );
}
