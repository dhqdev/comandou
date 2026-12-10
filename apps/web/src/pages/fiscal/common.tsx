import { formatDocument } from '@comandou/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useCan } from '../../app/auth';
import { Alert, AreaNav, Badge, useDevice, type AreaLink } from '../../design-system';
import { TourButton } from '../../features/tour/PageTour';
import { api } from '../../lib/api';
import type {
  FiscalDocument,
  FiscalIssue,
  FiscalKind,
  FiscalSettings,
  FiscalStatus,
} from '../../lib/types';

type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

/** Situação da nota como aparece nas listas (curta, como no caixa). */
export const FISCAL_STATUS: Record<FiscalStatus, [string, Tone]> = {
  draft: ['Rascunho', 'neutral'],
  pending: ['Na fila', 'info'],
  processing: ['Processando', 'info'],
  authorized: ['Emitida', 'success'],
  rejected: ['Recusada', 'danger'],
  error: ['Erro', 'danger'],
  cancelling: ['Cancelando', 'warning'],
  cancelled: ['Cancelada', 'warning'],
  discarded: ['Apagada', 'neutral'],
};

export const KIND_LABEL: Record<FiscalKind, string> = { nfce: 'NFC-e', nfe: 'NF-e' };

export const CHANNEL_LABEL: Record<string, string> = {
  counter: 'Balcão',
  table: 'Mesa',
  delivery: 'Delivery',
  pickup: 'Retirada',
};

export const PAYMENT_LABEL: Record<string, string> = {
  '01': 'Dinheiro',
  '03': 'Cartão de crédito',
  '04': 'Cartão de débito',
  '11': 'Vale-refeição',
  '17': 'Pix (QR Code da hora)',
  '20': 'Pix (QR Code fixo ou chave)',
  '99': 'Outros',
};

export function StatusBadge({ status }: { status: FiscalStatus }) {
  const [label, tone] = FISCAL_STATUS[status];
  return <Badge tone={tone}>{label}</Badge>;
}

/** "7 · série 1" ou o código interno enquanto a nota não tem número. */
export function docTitle(d: Pick<FiscalDocument, 'number' | 'series' | 'id' | 'kind'>) {
  return d.number ? `${d.number} · série ${d.series ?? '1'}` : `${KIND_LABEL[d.kind]} sem número`;
}

export const fmtDoc = (v: string | null | undefined) => (v ? formatDocument(v) : '—');

export const fmtDateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

const FIX_HINT: Record<NonNullable<FiscalIssue['fix']>, string> = {
  recipient: 'Corrija no Destinatário, abaixo, e clique em Reemitir.',
  items: 'Corrija no cadastro do item (Cardápio) e clique em Reemitir.',
  rules: 'Corrija em Fiscal → Padrões fiscais e clique em Reemitir.',
  settings: 'Corrija em Fiscal → Configuração e clique em Reemitir.',
  certificate: 'Envie o certificado em Fiscal → Configuração.',
  payment: 'Confira os pagamentos do pedido no caixa.',
  retry: 'Clique em Reemitir.',
  none: '',
};

/** "Por que foi recusada": cada problema em um bloco, com onde corrigir. */
export function IssueList({
  issues,
  title = 'Por que foi recusada',
}: {
  issues: FiscalIssue[];
  title?: string;
}) {
  if (!issues.length) return null;
  return (
    <section className="fi-issues" aria-label={title}>
      <h2 className="fi-section-title">{title}</h2>
      {issues.map((i, n) => (
        <div key={n} className="fi-issue">
          <strong className="fi-issue__title">
            {i.title}
            {i.code && <span className="fi-issue__code">rejeição {i.code}</span>}
          </strong>
          <p className="fi-issue__detail">{i.detail}</p>
          {i.fix && FIX_HINT[i.fix] && <p className="fi-issue__fix">{FIX_HINT[i.fix]}</p>}
        </div>
      ))}
    </section>
  );
}

/**
 * Configuração da nota para a linha da situação (só quem cuida do fiscal lê a configuração; os
 * outros não veem a linha).
 */
export function useFiscalSettings(on = true) {
  const canManage = useCan('fiscal:manage');
  const [s, setS] = useState<FiscalSettings | null>(null);
  useEffect(() => {
    if (!canManage || !on) return;
    let live = true;
    api<FiscalSettings>('/fiscal/settings')
      .then((v) => live && setS(v))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [canManage, on]);
  return s;
}

/** Dias até o certificado A1 vencer (negativo = vencido). */
export function certificateDays(until: string | null | undefined, now = Date.now()) {
  if (!until) return null;
  const t = new Date(until).getTime();
  return Number.isNaN(t) ? null : Math.floor((t - now) / 86_400_000);
}

/**
 * Situação da emissão numa linha (celular e tablet, redesenho de 30/11): "NFC-e em produção ·
 * emissão automática ligada", com a bolinha verde (produção ligada), âmbar (teste) ou cinza
 * (desligada).
 */
function FiscalStatusLine({ s }: { s: FiscalSettings }) {
  const tone = !s.enabled ? 'off' : s.environment === 'producao' ? 'ok' : 'test';
  const where = s.environment === 'producao' ? 'em produção' : 'em homologação (teste)';
  const emit = !s.enabled
    ? 'emissão desligada'
    : s.autoEmitNfce
      ? 'emissão automática ligada'
      : 'emissão manual';
  return (
    <p className="fi-statusline" data-tone={tone}>
      <span className="fi-statusline__dot" aria-hidden />
      NFC-e {where} · {emit}
    </p>
  );
}

/** Aviso do certificado A1 a 45 dias de vencer (ou vencido), com a data para trocar. */
function CertificateNote({ until }: { until: string | null }) {
  const days = certificateDays(until);
  if (days === null || days > 45) return null;
  const when = new Date(until!).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' });
  return (
    <Alert tone={days < 0 ? 'danger' : 'warning'}>
      {days < 0
        ? `O certificado A1 venceu em ${when}: as notas não saem até trocar em Configuração.`
        : `O certificado A1 vence ${days === 0 ? 'hoje' : `em ${days} ${days === 1 ? 'dia' : 'dias'}`}. Troque antes de ${when}, em Configuração.`}
    </Alert>
  );
}

/**
 * As telas do Fiscal em pílulas no celular e no tablet (no notebook ficam no submenu do menu
 * lateral): NFC-e, NF-e, Recebidas e, para quem cuida do fiscal, Inutilização, Padrões e
 * Configuração.
 */
function FiscalAreas() {
  const { pathname } = useLocation();
  const canManage = useCan('fiscal:manage');
  // Notas de fornecedor esperando a manifestação: o número vai na pílula Recebidas.
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    let live = true;
    api<{ rows: { manifestation: string | null; situation: string }[] }>('/fiscal/received')
      .then(
        (d) =>
          live &&
          setWaiting(d.rows.filter((r) => !r.manifestation && r.situation === 'autorizada').length),
      )
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const links: AreaLink[] = [
    { to: '/fiscal/nfce', label: 'NFC-e' },
    { to: '/fiscal/nfe', label: 'NF-e' },
    { to: '/fiscal/recebidas', label: 'Recebidas', count: waiting },
    { to: '/fiscal/inutilizacao', label: 'Inutilização' },
    ...(canManage
      ? [
          { to: '/fiscal/padroes', label: 'Padrões' },
          { to: '/fiscal/configuracao', label: 'Configuração' },
        ]
      : []),
  ];
  return <AreaNav label="Telas do Fiscal" links={links} pathname={pathname} />;
}

export function FiscalHead({
  title,
  children,
  actions,
  error,
  back,
  embedded,
}: {
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  error?: string | null;
  back?: ReactNode;
  /** Nota aberta no painel ao lado da lista (tablet): sem pílulas, sem voltar, sem Tutorial. */
  embedded?: boolean;
}) {
  const device = useDevice();
  // Lista (sem "voltar"): no celular e no tablet, as telas em pílulas e a situação da emissão.
  const list = !back && !embedded;
  const settings = useFiscalSettings(list && device !== 'desktop');
  return (
    <>
      {list && device !== 'desktop' && (
        <>
          <FiscalAreas />
          {settings && <FiscalStatusLine s={settings} />}
          {settings && <CertificateNote until={settings.certificateValidUntil} />}
        </>
      )}
      <div className="page-head fi-head" data-list={list || undefined}>
        <div>
          {back ?? (!embedded && <span className="fi-head__eyebrow">Fiscal</span>)}
          {embedded ? (
            <h2 className="page-title">{title}</h2>
          ) : (
            <h1 className="page-title">{title}</h1>
          )}
          {children && <p className="page-sub">{children}</p>}
        </div>
        <div className="fi-head__actions">
          {!embedded && <TourButton tour="fiscal" />}
          {actions}
        </div>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
    </>
  );
}

/** Linha "rótulo ........ valor" dos blocos de resumo. */
export function KV({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fi-kv">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}
