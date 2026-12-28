import {
  ArrowRightLeft,
  Clock3,
  EllipsisVertical,
  ListChecks,
  Pencil,
  Printer,
  ReceiptText,
  Wallet,
} from 'lucide-react';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { Button, Modal, PopupMenu, TextField, useToast } from '../../design-system';
import { api } from '../../lib/api';
import type { Tab } from '../../lib/types';
import type { TabIntent } from './TabModal';

/** O que o cartão precisa saber da comanda (vem da mesa ocupada ou da lista de comandas). */
export interface SalonCardTab {
  id: string;
  number: number | null;
  tableLabel: string | null;
  customerName: string | null;
}

/** O que cada ação do cartão pede para a tela fazer. */
export type SalonCardAction = 'open' | 'print' | TabIntent;

/**
 * Cartão de comanda do salão no PDV (mesa ocupada ou comanda aberta), em três linhas. Refeito em
 * 01/12 (pedido do David: "melhore a disposição, a cor e os símbolos"): em cima o nome com a
 * bolinha do estado, o tempo aberto (relógio) e os três pontinhos; no meio o total grande; embaixo
 * a comanda e quem é, com Imprimir a conta e o botão "Receber" (carteira, verde, com nome) à
 * direita. Ver pedidos é tocar no cartão (o ícone de lista saiu: repetia). Estreito (celular),
 * só os três pontinhos, com tudo dentro do menu.
 * Mesa livre continua sendo o cartão simples (mais apagado, com o + de abrir).
 */
export function SalonTabCard({
  tab,
  state,
  label,
  title,
  children,
  canOperate,
  canPay,
  onAction,
  onRename,
  pix = false,
  since,
}: {
  tab: SalonCardTab;
  /** Há quanto tempo está aberta ("12 min", "3 h"): vai no canto de cima, com o relógio. */
  since?: string | null;
  /** A mesa mandou o comprovante do Pix: o cartão fica em destaque e o $ confere o Pix. */
  pix?: boolean;
  state: string;
  label: string;
  title: ReactNode;
  children: ReactNode;
  canOperate: boolean;
  canPay: boolean;
  onAction(a: SalonCardAction): void;
  onRename(): void;
}) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const printBtn = useRef<HTMLButtonElement>(null);
  /** Cartão estreito (celular): a impressora sai de fora e entra no menu. */
  const [narrow, setNarrow] = useState(false);
  return (
    <div
      className="pdv-table pdv-tabcard"
      data-state={state}
      data-menu={menu || undefined}
      data-pix={pix || undefined}
    >
      <button className="pdv-tabcard__open" aria-label={label} onClick={() => onAction('open')}>
        <strong>{title}</strong>
        {children}
      </button>
      {since && (
        <span className="pdv-tabcard__time" title="Aberta há">
          <Clock3 size={12} aria-hidden />
          {since}
        </span>
      )}
      <button
        ref={more}
        type="button"
        className="pdv-tabcard__btn pdv-tabcard__btn--more"
        aria-label="Mais ações da comanda"
        title="Mais ações"
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => {
          setNarrow(!printBtn.current?.offsetParent);
          setMenu((v) => !v);
        }}
      >
        <EllipsisVertical size={16} />
      </button>
      <div className="pdv-tabcard__actions">
        <button
          ref={printBtn}
          type="button"
          className="pdv-tabcard__btn pdv-tabcard__btn--wide"
          aria-label="Imprimir a conta"
          title="Imprimir a conta"
          onClick={() => onAction('print')}
        >
          <Printer size={15} />
        </button>
        {canPay && (
          <button
            type="button"
            className="pdv-tabcard__pay"
            aria-label={pix ? 'Conferir o Pix da conta' : 'Receber a conta'}
            title={pix ? 'Conferir o Pix da conta' : 'Receber e fechar a conta'}
            onClick={() => onAction('close')}
          >
            {pix ? <ReceiptText size={15} aria-hidden /> : <Wallet size={15} aria-hidden />}
            <span>{pix ? 'Pix' : 'Receber'}</span>
          </button>
        )}
      </div>
      {menu && (
        <PopupMenu<SalonCardAction | 'rename'>
          anchor={more}
          label={`Comanda ${tab.number ?? ''}`}
          head={
            <>
              <span>Comanda</span>
              <strong>{tab.number ?? '—'}</strong>
              {(tab.tableLabel || tab.customerName) && (
                <small>
                  {[tab.tableLabel && `Mesa ${tab.tableLabel}`, tab.customerName]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              )}
            </>
          }
          onClose={() => setMenu(false)}
          items={[
            narrow && { key: 'open', icon: <ListChecks size={18} />, text: 'Ver pedidos' },
            canOperate && { key: 'rename', icon: <Pencil size={18} />, text: 'Renomear' },
            canOperate && {
              key: 'transfer',
              icon: <ArrowRightLeft size={18} />,
              text: tab.tableLabel ? 'Transferir' : 'Levar para uma mesa',
            },
            narrow && { key: 'print', icon: <Printer size={18} />, text: 'Imprimir conta' },
            canPay && {
              key: 'close',
              icon: pix ? <ReceiptText size={18} /> : <Wallet size={18} />,
              text: pix ? 'Conferir Pix' : 'Receber e fechar',
              pay: true,
            },
          ]}
          onPick={(k) => {
            setMenu(false);
            if (k === 'rename') setRenaming(true);
            else onAction(k);
          }}
        />
      )}
      <RenameTab
        tab={renaming ? tab : null}
        onClose={() => setRenaming(false)}
        onDone={() => {
          setRenaming(false);
          onRename();
        }}
      />
    </div>
  );
}

/** Janela curta para dar (ou tirar) o nome da comanda. */
function RenameTab({
  tab,
  onClose,
  onDone,
}: {
  tab: SalonCardTab | null;
  onClose(): void;
  onDone(): void;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (tab) setName(tab.customerName ?? '');
  }, [tab]);

  async function save() {
    if (!tab) return;
    setBusy(true);
    try {
      await api<Tab>(`/tabs/${tab.id}/name`, {
        method: 'POST',
        json: { customerName: name.trim() || null },
      });
      toast(name.trim() ? 'Comanda renomeada' : 'Nome da comanda tirado', 'success');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={!!tab}
      onClose={onClose}
      title={`Renomear comanda ${tab?.number ?? ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Salvar
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <TextField
          label="Nome da comanda"
          hint="O nome do cliente ou um apelido. Deixe vazio para tirar."
          value={name}
          maxLength={80}
          autoFocus
          onChange={(e) => setName(e.target.value)}
        />
      </form>
    </Modal>
  );
}
