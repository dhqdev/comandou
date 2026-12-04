import { Check, MessageCircle, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Spinner } from '../../design-system';
import { trialWhatsapp, type WaState } from './create-api';

/**
 * WhatsApp por QR Code no fim da criação (0.326, pedido do David: "quando ele pede o WhatsApp
 * coloque o QR Code logo em seguida para conectar o WhatsApp já, caso ele queira"). O número só
 * conecta num restaurante que já existe: assim que ele fica pronto, o QR aparece aqui (sozinho, se
 * a pessoa pediu na conversa; ou no toque) e a tela acompanha até conectar.
 */
export function WhatsQr({ token, auto }: { token: string; auto: boolean }) {
  const [round, setRound] = useState(auto ? 1 : 0);
  const [s, setS] = useState<WaState | null>(null);
  const [img, setImg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Liga a conexão e acompanha a cada 3 s até conectar (três falhas seguidas: para e avisa).
  useEffect(() => {
    if (!round) return;
    let alive = true;
    let timer = 0;
    let fails = 0;
    setError(null);
    setS(null);
    const tick = async (start: boolean) => {
      try {
        const r = await trialWhatsapp(token, start);
        if (!alive) return;
        fails = 0;
        setS(r);
        if (r.status === 'connected' || r.status === 'logged_out') return;
      } catch (e) {
        if (!alive) return;
        if (++fails >= 3)
          return setError(
            e instanceof TypeError
              ? 'Sem conexão agora.'
              : (e as Error).message || 'Não deu agora.',
          );
      }
      timer = window.setTimeout(() => void tick(false), 3000);
    };
    void tick(true);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [round, token]);

  // O QR muda a cada leitura do WhatsApp: desenha de novo só quando o texto dele muda.
  const code = s?.status === 'qr' ? s.qr : null;
  useEffect(() => {
    if (!code) return setImg(null);
    let alive = true;
    void import('qrcode')
      .then((m) => m.default.toDataURL(code, { margin: 1, width: 232 }))
      .then((url) => alive && setImg(url))
      .catch(() => alive && setImg(null));
    return () => {
      alive = false;
    };
  }, [code]);

  const connected = s?.status === 'connected';
  const lost = s?.status === 'logged_out' || (!!error && !connected);
  return (
    <div className="stc-wa" data-state={connected ? 'connected' : round ? 'on' : 'off'}>
      <div className="stc-wa__head">
        <span className="stc-wa__ic" aria-hidden>
          {connected ? <Check size={20} strokeWidth={3} /> : <MessageCircle size={20} />}
        </span>
        <div className="stc-wa__text">
          <strong>{connected ? 'WhatsApp conectado' : 'Conectar o WhatsApp'}</strong>
          <span aria-live="polite">
            {connected
              ? s?.phone
                ? `Pedidos e conversas do ${s.phone} chegam direto no Comandou.`
                : 'Pedidos e conversas chegam direto no Comandou.'
              : !round
                ? 'Pedidos e conversas chegam direto no sistema. Leva um minuto.'
                : lost
                  ? (error ?? 'O código venceu.') + ' Tente de novo ou conecte depois em WhatsApp.'
                  : 'Escaneie o código com o celular do restaurante.'}
          </span>
        </div>
        {!round && (
          <Button variant="secondary" onClick={() => setRound(1)}>
            Mostrar o QR Code
          </Button>
        )}
        {lost && (
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} />}
            onClick={() => setRound((r) => r + 1)}
          >
            Tentar de novo
          </Button>
        )}
      </div>
      {round > 0 && !connected && !lost && (
        <div className="stc-wa__body">
          <div className="stc-wa__qr">
            {img ? (
              <img src={img} alt="QR Code para conectar o WhatsApp" width={232} height={232} />
            ) : (
              <Spinner label="Gerando o QR Code" />
            )}
          </div>
          <ol className="stc-wa__steps">
            <li>Abra o WhatsApp no celular do restaurante.</li>
            <li>
              Toque em <b>Mais opções</b> (ou <b>Configurações</b>) e em <b>Aparelhos conectados</b>
              .
            </li>
            <li>
              Toque em <b>Conectar um aparelho</b> e aponte a câmera para o código.
            </li>
          </ol>
        </div>
      )}
    </div>
  );
}
