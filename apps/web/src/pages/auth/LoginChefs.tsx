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
  const ids = {
    eye: `ck-eye-${uid}`,
    glow: `ck-glow-${uid}`,
    tile: `ck-tile-${uid}`,
    border: `ck-border-${uid}`,
    soft: `ck-soft-${uid}`,
    face: `ck-face-${uid}`,
    light: `ck-light-${uid}`,
    marble: `ck-marble-${uid}`,
    uid,
  };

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
        <filter id={ids.soft} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="12" />
        </filter>
        {/* Rosto: o mesmo recorte para os três (sombra da touca e o brilho ficam dentro dele). */}
        <clipPath id={ids.face} clipPathUnits="userSpaceOnUse">
          <ellipse cy="6" rx="72" ry="68" />
        </clipPath>
        <radialGradient id={ids.light}>
          <stop offset="0" stopColor="#fff6dc" stopOpacity="0.5" />
          <stop offset="1" stopColor="#fff6dc" stopOpacity="0" />
        </radialGradient>
        {/* Azulejo com rejunte e um brilho no canto, como cerâmica de verdade. */}
        <pattern id={ids.tile} width="36" height="36" patternUnits="userSpaceOnUse">
          <rect width="36" height="36" className="ck-tile" />
          <path d="M0 0.5H36M0.5 0V36" className="ck-tile-line" />
          <path d="M6 12q1-5 6-6" className="ck-tile-shine" />
          <path d="M4 34.5H35.5V4" className="ck-tile-shade" />
        </pattern>
        {/* Faixa decorada embaixo do friso e atrás do balcão. */}
        <pattern id={ids.border} width="28" height="20" patternUnits="userSpaceOnUse">
          <rect width="28" height="20" className="ck-border" />
          <path d="M14 3l7 7-7 7-7-7z" className="ck-border-gem" />
          <path d="M0 0.5H28M0 19.5H28M0.5 0V20" className="ck-tile-line" />
        </pattern>
        {/* Tampo de pedra: pintinhas claras e escuras. */}
        <pattern id={ids.marble} width="46" height="30" patternUnits="userSpaceOnUse">
          <circle cx="6" cy="8" r="1.3" className="ck-speck" />
          <circle cx="27" cy="20" r="1" className="ck-speck" />
          <circle cx="38" cy="6" r="1.5" className="ck-speck-2" />
          <circle cx="16" cy="25" r="1.1" className="ck-speck-2" />
          <path d="M20 4c6 2 10 6 18 6" className="ck-vein" />
        </pattern>
      </defs>

      {/* Parede de azulejos, o friso e as faixas decoradas */}
      <rect x="-2400" y="214" width="5480" height="290" fill={`url(#${ids.tile})`} />
      <rect x="-2400" y="214" width="5480" height="20" fill={`url(#${ids.border})`} />
      <rect x="-2400" y="466" width="5480" height="28" fill={`url(#${ids.border})`} />
      <rect x="-2400" y="206" width="5480" height="10" className="ck-trim" />
      <rect x="-2400" y="206" width="5480" height="2.5" className="ck-trim-hi" />
      <rect x="-2400" y="216" width="5480" height="5" className="ck-trim-shadow" />

      {/* Placa de neon (chapéu de cozinheiro) */}
      <g className="ck-neon" transform="translate(340 92)">
        <path d={NEON} className="ck-neon__glow" filter={`url(#${ids.glow})`} />
        <path d={NEON} className="ck-neon__tube" />
        <circle cx="-40" cy="-30" r="2.5" className="ck-screw" />
        <circle cx="40" cy="-30" r="2.5" className="ck-screw" />
      </g>

      <Board />
      <Shelf />

      <Lamp x={70} glow={ids.glow} light={ids.light} delay="0s" />
      <Lamp x={610} glow={ids.glow} light={ids.light} delay="-2.3s" />

      {/* Sombra suave de cada cozinheiro na parede (dá fundo à cena). */}
      {CHEFS.map((c) => (
        <ellipse
          key={`s-${c.id}`}
          cx={c.x + 10 * c.s}
          cy={c.y + 30 * c.s}
          rx={118 * c.s}
          ry={150 * c.s}
          className="ck-wall-shadow"
          filter={`url(#${ids.soft})`}
        />
      ))}

      {CHEFS.map((c) => (
        <g key={c.id} transform={`translate(${c.x} ${c.y}) scale(${c.s})`}>
          <g className={`chef chef--${c.id}`} data-chef={c.id}>
            <g data-part="body">
              <Body id={c.id} />
            </g>
            <g data-part="head">
              <Head id={c.id} eye={ids.eye} face={ids.face} mouth={`ck-mouth-${uid}-${c.id}`} />
            </g>
            <Arm side={-1} />
            <Arm side={1} />
          </g>
        </g>
      ))}

      {/* Balcão: tampo de pedra e frente com portas (passam das bordas para fechar o painel) */}
      <rect x="-2400" y="494" width="5480" height="30" className="ck-top" />
      <rect x="-2400" y="494" width="5480" height="30" fill={`url(#${ids.marble})`} />
      <rect x="-2400" y="494" width="5480" height="5" className="ck-top-hi" />
      <rect x="-2400" y="517" width="5480" height="7" className="ck-top-edge" />
      <path d="M-2400 494H3080" className="ck-top-line" />
      <rect x="-2400" y="524" width="5480" height="700" className="ck-front" />
      <rect x="-2400" y="524" width="5480" height="12" className="ck-front-shade" />
      <path d="M-2400 524H3080" className="ck-top-line" />
      <path
        d="M-60 536v700M100 536v700M260 536v700M420 536v700M580 536v700M740 536v700"
        className="ck-front-line"
      />
      {[-220, -60, 100, 260, 420, 580, 740].map((x) => (
        <g key={x} transform={`translate(${x} 0)`}>
          <rect x="16" y="552" width="128" height="180" rx="10" className="ck-door" />
          <path d="M26 553h108" className="ck-door-hi" />
          <rect x="62" y="566" width="36" height="7" rx="3.5" className="ck-handle ck-o-thin" />
        </g>
      ))}

      <Plant x={18} />
      <Mug x={86} />
      <Spike x={240} />
      <Shakers x={440} />
      <Bell x={622} />
    </svg>
  );
}

const NEON =
  'M-30 24h60v14h-60zM-30 24c-22-2-26-30-6-36 2-18 24-24 36-10 12-14 34-8 36 10 20 6 16 34-6 36';

/** Luminária pendurada, com a luz e um balanço lento. */
function Lamp({
  x,
  glow,
  light,
  delay,
}: {
  x: number;
  glow: string;
  light: string;
  delay: string;
}) {
  return (
    <g transform={`translate(${x} -700)`}>
      <g className="ck-lamp" style={{ animationDelay: delay } as CSSProperties}>
        {/* A luz que bate na parede, mais forte perto da luminária */}
        <ellipse cy="1010" rx="150" ry="190" fill={`url(#${light})`} />
        <path d="M0 0V772" className="ck-cable" />
        <path d="M-34 798 L-120 1110 L120 1110 L34 798Z" className="ck-beam" />
        <circle cy="800" r="26" className="ck-bulb-glow" filter={`url(#${glow})`} />
        <rect x="-5" y="752" width="10" height="12" rx="2" className="ck-socket ck-o-thin" />
        <path
          d="M-8 768h16l4 8c26 4 40 18 42 30H-46c2-12 16-26 42-30z"
          className="ck-shade ck-o"
          transform="translate(0 -8)"
        />
        <path d="M-30 788c6-8 14-12 22-14" className="ck-shade-hi" />
        <path d="M-44 796h88" className="ck-shade-rim" />
        <ellipse cy="800" rx="15" ry="7" className="ck-bulb" />
      </g>
    </g>
  );
}

/** Quadro do dia (giz) pendurado na parede, com um hambúrguer desenhado. */
function Board() {
  return (
    <g transform="translate(190 146)">
      <path d="M-34-40L0-62 34-40" className="ck-string" />
      <circle cy="-62" r="3" className="ck-screw" />
      <rect x="-54" y="-42" width="108" height="84" rx="7" className="ck-wood ck-o" />
      <rect x="-46" y="-34" width="92" height="68" rx="3" className="ck-chalkboard" />
      <path d="M-46-20h92" className="ck-board-hi" />
      <g className="ck-chalk">
        <path d="M-36-22c6-3 10 3 16 0s10 3 16 0" />
        <path d="M-36-8c5-2 9 2 14 0s9 2 14 0 9 2 12 0" />
        <path d="M-36 6c5-2 9 2 14 0s9 2 12 0" />
        <path d="M-36 20h22" />
        {/* hambúrguer de giz */}
        <path d="M14 0c0-12 28-12 28 0z" />
        <path d="M13 6h30M14 12c0 4 28 4 28 0" />
        <path d="M18-4h.01M26-6h.01M34-4h.01" />
        <path d="M40-24l2 4 4 1-3 3 1 4-4-2-4 2 1-4-3-3 4-1z" />
      </g>
      <rect x="-30" y="34" width="20" height="5" rx="2" className="ck-chalk-stick" />
    </g>
  );
}

/** Prateleira com potes (macarrão, tempero e grãos) e uma panelinha. */
function Shelf() {
  return (
    <g transform="translate(496 174)">
      <path d="M-50 6v14l14-14M50 6v14l-14-14" className="ck-bracket" />
      {/* pote de macarrão */}
      <g transform="translate(-36 0)">
        <rect x="-13" y="-38" width="26" height="38" rx="7" className="ck-glass ck-o-thin" />
        <path d="M-8-26v20M-3-28v22M2-27v21M7-25v19" className="ck-pasta" />
        <rect x="-14" y="-44" width="28" height="8" rx="3" className="ck-lid ck-o-thin" />
        <path d="M-8-32v18" className="ck-glass-hi" />
      </g>
      {/* tempero vermelho */}
      <g transform="translate(-6 0)">
        <rect x="-9" y="-30" width="18" height="30" rx="5" className="ck-glass ck-o-thin" />
        <rect x="-7" y="-16" width="14" height="14" rx="3" className="ck-spice" />
        <rect x="-7" y="-36" width="14" height="7" rx="2" className="ck-cap ck-o-thin" />
        <path d="M-4-24v10" className="ck-glass-hi" />
      </g>
      {/* grãos */}
      <g transform="translate(20 0)">
        <rect x="-11" y="-26" width="22" height="26" rx="6" className="ck-glass ck-o-thin" />
        <rect x="-9" y="-14" width="18" height="12" rx="4" className="ck-beans" />
        <rect x="-12" y="-31" width="24" height="7" rx="3" className="ck-lid ck-o-thin" />
      </g>
      {/* panelinha de cobre */}
      <g transform="translate(43 0)">
        <path d="M-10-16h20v12a4 4 0 0 1-4 4h-12a4 4 0 0 1-4-4z" className="ck-copper ck-o-thin" />
        <path d="M10-12h8" className="ck-pan-handle" />
        <path d="M-6-12v6" className="ck-glass-hi" />
      </g>
      <rect x="-60" y="0" width="120" height="8" rx="2" className="ck-wood ck-o-thin" />
    </g>
  );
}

/** Dólmã, pescoço e o lenço na cor da loja. */
function Body({ id }: { id: ChefId }) {
  return (
    <g>
      <path d="M-120 260V172c0-50 34-76 86-82h68c52 6 86 32 86 82v88z" className="ck-white ck-o" />
      <path d="M72 100c30 12 48 38 48 72v88H86c4-62 0-112-14-160z" className="ck-white-2" />
      <path d="M-108 150c-6 30-8 70-6 110h14c-4-40-4-78 2-104z" className="ck-white-2 ck-soft" />
      {/* dobras do tecido perto das axilas */}
      <path d="M-92 128c6 18 8 36 6 54M92 128c-6 18-8 36-6 54" className="ck-seam" />
      <path d="M-74 112c-8 30-10 80-6 148" className="ck-seam" />
      <path d="M-6 106c16 36 30 90 34 154" className="ck-seam" />
      {/* vivo na cor da loja na aba do dólmã */}
      <path d="M0 108c16 36 30 90 34 152" className="ck-piping" />
      {[150, 192, 234].map((cy) => (
        <g key={cy}>
          <circle cx={-34} cy={cy} r="5.5" className="ck-button ck-o-btn" />
          <circle cx={-35.5} cy={cy - 1.6} r="1.7" className="ck-shine" />
          <circle cx={56} cy={cy + 2} r="5.5" className="ck-button ck-o-btn" />
          <circle cx={54.5} cy={cy + 0.4} r="1.7" className="ck-shine" />
        </g>
      ))}
      {/* bordado no peito: uma touquinha num selo da cor da loja */}
      <g transform="translate(-84 136)">
        <rect x="-15" y="-10" width="30" height="20" rx="6" className="ck-patch" />
        <rect x="-12.5" y="-7.5" width="25" height="15" rx="4.5" className="ck-stitch" />
        <path
          d="M-5 4h10V1c4 0 5-6 1-7-1-4-6-4-6-1-1-3-6-3-6 1-4 1-3 7 1 7z"
          className="ck-patch-hat"
        />
      </g>
      {id === 'ze' && <path d="M60 132h22v10H60z" className="ck-pocket ck-o-thin" />}
      {id === 'ze' && <path d="M66 132v-8M74 132v-12" className="ck-pen-line" />}
      {id === 'leo' && (
        <g>
          <rect x="64" y="112" width="5" height="22" rx="2.5" className="ck-pen ck-o-thin" />
          <rect x="74" y="116" width="5" height="18" rx="2.5" className="ck-pen-2 ck-o-thin" />
          <path d="M58 130h28v14c-9 4-19 4-28 0z" className="ck-white ck-o-thin" />
        </g>
      )}
      <rect x="-22" y="52" width="44" height="50" rx="14" className="ck-skin ck-o" />
      <path d="M-22 66c14 12 30 12 44 0v16c-14 8-30 8-44 0z" className="ck-skin-2" />
      <path d="M-42 92q42 22 84 0l-4-14q-38 18-76 0z" className="ck-white ck-o" />
      <path d="M-40 84q40 22 80 0l2 12q-42 26-84 0z" className="ck-scarf ck-o" />
      <path d="M-30 92q30 14 60 0" className="ck-scarf-fold" />
      <ellipse cy="116" rx="40" ry="9" className="ck-under-scarf" />
      <path d="M-6 104l-26 48 26-10z" className="ck-scarf-2 ck-o" />
      <path d="M6 104l24 50-26-12z" className="ck-scarf ck-o" />
      <path d="M8 112l14 30" className="ck-scarf-fold" />
      <ellipse cy="104" rx="14" ry="11" className="ck-scarf ck-o" />
      <path d="M-8 108q8 5 16 0" className="ck-scarf-fold" />
      <ellipse cx="-4" cy="100" rx="5" ry="3" className="ck-shine" />
    </g>
  );
}

/**
 * Cabeça com o centro em (0, 0). Peças em camadas para a virada desenhada: o fundo (orelhas,
 * cachos) desliza ao contrário, o cabelo e o chapéu um pouco e o rosto (`face`) mais que tudo.
 */
function Head({ id, eye, face, mouth }: { id: ChefId; eye: string; face: string; mouth: string }) {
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
      {/* Volume do rosto: brilho em cima à esquerda, sombra da touca na testa e do queixo. */}
      <g clipPath={`url(#${face})`}>
        <ellipse cx="-26" cy="-18" rx="38" ry="28" className="ck-face-hi" />
        <path d="M-80-40q80-16 160 0v16q-80-12-160 0z" className="ck-hat-shadow" />
        <path d="M-60 54q60 34 120 0v30h-120z" className="ck-chin-shade" />
      </g>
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
        {id === 'ze' && (
          <g className="ck-glasses">
            <circle cx="-26" cy="2" r="21" className="ck-lens" />
            <circle cx="26" cy="2" r="21" className="ck-lens" />
            <path d="M-36-12q4-5 10-6M16-12q4-5 10-6" className="ck-lens-glare" />
            <path d="M-6 0q6-6 12 0M-47-2l-21-6M47-2l21-6" className="ck-frame" />
          </g>
        )}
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
          {id !== 'ze' && <path d="M-4 28.5h.01M4 28.5h.01" className="ck-nostril" />}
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
            <circle r="10" className="ck-iris" />
            <path d="M-7 5a8.5 8.5 0 0 0 14 0" className="ck-iris-light" />
            <circle r="5.6" className="ck-pupil" />
            <circle cx="3.4" cy="-4" r="3.2" className="ck-glint" />
            <circle cx="-3.4" cy="3.6" r="1.4" className="ck-glint" />
          </g>
          <path data-part={`low-${k}`} d={lowLidPath(0.25)} className="ck-lid" />
          <path data-part={`lid-${k}`} d={lidPath(0)} className="ck-lid" />
          <path data-part={`lash-${k}`} d={lashPath(0)} className="ck-lash" opacity="0" />
        </g>
        <ellipse rx="15" ry="17" className="ck-eye-line" />
        <path d="M-14.5-4A15 17 0 0 1 14.5-4" className="ck-eye-top" />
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
      {curls.map(([cx, cy, r]) => (
        <path
          key={`h${cx}${cy}`}
          d={`M${cx - r * 0.55} ${cy - r * 0.05}q${r * 0.05} ${-r * 0.45} ${r * 0.45} ${-r * 0.55}`}
          className="ck-hair-hi"
        />
      ))}
    </g>
  );
}

/**
 * Topo da cabeça coberto de cabelo, embaixo da touca: se a touca balança, aparece cabelo e não a
 * cabeça careca com o contorno (0.374.1). Mesmo arco do rosto, sem traço na linha de baixo.
 */
function Scalp() {
  return (
    <g>
      <path d="M-56-37A72 68 0 0 1 56-37Z" className="ck-hair ck-scalp" />
      <path d="M-56-37A72 68 0 0 1 56-37" className="ck-scalp-line" />
    </g>
  );
}

function HairFront({ id }: { id: ChefId }) {
  return (
    <g>
      <Scalp />
      <HairShape id={id} />
    </g>
  );
}

function HairShape({ id }: { id: ChefId }) {
  if (id === 'bia')
    return (
      <g>
        <path
          d="M-68-40c14 20 34 22 46 4 10 18 32 20 44 2 12 18 30 16 46-6v-12H-68z"
          className="ck-hair ck-o"
        />
        <path
          d="M-56-40c6 8 14 12 22 10M-12-40c6 8 14 12 22 10M30-40c6 8 12 10 18 8"
          className="ck-hair-hi"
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
        <path d="M-40-36c10 2 18 4 24 10M4-38c10 0 20 2 28 8" className="ck-hair-hi" />
        <path d="M-60-30c-1 10 0 20 3 28M60-30c1 10 0 20-3 28" className="ck-hair-line" />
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
        <path d="M-54-78c-14-6-18-26-6-34 2 14 6 26 6 34z" className="ck-white-2 ck-soft" />
        <path
          d="M-30-66c-4-24 0-44-6-56M0-66c-2-30 2-54 0-74M30-66c4-24 0-44 6-56"
          className="ck-pleat"
        />
        {/* dobras entre os gomos e o brilho do tecido */}
        <path d="M-38-112c6 6 8 14 6 22M38-112c-6 6-8 14-6 22" className="ck-pleat" />
        <path d="M-40-118c4-10 14-16 24-16M8-140c8-4 18-2 24 6" className="ck-hat-hi" />
        <path d="M-60-66q60-10 120 0l-1 7q-59-9-118 0z" className="ck-hat-shade" />
      </g>
      <path d="M-64-68q64-14 128 0l2 32q-66-12-132 0z" className="ck-white ck-o" />
      <path d="M-64-44q64-12 128 0l1 6q-65-12-130 0z" className="ck-white-2" />
      {/* vivo da cor da loja na faixa e a costura */}
      <path d="M-63-56q63-13 126 0" className="ck-band-piping" />
      <path d="M-62-62q62-13 124 0M-62-49q62-12 124 0" className="ck-stitch-line" />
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

/** Espeto de comandas no balcão (é o que o Comandou organiza). */
function Spike({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 494)`}>
      <path d="M0-6V-62" className="ck-spike" />
      <g transform="translate(0 -26) rotate(-8)">
        <rect x="-15" y="-20" width="30" height="34" rx="2" className="ck-ticket ck-o-thin" />
        <path d="M-9-11h18M-9-4h12M-9 3h16" className="ck-ticket-line" />
      </g>
      <g transform="translate(1 -40) rotate(10)">
        <rect x="-14" y="-18" width="28" height="30" rx="2" className="ck-ticket ck-o-thin" />
        <path d="M-8-10h16M-8-3h10M-8 4h14" className="ck-ticket-line" />
        <rect x="-14" y="-18" width="28" height="6" className="ck-ticket-top" />
      </g>
      <ellipse cy="-4" rx="18" ry="5" className="ck-spike-base ck-o-thin" />
    </g>
  );
}

/** Saleiro e pimenteiro. */
function Shakers({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 494)`}>
      {[
        [-10, 'ck-salt'],
        [10, 'ck-pepper'],
      ].map(([dx, cls]) => (
        <g key={cls} transform={`translate(${dx} 0)`}>
          <path d="M-7-26h14l2 26h-18z" className={`${cls} ck-o-thin`} />
          <path d="M-7-26c0-8 14-8 14 0z" className="ck-shaker-cap ck-o-thin" />
          <path d="M-2-30h.01M2-31h.01M0-27h.01" className="ck-holes" />
          <path d="M-3-20v14" className="ck-glass-hi" />
        </g>
      ))}
    </g>
  );
}
