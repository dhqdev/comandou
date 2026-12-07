import { CSSProperties, RefObject, useEffect, useId, useRef } from 'react';
import './login-chefs.css';

/**
 * Cozinheiros do login (0.355, pedido do David com uma imagem de outro sistema só como ideia):
 * no painel ao lado do login, três cozinheiros desenhados (Bia, Léo e Seu Zé) espiam por cima do
 * balcão, na cor da loja. Eles acompanham o que se digita (as pupilas seguem o cursor do campo),
 * tampam os olhos quando a senha ou o PIN está sendo digitado, espiam quando a senha fica à
 * mostra, ficam tristes no erro e tocam o sino ao Entrar. Parados, piscam, respiram e olham em
 * volta (ou seguem o mouse). Só `transform` e `opacity`; com movimento reduzido ficam quietos e
 * só trocam de pose.
 *
 * O estado vem da tela de entrada inteira (`root`), por eventos de foco, digitação e cliques e
 * por um observador de mudanças: nenhuma tela de login precisa avisar nada.
 */

export type ChefMood = 'idle' | 'watch' | 'hide' | 'peek' | 'oops';

/** Pose dos cozinheiros pelo que está acontecendo na tela. */
export function moodOf(s: {
  /** Campo com o foco: texto comum, senha escondida ou senha à mostra. */
  field: 'text' | 'password' | 'shown' | null;
  /** PIN sendo digitado (bolinhas acesas). */
  pin: boolean;
  /** Erro acabou de aparecer. */
  oops: boolean;
}): ChefMood {
  if (s.oops) return 'oops';
  if (s.pin || s.field === 'password') return 'hide';
  if (s.field === 'shown') return 'peek';
  if (s.field === 'text') return 'watch';
  return 'idle';
}

/**
 * Quanto a pupila anda (em unidades do desenho) para olhar um ponto que está (dx, dy) pixels
 * longe do olho: na direção do ponto, até `max`, e menos quando o ponto está perto.
 */
export function gaze(dx: number, dy: number, max = 6): [number, number] {
  const d = Math.hypot(dx, dy);
  if (d < 1) return [0, 0];
  const k = Math.min(1, d / 180) * max;
  return [round((dx / d) * k), round((dy / d) * k * 0.8)];
}

/** Quanto a cabeça vira (graus) e desliza para o ponto: pouco, para não parecer boneco de mola. */
export function headTurn(dx: number, dy: number): { x: number; y: number; r: number } {
  const c = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return { x: round(c(dx / 90, 7)), y: round(c(dy / 120, 4)), r: round(c(dx / 140, 6)) };
}

const round = (v: number) => Math.round(v * 10) / 10;

interface Point {
  x: number;
  y: number;
}

/** Ponto do cursor dentro do campo (onde a pessoa está digitando), na tela. */
let measure: CanvasRenderingContext2D | null | undefined;
function caretPoint(input: HTMLInputElement): Point {
  const r = input.getBoundingClientRect();
  const cs = getComputedStyle(input);
  const padL = parseFloat(cs.paddingLeft) || 0;
  const padR = parseFloat(cs.paddingRight) || 0;
  const raw = input.value ?? '';
  const text = input.type === 'password' ? '•'.repeat(raw.length) : raw;
  let pos = text.length;
  try {
    if (input.selectionStart != null) pos = input.selectionStart;
  } catch {
    // e-mail e número não têm seleção: o cursor fica no fim.
  }
  let w = pos * 8;
  try {
    if (measure === undefined) measure = document.createElement('canvas').getContext('2d');
    if (measure) {
      measure.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      w = measure.measureText(text.slice(0, pos)).width;
    }
  } catch {
    measure = null;
  }
  const x = r.left + padL + Math.max(0, Math.min(w - input.scrollLeft, r.width - padL - padR));
  return { x, y: r.top + r.height / 2 };
}

const center = (el: Element): Point => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

const TEXT_TYPES = new Set(['text', 'email', 'tel', 'number', 'search', 'url', 'password', '']);
const ERROR_SEL = '.cm-alert--danger, .pinpad__dots.is-wrong, .otp.is-wrong';

/** Campo de digitação com o foco dentro da tela de entrada e que tipo ele é. */
function focusedField(root: HTMLElement): {
  input: HTMLInputElement | null;
  kind: 'text' | 'password' | 'shown' | null;
} {
  const a = document.activeElement as HTMLElement | null;
  if (!a || !root.contains(a)) return { input: null, kind: null };
  // Senha: o campo ou o olho de mostrar/esconder dentro dele.
  const pw = a.closest('.login__password');
  if (pw) {
    const input = pw.querySelector('input');
    if (input) return { input, kind: input.type === 'password' ? 'password' : 'shown' };
  }
  if (a instanceof HTMLInputElement && TEXT_TYPES.has(a.type))
    return { input: a, kind: a.type === 'password' ? 'password' : 'text' };
  return { input: null, kind: null };
}

export function LoginChefs({ root }: { root: RefObject<HTMLElement | null> }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/[^a-z0-9]/gi, '');
  const ids = { eye: `ck-eye-${uid}`, arms: `ck-arms-${uid}`, glow: `ck-glow-${uid}` };

  useEffect(() => {
    const host = root.current;
    const svg = svgRef.current;
    if (!host || !svg) return;
    const chefs = Array.from(svg.querySelectorAll<SVGGElement>('[data-chef]'));

    let mood: ChefMood = 'idle';
    let field: HTMLInputElement | null = null;
    let oopsUntil = 0;
    let pointer: (Point & { t: number }) | null = null;
    let lookAtButton = 0;
    let glance: Point | null = null;
    let frame = 0;
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => {
      const t = window.setTimeout(() => {
        timers.delete(t);
        fn();
      }, ms);
      timers.add(t);
    };

    const setMood = (m: ChefMood) => {
      if (m === mood) return;
      mood = m;
      svg.dataset.mood = m;
    };

    /** Para onde todos olham agora (null = para frente). */
    const target = (): Point | null => {
      const now = Date.now();
      if (lookAtButton > now) {
        const b = host.querySelector('button[type="submit"]');
        if (b) return center(b);
      }
      if (mood === 'oops') {
        const r = host.getBoundingClientRect();
        return { x: r.left + r.width * 0.25, y: r.bottom + 400 };
      }
      if (field && (mood === 'watch' || mood === 'peek' || mood === 'hide'))
        return caretPoint(field);
      if (pointer && now - pointer.t < 4000) return pointer;
      return glance;
    };

    const draw = () => {
      frame = 0;
      const pt = target();
      for (const c of chefs) {
        const turn = c.querySelector<SVGGElement>('.chef__turn');
        const anchor = c.querySelector('[data-head]');
        if (turn && anchor) {
          const h = center(anchor);
          const t = pt ? headTurn(pt.x - h.x, pt.y - h.y) : { x: 0, y: 0, r: 0 };
          turn.style.transform = `translate(${t.x}px, ${t.y}px) rotate(${t.r}deg)`;
        }
        for (const eye of c.querySelectorAll('[data-eye]')) {
          const pupil = eye.parentElement?.querySelector<SVGGElement>('.chef__pupil');
          if (!pupil) continue;
          const e = center(eye);
          const [ox, oy] = pt ? gaze(pt.x - e.x, pt.y - e.y) : [0, 0];
          pupil.style.transform = `translate(${ox}px, ${oy}px)`;
        }
      }
    };
    const redraw = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const evaluate = () => {
      const f = focusedField(host);
      field = f.input;
      setMood(
        moodOf({
          field: f.kind,
          pin: !!host.querySelector('.pinpad__dot.is-on'),
          oops: oopsUntil > Date.now(),
        }),
      );
      redraw();
    };

    // Erro novo (quadro vermelho, PIN ou código que balança): ficam tristes um pouco.
    let errors = new Set(host.querySelectorAll(ERROR_SEL));
    const watchErrors = () => {
      const now = new Set(host.querySelectorAll(ERROR_SEL));
      for (const e of now)
        if (!errors.has(e)) {
          oopsUntil = Date.now() + 1800;
          later(evaluate, 1850);
          break;
        }
      errors = now;
    };
    const observer = new MutationObserver(() => {
      watchErrors();
      evaluate();
    });
    observer.observe(host, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'type'],
    });

    const onFocus = () => later(evaluate, 0);
    const onType = () => redraw();
    const onSubmit = () => {
      lookAtButton = Date.now() + 1200;
      svg.removeAttribute('data-ring');
      void svg.getBoundingClientRect(); // reinicia a animação do sino
      svg.setAttribute('data-ring', '');
      later(() => svg.removeAttribute('data-ring'), 900);
      later(redraw, 1250);
      redraw();
    };
    const onPointer = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY, t: Date.now() };
      if (mood === 'idle') redraw();
    };
    host.addEventListener('focusin', onFocus);
    host.addEventListener('focusout', onFocus);
    host.addEventListener('input', onType);
    host.addEventListener('keyup', onType);
    host.addEventListener('click', onFocus);
    host.addEventListener('submit', onSubmit, true);
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('resize', redraw);

    // Parados e sem mouse: olham em volta de vez em quando (o formulário, a pessoa, os lados).
    const look = window.setInterval(() => {
      if (mood !== 'idle' || (pointer && Date.now() - pointer.t < 4000)) return;
      const r = host.getBoundingClientRect();
      const spots: (Point | null)[] = [
        null,
        { x: r.left + r.width * 0.22, y: r.top + r.height * 0.5 },
        { x: r.left + r.width * 0.75, y: r.top - 200 },
        { x: r.right + 300, y: r.top + r.height * 0.6 },
        { x: r.left + r.width * 0.25, y: r.top + r.height * 0.75 },
      ];
      glance = spots[Math.floor(Math.random() * spots.length)] ?? null;
      redraw();
    }, 2800);

    evaluate();
    return () => {
      observer.disconnect();
      host.removeEventListener('focusin', onFocus);
      host.removeEventListener('focusout', onFocus);
      host.removeEventListener('input', onType);
      host.removeEventListener('keyup', onType);
      host.removeEventListener('click', onFocus);
      host.removeEventListener('submit', onSubmit, true);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('resize', redraw);
      window.clearInterval(look);
      for (const t of timers) window.clearTimeout(t);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [root]);

  return (
    <svg
      ref={svgRef}
      className="ck"
      viewBox="0 0 680 620"
      preserveAspectRatio="xMidYMax meet"
      data-mood="idle"
      aria-hidden
      focusable="false"
    >
      <defs>
        <clipPath id={ids.eye} clipPathUnits="userSpaceOnUse">
          <ellipse rx="15" ry="17" />
        </clipPath>
        <filter id={ids.glow} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <pattern id={`${ids.arms}-tile`} width="36" height="36" patternUnits="userSpaceOnUse">
          <rect width="36" height="36" className="ck-tile" />
          <path d="M0 0.5H36M0.5 0V36" className="ck-tile-line" />
        </pattern>
      </defs>

      {/* Parede de azulejos e o friso */}
      <rect x="-2400" y="214" width="5480" height="290" fill={`url(#${ids.arms}-tile)`} />
      <rect x="-2400" y="206" width="5480" height="10" className="ck-trim" />

      {/* Placa de neon (chapéu de cozinheiro) */}
      <g className="ck-neon" transform="translate(340 92)">
        <path
          d="M-30 24h60v14h-60zM-30 24c-22-2-26-30-6-36 2-18 24-24 36-10 12-14 34-8 36 10 20 6 16 34-6 36"
          className="ck-neon__glow"
          filter={`url(#${ids.glow})`}
        />
        <path
          d="M-30 24h60v14h-60zM-30 24c-22-2-26-30-6-36 2-18 24-24 36-10 12-14 34-8 36 10 20 6 16 34-6 36"
          className="ck-neon__tube"
        />
      </g>

      <Lamp x={70} glow={ids.glow} delay="0s" />
      <Lamp x={610} glow={ids.glow} delay="-2.3s" />

      <Chef id="bia" x={150} y={356} s={0.78} eye={ids.eye} />
      <Chef id="ze" x={530} y={340} s={0.86} eye={ids.eye} />
      <Chef id="leo" x={340} y={330} s={1} eye={ids.eye} />

      {/* Balcão: tampo e frente (passam das bordas do desenho para fechar o painel) */}
      <rect x="-2400" y="494" width="5480" height="30" className="ck-top" />
      <rect x="-2400" y="494" width="5480" height="5" className="ck-top-hi" />
      <rect x="-2400" y="524" width="5480" height="700" className="ck-front" />
      <rect x="-2400" y="524" width="5480" height="12" className="ck-front-shade" />
      <path
        d="M-60 536v700M100 536v700M260 536v700M420 536v700M580 536v700M740 536v700"
        className="ck-front-line"
      />

      {/* Mãos que tampam os olhos: saem de trás do balcão */}
      <g className="ck-arms">
        <Arms id="bia" x={150} y={356} s={0.78} />
        <Arms id="ze" x={530} y={340} s={0.86} />
        <Arms id="leo" x={340} y={330} s={1} />
      </g>

      <Plant x={18} />
      <Mug x={86} />
      <Bell x={622} />
    </svg>
  );
}

/** Luminária pendurada, com a luz e um balanço lento. */
function Lamp({ x, glow, delay }: { x: number; glow: string; delay: string }) {
  return (
    <g transform={`translate(${x} -700)`}>
      <g className="ck-lamp" style={{ animationDelay: delay } as CSSProperties}>
        <path d="M0 0V772" className="ck-cable" />
        <path d="M-34 798 L-120 1110 L120 1110 L34 798Z" className="ck-beam" />
        <circle cy="800" r="26" className="ck-bulb-glow" filter={`url(#${glow})`} />
        <path
          d="M-8 768h16l4 8c26 4 40 18 42 30H-46c2-12 16-26 42-30z"
          className="ck-shade"
          transform="translate(0 -8)"
        />
        <path d="M-46 798h92" className="ck-shade-rim" />
        <ellipse cy="800" rx="15" ry="7" className="ck-bulb" />
      </g>
    </g>
  );
}

type ChefId = 'bia' | 'leo' | 'ze';

/** Um cozinheiro, desenhado com o centro da cabeça em (0, 0). */
function Chef({ id, x, y, s, eye }: { id: ChefId; x: number; y: number; s: number; eye: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className={`chef chef--${id}`} data-chef={id}>
        <g className="chef__bob">
          <Body id={id} />
          {/* A cabeça gira em volta do pescoço */}
          <g transform="translate(0 60)">
            <g className="chef__turn">
              <g transform="translate(0 -60)">
                <g className="chef__shake">
                  <Head id={id} eye={eye} />
                </g>
              </g>
            </g>
          </g>
        </g>
      </g>
    </g>
  );
}

function Body({ id }: { id: ChefId }) {
  return (
    <g>
      {/* Dólmã */}
      <path d="M-120 260V172c0-50 34-76 86-82h68c52 6 86 32 86 82v88z" className="ck-white" />
      <path d="M72 100c30 12 48 38 48 72v88H86c4-62 0-112-14-160z" className="ck-white-2" />
      <path d="M-74 112c-8 30-10 80-6 148" className="ck-seam" />
      <path d="M-6 106c16 36 30 90 34 154" className="ck-seam" />
      {[150, 192, 234].map((cy) => (
        <g key={cy}>
          <circle cx={-34} cy={cy} r="5" className="ck-button" />
          <circle cx={56} cy={cy + 2} r="5" className="ck-button" />
        </g>
      ))}
      {id === 'ze' && <path d="M60 132h22v10H60z" className="ck-pocket" />}
      {/* Pescoço e lenço na cor da loja */}
      <rect x="-22" y="52" width="44" height="50" rx="14" className="ck-skin" />
      <path d="M-22 70c14 10 30 10 44 0v14c-14 8-30 8-44 0z" className="ck-skin-2" />
      <path d="M-42 92q42 22 84 0l-4-14q-38 18-76 0z" className="ck-white" />
      <path d="M-40 84q40 22 80 0l2 12q-42 26-84 0z" className="ck-scarf" />
      <path d="M-6 104l-26 48 26-10z" className="ck-scarf-2" />
      <path d="M6 104l24 50-26-12z" className="ck-scarf" />
      <ellipse cy="104" rx="14" ry="11" className="ck-scarf" />
      <ellipse cx="-4" cy="100" rx="5" ry="3" className="ck-shine" />
    </g>
  );
}

function Head({ id, eye }: { id: ChefId; eye: string }) {
  return (
    <g>
      {/* Orelhas */}
      {[-1, 1].map((k) => (
        <g key={k} transform={`translate(${k * 70} 14)`}>
          <ellipse rx="13" ry="17" className="ck-skin" />
          <ellipse rx="7" ry="10" className="ck-skin-2" />
        </g>
      ))}
      {id === 'bia' && <BiaCurls />}
      {/* Rosto */}
      <ellipse cy="6" rx="72" ry="68" className="ck-skin" data-head="" />
      <path d="M50-34c26 30 24 80-18 106 36-30 40-70 18-106z" className="ck-skin-2 ck-soft" />
      <HairFront id={id} />
      <path d="M-62-38q62-12 124 0l-2 9q-60-11-120 0z" className="ck-skin-2 ck-soft" />
      <Hat id={id} />
      {/* Sobrancelhas (sobem quando estão olhando, caem no erro) */}
      <g transform="translate(-26 -30)">
        <path d="M-12 3q12-9 24-1" className="chef__brow chef__brow--l" />
      </g>
      <g transform="translate(26 -30)">
        <path d="M-12 2q12-8 24 1" className="chef__brow chef__brow--r" />
      </g>
      {/* Olhos */}
      {[-1, 1].map((k) => (
        <g key={k} transform={`translate(${k * 26} 2)`}>
          <g className={`chef__blink${id === 'leo' && k === -1 ? ' chef__blink--wink' : ''}`}>
            <ellipse rx="15" ry="17" className="ck-eye" data-eye="" />
            {id === 'bia' && (
              <path
                d={k < 0 ? 'M-13-10l-7-6M-8-15l-4-7' : 'M13-10l7-6M8-15l4-7'}
                className="ck-lash"
              />
            )}
            <g clipPath={`url(#${eye})`}>
              <g className="chef__pupil">
                <circle r="9.5" className="ck-pupil" />
                <circle cx="3" cy="-4" r="3.2" className="ck-glint" />
                <circle cx="-3" cy="3" r="1.4" className="ck-glint" />
              </g>
            </g>
          </g>
        </g>
      ))}
      {id === 'ze' && <path d="M-50-4l-8-4M-50 4l-9 2M50-4l8-4M50 4l9 2" className="ck-wrinkle" />}
      {/* Bochechas e nariz */}
      <ellipse cx="-46" cy="30" rx="13" ry="8" className="ck-blush" />
      <ellipse cx="46" cy="30" rx="13" ry="8" className="ck-blush" />
      {id === 'bia' && (
        <path
          d="M-52 24h.01M-44 28h.01M-50 32h.01M44 28h.01M52 24h.01M50 32h.01"
          className="ck-freckles"
        />
      )}
      <ellipse
        cy={id === 'ze' ? 22 : 24}
        rx={id === 'ze' ? 13 : 9}
        ry={id === 'ze' ? 10 : 7}
        className="ck-nose"
      />
      <ellipse cx="-3" cy={id === 'ze' ? 18 : 21} rx="3.5" ry="2" className="ck-shine" />
      {/* Boca: uma por pose */}
      <g transform={`translate(0 ${id === 'ze' ? 48 : 42})`}>
        <g className="chef__mouth m-smile">
          <path d="M-18 0q18 22 36 0q-18 8-36 0z" className="ck-mouth" />
          <path d="M-8 10q8-4 16 0q-8 5-16 0z" className="ck-tongue" />
        </g>
        <g className="chef__mouth m-o">
          <ellipse cy="5" rx="7" ry="9" className="ck-mouth" />
        </g>
        <g className="chef__mouth m-grin">
          <path d="M-20 2q20 16 40 0" className="ck-lip" />
        </g>
        <g className="chef__mouth m-sad">
          <path d="M-14 12q14-10 28 0" className="ck-lip" />
        </g>
      </g>
      {id === 'ze' && (
        <g transform="translate(0 36)">
          <g className="chef__stache">
            <path
              d="M0-6c-10-4-24-4-36 4-12 8-20 6-24-2 2 16 20 22 36 14 10-4 18-8 24-8s14 4 24 8c16 8 34 2 36-14-4 8-12 10-24 2C24-10 10-10 0-6z"
              className="ck-stache"
            />
          </g>
        </g>
      )}
      {id === 'ze' && <path d="M-24 82q24 12 48 0" className="ck-chin" />}
      {/* Gota de suor no erro */}
      <path d="M62-20c6 8 8 13 4 16s-10 0-8-6z" className="ck-sweat" />
    </g>
  );
}

function BiaCurls() {
  const curls = [
    [-78, -6, 22],
    [-86, 26, 21],
    [-78, 58, 19],
    [-62, 80, 15],
    [78, -6, 22],
    [86, 26, 21],
    [78, 58, 19],
    [62, 80, 15],
  ];
  return (
    <g className="chef__curls">
      {curls.map(([cx, cy, r]) => (
        <circle key={`${cx}${cy}`} cx={cx} cy={cy} r={r} className="ck-hair" />
      ))}
      {curls.map(([cx, cy, r]) => (
        <path
          key={`l${cx}${cy}`}
          d={`M${cx! - r! * 0.4} ${cy! - r! * 0.2}q${r! * 0.4} ${-r! * 0.5} ${r! * 0.7} 0`}
          className="ck-hair-line"
        />
      ))}
    </g>
  );
}

function HairFront({ id }: { id: ChefId }) {
  if (id === 'bia')
    return (
      <g>
        <path
          d="M-68-40c14 20 34 22 46 4 10 18 32 20 44 2 12 18 30 16 46-6v-12H-68z"
          className="ck-hair"
        />
        <g transform="translate(52 -38) rotate(-12)">
          <circle cx="-7" r="7" className="ck-scarf" />
          <circle cx="7" r="7" className="ck-scarf" />
          <circle r="4.5" className="ck-scarf-2" />
        </g>
      </g>
    );
  if (id === 'leo')
    return (
      <g>
        <path
          d="M-68-36c26-12 110-12 136 0-6 12-30 8-46 6-10 8-26 6-34-2-18 6-40 8-56-4z"
          className="ck-hair"
        />
        <path
          d="M-66-36c-6 18-4 34 2 42 0-16 2-28 8-38zM66-36c6 18 4 34-2 42 0-16-2-28-8-38z"
          className="ck-hair"
        />
      </g>
    );
  return (
    <g>
      <path
        d="M-68-36c-6 22-4 40 4 50 0-18 2-34 10-46zM68-36c6 22 4 40-4 50 0-18-2-34-10-46z"
        className="ck-gray"
      />
      <path d="M-62-30c-2 10-1 20 2 28M62-30c2 10 1 20-2 28" className="ck-hair-line" />
    </g>
  );
}

/** Touca de cozinheiro: a do Seu Zé é a mais alta, a da Bia a mais baixa. */
function Hat({ id }: { id: ChefId }) {
  const tall = id === 'ze' ? 1.18 : id === 'bia' ? 0.9 : 1;
  return (
    <g className="chef__hat">
      <g transform={`translate(0 -66) scale(1 ${tall}) translate(0 66)`}>
        <path
          d="M-58-60c-34-4-42-60-4-68 2-34 44-46 62-24 18-22 60-10 62 24 38 8 30 64-4 68z"
          className="ck-white"
        />
        <path d="M32-72c28-4 42-26 36-46 18 12 16 48-10 58z" className="ck-white-2" />
        <path
          d="M-30-66c-4-24 0-44-6-56M0-66c-2-30 2-54 0-74M30-66c4-24 0-44 6-56"
          className="ck-pleat"
        />
      </g>
      <path d="M-64-68q64-14 128 0l2 32q-66-12-132 0z" className="ck-white" />
      <path d="M-66-40q66-12 132 0v4q-66-12-132 0z" className="ck-white-2" />
    </g>
  );
}

/**
 * Braços de um cozinheiro, desenhados na pose de tampar os olhos (mão em cima de cada olho). Em
 * pé, ficam atrás do balcão (o recorte esconde o que passa do tampo); a pose sai do CSS.
 */
function Arms({ id, x, y, s }: { id: ChefId; x: number; y: number; s: number }) {
  // Linha do tampo do balcão nas medidas do cozinheiro.
  const counter = (494 - y) / s;
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className={`chef-arms chef-arms--${id}`}>
        <g className="chef__bobarms">
          <svg x={-400} y={-400} width={800} height={400 + counter} overflow="hidden">
            <g transform="translate(400 400)">
              {[-1, 1].map((k) => (
                <g key={k} transform={`translate(${k * 26} 6)`}>
                  <g className={`chef__arm chef__arm--${k < 0 ? 'l' : 'r'}`}>
                    <Arm side={k} />
                  </g>
                </g>
              ))}
            </g>
          </svg>
        </g>
      </g>
    </g>
  );
}

/** Um braço com a mão em (0, 0): manga branca que desce, punho na cor da loja e a mão aberta. */
function Arm({ side }: { side: number }) {
  // A mão inclina um pouco para dentro; o polegar fica do lado do nariz.
  return (
    <g transform={`rotate(${side * -10})`}>
      <path d="M-22 26h44l8 300h-60z" className="ck-white" />
      <path
        d={side < 0 ? 'M10 26h12l8 300H18z' : 'M-22 26h12l-8 300h-12z'}
        className="ck-white-2"
      />
      <rect x="-24" y="22" width="48" height="12" rx="5" className="ck-scarf" />
      {/* dedos */}
      {[
        [-22, -32, 34],
        [-11, -40, 42],
        [0, -38, 40],
        [11, -30, 32],
      ].map(([fx, fy, fh]) => (
        <rect
          key={fx}
          x={fx}
          y={fy}
          width="11"
          height={fh}
          rx="5.5"
          className="ck-skin ck-finger"
        />
      ))}
      {/* polegar por baixo da palma (só a ponta aparece, do lado do nariz) */}
      <rect
        x={side < 0 ? 10 : -22}
        y="-2"
        width="12"
        height="30"
        rx="6"
        className="ck-skin"
        transform={`rotate(${side < 0 ? -28 : 28} ${side < 0 ? 16 : -16} 22)`}
      />
      <rect x="-23" y="-8" width="46" height="34" rx="15" className="ck-skin" />
    </g>
  );
}

function Plant({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 494)`} className="ck-plant">
      <g className="ck-plant__leaves">
        <path d="M0-30c-24-18-30-44-18-60 16 10 22 34 18 60z" className="ck-leaf" />
        <path d="M2-30c10-28 30-44 50-40-2 20-24 36-50 40z" className="ck-leaf-2" />
        <path d="M0-30c-2-30 6-56 22-66 8 18 0 46-22 66z" className="ck-leaf" />
        <path d="M-2-30c-20-6-40-2-52 12 16 10 40 6 52-12z" className="ck-leaf-2" />
      </g>
      <path d="M-24-34h48l-6 34h-36z" className="ck-pot" />
      <rect x="-27" y="-38" width="54" height="9" rx="3" className="ck-pot-rim" />
    </g>
  );
}

function Mug({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 494)`}>
      <g className="ck-steam">
        <path d="M-8-44c-6-8 6-14 0-22s6-14 0-22" />
        <path d="M6-40c-6-8 6-14 0-22s6-14 0-22" />
      </g>
      <path d="M16-30c14-2 16 20 0 20" className="ck-mug-handle" />
      <path d="M-18-38h36v30a8 8 0 0 1-8 8h-20a8 8 0 0 1-8-8z" className="ck-mug" />
      <rect x="-18" y="-26" width="36" height="7" className="ck-white" />
      <path d="M-18-38h36" className="ck-mug-rim" />
    </g>
  );
}

/** Sino do balcão: toca quando a pessoa clica em Entrar. */
function Bell({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 494)`}>
      <g className="ck-bell">
        <path d="M-4-44h8v6h-8z" className="ck-bell-knob" />
        <circle cy="-46" r="5" className="ck-bell-knob" />
        <path d="M-30-6c0-22 14-34 30-34s30 12 30 34z" className="ck-bell-dome" />
        <path d="M-18-12c2-12 8-20 16-22" className="ck-bell-shine" />
      </g>
      <rect x="-38" y="-8" width="76" height="8" rx="4" className="ck-bell-base" />
      <g className="ck-ding">
        <path d="M-44-40l-10-8M-48-24h-12M44-40l10-8M48-24h12" />
      </g>
    </g>
  );
}
