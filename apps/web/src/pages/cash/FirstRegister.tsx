import { ArrowRight, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, TextField, useToast } from '../../design-system';
import { useCan } from '../../app/auth';
import { api } from '../../lib/api';
import './first-register.css';

/**
 * Caixa sem nenhum terminal (0.326): em vez de mandar a pessoa procurar em Conta › Ajustes, cria o
 * primeiro terminal aqui mesmo (o nome já vem "Caixa 1"; Enter cria). "Ver em Ajustes" abre o campo
 * exato, piscando (`?foco=caixa-novo`), no celular também.
 */
const finePointer =
  typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

export function FirstRegister({ onCreated }: { onCreated(): void }) {
  const canManage = useCan('settings:manage');
  const toast = useToast();
  const [name, setName] = useState('Caixa 1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api('/cash-registers', { method: 'POST', json: { name: name.trim() } });
      toast(`${name.trim()} criado. Já dá para abrir o caixa.`, 'success');
      onCreated();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="cash-first" aria-labelledby="cash-first-title">
      <span className="cash-first__art" aria-hidden>
        <span className="cash-first__ring" />
        <span className="cash-first__ring cash-first__ring--2" />
        <span className="cash-first__icon">
          <Wallet size={40} strokeWidth={1.8} />
        </span>
      </span>
      <h2 id="cash-first-title">Crie o primeiro caixa</h2>
      <p>
        O terminal é a gaveta onde o dinheiro entra (ex.: Caixa 1, Balcão). Depois é só abrir o
        caixa com o troco do dia.
      </p>
      {canManage ? (
        <form
          className="cash-first__form"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          {error && <Alert tone="danger">{error}</Alert>}
          <TextField
            label="Nome do terminal"
            value={name}
            maxLength={40}
            // No celular o teclado não sobe sozinho (cobriria a explicação).
            autoFocus={finePointer}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" size="lg" block loading={busy} disabled={!name.trim()}>
            Criar caixa
          </Button>
          <Link className="cash-first__more" to="/configuracoes?secao=caixas&foco=caixa-novo">
            Ver em Ajustes <ArrowRight size={14} aria-hidden />
          </Link>
        </form>
      ) : (
        <p className="cash-first__ask">
          Peça a um gerente para criar o terminal em <b>Ajustes › Terminais de caixa</b>.
        </p>
      )}
    </section>
  );
}
