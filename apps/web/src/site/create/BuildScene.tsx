import type { CSSProperties } from 'react';
import { LivePanda, type PandaMood } from '../../design-system';

/**
 * A loja sendo montada enquanto o restaurante é criado (0.286, pedido do David: "coloque mais
 * animações enquanto estiver criando, com o Comandou"). O panda trabalha na frente de uma
 * fachada que sobe por partes (parede, toldo, letreiro com o nome, porta e vitrine acesas) e,
 * pronto, solta confete. Só transform (e cor de fundo na luz da vitrine); com "reduzir
 * movimento", tudo aparece parado no lugar.
 */
const MOODS: PandaMood[] = ['thinking', 'talking', 'happy', 'wink', 'joy'];
const CONFETTI = 18;

export function BuildScene({
  name,
  stage,
  done,
  color,
  logo,
}: {
  name: string;
  /** Quantas partes da fachada já estão de pé (0 a 4). */
  stage: number;
  done?: boolean;
  color: string;
  logo?: string | null;
}) {
  const mood: PandaMood = done ? 'joy' : (MOODS[Math.min(stage, MOODS.length - 2)] ?? 'thinking');
  return (
    <div
      className="stc-scene"
      data-stage={Math.min(stage, 4)}
      data-done={done || undefined}
      style={{ '--stc-store': color } as CSSProperties}
      aria-hidden
    >
      <div className="stc-scene__sky">
        <i className="stc-scene__cloud" />
        <i className="stc-scene__cloud stc-scene__cloud--b" />
      </div>
      <div className="stc-scene__shop">
        <div className="stc-scene__sign">
          {logo ? <img src={logo} alt="" /> : null}
          <span>{name || 'Seu restaurante'}</span>
        </div>
        <div className="stc-scene__awning">
          {Array.from({ length: 8 }, (_, i) => (
            <i key={i} style={{ '--i': i } as CSSProperties} />
          ))}
        </div>
        <div className="stc-scene__wall">
          <span className="stc-scene__window" />
          <span className="stc-scene__door" />
          <span className="stc-scene__window" />
        </div>
      </div>
      <div className="stc-scene__ground" />
      <div className="stc-scene__panda">
        <LivePanda size={64} mood={mood} />
      </div>
      {done && (
        <div className="stc-scene__confetti">
          {Array.from({ length: CONFETTI }, (_, i) => (
            <i key={i} style={{ '--i': i, '--d': `${((i * 7) % 9) * 60}ms` } as CSSProperties} />
          ))}
        </div>
      )}
    </div>
  );
}
