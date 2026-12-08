import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Modal, useToast } from '../../design-system';
import { organizeMenu, summaryText } from './menu-structure';

/**
 * "Organizar o cardápio" (0.360): monta famílias, complementos e dados fiscais dos itens que já
 * estão cadastrados, pelas mesmas regras da importação. Fica nas telas vazias de Famílias e de
 * Grupos de complementos e no topo delas.
 */
export function OrganizeMenuButton({
  onDone,
  variant,
}: {
  onDone?: () => void;
  variant?: 'ghost' | 'secondary';
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const r = await organizeMenu();
      const text = summaryText(r);
      const moved = r.options
        ? ` ${r.options} ${r.options === 1 ? 'adicional virou opção' : 'adicionais viraram opções'} de complemento.`
        : '';
      toast(
        text || moved ? `${text}${moved}`.trim() : 'O cardápio já estava organizado.',
        'success',
      );
      setOpen(false);
      onDone?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant={variant} icon={<Sparkles size={16} />} onClick={() => setOpen(true)}>
        Organizar o cardápio
      </Button>
      <Modal
        open={open}
        title="Organizar o cardápio"
        onClose={() => !busy && setOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button loading={busy} onClick={() => void run()}>
              Organizar
            </Button>
          </>
        }
      >
        <div style={{ textAlign: 'left' }}>
          <p>Pelos itens que já estão no cardápio, eu monto:</p>
          <ul>
            <li>a família de cada item (Lanches, Bebidas, Pizzas…), para os relatórios;</li>
            <li>
              os grupos de complementos: Retirar ingredientes, com o que se repete nas descrições, e
              os itens das categorias Adicionais e Bordas viram opções (o item solto fica
              desativado);
            </li>
            <li>
              os dados fiscais da nota: NCM pelo tipo do item e, nas bebidas, o padrão com
              substituição tributária. Confira com a contabilidade em Fiscal.
            </li>
          </ul>
          <p className="cm-hint">O que você já preencheu não muda. Pode rodar de novo depois.</p>
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      </Modal>
    </>
  );
}
