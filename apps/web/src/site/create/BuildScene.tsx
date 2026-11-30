import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { LivePanda, type PandaMood } from '../../design-system';

/**
 * A loja sendo construída pelo panda enquanto o restaurante é criado (0.286; 0.287.1, pedido do
 * David: "deixe essa parte bem mais animada como se o rosto dele estivesse realmente construindo
 * o restaurante"). O panda chega de capacete, martela os tijolos da parede subindo, põe porta e
 * vitrine, sobe a escada para o toldo e olha o guindaste descer o letreiro com o nome. Pronto:
 * acende as luzes, abre a porta, joga o capacete e solta confete. Só transform (e cor de fundo na
 * luz da vitrine); com "reduzir movimento", aparece pronta e parada.
 */
export const BUILD_BEATS = 4;
/** Quando cada etapa começa (ms desde que a criação começou). */
const BEAT_AT = [500, 1900, 3300, 4700];
/** Tempo para o letreiro assentar antes de festejar. */
const SETTLE_MS = 1000;
const CONFETTI = 22;
const BRICK_ROWS = 4;
const BRICKS = 8;

const calm = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Relógio da obra: a cena anda sozinha (cada etapa ~1,4 s) e só termina quando a criação ficou
 * pronta de verdade. Se já estava pronta ao abrir (recarregou a página), mostra pronta.
 */
export function useBuildBeat(active: boolean, ready: boolean) {
  const [beat, setBeat] = useState(0);
  const [built, setBuilt] = useState(false);
  const readyNow = useRef(ready);
  readyNow.current = ready;
  const instant = useRef(false);

  useEffect(() => {
    if (!active) {
      setBeat(0);
      setBuilt(false);
      return;
    }
    instant.current = readyNow.current || calm();
    if (instant.current) {
      setBeat(BUILD_BEATS);
      return;
    }
    const ts = BEAT_AT.map((ms, i) => window.setTimeout(() => setBeat(i + 1), ms));
    return () => ts.forEach(clearTimeout);
  }, [active]);

  useEffect(() => {
    if (!active || built || !ready || beat < BUILD_BEATS) return;
    const t = window.setTimeout(() => setBuilt(true), instant.current ? 0 : SETTLE_MS);
    return () => clearTimeout(t);
  }, [active, built, ready, beat]);

  return { beat, built };
}

const MOODS: PandaMood[] = ['happy', 'talking', 'wink', 'wow', 'happy'];

export function BuildScene({
  name,
  beat,
  done,
  color,
  logo,
}: {
  name: string;
  /** Etapa da obra (0 a 4): tijolos, porta e vitrine, toldo, letreiro. */
  beat: number;
  done?: boolean;
  color: string;
  logo?: string | null;
}) {
  const stage = Math.max(0, Math.min(beat, BUILD_BEATS));
  // Andando entre um lugar e outro da obra (pula nos passos).
  const [walking, setWalking] = useState(false);
  useEffect(() => {
    setWalking(true);
    const t = window.setTimeout(() => setWalking(false), 800);
    return () => clearTimeout(t);
  }, [stage, done]);

  const working = stage >= 1 && stage <= 3 && !done && !walking;
  const mood: PandaMood = done ? 'joy' : (MOODS[stage] ?? 'happy');
  return (
    <div
      className="stc-scene"
      data-stage={stage}
      data-done={done || undefined}
      style={{ '--stc-store': color } as CSSProperties}
      aria-hidden
    >
      <div className="stc-scene__sky">
        <i className="stc-scene__sun" />
        <i className="stc-scene__cloud" />
        <i className="stc-scene__cloud stc-scene__cloud--b" />
      </div>
      <div className="stc-scene__ground" />

      <div className="stc-scene__shop">
        <div className="stc-scene__crane">
          <i className="stc-scene__mast" />
          <i className="stc-scene__jib" />
        </div>
        <i className="stc-scene__cable" />
        <div className="stc-scene__sign">
          <i className="stc-scene__hook" />
          {logo ? <img src={logo} alt="" /> : null}
          <span>{name || 'Seu restaurante'}</span>
        </div>
        <div className="stc-scene__awning">
          {Array.from({ length: 8 }, (_, i) => (
            <i key={i} style={{ '--i': i } as CSSProperties} />
          ))}
        </div>
        <div className="stc-scene__wall">
          <div className="stc-scene__bricks">
            {Array.from({ length: BRICK_ROWS }, (_, r) => (
              <div key={r} className="stc-scene__row">
                {Array.from({ length: BRICKS + (r % 2) }, (_, c) => (
                  <i
                    key={c}
                    style={
                      {
                        '--d': `${((BRICK_ROWS - 1 - r) * BRICKS + c) * 32}ms`,
                      } as CSSProperties
                    }
                  />
                ))}
              </div>
            ))}
          </div>
          <div className="stc-scene__front">
            <span className="stc-scene__window" />
            <span className="stc-scene__door">
              <i className="stc-scene__leaf" />
            </span>
            <span className="stc-scene__window" />
          </div>
        </div>
        <div className="stc-scene__ladder">
          <i />
        </div>
        {/* Poeira quando cada parte assenta (remonta a cada etapa para rodar de novo). */}
        {stage > 0 && (
          <div key={stage} className="stc-scene__puffs">
            <i />
            <i />
            <i />
            <i />
          </div>
        )}
      </div>

      <div className="stc-scene__worker">
        <div
          className="stc-scene__bob"
          data-walk={walking || undefined}
          data-work={working || undefined}
        >
          <LivePanda size={72} mood={mood} />
          <i className="stc-scene__hat" />
          <span className="stc-scene__tool">
            <i className="stc-scene__hammer" />
            <b className="stc-scene__paw" />
          </span>
          <b className="stc-scene__spark" />
        </div>
      </div>

      {done && (
        <div className="stc-scene__confetti">
          {Array.from({ length: CONFETTI }, (_, i) => (
            <i key={i} style={{ '--i': i, '--d': `${((i * 7) % 11) * 70}ms` } as CSSProperties} />
          ))}
        </div>
      )}
    </div>
  );
}
