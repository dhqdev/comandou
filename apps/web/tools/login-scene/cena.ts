/**
 * Cena padrão da tela de entrada (0.372): um restaurante aconchegante (parede de tijolo, quadro
 * negro, prateleiras com potes e plantas, luminárias pendentes) desenhado em three.js. O
 * `render.mjs` abre esta página no Chromium sem tela, tira a foto deitada (`?forma=larga`) e em
 * pé (`?forma=alta`) e o `pos.py` desfoca e acende as luzes como numa foto de cinema.
 *
 * Só ferramenta: nada daqui entra no app.
 */
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SpotLight,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  WebGLRenderer,
} from 'three';

const q = new URLSearchParams(location.search);
const tall = q.get('forma') === 'alta';
const W = tall ? 1080 : 1920;
const H = tall ? 1920 : 1080;

let seed = 42;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const brick = canvasTex(2048, 1024, (g) => {
  g.fillStyle = '#3a2a22';
  g.fillRect(0, 0, 2048, 1024);
  const bw = 128;
  const bh = 46;
  for (let row = 0; row * bh < 1024; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let x = -bw; x < 2048 + bw; x += bw) {
      const hue = 10 + rnd() * 16;
      const l = 20 + rnd() * 13;
      g.fillStyle = `hsl(${hue} ${30 + rnd() * 16}% ${l}%)`;
      g.fillRect(x + off + 3, row * bh + 3, bw - 6, bh - 6);
      // Manchas e desgaste de tijolo velho.
      for (let k = 0; k < 6; k++) {
        g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,220,190'},${rnd() * 0.08})`;
        g.beginPath();
        g.arc(x + off + rnd() * bw, row * bh + rnd() * bh, 4 + rnd() * 14, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
});
brick.repeat.set(4.2, 3);

const wood = canvasTex(1024, 256, (g) => {
  g.fillStyle = '#5d3418';
  g.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 90; i++) {
    const y = rnd() * 256;
    g.strokeStyle = `rgba(${rnd() < 0.5 ? '30,12,4' : '150,90,45'},${0.1 + rnd() * 0.2})`;
    g.lineWidth = 0.5 + rnd() * 2.5;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 1024; x += 48) g.lineTo(x, y + Math.sin(x / 120 + i) * 3);
    g.stroke();
  }
});

const board = canvasTex(1024, 640, (g) => {
  g.fillStyle = '#23292a';
  g.fillRect(0, 0, 1024, 640);
  // Pó de giz apagado: o texto do restaurante vai por cima, na tela.
  for (let i = 0; i < 40; i++) {
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 80 + rnd() * 160);
    r.addColorStop(0, `rgba(255,255,255,${0.025 + rnd() * 0.035})`);
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.save();
    g.translate(rnd() * 1024, rnd() * 640);
    g.scale(1.8, 0.7);
    g.fillStyle = r;
    g.fillRect(-300, -300, 600, 600);
    g.restore();
  }
  // Rabiscos de giz nas bordas (sem letras).
  g.strokeStyle = 'rgba(255,250,240,0.35)';
  g.lineWidth = 4;
  g.lineCap = 'round';
  for (const [x, y] of [
    [70, 560],
    [900, 80],
  ] as const) {
    g.beginPath();
    for (let k = 0; k < 5; k++) {
      g.moveTo(x - 24, y + k * 12 - 24);
      g.lineTo(x + 24, y + k * 12 - 24 + (k % 2 ? 4 : -4));
    }
    g.stroke();
  }
  g.strokeStyle = 'rgba(255,170,90,0.45)';
  g.beginPath();
  g.moveTo(330, 470);
  g.bezierCurveTo(450, 445, 600, 470, 700, 452);
  g.stroke();
});

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new Scene();
scene.background = new Color('#120a06');
scene.fog = new FogExp2('#1a0e08', 0.035);

const camera = new PerspectiveCamera(tall ? 50 : 40, W / H, 0.1, 100);
camera.position.set(tall ? 0.15 : 0, 1.7, tall ? 5.4 : 6);
camera.lookAt(tall ? 0.15 : 0, tall ? 2.1 : 2.0, 0);

// Parede, teto com vigas e chão.
const wall = new Mesh(
  new PlaneGeometry(14, 6),
  new MeshStandardMaterial({ map: brick, roughness: 0.92, bumpMap: brick, bumpScale: 0.6 }),
);
wall.position.set(0, 2.5, 0);
wall.receiveShadow = true;
scene.add(wall);
const woodMat = new MeshStandardMaterial({ map: wood, roughness: 0.6 });
const darkWood = new MeshStandardMaterial({ map: wood, roughness: 0.7, color: '#7a5a48' });
for (let i = -3; i <= 3; i++) {
  const beam = new Mesh(new BoxGeometry(0.22, 0.26, 8), darkWood);
  beam.position.set(i * 2.1, 4.6, 2.5);
  scene.add(beam);
}
const ceil = new Mesh(new PlaneGeometry(14, 8), new MeshStandardMaterial({ color: '#1a100a' }));
ceil.rotation.x = Math.PI / 2;
ceil.position.set(0, 4.75, 3);
scene.add(ceil);

// Quadro negro com moldura de madeira.
const bw = 1.9;
const bh = 1.25;
const bx = tall ? 0.5 : 1.75;
const by = tall ? 2.7 : 2.35;
const boardMesh = new Mesh(
  new PlaneGeometry(bw, bh),
  new MeshStandardMaterial({ map: board, roughness: 0.95 }),
);
boardMesh.position.set(bx, by, 0.06);
boardMesh.receiveShadow = true;
scene.add(boardMesh);
for (const [w, h, x, y] of [
  [bw + 0.16, 0.08, 0, bh / 2 + 0.04],
  [bw + 0.16, 0.08, 0, -bh / 2 - 0.04],
  [0.08, bh, -bw / 2 - 0.04, 0],
  [0.08, bh, bw / 2 + 0.04, 0],
] as const) {
  const f = new Mesh(new BoxGeometry(w, h, 0.07), woodMat);
  f.position.set(bx + x, by + y, 0.06);
  f.castShadow = true;
  scene.add(f);
}

// Prateleiras com potes, garrafas e plantas.
const glass = (c: string) =>
  new MeshPhysicalMaterial({
    color: c,
    roughness: 0.08,
    metalness: 0,
    clearcoat: 1,
    transparent: true,
    opacity: 0.72,
  });
const jarMats = ['#c98b3a', '#7a8f3a', '#d9c7a5', '#a2532b', '#e3b25b'].map(glass);
const lidMat = new MeshStandardMaterial({ color: '#2b2b2b', metalness: 0.6, roughness: 0.4 });
const potMat = new MeshStandardMaterial({ color: '#b5643c', roughness: 0.8 });
const leafMats = ['#3f7d34', '#4f9a3c', '#2f6a2c', '#5aa845'].map(
  (c) => new MeshStandardMaterial({ color: c, roughness: 0.6 }),
);

function plant(x: number, y: number, z: number, s: number, hanging = false) {
  const g = new Group();
  const pot = new Mesh(new CylinderGeometry(0.13 * s, 0.1 * s, 0.2 * s, 20), potMat);
  pot.position.y = 0.1 * s;
  pot.castShadow = true;
  g.add(pot);
  const n = hanging ? 26 : 34;
  for (let i = 0; i < n; i++) {
    const leaf = new Mesh(new SphereGeometry(0.07 * s, 10, 8), leafMats[i % leafMats.length]!);
    leaf.scale.set(1, 0.35, 2.2);
    const a = rnd() * Math.PI * 2;
    if (hanging) {
      const len = rnd() * 0.9 * s;
      leaf.position.set(Math.cos(a) * 0.16 * s, 0.1 * s - len, Math.sin(a) * 0.16 * s + 0.05);
    } else {
      const r = rnd() * 0.22 * s;
      leaf.position.set(Math.cos(a) * r, 0.25 * s + rnd() * 0.35 * s, Math.sin(a) * r);
    }
    leaf.rotation.set(rnd() * 2 - 1, a, rnd() * 2 - 1);
    leaf.castShadow = true;
    g.add(leaf);
  }
  g.position.set(x, y, z);
  scene.add(g);
}

function shelf(x: number, y: number, w: number) {
  const s = new Mesh(new BoxGeometry(w, 0.05, 0.32), woodMat);
  s.position.set(x, y, 0.18);
  s.castShadow = s.receiveShadow = true;
  scene.add(s);
  let cx = x - w / 2 + 0.12;
  while (cx < x + w / 2 - 0.12) {
    const kind = rnd();
    if (kind < 0.55) {
      const h = 0.18 + rnd() * 0.2;
      const r = 0.06 + rnd() * 0.04;
      const jar = new Mesh(new CylinderGeometry(r, r, h, 20), jarMats[Math.floor(rnd() * 5)]!);
      jar.position.set(cx, y + 0.025 + h / 2, 0.18);
      jar.castShadow = true;
      const lid = new Mesh(new CylinderGeometry(r * 1.05, r * 1.05, 0.03, 20), lidMat);
      lid.position.set(cx, y + 0.04 + h, 0.18);
      scene.add(jar, lid);
      cx += r * 2 + 0.05;
    } else if (kind < 0.8) {
      const prof = [
        new Vector2(0, 0),
        new Vector2(0.05, 0),
        new Vector2(0.05, 0.2),
        new Vector2(0.02, 0.27),
        new Vector2(0.018, 0.34),
        new Vector2(0, 0.34),
      ];
      const b = new Mesh(new LatheGeometry(prof, 20), jarMats[Math.floor(rnd() * 5)]!);
      b.position.set(cx, y + 0.025, 0.18);
      b.castShadow = true;
      scene.add(b);
      cx += 0.13;
    } else {
      plant(cx, y + 0.025, 0.18, 0.55);
      cx += 0.2;
    }
  }
}

const sx = tall ? -1.15 : -2.6;
shelf(sx, 1.35, tall ? 1.5 : 2.2);
shelf(sx, 1.95, tall ? 1.5 : 2.2);
shelf(sx, 2.55, tall ? 1.5 : 2.2);
plant(sx - 0.6, 2.58, 0.18, 0.9, true);
if (!tall) {
  shelf(4.2, 1.6, 1.6);
  plant(4.6, 1.63, 0.18, 0.9, true);
  plant(-4.6, 0, 0.6, 2.4);
}
plant(tall ? 1.4 : 3.3, 0, 0.7, 2);

// Luminárias pendentes: cúpula preta, lâmpada acesa e a luz que desenha um círculo na parede.
const shadeMat = new MeshStandardMaterial({
  color: '#1b1512',
  metalness: 0.3,
  roughness: 0.4,
  side: DoubleSide,
});
const innerMat = new MeshBasicMaterial({
  color: new Color('#ffd9a8').multiplyScalar(1.4),
  side: DoubleSide,
});
const bulbMat = new MeshBasicMaterial({ color: new Color('#fff1d6').multiplyScalar(6) });
function lamp(x: number, y: number, z: number, s = 1) {
  const g = new Group();
  const cord = new Mesh(new CylinderGeometry(0.008, 0.008, 4.8 - y, 6), shadeMat);
  cord.position.y = (4.8 - y) / 2;
  g.add(cord);
  const prof: Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    prof.push(new Vector2(0.03 + Math.sin((t * Math.PI) / 2) * 0.3 * s, -t * t * 0.26 * s));
  }
  const shade = new Mesh(new LatheGeometry(prof, 40), shadeMat);
  shade.castShadow = true;
  const inner = new Mesh(
    new LatheGeometry(
      prof.map((p) => new Vector2(p.x * 0.96, p.y - 0.006)),
      40,
    ),
    innerMat,
  );
  const bulb = new Mesh(new SphereGeometry(0.075 * s, 20, 12), bulbMat);
  bulb.position.y = -0.2 * s;
  const rim = new Mesh(new TorusGeometry(0.3 * s, 0.008, 6, 40), shadeMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -0.26 * s;
  g.add(shade, inner, bulb, rim);
  g.position.set(x, y, z);
  scene.add(g);
  const spot = new SpotLight('#ffc27a', 70 * s, 9, 0.75, 0.9, 1.6);
  spot.position.set(x, y - 0.18, z);
  spot.target.position.set(x, 0, z - 0.6);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.radius = 6;
  scene.add(spot, spot.target);
  const glow = new PointLight('#ffb468', 3.5 * s, 3.5, 1.8);
  glow.position.set(x, y - 0.3, z + 0.2);
  scene.add(glow);
}
if (tall) {
  lamp(-0.7, 3.55, 1.7, 1.1);
  lamp(1.2, 3.85, 0.9, 0.8);
} else {
  lamp(-2.2, 3.25, 1.6);
  lamp(0.15, 3.6, 0.9, 0.85);
  lamp(2.5, 3.3, 1.8);
}

// Cordão de luzinhas no alto.
const fairy = new MeshBasicMaterial({ color: new Color('#ffcf8f').multiplyScalar(5) });
for (let i = 0; i < 34; i++) {
  const t = i / 33;
  const x = -6 + t * 12;
  const b = new Mesh(new SphereGeometry(0.025, 8, 6), fairy);
  b.position.set(x, 4.15 - Math.sin(t * Math.PI * 3) ** 2 * 0.35, 0.25);
  scene.add(b);
}

// Mesa de madeira na frente (fica desfocada).
const table = new Mesh(new BoxGeometry(12, 0.08, 2.4), woodMat);
table.position.set(0, 0.78, 3.6);
table.receiveShadow = true;
scene.add(table);

scene.add(new HemisphereLight('#ffcf9e', '#2a160c', 0.14));
const fill = new PointLight('#ff9c55', 2.6, 12, 1.5);
fill.position.set(0, 2.2, 4.5);
scene.add(fill);

renderer.render(scene, camera);
(window as unknown as { ready: boolean }).ready = true;
