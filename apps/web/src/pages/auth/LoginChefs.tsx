import { CSSProperties, RefObject, useEffect, useId, useRef } from 'react';
import { FINGERS, FINGER_BASE, runChefs } from './chef-engine';
import { CHEFS, ChefId, lashPath, lidPath, lowLidPath, mouthShape, browPath } from './chef-rig';
import './login-chefs.css';

/**
 * Cozinheiros do login (0.355, refeitos como desenho animado de verdade na 0.356, pedido do
 * David): no painel ao lado do login, três cozinheiros (Bia, Léo e Seu Zé) atrás do balcão, na
 * cor da loja e com contorno de desenho. Cada um é um boneco com esqueleto: braços que saem dos
 * ombros e dobram no cotovelo, pálpebras que fecham, boca que muda de forma, cabeça que estica e
 * amassa, chapéu, cachos e bigode com mola. O `chef-engine.ts` move tudo a cada quadro pela física
 * do `chef-rig.ts`; aqui fica só o desenho, com cada peça marcada por `data-part`.
 *
 * Eles acompanham o que se digita, tampam os olhos na senha e no PIN, espiam com a senha à
 * mostra, ficam tristes no erro e tocam o sino ao Entrar.
 */

export { moodOf, gaze } from './chef-rig';

export function LoginChefs({ root }: { root: RefObject<HTMLElement | null> }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/[^a-z0-9]/gi, '');
  const ids = { eye: `ck-eye-${uid}`, glow: `ck-glow-${uid}`, tile: `ck-tile-${uid}`, uid };

  useEffect(() => {
    const host = root.current;
    const svg = svgRef.current;
    if (!host || !svg) return;
    return runChefs(svg, host);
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
        <pattern id={ids.tile} width="36" height="36" patternUnits="userSpaceOnUse">
          <rect width="36" height="36" className="ck-tile" />
          <path d="M0 0.5H36M0.5 0V36" className="ck-tile-line" />
        </pattern>
      </defs>

      {/* Parede de azulejos e o friso */}
      <rect x="-2400" y="214" width="5480" height="290" fill={`url(#${ids.tile})`} />
      <rect x="-2400" y="206" width="5480" height="10" className="ck-trim" />

      {/* Placa de neon (chapéu de cozinheiro) */}
      <g className="ck-neon" transform="translate(340 92)">
        <path d={NEON} className="ck-neon__glow" filter={`url(#${ids.glow})`} />
        <path d={NEON} className="ck-neon__tube" />
      </g>

      <Lamp x={70} glow={ids.glow} delay="0s" />
      <Lamp x={610} glow={ids.glow} delay="-2.3s" />

      {CHEFS.map((c) => (
        <g key={c.id} transform={`translate(${c.x} ${c.y}) scale(${c.s})`}>
          <g className={`chef chef--${c.id}`} data-chef={c.id}>
            <g data-part="body">
              <Body id={c.id} />
            </g>
            <g data-part="head">
              <Head id={c.id} eye={ids.eye} mouth={`ck-mouth-${uid}-${c.id}`} />
            </g>
            <Arm side={-1} />
            <Arm side={1} />
          </g>
        </g>
      ))}

      {/* Balcão: tampo e frente (passam das bordas do desenho para fechar o painel) */}
      <rect x="-2400" y="494" width="5480" height="30" className="ck-top" />
      <rect x="-2400" y="494" width="5480" height="5" className="ck-top-hi" />
      <path d="M-2400 494H3080" className="ck-top-line" />
      <rect x="-2400" y="524" width="5480" height="700" className="ck-front" />
      <rect x="-2400" y="524" width="5480" height="12" className="ck-front-shade" />
      <path d="M-2400 524H3080" className="ck-top-line" />
      <path
        d="M-60 536v700M100 536v700M260 536v700M420 536v700M580 536v700M740 536v700"
        className="ck-front-line"
      />

      <Plant x={18} />
      <Mug x={86} />
      <Bell x={622} />
    </svg>
  );
}

const NEON =
  'M-30 24h60v14h-60zM-30 24c-22-2-26-30-6-36 2-18 24-24 36-10 12-14 34-8 36 10 20 6 16 34-6 36';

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
          className="ck-shade ck-o"
          transform="translate(0 -8)"
        />
        <ellipse cy="800" rx="15" ry="7" className="ck-bulb" />
      </g>
    </g>
  );
}

/** Dólmã, pescoço e o lenço na cor da loja. */
function Body({ id }: { id: ChefId }) {
  return (
    <g>
      <path d="M-120 260V172c0-50 34-76 86-82h68c52 6 86 32 86 82v88z" className="ck-white ck-o" />
      <path d="M72 100c30 12 48 38 48 72v88H86c4-62 0-112-14-160z" className="ck-white-2" />
      <path d="M-74 112c-8 30-10 80-6 148" className="ck-seam" />
      <path d="M-6 106c16 36 30 90 34 154" className="ck-seam" />
      {[150, 192, 234].map((cy) => (
        <g key={cy}>
          <circle cx={-34} cy={cy} r="5" className="ck-button" />
          <circle cx={56} cy={cy + 2} r="5" className="ck-button" />
        </g>
      ))}
      {id === 'ze' && <path d="M60 132h22v10H60z" className="ck-pocket ck-o-thin" />}
      <rect x="-22" y="52" width="44" height="50" rx="14" className="ck-skin ck-o" />
      <path d="M-22 66c14 12 30 12 44 0v16c-14 8-30 8-44 0z" className="ck-skin-2" />
      <path d="M-42 92q42 22 84 0l-4-14q-38 18-76 0z" className="ck-white ck-o" />
      <path d="M-40 84q40 22 80 0l2 12q-42 26-84 0z" className="ck-scarf ck-o" />
      <path d="M-6 104l-26 48 26-10z" className="ck-scarf-2 ck-o" />
      <path d="M6 104l24 50-26-12z" className="ck-scarf ck-o" />
      <ellipse cy="104" rx="14" ry="11" className="ck-scarf ck-o" />
      <ellipse cx="-4" cy="100" rx="5" ry="3" className="ck-shine" />
    </g>
  );
}

/**
 * Cabeça com o centro em (0, 0). Peças em camadas para a virada desenhada: o fundo (orelhas,
 * cachos) desliza ao contrário, o cabelo e o chapéu um pouco e o rosto (`face`) mais que tudo.
 */
function Head({ id, eye, mouth }: { id: ChefId; eye: string; mouth: string }) {
  const m = mouthShape(id === 'ze' ? 0.5 : 0.6, 0.12, 0);
  return (
    <g>
      <g data-part="back">
        {[-1, 1].map((k) => (
          <g key={k} transform={`translate(${k * 70} 14)`}>
            <ellipse rx="13" ry="17" className="ck-skin ck-o" />
            <path d={k < 0 ? 'M3-8c-6 4-6 12 0 16' : 'M-3-8c6 4 6 12 0 16'} className="ck-crease" />
          </g>
        ))}
        {id === 'bia' && (
          <g data-part="curls">
            <BiaCurls />
          </g>
        )}
      </g>
      <ellipse cy="6" rx="72" ry="68" className="ck-skin ck-o" />
      <path d="M50-34c26 30 24 80-18 106 36-30 40-70 18-106z" className="ck-skin-2 ck-soft" />
      <g data-part="hair">
        <HairFront id={id} />
      </g>
      <g data-part="hat">
        <Hat id={id} />
      </g>

      <g data-part="face">
        {[-1, 1].map((k) => (
          <Eye key={k} side={k} clip={eye} lashes={id === 'bia'} />
        ))}
        {id === 'ze' && <path d="M-50-4l-8-4M-50 4l-9 2M50-4l8-4M50 4l9 2" className="ck-crease" />}
        <g data-part="blush">
          <ellipse cx="-46" cy="30" rx="13" ry="8" className="ck-blush" />
          <ellipse cx="46" cy="30" rx="13" ry="8" className="ck-blush" />
        </g>
        {id === 'bia' && (
          <path
            d="M-52 24h.01M-44 28h.01M-50 32h.01M44 28h.01M52 24h.01M50 32h.01"
            className="ck-freckles"
          />
        )}
        <g data-part="nose">
          <ellipse
            cy={id === 'ze' ? 22 : 24}
            rx={id === 'ze' ? 13 : 9}
            ry={id === 'ze' ? 10 : 7}
            className="ck-nose ck-o-thin"
          />
          <ellipse cx="-3" cy={id === 'ze' ? 18 : 21} rx="3.5" ry="2" className="ck-shine" />
        </g>
        {/* Boca: uma forma só, que muda (sorriso, "o", risada, tristeza) */}
        <g transform={`translate(0 ${id === 'ze' ? 50 : 44})`}>
          <clipPath id={mouth}>
            <path data-part="mclip" d={m.d} />
          </clipPath>
          <path data-part="mouth" d={m.d} className="ck-mouth" />
          <g clipPath={`url(#${mouth})`}>
            <rect
              data-part="teeth"
              x="-14"
              y="-6"
              width="28"
              height="6"
              className="ck-teeth"
              opacity="0"
            />
            <ellipse data-part="tongue" cy="4" rx="7" ry="3" className="ck-tongue" opacity="0" />
          </g>
          <path data-part="mline" d={m.d} className="ck-mouth-line" />
        </g>
        {id === 'ze' && (
          <g transform="translate(0 38)">
            <g data-part="stache">
              <path
                d="M0-6c-10-4-24-4-36 4-12 8-20 6-24-2 2 16 20 22 36 14 10-4 18-8 24-8s14 4 24 8c16 8 34 2 36-14-4 8-12 10-24 2C24-10 10-10 0-6z"
                className="ck-stache ck-o"
              />
            </g>
          </g>
        )}
        {id === 'ze' && <path d="M-24 84q24 12 48 0" className="ck-crease" />}
        <path data-part="brow-l" d={browPath(-1, 0, 0)} className="chef__brow" />
        <path data-part="brow-r" d={browPath(1, 0, 0)} className="chef__brow" />
        <g transform="translate(62 -20)">
          <path
            data-part="sweat"
            d="M0 0c6 8 8 13 4 16s-10 0-8-6z"
            className="ck-sweat ck-o-thin"
            opacity="0"
          />
        </g>
      </g>
    </g>
  );
}

/** Olho: branco, pupila (anda), pálpebra de cima e de baixo (recortadas pelo olho) e o contorno. */
function Eye({ side, clip, lashes }: { side: number; clip: string; lashes: boolean }) {
  const k = side < 0 ? 'l' : 'r';
  return (
    <g transform={`translate(${side * 26} 2)`}>
      <g data-part={`eye-${k}`}>
        <ellipse rx="15" ry="17" className="ck-eye" />
        <g clipPath={`url(#${clip})`}>
          <g data-part={`pupil-${k}`}>
            <circle r="9.5" className="ck-pupil" />
            <circle cx="3" cy="-4" r="3.2" className="ck-glint" />
            <circle cx="-3" cy="3" r="1.4" className="ck-glint" />
          </g>
          <path data-part={`low-${k}`} d={lowLidPath(0.25)} className="ck-lid" />
          <path data-part={`lid-${k}`} d={lidPath(0)} className="ck-lid" />
          <path data-part={`lash-${k}`} d={lashPath(0)} className="ck-lash" opacity="0" />
        </g>
        <ellipse rx="15" ry="17" className="ck-eye-line" />
        {lashes && (
          <path
            d={side < 0 ? 'M-12-11l-7-5M-6-15l-3-7' : 'M12-11l7-5M6-15l3-7'}
            className="ck-lash"
          />
        )}
      </g>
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
  ] as const;
  return (
    <g>
      {curls.map(([cx, cy, r]) => (
        <circle key={`${cx}${cy}`} cx={cx} cy={cy} r={r} className="ck-hair ck-o" />
      ))}
      {curls.map(([cx, cy, r]) => (
        <path
          key={`l${cx}${cy}`}
          d={`M${cx - r * 0.4} ${cy - r * 0.2}q${r * 0.4} ${-r * 0.5} ${r * 0.7} 0`}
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
          className="ck-hair ck-o"
        />
        <g transform="translate(52 -38) rotate(-12)">
          <circle cx="-7" r="7" className="ck-scarf ck-o-thin" />
          <circle cx="7" r="7" className="ck-scarf ck-o-thin" />
          <circle r="4.5" className="ck-scarf-2 ck-o-thin" />
        </g>
      </g>
    );
  if (id === 'leo')
    return (
      <g>
        <path
          d="M-68-36c26-12 110-12 136 0-6 12-30 8-46 6-10 8-26 6-34-2-18 6-40 8-56-4z"
          className="ck-hair ck-o"
        />
        <path
          d="M-66-36c-6 18-4 34 2 42 0-16 2-28 8-38zM66-36c6 18 4 34-2 42 0-16-2-28-8-38z"
          className="ck-hair ck-o"
        />
      </g>
    );
  return (
    <g>
      <path
        d="M-68-36c-6 22-4 40 4 50 0-18 2-34 10-46zM68-36c6 22 4 40-4 50 0-18-2-34-10-46z"
        className="ck-gray ck-o"
      />
      <path d="M-62-30c-2 10-1 20 2 28M62-30c2 10 1 20-2 28" className="ck-hair-line" />
    </g>
  );
}

/** Touca de cozinheiro: a do Seu Zé é a mais alta, a da Bia a mais baixa. */
function Hat({ id }: { id: ChefId }) {
  const tall = id === 'ze' ? 1.18 : id === 'bia' ? 0.9 : 1;
  return (
    <g>
      <g transform={`translate(0 -66) scale(1 ${tall}) translate(0 66)`}>
        <path
          d="M-58-60c-34-4-42-60-4-68 2-34 44-46 62-24 18-22 60-10 62 24 38 8 30 64-4 68z"
          className="ck-white ck-o"
        />
        <path d="M32-72c28-4 42-26 36-46 18 12 16 48-10 58z" className="ck-white-2" />
        <path
          d="M-30-66c-4-24 0-44-6-56M0-66c-2-30 2-54 0-74M30-66c4-24 0-44 6-56"
          className="ck-pleat"
        />
      </g>
      <path d="M-64-68q64-14 128 0l2 32q-66-12-132 0z" className="ck-white ck-o" />
      <path d="M-64-44q64-12 128 0l1 6q-65-12-130 0z" className="ck-white-2" />
    </g>
  );
}

/**
 * Braço: manga branca do ombro ao punho passando pelo cotovelo (o motor escreve o caminho), punho
 * na cor da loja e a mão com os dedos (que abrem para espiar). A mão é desenhada com o punho em
 * (0, 0) e os dedos para cima; o polegar fica do lado de fora.
 */
function Arm({ side }: { side: number }) {
  return (
    <g data-part={`arm-${side < 0 ? 'l' : 'r'}`}>
      <path data-a="ink" className="ck-arm-ink" />
      <path data-a="sleeve" className="ck-arm" />
      <path data-a="cuff-ink" className="ck-cuff-ink" />
      <path data-a="cuff" className="ck-cuff" />
      <g data-a="hand">
        <rect
          x="6"
          y="-28"
          width="12"
          height="27"
          rx="6"
          className="ck-skin ck-o-hand"
          transform="rotate(40 12 -6)"
        />
        {FINGERS.map((f, i) => (
          <g key={i} data-f={i}>
            <rect
              x={f.x - 5}
              y={FINGER_BASE - f.len}
              width="10"
              height={f.len + 8}
              rx="5"
              className="ck-skin ck-o-hand"
            />
          </g>
        ))}
        <rect x="-19" y="-36" width="38" height="38" rx="15" className="ck-skin ck-o-hand" />
        <path d="M-12-6q12 6 24 0" className="ck-crease" />
      </g>
    </g>
  );
}

function Plant({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 494)`} className="ck-plant">
      <g className="ck-plant__leaves">
        <path d="M0-30c-24-18-30-44-18-60 16 10 22 34 18 60z" className="ck-leaf ck-o-thin" />
        <path d="M2-30c10-28 30-44 50-40-2 20-24 36-50 40z" className="ck-leaf-2 ck-o-thin" />
        <path d="M0-30c-2-30 6-56 22-66 8 18 0 46-22 66z" className="ck-leaf ck-o-thin" />
        <path d="M-2-30c-20-6-40-2-52 12 16 10 40 6 52-12z" className="ck-leaf-2 ck-o-thin" />
      </g>
      <path d="M-24-34h48l-6 34h-36z" className="ck-pot ck-o" />
      <rect x="-27" y="-38" width="54" height="9" rx="3" className="ck-pot-rim ck-o" />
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
      <path d="M-18-38h36v30a8 8 0 0 1-8 8h-20a8 8 0 0 1-8-8z" className="ck-mug ck-o" />
      <rect x="-18" y="-26" width="36" height="7" className="ck-white" />
    </g>
  );
}

/** Sino do balcão: toca quando a pessoa clica em Entrar. */
function Bell({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 494)`}>
      <g className="ck-bell">
        <path d="M-4-44h8v6h-8z" className="ck-bell-knob ck-o-thin" />
        <circle cy="-46" r="5" className="ck-bell-knob ck-o-thin" />
        <path d="M-30-6c0-22 14-34 30-34s30 12 30 34z" className="ck-bell-dome ck-o" />
        <path d="M-18-12c2-12 8-20 16-22" className="ck-bell-shine" />
      </g>
      <rect x="-38" y="-8" width="76" height="8" rx="4" className="ck-bell-base ck-o" />
      <g className="ck-ding">
        <path d="M-44-40l-10-8M-48-24h-12M44-40l10-8M48-24h12" />
      </g>
    </g>
  );
}
