import { Sparkles } from 'lucide-react';
import { FormEvent, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  LivePanda,
  Modal,
  TextField,
  useToast,
  Skeleton,
} from '../design-system';
import { CheckField, SelectField } from '../features/ui/forms';
import { api } from '../lib/api';
import { useLoad } from './OverviewPages';
import { KeyInUse } from './credentials/KeyInUse';
import { levelFor, Section, Tag, Tile } from './ui';

type Kind = 'site' | 'maps' | 'text';
type Off = 'disabled' | 'no_key' | 'daily' | 'monthly' | null;

interface Overview {
  settings: {
    enabled: boolean;
    keyConfigured: boolean;
    usingKey: 'owner' | 'clients' | null;
    model: string;
    maxTokensPerSite: number;
    dailyTokens: number;
    monthlyTokens: number;
    perIpDaily: number;
    /** Tokens dos primeiros passos de cada restaurante criado pelo site (chave do sistema). */
    firstStepsTokens: number;
    updatedAt: string;
  };
  off: Off;
  usage: {
    dayTokens: number;
    monthTokens: number;
    todaySites: number;
    todayCostUsd: number;
    monthSites: number;
    monthOk: number;
    monthFailed: number;
    monthClaimed: number;
    monthCostUsd: number;
    allSites: number;
    allTokens: number;
    allCostUsd: number;
  };
  days: { day: string; tokens: number; sites: number }[];
  log: {
    id: string;
    sourceKind: Kind | 'menu';
    sourceValue: string;
    fromPanel: boolean;
    model: string;
    status: 'ok' | 'failed';
    error: string | null;
    items: number;
    tokens: number;
    costUsd: number;
    siteName: string | null;
    createdAt: string;
    tenantId: string | null;
    tenantName: string | null;
    tenantSlug: string | null;
  }[];
  clients: {
    tenantId: string;
    name: string;
    slug: string;
    status: string;
    subscription: string | null;
    sites: number;
    tokens: number;
    costUsd: number;
    lastAt: string;
  }[];
}

interface Draft {
  store: {
    name: string | null;
    about: string | null;
    brandColor: string | null;
    accentColor: string | null;
  };
  tagline: string | null;
  suggested: boolean;
  categories: {
    name: string;
    items: { name: string; description: string | null; price: string | null }[];
  }[];
}

const KEY_LABEL = {
  owner: 'a chave do sistema',
  clients: 'a chave dos restaurantes (falta a do sistema)',
};
const OFF_TEXT: Record<Exclude<Off, null>, string> = {
  disabled: 'Desligado: o site funciona sem IA, como antes.',
  no_key: 'Sem chave do OpenRouter: o site funciona sem IA até você colocar uma chave.',
  daily: 'O limite de tokens do dia acabou: o site segue sem IA até as próximas 24 horas.',
  monthly: 'O limite de tokens do mês acabou: o site segue sem IA até o mês virar.',
};

const int = (n: number) => new Intl.NumberFormat('pt-BR').format(Math.round(n));
const compact = (n: number) =>
  new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const pct = (used: number, limit: number) =>
  limit > 0 ? Math.round((used / limit) * 1000) / 10 : null;

/**
 * Super Admin › Criações › Site com IA: a loja montada pela IA no site do Comandou, o cardápio
 * enviado e o estoque sugerido. Tudo pela chave do sistema do OpenRouter (sem ela, a dos
 * restaurantes); aqui ficam o modelo, os limites de tokens e de sites por visitante, o limite dos
 * primeiros passos e o teste. O que cada criação gastou fica na aba Criações (0.342).
 */
export function SiteAiPage() {
  const { data, error, reload } = useLoad<Overview>('/platform/site-ai');
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      {!data ? (
        <Card>
          <Skeleton variant="page" />
        </Card>
      ) : (
        <>
          <Summary o={data} />
          <SettingsForm o={data} onSaved={reload} />
          <TryIt onDone={reload} onOpen={setOpen} />
        </>
      )}
      <DraftModal id={open} onClose={() => setOpen(null)} />
    </>
  );
}

function Summary({ o }: { o: Overview }) {
  const s = o.settings;
  const u = o.usage;
  const dayPct = pct(u.dayTokens, s.dailyTokens);
  const monthPct = pct(u.monthTokens, s.monthlyTokens);
  return (
    <Section title="Agora">
      <div className="adm-ai-hero">
        <LivePanda size={64} mood={o.off ? 'sleep' : 'happy'} />
        <div>
          <strong>
            {o.off ? 'Site com IA parado' : 'A IA está montando os sites de quem chega'}
          </strong>
          <span className="adm-sub">
            {o.off
              ? OFF_TEXT[o.off]
              : `Usando ${KEY_LABEL[s.usingKey ?? 'clients']} e o modelo ${s.model}.`}
          </span>
        </div>
      </div>
      {!s.keyConfigured && (
        <Alert tone="danger">
          A API está sem INTEGRATIONS_KEY: não dá para guardar nem abrir a chave do OpenRouter.
        </Alert>
      )}
      <div className="adm-grid">
        <Tile
          label="Tokens nas últimas 24 h"
          value={compact(u.dayTokens)}
          sub={s.dailyTokens ? `de ${compact(s.dailyTokens)} por dia` : 'sem limite por dia'}
          level={levelFor(dayPct, 70, 95)}
          meter={dayPct}
        />
        <Tile
          label="Tokens no mês"
          value={compact(u.monthTokens)}
          sub={s.monthlyTokens ? `de ${compact(s.monthlyTokens)} por mês` : 'sem limite por mês'}
          level={levelFor(monthPct, 70, 95)}
          meter={monthPct}
        />
      </div>
    </Section>
  );
}

function SettingsForm({ o, onSaved }: { o: Overview; onSaved(): void }) {
  const toast = useToast();
  const s = o.settings;
  const [f, setF] = useState({
    enabled: s.enabled,
    model: s.model,
    maxTokensPerSite: String(s.maxTokensPerSite),
    dailyTokens: String(s.dailyTokens),
    monthlyTokens: String(s.monthlyTokens),
    perIpDaily: String(s.perIpDaily),
    firstStepsTokens: String(s.firstStepsTokens ?? 0),
  });
  const [busy, setBusy] = useState(false);
  const digits = (v: string) => v.replace(/\D/g, '');

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/platform/site-ai/settings', {
        method: 'PUT',
        json: {
          enabled: f.enabled,
          model: f.model.trim(),
          maxTokensPerSite: Number(f.maxTokensPerSite) || 6000,
          dailyTokens: Number(f.dailyTokens) || 0,
          monthlyTokens: Number(f.monthlyTokens) || 0,
          perIpDaily: Number(f.perIpDaily) || 4,
          firstStepsTokens: Number(f.firstStepsTokens) || 0,
          // A criação pelo site usa a chave do sistema (Super Admin › Credenciais).
        },
      });
      toast('Site com IA salvo', 'success');
      onSaved();
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Configuração">
      <Card>
        <form className="cm-form" onSubmit={save}>
          <div className="cm-form__block">
            <CheckField
              label="Montar a loja com IA no site do Comandou"
              description="Monta o site, lê o cardápio enviado e sugere o estoque, pela chave do sistema. Desligado ou sem chave, o site segue como antes, sem IA."
              checked={f.enabled}
              onChange={(v) => setF({ ...f, enabled: v })}
            />
          </div>
          <div className="cm-form__block">
            <KeyInUse ids={['openrouter_owner', 'openrouter_clients']} />
          </div>
          <TextField
            label="Modelo"
            hint="Precisa responder em JSON. Ex.: google/gemini-2.5-flash ou google/gemini-2.5-flash-lite (mais barato)."
            value={f.model}
            onChange={(e) => setF({ ...f, model: e.target.value })}
          />
          <TextField
            label="Teto de tokens de resposta por site"
            inputMode="numeric"
            hint="De 500 a 32.000. Cardápio grande precisa de mais; 6.000 dá uns 60 itens."
            value={f.maxTokensPerSite}
            onChange={(e) => setF({ ...f, maxTokensPerSite: digits(e.target.value) })}
          />
          <h3 className="cm-form__section">Limites</h3>
          <TextField
            label="Tokens por dia (todos os sites)"
            inputMode="numeric"
            hint="Passou disso nas últimas 24 horas, o site segue sem IA. 0 = sem limite."
            value={f.dailyTokens}
            onChange={(e) => setF({ ...f, dailyTokens: digits(e.target.value) })}
          />
          <TextField
            label="Tokens por mês (todos os sites)"
            inputMode="numeric"
            hint="0 = sem limite."
            value={f.monthlyTokens}
            onChange={(e) => setF({ ...f, monthlyTokens: digits(e.target.value) })}
          />
          <TextField
            label="Sites por visitante por dia"
            inputMode="numeric"
            hint="Cada pessoa (IP) monta no máximo esta quantidade em 24 horas."
            value={f.perIpDaily}
            onChange={(e) => setF({ ...f, perIpDaily: digits(e.target.value) })}
          />
          <TextField
            label="Tokens dos primeiros passos por restaurante"
            inputMode="numeric"
            hint="Nos primeiros 7 dias, o que a IA faz nos primeiros passos do restaurante criado pelo site sai da chave do sistema até este total. Depois, conta no limite do restaurante. 0 = desligado."
            value={f.firstStepsTokens}
            onChange={(e) => setF({ ...f, firstStepsTokens: digits(e.target.value) })}
          />
          <div className="cm-form__block">
            <Button type="submit" loading={busy}>
              Salvar
            </Button>
          </div>
        </form>
      </Card>
    </Section>
  );
}

function TryIt({ onDone, onOpen }: { onDone(): void; onOpen(id: string): void }) {
  const toast = useToast();
  const [kind, setKind] = useState<Kind>('text');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = kind === 'text' ? value.trim().length >= 10 : value.trim().length >= 4;
  async function run(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{
        id: string;
        tokens: number;
        site: { name: string | null; items: number };
      }>('/platform/site-ai/try', { method: 'POST', json: { kind, value: value.trim() } });
      toast(
        `${r.site.name ?? 'Site'} montado: ${r.site.items} itens, ${int(r.tokens)} tokens`,
        'success',
      );
      onDone();
      onOpen(r.id);
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section
      title="Testar"
      sub="Monta um site como o visitante veria e conta nos limites de tokens"
    >
      <Card>
        <form className="cm-form" onSubmit={run}>
          <SelectField
            label="De onde"
            value={kind}
            onChange={(e) => setKind(e.target.value as Kind)}
          >
            <option value="text">Descrição dos itens</option>
            <option value="site">Site do restaurante</option>
            <option value="maps">Link do Google Maps</option>
          </SelectField>
          {kind === 'text' ? (
            <div className="cm-form__wide">
              <label className="cm-label" htmlFor="sia-text">
                O que o restaurante vende
              </label>
              <textarea
                id="sia-text"
                className="cm-input"
                rows={4}
                placeholder={'X-Burger 28,90\nBatata frita 18\nRefrigerante 7'}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
          ) : (
            <TextField
              label={kind === 'site' ? 'Endereço do site' : 'Link do Google Maps'}
              wrapClass="cm-form__wide"
              inputMode="url"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
          <div className="cm-form__block">
            <Button
              type="submit"
              variant="secondary"
              loading={busy}
              disabled={!ok}
              icon={<Sparkles size={15} />}
            >
              Montar site de teste
            </Button>
          </div>
        </form>
      </Card>
    </Section>
  );
}

/** O que a IA montou: loja, cores e cardápio. */
function DraftModal({ id, onClose }: { id: string | null; onClose(): void }) {
  const { data } = useLoad<{ draft: Draft | null }>(
    id ? `/platform/site-ai/generations/${id}` : null,
    [id],
  );
  const d = id ? data?.draft : null;
  return (
    <Modal
      open={!!id}
      onClose={onClose}
      title={d?.store.name ?? 'Site montado'}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      {!d ? (
        <Skeleton variant="detail" />
      ) : (
        <div className="adm-sia">
          {d.tagline && <p className="adm-sia__tag">{d.tagline}</p>}
          {d.store.about && d.store.about !== d.tagline && (
            <p className="cm-hint">{d.store.about}</p>
          )}
          <div className="adm-sia__colors">
            {[d.store.brandColor, d.store.accentColor].filter(Boolean).map((c) => (
              <span key={c}>
                <i style={{ background: c! }} />
                {c}
              </span>
            ))}
            {d.suggested && <Tag level="warn">Itens sugeridos, sem preço</Tag>}
          </div>
          {d.categories.map((c) => (
            <div key={c.name} className="adm-sia__cat">
              <h4>{c.name}</h4>
              <ul>
                {c.items.map((i) => (
                  <li key={i.name}>
                    <span>
                      {i.name}
                      {i.description && <small>{i.description}</small>}
                    </span>
                    <em>{i.price ? `R$ ${i.price.replace('.', ',')}` : '—'}</em>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
