import {
  localDay,
  pickSeason,
  SEASONS,
  seasonDayText,
  upcomingSeasons,
  type SeasonKey,
  type SeasonNow,
} from '@comandou/shared';
import { CloudSnow, Laptop, Search, Smartphone, Tablet } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert, Segmented, Skeleton, useToast } from '../design-system';
import {
  SeasonBadge,
  SeasonChip,
  SeasonGarland,
  SeasonGreeting,
  SeasonIcon,
  SeasonSky,
} from '../features/seasons/season';
import { api } from '../lib/api';
import { Monogram, Tabs } from './ui';
import './seasons-admin.css';

/**
 * Super Admin › Épocas do ano (0.368, pedido do David: "crie cada exemplo e coloque no super
 * admin para eu liberar ou não para cada restaurante").
 *
 * - **Épocas:** um cartão por época na ordem do calendário, com o exemplo de verdade (as mesmas
 *   peças do sistema, em Celular / Tablet / Notebook), quando aparece e o liga/desliga do padrão.
 * - **Por restaurante:** uma linha por restaurante com as dez épocas em pílulas; tocar troca a
 *   escolha dele (que vence o padrão). "Seguir o padrão" apaga as escolhas próprias.
 */

type Device = 'phone' | 'tablet' | 'desk';

interface Overview {
  seasons: { key: SeasonKey; defaultOn: boolean }[];
  tenants: {
    id: string;
    slug: string;
    name: string;
    status: string;
    overrides: Partial<Record<SeasonKey, boolean>>;
    released: SeasonKey[];
  }[];
}

const DEVICES: { value: Device; label: string; icon: ReactNode }[] = [
  { value: 'phone', label: 'Celular', icon: <Smartphone size={16} /> },
  { value: 'tablet', label: 'Tablet', icon: <Tablet size={16} /> },
  { value: 'desk', label: 'Notebook', icon: <Laptop size={16} /> },
];

const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export function SeasonsPage() {
  const toast = useToast();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'epocas' | 'restaurantes'>('epocas');
  const [device, setDevice] = useState<Device>('phone');
  const [busy, setBusy] = useState<string | null>(null);
  const [focus, setFocus] = useState<SeasonKey | 'todas'>('todas');

  useEffect(() => {
    api<Overview>('/platform/seasons')
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);

  const today = localDay();
  const calendar = useMemo(() => upcomingSeasons(today), [today]);
  // O que um restaurante com tudo liberado vê hoje (a regra das encavaladas, do shared).
  const now = useMemo(() => pickSeason(today), [today]);

  const save = async (id: string, path: string, body: unknown, done: string | null) => {
    setBusy(id);
    try {
      setData(await api<Overview>(path, { method: 'PUT', body: JSON.stringify(body) }));
      if (done) toast(done, 'success');
      return true;
    } catch (e) {
      toast((e as Error).message, 'danger');
      return false;
    } finally {
      setBusy(null);
    }
  };

  if (error) return <Alert tone="danger">{error}</Alert>;

  return (
    <div className="adm-ssn">
      <div className="adm-ssn__top">
        <p className="adm-ssn__now">
          {now.season ? (
            <>
              <SeasonIcon season={now.season.key} size={28} />
              <span>
                Na tela agora: <strong>{SEASONS[now.season.key].name}</strong>
                {now.season.today ? ' (hoje)' : ` em ${now.season.daysLeft} dias`}
                {now.next && <> · depois {SEASONS[now.next.key].name}</>}
              </span>
            </>
          ) : (
            <span>Nenhuma época na tela hoje. A próxima é {SEASONS[calendar[0].key].name}.</span>
          )}
        </p>
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            ['epocas', 'Épocas'],
            ['restaurantes', 'Por restaurante'],
          ]}
        />
      </div>

      {tab === 'epocas' ? (
        <>
          <div className="adm-ssn__bar">
            <p className="adm-ssn__rule">
              Cada época aparece sozinha 30 dias antes e sai no dia seguinte. Quando duas se
              encontram, a que acontece primeiro enfeita a tela e a outra aparece só como
              &ldquo;Depois&rdquo;.
            </p>
            <Segmented
              label="Ver o exemplo em"
              options={DEVICES}
              value={device}
              onChange={setDevice}
            />
          </div>
          <div className="adm-ssn__grid">
            {calendar.map((s) => {
              const def = data?.seasons.find((x) => x.key === s.key)?.defaultOn ?? false;
              const tenants = data?.tenants ?? [];
              const on = tenants.filter((t) => t.released.includes(s.key)).length;
              const own = tenants.filter((t) => s.key in t.overrides).length;
              return (
                <SeasonCard
                  key={s.key}
                  season={s}
                  device={device}
                  state={
                    now.season?.key === s.key
                      ? 'now'
                      : today >= s.from && today <= s.end
                        ? 'waiting'
                        : 'later'
                  }
                  loading={!data}
                  defaultOn={def}
                  releasedIn={on}
                  total={tenants.length}
                  own={own}
                  busy={busy === s.key}
                  onDefault={(v) =>
                    void save(
                      s.key,
                      `/platform/seasons/${s.key}`,
                      { on: v },
                      v
                        ? `${SEASONS[s.key].name} liberado para todos`
                        : `${SEASONS[s.key].name} desligado no padrão`,
                    )
                  }
                  onEqualize={() =>
                    void save(
                      s.key,
                      `/platform/seasons/${s.key}/all`,
                      { on: def },
                      'Todos os restaurantes seguem o padrão',
                    )
                  }
                  onPick={() => {
                    setFocus(s.key);
                    setTab('restaurantes');
                  }}
                />
              );
            })}
          </div>
        </>
      ) : !data ? (
        <Skeleton variant="list" />
      ) : (
        <TenantsTab
          data={data}
          focus={focus}
          onFocus={setFocus}
          busy={busy}
          onToggle={(tenantId, key, enabled) =>
            void save(
              `${tenantId}:${key}`,
              `/platform/seasons/${key}/tenants/${tenantId}`,
              { enabled },
              enabled ? `${SEASONS[key].name} liberado` : `${SEASONS[key].name} desligado`,
            )
          }
          onReset={async (tenantId, keys) => {
            // Uma de cada vez: cada resposta traz a tela inteira, e a última vale.
            for (const k of keys)
              if (
                !(await save(
                  `${tenantId}:${k}`,
                  `/platform/seasons/${k}/tenants/${tenantId}`,
                  { enabled: null },
                  null,
                ))
              )
                return;
            toast('Volta a seguir o padrão', 'success');
          }}
        />
      )}
    </div>
  );
}

// ---------- cartão da época ----------

function SeasonCard({
  season,
  device,
  state,
  loading,
  defaultOn,
  releasedIn,
  total,
  own,
  busy,
  onDefault,
  onEqualize,
  onPick,
}: {
  season: SeasonNow;
  device: Device;
  state: 'now' | 'waiting' | 'later';
  loading: boolean;
  defaultOn: boolean;
  releasedIn: number;
  total: number;
  own: number;
  busy: boolean;
  onDefault: (on: boolean) => void;
  onEqualize: () => void;
  onPick: () => void;
}) {
  const info = SEASONS[season.key];
  const [replay, setReplay] = useState(0);
  return (
    <article className="adm-ssn-card" data-state={state} aria-label={info.name}>
      <div className="adm-ssn-card__stage" data-device={device}>
        <Preview season={season} device={device} />
        {replay > 0 && <SeasonSky season={season.key} contained replay={replay} />}
      </div>
      <div className="adm-ssn-card__body">
        <div className="adm-ssn-card__head">
          <SeasonIcon season={season.key} size={36} />
          <div className="adm-ssn-card__name">
            <h3>{info.name}</h3>
            <span>
              {seasonDayText(season)} · aparece de {dm(season.from)} a {dm(season.end)}
            </span>
          </div>
          <span className="adm-ssn-card__state" data-state={state}>
            {state === 'now'
              ? season.today
                ? 'Na tela · hoje'
                : 'Na tela agora'
              : state === 'waiting'
                ? 'Espera a vez'
                : `Em ${season.daysLeft} dias`}
          </span>
        </div>
        <p className="adm-ssn-card__rule">{info.rule}</p>
        <div className="adm-ssn-card__foot">
          <label className="switch adm-ssn-card__switch">
            <input
              type="checkbox"
              checked={defaultOn}
              disabled={loading || busy}
              onChange={(e) => onDefault(e.target.checked)}
            />
            <span className="switch__track" aria-hidden />
            <span>Liberado para todos</span>
          </label>
          <span className="adm-ssn-card__count">
            {loading ? '…' : `Em ${releasedIn} de ${total}`}
          </span>
        </div>
        <div className="adm-ssn-card__links">
          <button
            type="button"
            className="link-btn adm-ssn-card__rain"
            onClick={() => setReplay((n) => n + 1)}
            title="A chuva que aparece ao abrir o app, uma vez por dia em cada aparelho"
          >
            <CloudSnow size={15} aria-hidden /> Ver a chuva
          </button>
          <button type="button" className="link-btn" onClick={onPick} disabled={loading}>
            Escolher restaurantes
          </button>
          {own > 0 && (
            <button type="button" className="link-btn" onClick={onEqualize} disabled={busy}>
              {own === 1 ? '1 com escolha própria' : `${own} com escolha própria`} · igualar
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

/** O exemplo: as mesmas peças do sistema, numa moldura de celular, tablet ou notebook. */
function Preview({ season, device }: { season: SeasonNow; device: Device }) {
  const logo = (
    <span className="adm-ssn-mock__logo">
      <span className="adm-ssn-mock__mark">
        F
        <SeasonBadge season={season.key} />
      </span>
    </span>
  );
  if (device === 'phone')
    return (
      <div className="adm-ssn-mock adm-ssn-mock--phone" aria-hidden>
        <div className="adm-ssn-mock__screen">
          <span className="adm-ssn-mock__date">Terça, 8 de dezembro</span>
          <strong className="adm-ssn-mock__hello">Boa noite, David</strong>
          <SeasonGreeting season={season} garland compact />
          <span className="adm-ssn-mock__line" />
          <span className="adm-ssn-mock__line adm-ssn-mock__line--short" />
        </div>
      </div>
    );
  if (device === 'tablet')
    return (
      <div className="adm-ssn-mock adm-ssn-mock--tablet" aria-hidden>
        <div className="adm-ssn-mock__trail">
          {logo}
          <span className="adm-ssn-mock__dot" />
          <span className="adm-ssn-mock__dot" />
          <span className="adm-ssn-mock__dot" />
        </div>
        <div className="adm-ssn-mock__main">
          <strong className="adm-ssn-mock__hello">Hoje</strong>
          <SeasonGreeting season={season} garland compact />
          <div className="adm-ssn-mock__cols">
            <span className="adm-ssn-mock__lane" />
            <span className="adm-ssn-mock__lane" />
            <span className="adm-ssn-mock__lane" />
          </div>
        </div>
      </div>
    );
  return (
    <div className="adm-ssn-mock adm-ssn-mock--desk" aria-hidden>
      <div className="adm-ssn-mock__rail">
        <span className="adm-ssn-mock__brand">
          {logo}
          <span>Fumaça</span>
        </span>
        <span className="adm-ssn-mock__item" />
        <span className="adm-ssn-mock__item" />
        <span className="adm-ssn-mock__item" />
      </div>
      <div className="adm-ssn-mock__main">
        <div className="adm-ssn-mock__bar">
          <span className="adm-ssn-mock__search" />
          <SeasonChip season={season} />
        </div>
        <div className="adm-ssn-mock__board">
          <span />
          <span />
          <span />
        </div>
      </div>
    </div>
  );
}

// ---------- por restaurante ----------

function TenantsTab({
  data,
  focus,
  onFocus,
  busy,
  onToggle,
  onReset,
}: {
  data: Overview;
  focus: SeasonKey | 'todas';
  onFocus: (k: SeasonKey | 'todas') => void;
  busy: string | null;
  onToggle: (tenantId: string, key: SeasonKey, enabled: boolean) => void;
  onReset: (tenantId: string, keys: SeasonKey[]) => void;
}) {
  const [q, setQ] = useState('');
  const defaults = Object.fromEntries(data.seasons.map((s) => [s.key, s.defaultOn])) as Record<
    SeasonKey,
    boolean
  >;
  const keys = data.seasons.map((s) => s.key);
  const shown = focus === 'todas' ? keys : [focus];
  const list = data.tenants.filter((t) => {
    const s = q.trim().toLowerCase();
    return !s || t.name.toLowerCase().includes(s) || t.slug.includes(s);
  });
  return (
    <div className="adm-ssn-tenants">
      <div className="adm-ssn-tenants__bar">
        <label className="adm-ssn-tenants__search">
          <Search size={17} aria-hidden />
          <input
            type="search"
            placeholder="Pesquisar"
            aria-label="Pesquisar restaurante"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <div className="adm-ssn-tenants__filter" role="group" aria-label="Época">
          <button type="button" aria-pressed={focus === 'todas'} onClick={() => onFocus('todas')}>
            Todas
          </button>
          {keys.map((k) => (
            <button key={k} type="button" aria-pressed={focus === k} onClick={() => onFocus(k)}>
              <SeasonIcon season={k} size={18} />
              {SEASONS[k].name}
            </button>
          ))}
        </div>
      </div>
      {list.length === 0 ? (
        <p className="adm-ssn-tenants__empty">Nenhum restaurante encontrado.</p>
      ) : (
        <ul className="adm-ssn-tenants__list">
          {list.map((t) => {
            const ownKeys = Object.keys(t.overrides) as SeasonKey[];
            return (
              <li key={t.id} className="adm-ssn-row">
                <div className="adm-ssn-row__who">
                  <Monogram name={t.name} />
                  <span>
                    <strong>{t.name}</strong>
                    <small>
                      {t.released.length === 0
                        ? 'Sem enfeites'
                        : `${t.released.length} de ${keys.length} épocas`}
                      {ownKeys.length > 0 && ' · escolha própria'}
                    </small>
                  </span>
                </div>
                <div className="adm-ssn-row__seasons">
                  {shown.map((k) => {
                    const on = t.released.includes(k);
                    const mine = k in t.overrides;
                    return (
                      <button
                        key={k}
                        type="button"
                        className="adm-ssn-pill"
                        aria-pressed={on}
                        data-own={mine || undefined}
                        disabled={busy === `${t.id}:${k}`}
                        title={
                          mine
                            ? 'Escolha deste restaurante'
                            : `Segue o padrão (${defaults[k] ? 'liberado' : 'desligado'})`
                        }
                        onClick={() => onToggle(t.id, k, !on)}
                      >
                        <SeasonIcon season={k} size={18} />
                        <span>{SEASONS[k].name}</span>
                      </button>
                    );
                  })}
                  {ownKeys.length > 0 && (
                    <button
                      type="button"
                      className="link-btn adm-ssn-row__reset"
                      onClick={() =>
                        onReset(
                          t.id,
                          ownKeys.filter((k) => focus === 'todas' || k === focus),
                        )
                      }
                    >
                      Seguir o padrão
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
