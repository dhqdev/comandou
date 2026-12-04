import { CHANNEL_LABELS, ORDER_CHANNELS, type OrderChannel } from '@comandou/shared';
import {
  Bike,
  Bot,
  ChefHat,
  ChevronRight,
  LayoutGrid,
  Lock,
  MessageCircle,
  Plus,
  Printer,
  QrCode,
  Smartphone,
  TabletSmartphone,
  Wallet,
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ListRow,
  TABLET_MQ,
  TextField,
  useDevice,
  useMedia,
  useToast,
} from '../../design-system';
import { useAuth, useCan } from '../../app/auth';
import { api } from '../../lib/api';
import { DeviceSettings } from '../../features/shell/DeviceSettings';
import type { CashRegister, DiningTable, Sector } from '../../lib/types';
import '../online-store/online-store.css';
import { TourButton } from '../../features/tour/PageTour';

type Section = 'aparelho' | 'setores' | 'mesas' | 'caixas';

/** Qual ajuste abrir pelo endereço (?secao=mesas) ou pelo link da busca (?foco=secao-mesas). */
function sectionOf(v: string | null): Section | null {
  if (!v) return null;
  if (v === 'aparelho' || v === 'secao-aparelho') return 'aparelho';
  if (v === 'setores' || v === 'secao-setores' || v.startsWith('setor-')) return 'setores';
  if (v === 'mesas' || v === 'secao-mesas' || v === 'taxa-servico') return 'mesas';
  if (v === 'caixas' || v === 'secao-caixas' || v.startsWith('caixa-')) return 'caixas';
  return null;
}

/** "Cozinha, Bar e Sobremesas". */
const listText = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;

/**
 * Ajustes no celular e no tablet (redesenho de 30/11): grupos em lista (o restaurante, as ligações
 * com outros sistemas e este aparelho), cada linha dizendo como está. Os do restaurante e do
 * aparelho abrem por dentro; os outros vão para a tela deles.
 */
function SettingsIndex({
  selected,
  onOpen,
  sectors,
  tables,
  fee,
  registers,
}: {
  selected: Section | null;
  onOpen(s: Section): void;
  sectors: string[];
  tables: number;
  fee: number | null;
  registers: CashRegister[];
}) {
  const navigate = useNavigate();
  const perms = useAuth().me?.permissions ?? [];
  const can = (p: string) => perms.includes(p);
  type Row = {
    key: string;
    icon: ReactNode;
    title: string;
    sub: string;
    open?: Section;
    to?: string;
  };
  const groups: [string, Row[]][] = [
    [
      'Restaurante',
      [
        ...(can('settings:manage')
          ? [
              {
                key: 'loja',
                icon: <Smartphone />,
                title: 'Loja online',
                sub: 'Cardápio online, banners, destaques e horários',
                to: '/loja-online',
              },
              {
                key: 'pix',
                icon: <QrCode />,
                title: 'Pix pelo cardápio',
                sub: 'A chave Pix do QR Code no checkout',
                to: '/loja-online?aba=pix',
              },
            ]
          : []),
        {
          key: 'setores',
          icon: <ChefHat />,
          title: 'Setores de produção',
          sub: sectors.length ? listText(sectors) : 'Nenhum setor: tudo cai em "Sem setor"',
          open: 'setores',
        },
        {
          key: 'mesas',
          icon: <LayoutGrid />,
          title: 'Mesas e taxa de serviço',
          sub: `${tables} ${tables === 1 ? 'mesa' : 'mesas'} · ${
            fee ? `taxa de ${String(fee).replace('.', ',')}%` : 'sem taxa de serviço'
          }`,
          open: 'mesas',
        },
        {
          key: 'caixas',
          icon: <Wallet />,
          title: 'Terminais de caixa',
          sub: registers.length
            ? listText(registers.map((r) => (r.openSessionId ? `${r.name} (aberto)` : r.name)))
            : 'Nenhum terminal',
          open: 'caixas',
        },
      ],
    ],
    [
      'Ligações com outros sistemas',
      [
        ...(can('orders:manage')
          ? [
              {
                key: 'apps',
                icon: <Bike />,
                title: 'Apps de delivery',
                sub: 'iFood, 99Food, Keeta e outros',
                to: '/integracoes',
              },
            ]
          : []),
        ...(can('messaging:manage')
          ? [
              {
                key: 'wa',
                icon: <MessageCircle />,
                title: 'WhatsApp',
                sub: 'Avisos de pedido e cardápio pela conversa',
                to: '/whatsapp',
              },
            ]
          : []),
        ...(can('settings:manage')
          ? [
              {
                key: 'ia',
                icon: <Bot />,
                title: 'Assistente de IA',
                sub: 'Responde o cliente no WhatsApp',
                to: '/assistente-ia',
              },
            ]
          : []),
        ...(can('printing:manage')
          ? [
              {
                key: 'print',
                icon: <Printer />,
                title: 'Impressão',
                sub: 'Impressoras, modelos do papel e fila',
                to: '/impressao',
              },
            ]
          : []),
      ],
    ],
    [
      'Este aparelho',
      [
        {
          key: 'aparelho',
          icon: <TabletSmartphone />,
          title: 'Modo maquininha e impressão',
          sub: 'Vale só para este aparelho',
          open: 'aparelho',
        },
      ],
    ],
  ];
  return (
    <div className="set-index">
      {groups
        .filter(([, rows]) => rows.length > 0)
        .map(([title, rows]) => (
          <section key={title} className="set-index__group" aria-label={title}>
            <h2 className="cm-list__title">{title}</h2>
            <div className="cm-list">
              {rows.map((r) => (
                <ListRow
                  key={r.key}
                  icon={r.icon}
                  title={r.title}
                  sub={r.sub}
                  side={<ChevronRight size={18} aria-hidden />}
                  selected={!!r.open && selected === r.open}
                  onOpen={() => (r.open ? onOpen(r.open) : navigate(r.to!))}
                />
              ))}
            </div>
          </section>
        ))}
    </div>
  );
}

export function SettingsPage() {
  const toast = useToast();
  const canManage = useCan('settings:manage');
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [registers, setRegisters] = useState<CashRegister[]>([]);
  const [fee, setFee] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, t, r, f] = await Promise.all([
        api<Sector[]>('/sectors'),
        api<DiningTable[]>('/tables'),
        api<CashRegister[]>('/cash-registers').catch(() => []),
        api<{ serviceFeePercent: string }>('/salon/settings').catch(() => null),
      ]);
      setSectors(s);
      setTables(t);
      setRegisters(r);
      setFee(f ? Number(f.serviceFeePercent) : null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function call(url: string, method: 'POST' | 'PATCH', json: object, ok: string) {
    try {
      await api(url, { method, json });
      toast(ok, 'success');
      await load();
      return true;
    } catch (e) {
      toast((e as Error).message, 'danger');
      return false;
    }
  }

  // Celular e tablet (redesenho de 30/11): os ajustes em grupos, cada linha dizendo como está, e
  // cada um abre por dentro (?secao=…). No tablet deitado, o ajuste abre ao lado da lista.
  const device = useDevice();
  const compact = device !== 'desktop';
  const tablet = useMedia(TABLET_MQ);
  const wide = useMedia('(min-width: 861px)');
  const split = compact && tablet && wide;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const asked = sectionOf(params.get('secao') ?? params.get('foco'));
  const section: Section | null = split ? (asked ?? 'aparelho') : asked;
  const openSection = (sec: Section) =>
    navigate(`/configuracoes?secao=${sec}`, { replace: split || !!asked });

  const head = (
    <div>
      <div className="page-title-row">
        <h1 className="page-title">Ajustes</h1>
        <TourButton tour="ajustes" />
      </div>
      {compact ? (
        !canManage && (
          <p className="set-lock">
            <Lock size={14} aria-hidden /> Só gerentes mudam estes cadastros
          </p>
        )
      ) : (
        <p className="page-sub">
          Setores de produção, mesas, terminais de caixa e os ajustes deste aparelho (maquininha).
        </p>
      )}
    </div>
  );

  const storeCard = (
    <Card searchId="secao-loja" title="Loja online">
      <Link to="/loja-online" className="settings-link">
        <Smartphone size={20} aria-hidden />
        <span>
          <strong>Cardápio online, banners, destaques e horários</strong>
          <small>Agora tudo da loja online fica numa página só, com prévia do celular.</small>
        </span>
        <ChevronRight size={18} aria-hidden />
      </Link>
      <Link to="/loja-online?aba=pix" className="settings-link">
        <QrCode size={20} aria-hidden />
        <span>
          <strong>Pix pelo cardápio</strong>
          <small>
            Sua chave Pix: o cliente paga pelo QR Code no checkout e manda o comprovante para o PDV
            aprovar.
          </small>
        </span>
        <ChevronRight size={18} aria-hidden />
      </Link>
    </Card>
  );
  const sectorsCard = (
    <Card searchId="secao-setores" title="Setores de produção (cozinha)">
      <SectorForm
        disabled={!canManage}
        onSave={(b) => call('/sectors', 'POST', b, 'Setor criado')}
      />
      {sectors.length === 0 ? (
        <EmptyState
          title="Nenhum setor"
          description="Sem setores, todos os itens aparecem em 'Sem setor' na cozinha."
        />
      ) : (
        <table className="cm-table">
          <thead>
            <tr>
              <th>Setor</th>
              <th>Canais</th>
              <th>Aviso / atraso</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {sectors.map((s) => (
              <tr key={s.id} data-search-id={`setor-${s.id}`}>
                <td>
                  <strong>{s.name}</strong> {!s.active && <Badge>inativo</Badge>}
                </td>
                <td>{s.channels.map((c) => CHANNEL_LABELS[c]).join(', ')}</td>
                <td>
                  {s.warnAfterMin} / {s.lateAfterMin} min
                </td>
                <td className="cm-num">
                  {canManage && (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        call(`/sectors/${s.id}`, 'PATCH', { active: !s.active }, 'Setor atualizado')
                      }
                    >
                      {s.active ? 'Desativar' : 'Ativar'}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
  const tablesCard = (
    <Card searchId="secao-mesas" title="Mesas do salão">
      <Link to="/mesas?editar=1" className="settings-link">
        <LayoutGrid size={20} aria-hidden />
        <span>
          <strong>
            {tables.filter((t) => t.active).length} mesas ·{' '}
            {tables.filter((t) => t.active).reduce((s, t) => s + t.seats, 0)} lugares
          </strong>
          <small>
            Crie várias mesas de uma vez, escolha formato, lugares e área (varanda, mezanino) no
            editor visual do salão.
          </small>
        </span>
        <ChevronRight size={18} aria-hidden />
      </Link>
      <ServiceFeeForm disabled={!canManage} />
    </Card>
  );
  const registersCard = (
    <Card searchId="secao-caixas" title="Terminais de caixa">
      <SimpleForm
        label="Nome do terminal"
        searchId="caixa-novo"
        max={40}
        disabled={!canManage}
        onSave={(v) => call('/cash-registers', 'POST', { name: v }, 'Terminal criado')}
      />
      <ul className="plain-list">
        {registers.map((r) => (
          <li key={r.id} data-search-id={`caixa-${r.id}`}>
            <span>{r.name}</span>
            <Badge tone={r.openSessionId ? 'success' : 'neutral'}>
              {r.openSessionId ? 'aberto' : 'fechado'}
            </Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
  const SECTIONS: Record<Section, ReactNode> = {
    aparelho: <DeviceSettings />,
    setores: sectorsCard,
    mesas: tablesCard,
    caixas: registersCard,
  };

  if (!compact)
    return (
      <>
        {head}
        {!canManage && <Alert tone="info">Somente gerentes alteram estes cadastros.</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}
        <DeviceSettings />
        {storeCard}
        {sectorsCard}
        {tablesCard}
        {registersCard}
      </>
    );

  const active = <T extends { active: boolean }>(list: T[]) => list.filter((x) => x.active);
  const index = (
    <SettingsIndex
      selected={split ? section : null}
      onOpen={openSection}
      sectors={active(sectors).map((x) => x.name)}
      tables={active(tables).length}
      fee={fee}
      registers={registers}
    />
  );
  return (
    <>
      {head}
      {error && <Alert tone="danger">{error}</Alert>}
      {split ? (
        <div className="cm-psplit set-split">
          <div className="cm-psplit__list">{index}</div>
          <div className="cm-psplit__panel">
            <div className="set-panel">{section && SECTIONS[section]}</div>
          </div>
        </div>
      ) : section ? (
        <div className="set-section">{SECTIONS[section]}</div>
      ) : (
        index
      )}
    </>
  );
}

/** Taxa de serviço que entra sozinha nas comandas novas (0 = desligada). */
function ServiceFeeForm({ disabled }: { disabled?: boolean }) {
  const toast = useToast();
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ serviceFeePercent: string }>('/salon/settings')
      .then((r) => setV(String(Number(r.serviceFeePercent)).replace('.', ',')))
      .catch(() => undefined);
  }, []);
  const value = v.trim().replace(',', '.') || '0';
  const valid = /^\d{1,2}(\.\d{1,2})?$/.test(value) && Number(value) <= 30;
  return (
    <>
      <form
        className="inline-add"
        data-search-id="taxa-servico"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api('/salon/settings', { method: 'PATCH', json: { serviceFeePercent: value } });
            toast(
              Number(value) > 0
                ? `Taxa de serviço de ${v}% nas comandas novas`
                : 'Taxa de serviço desligada',
              'success',
            );
          } catch (err) {
            toast((err as Error).message, 'danger');
          } finally {
            setBusy(false);
          }
        }}
      >
        <TextField
          label="Taxa de serviço (%)"
          inputMode="decimal"
          value={v}
          onChange={(e) => setV(e.target.value.replace(/[^\d,.]/g, ''))}
          maxLength={5}
          disabled={disabled}
          wrapClass="inline-add__num inline-add__num--wide"
          aria-describedby="taxa-servico-dica"
        />
        <Button type="submit" loading={busy} disabled={disabled || !valid}>
          Salvar
        </Button>
      </form>
      <p id="taxa-servico-dica" className="cm-hint inline-add__hint">
        Entra sozinha nas comandas novas (ex.: 10). Na comanda dá para tirar. 0 desliga.
      </p>
    </>
  );
}

function SimpleForm({
  label,
  searchId,
  max,
  disabled,
  onSave,
}: {
  label: string;
  /** O campo que a busca (e o "Ver em Ajustes" do Caixa) abre piscando: `?foco=`. */
  searchId?: string;
  max: number;
  disabled?: boolean;
  onSave(v: string): Promise<boolean>;
}) {
  const [v, setV] = useState('');
  return (
    <form
      className="inline-add"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onSave(v.trim())) setV('');
      }}
    >
      <TextField
        label={label}
        value={v}
        onChange={(e) => setV(e.target.value)}
        maxLength={max}
        disabled={disabled}
        data-search-id={searchId}
      />
      <Button type="submit" icon={<Plus size={16} />} disabled={disabled || !v.trim()}>
        Adicionar
      </Button>
    </form>
  );
}

function SectorForm({
  disabled,
  onSave,
}: {
  disabled?: boolean;
  onSave(b: object): Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const [warn, setWarn] = useState('10');
  const [late, setLate] = useState('20');
  const [channels, setChannels] = useState<OrderChannel[]>([...ORDER_CHANNELS]);
  return (
    <form
      className="inline-add"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await onSave({
            name: name.trim(),
            warnAfterMin: Number(warn),
            lateAfterMin: Number(late),
            channels,
          })
        )
          setName('');
      }}
    >
      <TextField
        label="Nome do setor"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={60}
        disabled={disabled}
      />
      <TextField
        label="Aviso (min)"
        wrapClass="inline-add__num"
        type="number"
        min={0}
        max={600}
        value={warn}
        onChange={(e) => setWarn(e.target.value)}
        disabled={disabled}
      />
      <TextField
        label="Atraso (min)"
        wrapClass="inline-add__num"
        type="number"
        min={0}
        max={600}
        value={late}
        onChange={(e) => setLate(e.target.value)}
        disabled={disabled}
      />
      <div className="chips" aria-label="Canais do setor">
        {ORDER_CHANNELS.map((c) => (
          <button
            type="button"
            key={c}
            className="chip"
            aria-pressed={channels.includes(c)}
            disabled={disabled}
            onClick={() =>
              setChannels((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))
            }
          >
            {CHANNEL_LABELS[c]}
          </button>
        ))}
      </div>
      <Button
        type="submit"
        icon={<Plus size={16} />}
        disabled={disabled || !name.trim() || !channels.length}
      >
        Adicionar
      </Button>
    </form>
  );
}
