import { ArrowDown, Check, Circle, MapPin, ShieldCheck, Trash2 } from 'lucide-react';
import { FormEvent, useRef, useState } from 'react';
import { Alert, Button, HelpLabel, TextField, useToast } from '../../design-system';
import { FiscalCompanySetup } from '../../features/fiscal/FiscalCompanySetup';
import { api } from '../../lib/api';
import { spotlight } from '../../lib/deep-link';
import { NOT_LOGIN_FIELD, SECRET_FIELD } from '../../lib/secret-field';
import type { FiscalSettings } from '../../lib/types';

type Env = 'homologacao' | 'producao';
const ENV_NAME: Record<Env, string> = { homologacao: 'homologação', producao: 'produção' };

function fileToBase64(f: File) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(new Error('Não foi possível ler o arquivo'));
    r.readAsDataURL(f);
  });
}

/** Rola até o campo da pendência e faz ele piscar (o mesmo do "?foco=" da busca). */
function goTo(focus: string) {
  const el = document.querySelector<HTMLElement>(`[data-search-id="${CSS.escape(focus)}"]`);
  if (el) spotlight(el);
}

function daysUntil(iso: string) {
  return Math.floor((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

/**
 * Aba "Emissor do Comandou": o que o emissor próprio precisa para mandar as notas direto à
 * SEFAZ (empresa, município, certificado A1 e CSC). Certificado, senha e CSC vão cifrados e
 * nunca voltam para a tela: a tela só sabe se foram enviados. Quem troca o emissor é o Super
 * Admin; aqui o restaurante só deixa tudo pronto.
 */
export function OwnEmitterTab({
  s,
  onSaved,
}: {
  s: FiscalSettings;
  onSaved: (s: FiscalSettings) => void;
}) {
  const own = s.own!;
  const via = s.provider ?? { nfce: 'focus', nfe: 'focus' };
  const using = [via.nfce === 'comandou' && 'NFC-e', via.nfe === 'comandou' && 'NF-e'].filter(
    Boolean,
  ) as string[];
  // Empresa já cadastrada na Focus pelo Comandou: os dados vêm de lá (aba Empresa).
  const companyFromFocus = s.mode === 'managed' && s.focusRegistered;

  return (
    <div className="fi-tab" data-search-id="secao-emissor-proprio">
      <p className="cm-hint" style={{ margin: 0 }}>
        {using.length
          ? `A ${using.join(' e a ')} sai${using.length > 1 ? 'em' : ''} direto do Comandou para a SEFAZ, na série ${own.series}.`
          : 'Deixe tudo pronto aqui. Quando o suporte do Comandou trocar o emissor, as próximas notas saem direto do Comandou para a SEFAZ, sem a Focus NFe.'}
      </p>
      {own.simulated && (
        <Alert tone="info">
          Este servidor está ligado à SEFAZ simulada: as notas são de teste e não vão para a SEFAZ
          de verdade.
        </Alert>
      )}
      {own.pausedUntil && new Date(own.pausedUntil).getTime() > Date.now() && (
        <Alert tone="warning">
          A SEFAZ pediu uma pausa nos envios. As notas voltam a sair sozinhas às{' '}
          {new Date(own.pausedUntil).toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit',
          })}
          .
        </Alert>
      )}

      <ul className="fi-steps" aria-label="O que falta para o emissor do Comandou">
        {own.missing.length === 0 ? (
          <li data-done>
            <span className="fi-step">
              <Check size={14} /> Tudo pronto para emitir pelo Comandou
            </span>
          </li>
        ) : (
          (own.missingItems ?? own.missing.map((text) => ({ key: text, text, focus: null }))).map(
            (m) => (
              <li key={m.key}>
                {m.focus ? (
                  // Leva ao campo que resolve e faz ele piscar.
                  <button type="button" className="fi-step" onClick={() => goTo(m.focus!)}>
                    <Circle size={12} /> Falta {m.text}
                    <ArrowDown size={13} aria-hidden />
                  </button>
                ) : (
                  <span className="fi-step">
                    <Circle size={12} /> Falta {m.text}
                    {m.key === 'chave' && ' (o suporte do Comandou resolve)'}
                  </span>
                )}
              </li>
            ),
          )
        )}
      </ul>

      <div data-search-id="secao-empresa-proprio">
        {companyFromFocus ? (
          <>
            <h3 className="fi-sub">Dados da empresa</h3>
            <p className="fi-ok">
              <ShieldCheck size={16} /> Os mesmos do cadastro na aba Empresa.
            </p>
          </>
        ) : (
          // O formulário já traz o título "Dados da empresa".
          <FiscalCompanySetup settings={s} onSaved={onSaved} target="own" />
        )}
      </div>

      <IbgeBlock s={s} onSaved={onSaved} />
      <CertificateBlock s={s} onSaved={onSaved} />
      <CscBlock s={s} onSaved={onSaved} />
    </div>
  );
}

/** Código do município (IBGE): vem do CEP da empresa, ou digitado. */
function IbgeBlock({ s, onSaved }: { s: FiscalSettings; onSaved: (s: FiscalSettings) => void }) {
  const toast = useToast();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'cep' | 'code' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const has = s.own!.ibgeCode;

  async function send(json: Record<string, unknown>, which: 'cep' | 'code') {
    setBusy(which);
    setError(null);
    try {
      onSaved(await api<FiscalSettings>('/fiscal/own/ibge', { method: 'PUT', json }));
      setCode('');
      toast('Município salvo', 'success');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <h3 className="fi-sub" data-search-id="campo-ibge-proprio">
        Município
      </h3>
      {has && (
        <p className="fi-ok">
          <MapPin size={16} /> Código IBGE <strong>{has}</strong>
          {s.company?.municipio ? ` (${s.company.municipio})` : ''}.
        </p>
      )}
      <form
        className="fi-fields"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (/^\d{7}$/.test(code)) void send({ code }, 'code');
        }}
      >
        <TextField
          label="Código IBGE do município"
          inputMode="numeric"
          maxLength={7}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 7))}
          error={code && code.length !== 7 ? 'São 7 números' : undefined}
          hint="Preencha só se a busca pelo CEP não achar"
        />
        <div className="fi-actions" style={{ alignSelf: 'end' }}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={busy === 'cep'}
            disabled={!s.company?.cep}
            title={s.company?.cep ? undefined : 'Salve o CEP da empresa antes'}
            onClick={() => send({}, 'cep')}
          >
            Buscar pelo CEP
          </Button>
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            loading={busy === 'code'}
            disabled={code.length !== 7}
          >
            Salvar código
          </Button>
        </div>
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
    </>
  );
}

/** Certificado A1 do emissor do Comandou: só o arquivo e a senha, nunca mostrados de volta. */
function CertificateBlock({
  s,
  onSaved,
}: {
  s: FiscalSettings;
  onSaved: (s: FiscalSettings) => void;
}) {
  const toast = useToast();
  const own = s.own!;
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'send' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const days = own.certificateValidUntil ? daysUntil(own.certificateValidUntil) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file || !password) return;
    setBusy('send');
    setError(null);
    try {
      const base64 = await fileToBase64(file);
      onSaved(
        await api<FiscalSettings>('/fiscal/own/certificate', {
          method: 'PUT',
          json: { base64, password },
        }),
      );
      setFile(null);
      setPassword('');
      if (fileRef.current) fileRef.current.value = '';
      toast('Certificado salvo', 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy('remove');
    setError(null);
    try {
      onSaved(
        await api<FiscalSettings>('/fiscal/own/certificate/remove', { method: 'POST', json: {} }),
      );
      toast('Certificado removido', 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <h3 className="fi-sub" data-search-id="campo-certificado-proprio">
        Certificado digital A1
      </h3>
      {days !== null && days <= 30 && (
        <Alert tone={days < 0 ? 'danger' : 'warning'}>
          {days < 0
            ? 'O certificado venceu: as notas pelo Comandou param até você enviar um novo.'
            : `O certificado vence em ${days} dia${days === 1 ? '' : 's'}. Envie o novo abaixo.`}
        </Alert>
      )}
      {own.certificate && own.certificateValidUntil && (
        <p className="fi-ok">
          <ShieldCheck size={16} /> Enviado
          {own.certificateSubject ? ` (${own.certificateSubject})` : ''}, válido até{' '}
          <strong>{new Date(own.certificateValidUntil).toLocaleDateString('pt-BR')}</strong>. Envie
          outro só para trocar.
        </p>
      )}
      <form className="fi-fields" onSubmit={submit}>
        <div className="cm-field fi-w2">
          <HelpLabel htmlFor="fi-own-cert">Arquivo do certificado</HelpLabel>
          <input
            id="fi-own-cert"
            ref={fileRef}
            className="cm-input fi-file"
            type="file"
            accept=".pfx,.p12,application/x-pkcs12"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <span className="cm-hint">O .pfx ou .p12 do e-CNPJ A1 da empresa</span>
        </div>
        <TextField
          label="Senha do certificado"
          wrapClass="fi-w2"
          {...SECRET_FIELD}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="Guardada protegida; ninguém vê depois de salvar"
        />
        <div className="fi-actions fi-w2" style={{ gridColumn: '1 / -1' }}>
          {own.certificate && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={<Trash2 size={14} />}
              loading={busy === 'remove'}
              onClick={remove}
            >
              Remover
            </Button>
          )}
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            loading={busy === 'send'}
            disabled={!file || !password}
          >
            {own.certificate ? 'Trocar certificado' : 'Enviar certificado'}
          </Button>
        </div>
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
    </>
  );
}

/** CSC da NFC-e (id e código) por ambiente: entra no QR Code do cupom. */
function CscBlock({ s, onSaved }: { s: FiscalSettings; onSaved: (s: FiscalSettings) => void }) {
  return (
    <>
      <h3 className="fi-sub" data-search-id="campo-csc-proprio">
        CSC da NFC-e
      </h3>
      <p className="cm-hint" style={{ margin: 0 }}>
        O código que a SEFAZ do estado dá para o QR Code do cupom. Pegue no site da SEFAZ ou com a
        contabilidade.
      </p>
      <CscEnv s={s} env="homologacao" onSaved={onSaved} />
      <CscEnv s={s} env="producao" onSaved={onSaved} />
    </>
  );
}

function CscEnv({
  s,
  env,
  onSaved,
}: {
  s: FiscalSettings;
  env: Env;
  onSaved: (s: FiscalSettings) => void;
}) {
  const toast = useToast();
  const saved = env === 'producao' ? s.own!.cscProd : s.own!.cscHomolog;
  const [id, setId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const idOk = /^\d{1,6}$/.test(id);
  const codeOk = /^[A-Za-z0-9]{16,36}$/.test(code);

  async function call(path: string, json: Record<string, unknown>, ok: string, b: typeof busy) {
    setBusy(b);
    setError(null);
    try {
      onSaved(
        await api<FiscalSettings>(path, { method: path.endsWith('remove') ? 'POST' : 'PUT', json }),
      );
      setId('');
      setCode('');
      toast(ok, 'success');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <form
      className="fi-fields"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (idOk && codeOk)
          void call('/fiscal/own/csc', { environment: env, id, code }, 'CSC salvo', 'save');
      }}
    >
      <TextField
        label={`Id do CSC de ${ENV_NAME[env]}`}
        {...NOT_LOGIN_FIELD}
        inputMode="numeric"
        value={id}
        onChange={(e) => setId(e.target.value.replace(/\D/g, '').slice(0, 6))}
        hint={saved ? 'Salvo. Preencha só para trocar' : 'Ex.: 1 ou 000001'}
      />
      <TextField
        label={`CSC de ${ENV_NAME[env]}`}
        {...SECRET_FIELD}
        value={code}
        onChange={(e) => setCode(e.target.value.trim())}
        error={code && !codeOk ? 'De 16 a 36 letras e números' : undefined}
      />
      <div className="fi-actions" style={{ alignSelf: 'end' }}>
        {saved && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            icon={<Trash2 size={14} />}
            loading={busy === 'remove'}
            onClick={() =>
              call('/fiscal/own/csc/remove', { environment: env }, 'CSC removido', 'remove')
            }
          >
            Remover
          </Button>
        )}
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          loading={busy === 'save'}
          disabled={!idOk || !codeOk}
        >
          Salvar
        </Button>
      </div>
      {error && (
        <div style={{ gridColumn: '1 / -1' }}>
          <Alert tone="danger">{error}</Alert>
        </div>
      )}
    </form>
  );
}
