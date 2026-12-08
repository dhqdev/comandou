/**
 * Personagens 3D da tela de entrada (0.372, pedido do David: "crie os personagens desse jeito,
 * use o que for preciso"): o **Touco** (marshmallow de touca de chef), a **Tampinha** (cloche de
 * inox), a **Batata** (caixinha de fritas) e o hambúrguer, modelados aqui em three.js com luz de
 * restaurante (abajur quente na frente, contraluz laranja atrás) e material de brinquedo de vinil.
 *
 * O palco é um `<canvas>` transparente por cima da tela inteira (sem receber clique). Uma unidade
 * do mundo é um pixel da tela no plano z = 0, onde mora um "recorte" invisível do tamanho do
 * cartão: o que fica atrás dele não é desenhado (o cartão aparece), e as mãos do Touco, na frente,
 * seguram a borda.
 *
 * Carregado só na tela de entrada (`import()` do `LoginScene`), nunca no app.
 */
import {
  ACESFilmicToneMapping,
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LatheGeometry,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  Box,
  clamp,
  layoutFor,
  lerp,
  poseFor,
  PoseGoal,
  Pt,
  SceneLayout,
  SceneMode,
  SceneMood,
  Spot,
  Spring,
} from './scene-motion';

// ------------------------------------------------------------------ materiais

function vinyl(color: string, o: Partial<{ rough: number; coat: number; sheen: number }> = {}) {
  return new MeshPhysicalMaterial({
    color: new Color(color),
    roughness: o.rough ?? 0.5,
    clearcoat: o.coat ?? 0.25,
    clearcoatRoughness: 0.35,
    sheen: o.sheen ?? 0.6,
    sheenRoughness: 0.45,
    sheenColor: new Color('#fff1e0'),
  });
}

interface Mats {
  cream: MeshPhysicalMaterial;
  hat: MeshPhysicalMaterial;
  ink: MeshPhysicalMaterial;
  shine: MeshBasicMaterial;
  mouth: MeshStandardMaterial;
  tongue: MeshStandardMaterial;
  blush: MeshBasicMaterial;
  steel: MeshPhysicalMaterial;
  steelDark: MeshPhysicalMaterial;
  red: MeshPhysicalMaterial;
  fry: MeshPhysicalMaterial;
  bun: MeshPhysicalMaterial;
  bunBottom: MeshPhysicalMaterial;
  seed: MeshStandardMaterial;
  patty: MeshStandardMaterial;
  cheese: MeshPhysicalMaterial;
  lettuce: MeshPhysicalMaterial;
  tomato: MeshPhysicalMaterial;
  board: MeshStandardMaterial;
  shadow: MeshBasicMaterial;
  hole: MeshBasicMaterial;
}

function makeMats(): Mats {
  return {
    cream: vinyl('#f4e7d7', { rough: 0.55, coat: 0.15, sheen: 1 }),
    hat: vinyl('#fbf8f4', { rough: 0.72, coat: 0.05, sheen: 1 }),
    ink: new MeshPhysicalMaterial({
      color: '#1c1210',
      roughness: 0.18,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    }),
    shine: new MeshBasicMaterial({ color: '#ffffff' }),
    mouth: new MeshStandardMaterial({ color: '#5a1218', roughness: 0.6 }),
    tongue: new MeshStandardMaterial({ color: '#ec5d6f', roughness: 0.55 }),
    blush: new MeshBasicMaterial({
      color: '#ff8f8a',
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
    steel: new MeshPhysicalMaterial({
      color: '#f2eee9',
      metalness: 1,
      roughness: 0.18,
      clearcoat: 0.6,
      clearcoatRoughness: 0.1,
    }),
    steelDark: new MeshPhysicalMaterial({ color: '#b9b2aa', metalness: 1, roughness: 0.32 }),
    red: vinyl('#e3271d', { rough: 0.38, coat: 0.55, sheen: 0.2 }),
    fry: vinyl('#f7c548', { rough: 0.62, coat: 0.1, sheen: 0.5 }),
    bun: vinyl('#d9842f', { rough: 0.42, coat: 0.6, sheen: 0.3 }),
    bunBottom: vinyl('#d48a3c', { rough: 0.55, coat: 0.2, sheen: 0.3 }),
    seed: new MeshStandardMaterial({ color: '#fbefd2', roughness: 0.5 }),
    patty: new MeshStandardMaterial({ color: '#5b2f1d', roughness: 0.92 }),
    cheese: vinyl('#ffbf1f', { rough: 0.3, coat: 0.5, sheen: 0.1 }),
    lettuce: vinyl('#6cbf3f', { rough: 0.45, coat: 0.3, sheen: 0.4 }),
    tomato: vinyl('#e2352a', { rough: 0.3, coat: 0.6, sheen: 0.1 }),
    board: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.55 }),
    shadow: new MeshBasicMaterial({
      map: blobTexture(),
      transparent: true,
      depthWrite: false,
      color: '#000000',
      opacity: 0.55,
    }),
    hole: new MeshBasicMaterial({ colorWrite: false }),
  };
}

/** Mancha redonda e macia (sombra embaixo de cada um). */
function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  // A sombra é preta: a textura entra só como transparência.
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Madeira do balcão: veios desenhados num canvas. */
function woodTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d')!;
  const base = g.createLinearGradient(0, 0, 0, 256);
  base.addColorStop(0, '#5e3519');
  base.addColorStop(1, '#4a2812');
  g.fillStyle = base;
  g.fillRect(0, 0, 1024, 256);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) as number;
  for (let i = 0; i < 70; i++) {
    const y = rnd() * 256;
    g.strokeStyle = `rgba(${rnd() < 0.5 ? '40,18,6' : '170,105,55'},${0.08 + rnd() * 0.18})`;
    g.lineWidth = 0.6 + rnd() * 2.4;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 1024; x += 64) g.lineTo(x, y + Math.sin(x / 140 + i) * (2 + rnd() * 5));
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Reflexo de restaurante para o inox e o brilho do vinil: parede escura e abajures quentes. */
function makeEnv(renderer: WebGLRenderer) {
  const env = new Scene();
  const room = new Mesh(
    new SphereGeometry(10, 32, 16),
    new MeshBasicMaterial({ side: BackSide, vertexColors: true }),
  );
  const pos = room.geometry.attributes.position!;
  const cols: number[] = [];
  const top = new Color('#8a5634');
  const bottom = new Color('#2a170c');
  for (let i = 0; i < pos.count; i++) {
    const k = (pos.getY(i) / 10 + 1) / 2;
    const c = bottom.clone().lerp(top, k);
    cols.push(c.r, c.g, c.b);
  }
  room.geometry.setAttribute(
    'color',
    new (room.geometry.attributes.position!.constructor as typeof import('three').BufferAttribute)(
      new Float32Array(cols),
      3,
    ),
  );
  env.add(room);
  const lamp = (x: number, y: number, z: number, r: number, color: string, k: number) => {
    const m = new Mesh(
      new SphereGeometry(r, 16, 8),
      new MeshBasicMaterial({ color: new Color(color).multiplyScalar(k) }),
    );
    m.position.set(x, y, z);
    env.add(m);
  };
  lamp(-4, 6, 4, 1.8, '#ffc58a', 10);
  lamp(4, 6, -2, 1.2, '#ffb070', 7);
  lamp(0, 3, 9, 3.4, '#fff3e6', 3.2);
  lamp(-8, 0, 2, 2.6, '#ffe2c4', 2);
  lamp(7, 1, -6, 2.8, '#ff7a2a', 3);
  const pmrem = new PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.035).texture;
  pmrem.dispose();
  env.traverse((o) => {
    const m = o as Mesh;
    m.geometry?.dispose();
    (m.material as Material | undefined)?.dispose();
  });
  return tex;
}

// ------------------------------------------------------------------ formas

/**
 * Divide cada triângulo em quatro, `n` vezes: forma plana grande que vai ser encostada numa
 * superfície curva precisa de triângulos pequenos, senão o meio deles afunda e o corpo aparece.
 */
function subdivide(g: BufferGeometry, n = 3): BufferGeometry {
  let src = g.index ? g.toNonIndexed() : g;
  for (let k = 0; k < n; k++) {
    const p = src.attributes.position!;
    const out: number[] = [];
    const v = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)];
    const mid = (a: number[], b: number[]) => a.map((x, i) => (x + b[i]!) / 2);
    for (let i = 0; i < p.count; i += 3) {
      const a = v(i);
      const b = v(i + 1);
      const c = v(i + 2);
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      out.push(...a, ...ab, ...ca, ...ab, ...b, ...bc, ...ca, ...bc, ...c, ...ab, ...bc, ...ca);
    }
    const next = new BufferGeometry();
    next.setAttribute('position', new Float32BufferAttribute(out, 3));
    src = next;
  }
  return src;
}

/** Encosta uma forma plana (feita em z = 0) num cilindro de raio `r` em volta do eixo y. */
function onCylinder(g: BufferGeometry, r: number, lift = 0.002) {
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const a = x / r;
    p.setXYZ(
      i,
      Math.sin(a) * (r + lift + p.getZ(i)),
      p.getY(i),
      Math.cos(a) * (r + lift + p.getZ(i)),
    );
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/** Encosta uma forma plana na esfera de raio `r` com centro em `c` (face voltada para +z). */
function onSphere(g: BufferGeometry, r: number, c: Vector3, lift = 0.002) {
  const p = g.attributes.position!;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) - c.x, p.getY(i) - c.y, 0);
    const z = Math.sqrt(Math.max(0, r * r - v.x * v.x - v.y * v.y));
    v.z = z;
    v.normalize().multiplyScalar(r + lift + p.getZ(i));
    p.setXYZ(i, v.x + c.x, v.y + c.y, v.z + c.z);
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/** Tubo por pontos (sobrancelha, olho fechado, boca triste). */
function stroke(points: [number, number][], radius: number) {
  const curve = new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y, 0)));
  return new TubeGeometry(curve, 24, radius, 8, false);
}

/** Arco "^" do olho fechado/feliz, com meia largura `w` e altura `h`. */
function happyArc(w: number, h: number, t: number) {
  return stroke(
    [
      [-w, -h * 0.35],
      [-w * 0.5, h * 0.55],
      [0, h * 0.75],
      [w * 0.5, h * 0.55],
      [w, -h * 0.35],
    ],
    t,
  );
}

/** Boca aberta em "D" (sorriso) com a língua; `w` meia largura e `h` fundura. */
function mouthGeo(w: number, h: number) {
  // Contorno por pontos (sem repetir o primeiro no fim, que quebra a triangulação).
  const pts: Vector2[] = [];
  const N = 20;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    pts.push(new Vector2(lerp(-w, w, t), Math.sin(t * Math.PI) * h * 0.08));
  }
  for (let i = 1; i < N; i++) {
    const a = (i / N) * Math.PI;
    pts.push(new Vector2(Math.cos(a) * w, -Math.sin(a) * h * 0.82));
  }
  const t = new Shape();
  t.absellipse(0, -h * 0.52, w * 0.5, h * 0.27, 0, Math.PI * 2, false, 0);
  return {
    mouth: subdivide(new ShapeGeometry(new Shape(pts), 1)),
    tongue: subdivide(new ShapeGeometry(t, 16)),
  };
}

const mesh = (g: BufferGeometry, m: Material, at?: [number, number, number]) => {
  const x = new Mesh(g, m);
  if (at) x.position.set(...at);
  return x;
};

/** Perfil de corpo arredondado para o torno (marshmallow, pão). */
function roundedProfile(r: number, h: number, round: number, steps = 10) {
  const pts: Vector2[] = [new Vector2(0, 0)];
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (i / steps) * (Math.PI / 2);
    pts.push(new Vector2(r - round + Math.cos(a) * round, round + Math.sin(a) * round));
  }
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    pts.push(new Vector2(r - round + Math.cos(a) * round, h - round + Math.sin(a) * round));
  }
  pts.push(new Vector2(0, h));
  return pts;
}

// ------------------------------------------------------------------ rosto

/** Um rosto que pisca, olha, sorri, fica triste e mexe a boca (Touco, Tampinha e Batata). */
class Face {
  group = new Group();
  private eyes: Mesh[] = [];
  private shines: Mesh[] = [];
  private closed: Mesh[] = [];
  private brows: Mesh[] = [];
  private mouth: Group;
  private sad: Mesh;
  private base: Vector3[] = [];
  private wrap: (g: BufferGeometry) => BufferGeometry;
  private browY: number;

  constructor(
    m: Mats,
    o: {
      /** Encosta cada peça na superfície. */
      wrap(g: BufferGeometry): BufferGeometry;
      eyeX: number;
      eyeY: number;
      eyeR: number;
      mouthY: number;
      mouthW: number;
      cheekX: number;
      cheekY: number;
      brows?: boolean;
    },
  ) {
    this.wrap = o.wrap;
    const W = o.wrap;
    for (const side of [-1, 1]) {
      const x = side * o.eyeX;
      const eye = mesh(
        W(new SphereGeometry(o.eyeR, 24, 16).scale(0.82, 1.08, 0.45).translate(x, o.eyeY, 0)),
        m.ink,
      );
      this.eyes.push(eye);
      this.base.push(new Vector3(x, o.eyeY, 0));
      const shine = mesh(
        W(
          new SphereGeometry(o.eyeR * 0.3, 12, 8)
            .scale(1, 1, 0.4)
            .translate(x + o.eyeR * 0.28, o.eyeY + o.eyeR * 0.38, o.eyeR * 0.42),
        ),
        m.shine,
      );
      this.shines.push(shine);
      const shut = mesh(
        W(happyArc(o.eyeR, o.eyeR * 0.9, o.eyeR * 0.2).translate(x, o.eyeY, 0)),
        m.ink,
      );
      shut.visible = false;
      this.closed.push(shut);
      const cheek = mesh(
        W(
          subdivide(
            new CircleGeometry(o.eyeR * 0.95, 24)
              .scale(1.25, 0.8, 1)
              .translate(side * o.cheekX, o.cheekY, 0.004),
            2,
          ),
        ),
        m.blush,
      );
      this.group.add(eye, shine, shut, cheek);
    }
    this.browY = o.eyeY + o.eyeR * 1.75;
    if (o.brows)
      for (const side of [-1, 1]) {
        const b = mesh(
          W(
            stroke(
              [
                [-o.eyeR * 0.8, -o.eyeR * 0.1],
                [0, o.eyeR * 0.2],
                [o.eyeR * 0.8, -o.eyeR * 0.05],
              ],
              o.eyeR * 0.14,
            ).translate(side * o.eyeX, this.browY, 0),
          ),
          m.ink,
        );
        this.brows.push(b);
        this.group.add(b);
      }
    const { mouth, tongue } = mouthGeo(o.mouthW, o.mouthW * 0.95);
    // A boca é desenhada em volta do (0, 0) e encostada depois, para crescer e encolher no lugar.
    this.mouth = new Group();
    const mm = mesh(W(mouth.translate(0, o.mouthY, 0)), m.mouth);
    const tt = mesh(W(tongue.translate(0, o.mouthY, 0.002)), m.tongue);
    this.mouth.add(mm, tt);
    this.mouthY = o.mouthY;
    this.sad = mesh(
      W(
        stroke(
          [
            [-o.mouthW * 0.7, -o.mouthW * 0.25],
            [0, o.mouthW * 0.2],
            [o.mouthW * 0.7, -o.mouthW * 0.25],
          ],
          o.mouthW * 0.09,
        ).translate(0, o.mouthY - o.mouthW * 0.2, 0),
      ),
      m.ink,
    );
    this.sad.visible = false;
    this.group.add(this.mouth, this.sad);
  }
  private mouthY: number;

  /**
   * `open` 0–1 por olho (fechado vira o "^"), `look` desloca os olhos (−1 a 1), `smile` −1 a 1,
   * `talk` abre e fecha a boca, `surprise` sobe as sobrancelhas.
   */
  set(o: {
    open: [number, number];
    look: Pt;
    smile: number;
    talk: number;
    surprise: number;
    happyShut?: boolean;
  }) {
    for (let i = 0; i < 2; i++) {
      const open = clamp(o.open[i]!, 0, 1);
      const eye = this.eyes[i]!;
      const shine = this.shines[i]!;
      const shut = this.closed[i]!;
      const showShut = open < 0.18 && (o.happyShut ?? true);
      eye.visible = shine.visible = !showShut && open > 0.04;
      shut.visible = showShut;
      // Olho que pisca: achata no lugar (escala em volta do centro do olho).
      const b = this.base[i]!;
      const sy = Math.max(0.06, open);
      eye.scale.set(1, sy, 1);
      eye.position.set(o.look.x * 0.03, b.y * (1 - sy) + o.look.y * 0.02, 0);
      shine.scale.copy(eye.scale);
      shine.position.copy(eye.position);
      const br = this.brows[i];
      if (br) {
        br.position.y = o.surprise * 0.035 - (o.smile < 0 ? 0.008 : 0);
        br.rotation.z = (i === 0 ? -1 : 1) * (o.smile < 0 ? 0.18 : 0) * Math.max(0, -o.smile);
      }
    }
    const happy = o.smile >= 0;
    this.mouth.visible = happy;
    this.sad.visible = !happy;
    if (happy) {
      const s = lerp(0.35, 1, o.smile) * (1 - o.talk * 0.45);
      this.mouth.scale.set(lerp(0.75, 1, o.smile), s, 1);
      this.mouth.position.y = this.mouthY * (1 - s);
    }
  }
}

// ------------------------------------------------------------------ personagens

interface Ctx {
  t: number;
  dt: number;
  pose: PoseGoal;
  mood: SceneMood;
  /** Ponto para onde olhar, no espaço do mundo (pixels), ou null. */
  look: Vector3 | null;
  reduced: boolean;
}

abstract class Mascot {
  root = new Group();
  body = new Group();
  shadow: Mesh;
  protected jump = new Spring(0, 0, 160, 9);
  protected squash = new Spring(1, 1, 220, 10);
  protected yaw = new Spring(0, 0, 60, 10);
  protected pitch = new Spring(0, 0, 60, 10);
  protected talk = new Spring(0, 0, 400, 18);
  protected lastKey = 0;
  protected blinkAt = 1 + Math.random() * 3;
  protected spot: Spot | null = null;
  protected baseTurn = 0;

  constructor(protected m: Mats) {
    this.root.add(this.body);
    this.shadow = mesh(new PlaneGeometry(1, 1), m.shadow);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 1;
    this.root.add(this.shadow);
  }

  place(s: Spot | null) {
    this.spot = s;
    this.root.visible = !!s;
    if (!s) return;
    // Pixels do palco (y para baixo) viram mundo (y para cima) dentro do grupo do palco.
    this.root.position.set(s.x, -s.y, s.z * s.size);
    this.root.scale.setScalar(s.size);
    this.baseTurn = s.turn;
  }

  key() {
    this.talk.kick(9);
    this.squash.kick(-0.8);
  }
  cheer(delay: number) {
    window.setTimeout(() => {
      this.jump.kick(2.6);
      this.squash.kick(-2.4);
    }, delay);
  }
  oops() {
    this.jump.kick(1.4);
  }

  /** Para onde virar o corpo (yaw e pitch) para olhar `look`. */
  protected aim(look: Vector3 | null, max = 0.45) {
    if (!look || !this.spot) {
      this.yaw.target = 0;
      this.pitch.target = 0;
      return { x: 0, y: 0 };
    }
    const head = new Vector3(0, 0.45, 0.3);
    this.root.localToWorld(head);
    const d = look.clone().sub(head);
    const yaw = clamp(Math.atan2(d.x, d.z), -max, max);
    const pitch = clamp(Math.atan2(-d.y, Math.hypot(d.x, d.z)), -0.3, 0.35);
    this.yaw.target = yaw - this.baseTurn * 0.6;
    this.pitch.target = pitch;
    return { x: clamp(yaw / max, -1, 1), y: clamp(-pitch / 0.35, -1, 1) };
  }

  protected blink(t: number) {
    if (t > this.blinkAt + 0.14) this.blinkAt = t + 2 + Math.random() * 3.5;
    return t > this.blinkAt ? 0 : 1;
  }

  update(c: Ctx) {
    for (const s of [this.jump, this.squash, this.yaw, this.pitch, this.talk]) {
      if (c.reduced) s.snap();
      else s.step(c.dt);
    }
    const breathe = c.reduced ? 0 : Math.sin(c.t * 2.1 + this.root.id) * 0.012;
    const sq = this.squash.x + breathe;
    this.body.scale.set(1 / Math.sqrt(Math.max(0.6, sq)), sq, 1 / Math.sqrt(Math.max(0.6, sq)));
    this.body.position.y = Math.max(0, this.jump.x * 0.12);
    this.body.rotation.y = this.baseTurn + this.yaw.x;
    const k = 1 - clamp(this.body.position.y * 3, 0, 0.6);
    this.shadow.scale.set(0.95 * k, 0.6 * k, 1);
    (this.shadow.material as MeshBasicMaterial).opacity = 0.55;
  }

  /** Ainda se mexendo (para desenhar a 60 quadros em vez de 30). */
  get busy() {
    return !this.jump.still || !this.squash.still || !this.talk.still;
  }
}

/** Altura (no tamanho do Touco) onde as mãos seguram a borda do cartão. */
export const GRIP_Y = 0.15;

/** Touco: marshmallow de touca de chef, que segura a borda do cartão e tampa os olhos. */
class Chef extends Mascot {
  private face: Face;
  private head = new Group();
  private hat = new Group();
  private hands: Group[] = [];
  private arms: Mesh[] = [];
  private handPos = [0, 1].map(() => ({
    x: new Spring(0, 0, 90, 11),
    y: new Spring(0, 0, 90, 11),
    z: new Spring(0, 0, 90, 11),
  }));
  private open = new Spring(1, 1, 300, 20);
  private smile = new Spring(1, 1, 120, 14);
  private nod = new Spring(0, 0, 90, 10);
  private hatLag = new Spring(0, 0, 70, 6);
  private surprise = new Spring(0, 0, 120, 10);
  grip = false;
  private wave = 0;

  constructor(m: Mats) {
    super(m);
    const R = 0.34;
    const body = mesh(new LatheGeometry(roundedProfile(R, 0.6, 0.16), 48), m.cream);
    this.head.add(body);
    // Touca: faixa alta um pouco aberta em cima e o "cogumelo" de dobras por cima.
    const band = mesh(
      new LatheGeometry(
        [
          new Vector2(0, 0.5),
          new Vector2(R + 0.012, 0.5),
          new Vector2(R + 0.035, 0.66),
          new Vector2(R - 0.02, 0.68),
          new Vector2(0, 0.68),
        ],
        48,
      ),
      m.hat,
    );
    this.hat.add(band);
    // Copa da touca: cogumelo no torno com dobras (gomos) em volta e o topo fofo.
    const prof: Vector2[] = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const a = t * Math.PI;
      // Sai da faixa (0.31), abre até 0.45 e fecha no topo arredondado.
      const r = t < 0.5 ? lerp(R - 0.03, 0.43, Math.sin(t * Math.PI)) : Math.sin(a) * 0.43;
      prof.push(new Vector2(Math.max(0.001, r), 0.64 + (1 - Math.cos(a)) * 0.15));
    }
    const crown = new LatheGeometry(prof, 96);
    const cp = crown.attributes.position!;
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i);
      const z = cp.getZ(i);
      const y = cp.getY(i);
      const ang = Math.atan2(z, x);
      // Gomos: mais fundos no meio da copa, somem na faixa e no topo.
      const w = Math.sin(clamp((y - 0.64) / 0.3, 0, 1) * Math.PI);
      const k = 1 + 0.12 * w * (Math.cos(ang * 5) * 0.5 + 0.5) - 0.06 * w;
      cp.setX(i, x * k);
      cp.setZ(i, z * k);
    }
    crown.computeVertexNormals();
    // Por cima, os "pufes" macios que dão o jeito de touca de chef.
    const puffs: BufferGeometry[] = [crown];
    const P: [number, number, number, number][] = [
      [0, 0.9, 0.0, 0.26],
      [-0.2, 0.84, 0.1, 0.2],
      [0.2, 0.84, 0.1, 0.2],
      [-0.17, 0.85, -0.15, 0.2],
      [0.17, 0.85, -0.15, 0.2],
      [0, 0.82, 0.22, 0.18],
    ];
    for (const [x, y, z, r] of P) puffs.push(new SphereGeometry(r, 32, 20).translate(x, y, z));
    this.hat.add(mesh(mergeGeometries(puffs), m.hat));

    this.head.add(this.hat);
    this.face = new Face(m, {
      wrap: (g) => onCylinder(g, R),
      eyeX: 0.105,
      eyeY: 0.36,
      eyeR: 0.052,
      mouthY: 0.262,
      mouthW: 0.098,
      cheekX: 0.2,
      cheekY: 0.28,
      brows: true,
    });
    this.head.add(this.face.group);
    this.body.add(this.head);
    for (let i = 0; i < 2; i++) {
      const arm = mesh(new CapsuleGeometry(0.045, 1, 6, 12), m.cream);
      this.arms.push(arm);
      const hand = new Group();
      hand.add(mesh(new SphereGeometry(0.075, 24, 16).scale(1, 0.92, 0.75), m.cream));
      // Dedos que dobram por cima da borda e o polegar.
      for (let f = 0; f < 3; f++)
        hand.add(mesh(new SphereGeometry(0.034, 16, 12), m.cream, [(f - 1) * 0.045, 0.055, 0.04]));
      hand.add(
        mesh(new SphereGeometry(0.034, 16, 12).scale(1, 1.3, 1), m.cream, [
          i ? -0.07 : 0.07,
          0.01,
          0.03,
        ]),
      );
      this.hands.push(hand);
      this.body.add(arm, hand);
    }
  }

  private handGoal(i: number, c: Ctx, p: PoseGoal): [number, number, number] {
    const side = i === 0 ? -1 : 1;
    if (p.cover > 0.5) {
      // Na frente dos olhos; espiando, os dedos abrem para o lado e um olho aparece.
      const peek = p.peek * (i === 1 ? 1 : 0.35);
      return [side * (0.1 + peek * 0.09), 0.37 - peek * 0.07, 0.43];
    }
    if (this.grip) return [side * 0.24, GRIP_Y, 0.42];
    if (c.mood === 'oops') return [side * 0.3, 0.42, 0.24];
    // Em pé no balcão: a direita faz "joinha" de vez em quando, a esquerda fica do lado.
    if (i === 1) return [0.44, 0.34 + Math.sin(this.wave) * 0.02, 0.18];
    return [-0.41, 0.14, 0.12];
  }

  update(c: Ctx) {
    super.update(c);
    const p = c.pose;
    this.open.target = p.open;
    this.smile.target = p.smile;
    this.nod.target = p.nod + (c.mood === 'oops' ? 0.1 : 0);
    this.surprise.target = c.mood === 'oops' || c.mood === 'peek' ? 1 : 0;
    for (const s of [this.open, this.smile, this.nod, this.surprise])
      c.reduced ? s.snap() : s.step(c.dt);
    this.wave += c.dt * 1.4;
    const look = this.aim(c.mood === 'oops' ? null : c.look);
    this.head.rotation.x = this.nod.x + this.pitch.x * 0.5;
    this.hatLag.target = -this.yaw.v * 0.05;
    c.reduced ? this.hatLag.snap() : this.hatLag.step(c.dt);
    this.hat.rotation.z = this.hatLag.x;
    const blink = this.blink(c.t);
    // Piscadinha do Touco quando está à toa.
    const wink = c.mood === 'idle' && Math.sin(c.t * 0.5) > 0.96 ? 0 : 1;
    const o = this.open.x * blink;
    this.face.set({
      open: [o, o * wink],
      look: c.mood === 'hide' ? { x: 0, y: 0 } : look,
      smile: this.smile.x,
      talk: clamp(this.talk.x, 0, 1),
      surprise: this.surprise.x,
    });
    // Braços: cápsula esticada do ombro até a mão (desenho animado, sem cotovelo).
    for (let i = 0; i < 2; i++) {
      const [gx, gy, gz] = this.handGoal(i, c, p);
      const hp = this.handPos[i]!;
      hp.x.target = gx;
      hp.y.target = gy + (p.cover > 0.5 ? Math.sin(c.t * 30) * 0.003 * this.talk.x : 0);
      hp.z.target = gz;
      for (const s of [hp.x, hp.y, hp.z]) c.reduced ? s.snap() : s.step(c.dt);
      // Alvo no corpo (que gira). Segurando a borda, a mão fica parada no cartão: desfaz o giro.
      const comp = this.grip
        ? this.body.rotation.y
        : p.cover > 0.5
          ? 0
          : this.body.rotation.y * 0.5;
      const hand = new Vector3(hp.x.x, hp.y.x, hp.z.x).applyAxisAngle(new Vector3(0, 1, 0), -comp);
      const shoulder = new Vector3((i === 0 ? -1 : 1) * 0.3, 0.24, 0.06);
      const h = this.hands[i]!;
      h.position.copy(hand);
      h.rotation.set(
        p.cover > 0.5 ? -0.2 : this.grip ? 0.5 : 0,
        -comp,
        (i === 0 ? 1 : -1) * (p.cover > 0.5 ? 0.25 : 0.1),
      );
      const arm = this.arms[i]!;
      const d = hand.clone().sub(shoulder);
      const len = Math.max(0.01, d.length() - 0.05);
      arm.position.copy(shoulder).addScaledVector(d, 0.5);
      arm.scale.set(1, len, 1);
      arm.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
    }
    this.shadow.visible = !this.grip;
  }
}

/** Tampinha: cloche de inox sorridente. Na senha aperta os olhos e se encolhe na bandeja. */
class Cloche extends Mascot {
  private face: Face;
  private dome = new Group();
  private sink = new Spring(0, 0, 140, 12);
  private open = new Spring(0, 0, 200, 18);
  private smile = new Spring(1, 1, 120, 14);

  constructor(m: Mats) {
    super(m);
    const plate = mesh(
      new CylinderGeometry(0.5, 0.46, 0.035, 48).translate(0, 0.018, 0),
      m.steelDark,
    );
    const rim = mesh(
      new TorusGeometry(0.5, 0.018, 12, 64).rotateX(Math.PI / 2).translate(0, 0.035, 0),
      m.steel,
    );
    this.body.add(plate, rim);
    const R = 0.42;
    const prof: Vector2[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * (Math.PI / 2);
      prof.push(new Vector2(Math.cos(a) * R, Math.sin(a) * R * 0.98));
    }
    const shell = mesh(new LatheGeometry(prof, 64).translate(0, 0.04, 0), m.steel);
    const lip = mesh(
      new TorusGeometry(R, 0.014, 10, 64).rotateX(Math.PI / 2).translate(0, 0.045, 0),
      m.steel,
    );
    const stem = mesh(
      new CylinderGeometry(0.025, 0.04, 0.05, 20).translate(0, 0.47, 0),
      m.steelDark,
    );
    const knob = mesh(
      new SphereGeometry(0.06, 24, 16).scale(1, 0.8, 1).translate(0, 0.52, 0),
      m.steel,
    );
    this.dome.add(shell, lip, stem, knob);
    const c = new Vector3(0, 0.04, 0);
    this.face = new Face(m, {
      wrap: (g) => onSphere(g, R * 0.985, c),
      eyeX: 0.11,
      eyeY: 0.28,
      eyeR: 0.045,
      mouthY: 0.18,
      mouthW: 0.06,
      cheekX: 0.21,
      cheekY: 0.2,
    });
    this.dome.add(this.face.group);
    this.body.add(this.dome);
  }

  update(c: Ctx) {
    super.update(c);
    const p = c.pose;
    this.sink.target = p.sink;
    // Olhos de "^ ^" à toa (como na foto); abertos quando alguém digita ou no susto.
    this.open.target = c.mood === 'watch' || c.mood === 'oops' || c.mood === 'peek' ? 1 : 0;
    this.smile.target = p.smile;
    for (const s of [this.sink, this.open, this.smile]) c.reduced ? s.snap() : s.step(c.dt);
    const look = this.aim(c.look, 0.35);
    this.dome.position.y = this.jump.x > 0 ? this.jump.x * 0.1 : 0;
    this.dome.rotation.x = this.pitch.x * 0.4 + this.sink.x * 0.18;
    this.dome.rotation.z = c.reduced ? 0 : Math.sin(c.t * 1.3 + 1) * 0.03 + this.talk.v * 0.004;
    this.body.position.y = 0;
    const o = clamp(this.open.x, 0, 1) * (this.open.x > 0.5 ? this.blink(c.t) : 1);
    this.face.set({
      open: [o, o],
      look,
      smile: this.smile.x,
      talk: clamp(this.talk.x, 0, 1),
      surprise: 0,
    });
  }
}

/** Batata: caixinha vermelha de fritas com bracinhos; na senha tampa os olhos. */
class Fries extends Mascot {
  private face: Face;
  private fries = new Group();
  private hands: Mesh[] = [];
  private arms: Mesh[] = [];
  private cover = new Spring(0, 0, 90, 11);
  private open = new Spring(0, 0, 200, 18);
  private smile = new Spring(1, 1, 120, 14);
  private sink = new Spring(0, 0, 90, 10);

  constructor(m: Mats) {
    super(m);
    const s = new Shape();
    s.moveTo(-0.24, 0);
    s.lineTo(0.24, 0);
    s.lineTo(0.33, 0.56);
    s.quadraticCurveTo(0.17, 0.5, 0, 0.47);
    s.quadraticCurveTo(-0.17, 0.5, -0.33, 0.56);
    s.closePath();
    const box = new ExtrudeGeometry(s, {
      depth: 0.3,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.03,
      bevelSegments: 5,
      curveSegments: 24,
    }).translate(0, 0, -0.15);
    this.body.add(mesh(box, m.red));
    // Fritas: palitos de canto arredondado, cada um com um tom e uma inclinação.
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const geo: BufferGeometry[] = [];
    for (let i = 0; i < 16; i++) {
      const x = -0.25 + (i % 8) * 0.072 + (rnd() - 0.5) * 0.02;
      const z = i < 8 ? 0.05 : -0.06;
      const h = 0.5 + rnd() * 0.22;
      const g = new BoxGeometry(0.062, h, 0.062, 1, 1, 1);
      g.rotateZ((x / 0.3) * -0.22 + (rnd() - 0.5) * 0.12);
      g.rotateX((rnd() - 0.5) * 0.16);
      g.translate(x * 1.05, 0.48 + h / 2 - 0.14 + Math.abs(x) * 0.25, z);
      geo.push(g);
    }
    this.fries.add(mesh(mergeGeometries(geo), m.fry));
    this.body.add(this.fries);
    const front = 0.15 + 0.035;
    this.face = new Face(m, {
      wrap: (g) => g.translate(0, 0, front + 0.002),
      eyeX: 0.1,
      eyeY: 0.3,
      eyeR: 0.042,
      mouthY: 0.19,
      mouthW: 0.058,
      cheekX: 0.19,
      cheekY: 0.22,
    });
    this.body.add(this.face.group);
    for (let i = 0; i < 2; i++) {
      const arm = mesh(new CapsuleGeometry(0.024, 1, 4, 10), m.cream);
      const hand = mesh(new SphereGeometry(0.062, 16, 12).scale(1, 0.9, 0.7), m.cream);
      this.arms.push(arm);
      this.hands.push(hand);
      this.body.add(arm, hand);
    }
  }

  update(c: Ctx) {
    super.update(c);
    const p = c.pose;
    this.cover.target = p.cover;
    this.sink.target = p.sink;
    this.open.target = c.mood === 'watch' || c.mood === 'oops' || c.mood === 'peek' ? 1 : 0;
    this.smile.target = p.smile;
    for (const s of [this.cover, this.open, this.sink, this.smile])
      c.reduced ? s.snap() : s.step(c.dt);
    const look = this.aim(c.look, 0.35);
    this.fries.position.y = -this.sink.x * 0.12;
    const o = clamp(this.open.x, 0, 1) * (this.open.x > 0.5 ? this.blink(c.t) : 1);
    this.face.set({
      open: [o, o],
      look,
      smile: this.smile.x,
      talk: clamp(this.talk.x, 0, 1),
      surprise: 0,
    });
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const shoulder = new Vector3(side * 0.29, 0.3, 0.02);
      const wave = c.reduced ? 0 : Math.sin(c.t * 5 + i * 2) * 0.05;
      const free = new Vector3(side * 0.47, 0.5 + (i === 1 ? wave : -wave * 0.4), 0.08);
      const eyes = new Vector3(side * (0.1 + p.peek * 0.06), 0.3, 0.25);
      const hand = free.lerp(eyes, clamp(this.cover.x, 0, 1));
      this.hands[i]!.position.copy(hand);
      const d = hand.clone().sub(shoulder);
      const arm = this.arms[i]!;
      arm.position.copy(shoulder).addScaledVector(d, 0.5);
      arm.scale.set(1, Math.max(0.01, d.length() - 0.03), 1);
      arm.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
    }
  }
}

/** Hambúrguer: sem rosto, só balança quando alguém digita e pula no Entrar. */
class Burger extends Mascot {
  constructor(m: Mats) {
    super(m);
    const W = 0.62;
    const bottom = mesh(new LatheGeometry(roundedProfile(W, 0.2, 0.09), 48), m.bunBottom);
    const patty = mesh(
      new LatheGeometry(roundedProfile(W * 0.98, 0.15, 0.06), 48).translate(0, 0.22, 0),
      m.patty,
    );
    const tomato = mesh(
      new CylinderGeometry(W * 0.86, W * 0.86, 0.05, 40).translate(0, 0.21, 0),
      m.tomato,
    );
    // Queijo quadrado com as pontas caindo.
    const ch = new BoxGeometry(W * 1.55, 0.03, W * 1.55, 12, 1, 12);
    const cp = ch.attributes.position!;
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i);
      const z = cp.getZ(i);
      const r = Math.max(Math.abs(x), Math.abs(z)) / (W * 0.78);
      cp.setY(
        i,
        cp.getY(i) - Math.max(0, r - 0.72) * 0.35 - Math.max(0, Math.hypot(x, z) - W) * 0.4,
      );
    }
    ch.computeVertexNormals();
    const cheese = mesh(ch.rotateY(0.4).translate(0, 0.38, 0), m.cheese);
    // Alface: disco com a borda ondulada.
    const lg = new CylinderGeometry(W * 1.08, W * 1.02, 0.05, 72, 1);
    const lp = lg.attributes.position!;
    for (let i = 0; i < lp.count; i++) {
      const a = Math.atan2(lp.getZ(i), lp.getX(i));
      const r = Math.hypot(lp.getX(i), lp.getZ(i));
      if (r > W * 0.9) lp.setY(i, lp.getY(i) + Math.sin(a * 11) * 0.03 - 0.02);
    }
    lg.computeVertexNormals();
    const lettuce = mesh(lg.translate(0, 0.42, 0), m.lettuce);
    const tp: Vector2[] = [new Vector2(0, 0)];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * (Math.PI / 2);
      tp.push(new Vector2(Math.cos(a) * W * 1.02, Math.sin(a) * 0.5 + 0.02 * Math.cos(a)));
    }
    const top = mesh(new LatheGeometry(tp, 56).translate(0, 0.44, 0), m.bun);
    const seeds: BufferGeometry[] = [];
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * W * 0.86;
      const y = 0.44 + Math.sqrt(Math.max(0, 1 - (r / (W * 1.02)) ** 2)) * 0.5;
      const g = new SphereGeometry(0.022, 8, 6).scale(1.6, 0.6, 0.9);
      g.lookAt(new Vector3(Math.cos(a) * r * 0.5, 1, Math.sin(a) * r * 0.5));
      g.rotateY(rnd() * Math.PI);
      g.translate(Math.cos(a) * r, y + 0.004, Math.sin(a) * r);
      seeds.push(g);
    }
    this.body.add(
      bottom,
      patty,
      tomato,
      cheese,
      lettuce,
      top,
      mesh(mergeGeometries(seeds), m.seed),
    );
    this.body.scale.setScalar(1);
  }
  update(c: Ctx) {
    super.update(c);
    this.body.rotation.z = c.reduced ? 0 : Math.sin(c.t * 1.7) * 0.02 + this.talk.v * 0.006;
    this.shadow.scale.multiplyScalar(1.5);
  }
}

// ------------------------------------------------------------------ palco

export interface StageInput {
  /** Tamanho do palco em pixels CSS. */
  w: number;
  h: number;
  /** Cartão do login (pixels, relativo ao palco). */
  card: Box;
  /** Raio do canto do cartão. */
  radius: number;
  /** Ao lado (computador, no balcão), empilhado (celular) ou no cardápio. */
  mode: SceneMode;
  /** Fim da frase em cima do cartão (pixels do palco), para o Touco não cobri-la. */
  ceiling?: number;
}

/**
 * O palco 3D. A tela chama `resize` quando o tamanho ou o cartão mudam, `mood`/`look`/`key`/
 * `cheer`/`oops` conforme a pessoa digita, e `dispose` ao sair.
 */
export class LoginStage {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  /** Grupo com a origem no canto de cima à esquerda do palco (1 unidade = 1 pixel). */
  private stage = new Group();
  private camera = new PerspectiveCamera(28, 1, 10, 100000);
  private m = makeMats();
  private chef: Chef;
  private cloche: Cloche;
  private fries: Fries;
  private burger: Burger;
  private all: Mascot[];
  private hole: Mesh | null = null;
  private counter: Group | null = null;
  private layout: SceneLayout | null = null;
  private moodNow: SceneMood = 'idle';
  private lookAt: Vector3 | null = null;
  private frame = 0;
  private last = 0;
  private t0 = performance.now();
  private odd = false;
  private stopped = false;
  private hidden = false;
  private input: StageInput | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private reduced: boolean,
  ) {
    this.renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.scene.environment = makeEnv(this.renderer);
    this.scene.environmentIntensity = 0.75;

    const key = new DirectionalLight('#ffd6ad', 2.8);
    key.position.set(-1, 1.5, 1.3);
    const front = new DirectionalLight('#fff0e2', 0.9);
    front.position.set(0.3, 0.2, 1);
    const rim = new DirectionalLight('#ff8a3d', 2.2);
    rim.position.set(1.4, 0.8, -1);
    const fill = new HemisphereLight('#ffe9d6', '#3a2418', 0.55);
    this.scene.add(key, front, rim, fill);

    this.chef = new Chef(this.m);
    this.cloche = new Cloche(this.m);
    this.fries = new Fries(this.m);
    this.burger = new Burger(this.m);
    this.all = [this.cloche, this.burger, this.fries, this.chef];
    this.scene.add(this.stage);
    for (const x of this.all) this.stage.add(x.root);
    this.loop = this.loop.bind(this);
  }

  /** Mede de novo (tamanho do palco, cartão e se é computador). */
  resize(i: StageInput) {
    this.input = i;
    const dpr = Math.min(window.devicePixelRatio || 1, i.mode === 'side' ? 1.5 : 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(i.w, i.h, false);
    const fov = this.camera.fov;
    const dist = i.h / 2 / Math.tan(((fov / 2) * Math.PI) / 180);
    this.camera.aspect = i.w / i.h;
    this.camera.position.set(0, 0, dist);
    this.camera.near = dist * 0.2;
    this.camera.far = dist * 4;
    this.camera.updateProjectionMatrix();
    // O palco vai de (0, 0) no canto de cima à esquerda até (w, −h): pixel = unidade.
    this.stage.position.set(-i.w / 2, i.h / 2, 0);
    this.stage.updateMatrixWorld(true);
    this.layout = layoutFor({ w: i.w, h: i.h }, i.card, i.mode, i.ceiling ?? 0);
    this.placeAll();
    this.makeHole(i.card, i.radius, i.mode === 'side' ? dist : 0);
    this.makeCounter(this.layout.counter);
    this.wake();
  }

  private placeAll() {
    const l = this.layout!;
    this.chef.grip = l.grip;
    this.chef.place(l.chef);
    this.cloche.place(l.cloche);
    this.fries.place(l.fries);
    this.burger.place(l.burger);
  }

  /** Recorte invisível do tamanho do cartão: o que fica atrás dele não aparece. */
  /**
   * Recorte do cartão: só profundidade, nada de cor. Com `dist` (balcão), nada fica na frente do
   * cartão: o recorte vai para perto da câmera, encolhido para cobrir o mesmo retângulo na tela, e
   * esconde até a frente do balcão (o cartão alto do PIN desce na frente dele).
   */
  private makeHole(b: Box, r: number, dist = 0) {
    if (this.hole) {
      this.stage.remove(this.hole);
      this.hole.geometry.dispose();
    }
    const s = new Shape();
    const { x, w, h } = b;
    const y = -b.y - h; // de baixo para cima no mundo
    r = Math.min(r, w / 2, h / 2);
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    this.hole = new Mesh(new ShapeGeometry(s, 8), this.m.hole);
    this.hole.renderOrder = -1;
    if (dist) {
      const k = 0.5; // no meio do caminho até a câmera
      const p = this.stage.position;
      this.hole.scale.set(k, k, 1);
      this.hole.position.set((k - 1) * p.x, (k - 1) * p.y, dist * (1 - k));
    }
    this.stage.add(this.hole);
  }

  /** Balcão de madeira (computador): tampo e frente, saindo da tela pela direita e por baixo. */
  private makeCounter(b: Box | null) {
    if (this.counter) {
      this.stage.remove(this.counter);
      this.counter.traverse((o) => (o as Mesh).geometry?.dispose());
      this.counter = null;
    }
    if (!b) return;
    const g = new Group();
    const depth = 560;
    const tex = woodTexture();
    tex.repeat.set(1, 1);
    const mat = new MeshStandardMaterial({
      map: tex,
      roughness: 0.5,
      metalness: 0,
      color: '#d9c2b0',
    });
    const side = new MeshStandardMaterial({ map: tex, roughness: 0.7, color: '#6a4a3a' });
    const top = new Mesh(new BoxGeometry(b.w, 18, depth), mat);
    top.position.set(b.x + b.w / 2, -b.y - 9, -depth / 2 + 260);
    const fh = Math.max(40, b.h + 40);
    const front = new Mesh(new BoxGeometry(b.w, fh, 30), side);
    front.position.set(b.x + b.w / 2, -b.y - 18 - fh / 2, 260 - 15);
    g.add(top, front);
    this.counter = g;
    this.stage.add(g);
  }

  mood(m: SceneMood) {
    if (m === this.moodNow) return;
    if (m === 'oops') for (const x of this.all) x.oops();
    this.moodNow = m;
    this.wake();
  }

  /** Olhar para um ponto da tela (pixels do palco) ou para a frente (null). */
  look(p: Pt | null) {
    this.lookAt = p
      ? this.stage.localToWorld(new Vector3(p.x, -p.y, (this.input?.h ?? 800) * 0.9))
      : null;
    this.wake();
  }

  key() {
    for (const x of this.all) x.key();
    this.wake();
  }

  cheer() {
    this.all.forEach((x, i) => x.cheer(i * 70));
    this.wake();
  }

  /** Aba no fundo ou palco fora da tela: para de desenhar. */
  pause(hidden: boolean) {
    this.hidden = hidden;
    if (!hidden) this.wake();
  }

  private wake() {
    if (this.stopped || this.hidden || this.frame) return;
    this.frame = requestAnimationFrame(this.loop);
  }

  private loop() {
    this.frame = 0;
    if (this.stopped || this.hidden || !this.input) return;
    const now = performance.now();
    const t = (now - this.t0) / 1000;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
    const busy = this.all.some((x) => x.busy) || this.moodNow !== 'idle';
    // Tudo calmo: 30 quadros por segundo bastam.
    this.odd = !this.odd;
    if (!busy && this.odd && !this.reduced) {
      this.frame = requestAnimationFrame(this.loop);
      return;
    }
    this.last = now;
    const pose = poseFor(this.moodNow);
    // O olhar vem em pixels; o mundo também é em pixels (com y para baixo).
    const look = this.lookAt;
    const ctx: Ctx = { t, dt, pose, mood: this.moodNow, look, reduced: this.reduced };
    for (const x of this.all) if (x.root.visible) x.update(ctx);
    this.renderer.render(this.scene, this.camera);
    // Movimento reduzido: sem laço (cada evento desenha uma vez).
    if (!this.reduced) this.frame = requestAnimationFrame(this.loop);
  }

  dispose() {
    this.stopped = true;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.scene.traverse((o: Object3D) => {
      const x = o as Mesh;
      x.geometry?.dispose();
    });
    for (const v of Object.values(this.m)) {
      (v as MeshBasicMaterial).map?.dispose();
      (v as Material).dispose();
    }
    this.scene.environment?.dispose();
    this.renderer.dispose();
  }
}
