import { useEffect, useState } from 'react';
import { calmMotion } from './motion';

/**
 * Palavra que troca no título do topo (0.286, pedido do David: "deixe o topo da landing page mais
 * bonita e minimalista"). No lugar das letras embaralhadas, a palavra nova sobe por baixo e a
 * antiga sai por cima, recortadas pela linha: só transform. Para quando a aba some; com "reduzir
 * movimento", fica só a primeira.
 */
export function RollWords({ words, every = 2600 }: { words: string[]; every?: number }) {
  const [at, setAt] = useState<{ i: number; prev: number | null }>({ i: 0, prev: null });
  useEffect(() => {
    if (calmMotion() || words.length < 2) return;
    const t = window.setInterval(() => {
      if (!document.hidden) setAt(({ i }) => ({ i: (i + 1) % words.length, prev: i }));
    }, every);
    return () => window.clearInterval(t);
  }, [words.length, every]);
  return (
    <span className="st-roll">
      {at.prev !== null && (
        <span key={`out-${at.prev}-${at.i}`} className="st-roll__w st-roll__w--out">
          {words[at.prev]}
        </span>
      )}
      <span
        key={`in-${at.i}`}
        className="st-roll__w st-roll__w--in"
        data-first={at.prev === null || undefined}
      >
        {words[at.i]}
      </span>
    </span>
  );
}
