import { DOCUMENT_PATTERN, documentKind, normalizeDocument } from '@comandou/shared';
import {
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  FileSignature,
  ImageUp,
  MapPin,
  Paperclip,
  ScanSearch,
  Sparkles,
  Upload,
  WandSparkles,
  X,
} from 'lucide-react';
import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Alert,
  Button,
  LivePanda,
  Mascot,
  Modal,
  Spinner,
  TextField,
  type PandaMood,
} from '../../design-system';
import '../../features/onboarding/onboarding.css';
import { goTo } from '../fx';
import { loadSiteConfig, type SiteConfig } from '../host';
import { parseItems, slugPreview } from '../site-data';
import { BuildScene, useBuildBeat } from './BuildScene';
import {
  cancelCreation,
  composeFile,
  earlyWhatsapp,
  enhancePhoto,
  FILE_ACCEPT,
  findCep,
  fromBr,
  isPdf,
  itemPhoto,
  linksOf,
  locateAddress,
  logoColors,
  maskCep,
  maskDocument,
  maskPhone,
  MAX_FILES,
  menuPage,
  newLogo,
  polishLogo,
  post,
  sendPhoto,
  shortLink,
  siteSession,
  smallLogo,
  splitAddress,
  toBr,
  type Composed,
  type ContractState,
  type Created,
  type Spot,
} from './create-api';
import { fileLabel } from './any-file';
import { AttachmentThumb, FilePreviewModal } from './FilePreview';
import { takeHandoff } from './handoff';
import { DOCUMENT_KEYBOARD } from '../../lib/br-format';
import {
  countItems,
  MenuEditor,
  missingPrice,
  newKey,
  type EditCat,
  type EditItem,
} from './MenuEditor';
import { TABLES_DEFAULT, TablesCard, tablesLine, type TableSetup } from './TablesCard';
import { WhatsQr } from './WhatsQr';
import { useCnpjAutofill } from '../../features/cnpj/cnpj-lookup';
import './create.css';

// O mapa (Leaflet) só carrega quando a conversa chega no endereço.
const PlaceMap = lazy(() => import('./PlaceMap'));

/**
 * Criar o restaurante em forma de conversa, desde o começo (0.282, pedido do David: "desde o
 * inicial seja esse chat com a IA e ela vá perguntando o que é cada coisa, para quando criar o
 * domínio já conseguir acessar com tudo pronto"). É a mesma conversa dos Primeiros passos do
 * sistema, mas antes do cadastro: a pessoa manda o que tiver (link, cardápio em foto ou PDF,
 * logo, CNPJ), a IA lê tudo e a conversa confirma cada coisa (nome, cardápio, logo e cores, como
 * vende, WhatsApp, endereço, tempo de preparo). Ao lado, o cardápio de verdade montando. No fim, os
 * dados de login: o restaurante nasce e o combinado vai junto; no primeiro acesso o sistema aplica
 * tudo sozinho, sem perguntar de novo. Página própria (não janela): clicar fora não perde nada.
 */

type Step =
  | 'intro'
  | 'name'
  | 'menu'
  | 'more'
  | 'brand'
  | 'sell'
  | 'tables'
  | 'whats'
  | 'waqr'
  | 'address'
  | 'number'
  | 'street'
  | 'map'
  | 'eta'
  | 'owner'
  | 'creating'
  | 'ready'
  | 'failed';
/** Como o logo foi feito pela IA (0.326): melhorado, criado do zero ou achado no cardápio/PDF. */
type LogoMode = 'polish' | 'new' | 'menu' | 'file';
const LOGO_WORKING: Record<LogoMode, string> = {
  polish: 'Deixando o seu logo mais nítido…',
  new: 'Desenhando um logo para o seu restaurante…',
  menu: 'Procurando o logo no cardápio e refazendo em alta resolução…',
  file: 'Tirando o logo do PDF e refazendo em alta resolução…',
};
const LOGO_DONE: Record<LogoMode, string> = {
  polish: 'Fiz uma versão mais nítida do seu logo. Toque para escolher.',
  new: 'Criei um logo para o seu restaurante. Toque para escolher.',
  menu: 'Achei o logo no cardápio e refiz em alta resolução. Toque para escolher.',
  file: 'Tirei o logo do PDF e refiz em alta resolução. Toque para escolher.',
};
/** Quantas fotos de itens a IA refaz por restaurante (o mesmo limite da API). */
const MAX_AI_PHOTOS = 40;

const ORDER: Step[] = [
  'intro',
  'name',
  'menu',
  'brand',
  'sell',
  'tables',
  'whats',
  'address',
  'map',
  'eta',
  'owner',
  'creating',
  'ready',
];

/** O que o restaurante vende (para a IA desenhar o logo): as primeiras categorias do cardápio. */
function kindOf(cats: EditCat[]): string | null {
  const names = cats
    .map((c) => c.name.trim())
    .filter((n) => n && !/^card[áa]pio$/i.test(n))
    .slice(0, 3);
  return names.length ? names.join(', ') : null;
}

/** O que aparece enquanto o arquivo é lido, pelo tipo que ele parece ser. */
function readingLabel(f: File) {
  const k = fileLabel(f);
  return k === 'PDF'
    ? 'Lendo o PDF página por página'
    : k === 'Foto'
      ? 'Lendo a foto'
      : k === 'Planilha'
        ? 'Lendo a planilha'
        : 'Lendo o documento';
}

interface Msg {
  id: number;
  from: 'bot' | 'me';
  text: string;
  /** Os próprios arquivos (prévia na mensagem, 0.350.2). */
  files?: File[];
}
interface Mark {
  step: Step;
  end: number;
}

const ETAS: [number, number][] = [
  [15, 30],
  [30, 45],
  [45, 60],
  [60, 90],
];
const SELL = [
  { key: 'delivery', label: 'Entrega' },
  { key: 'pickup', label: 'Retirada no balcão' },
  { key: 'tables', label: 'Mesas no salão' },
] as const;
type SellKey = (typeof SELL)[number]['key'];

const BUILD_STEPS = [
  'Reservando o seu endereço',
  'Montando cardápio, PDV, cozinha e caixa',
  'Criando o seu login',
  'Abrindo as portas',
];

/** Zoom do mapa pelo que a busca achou (a casa, a rua, o bairro, a cidade). */
const MAP_ZOOM: Record<Spot['precision'], number> = {
  house: 17,
  street: 17,
  district: 15,
  city: 13,
  store: 13,
};

const STORE_KEY = 'cm:trial';
const EMAIL = /^\S+@\S+\.\S+$/;
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Owner {
  name: string;
  email: string;
  document: string;
  legalName: string;
  company: string;
}

/** Celular e tablet: a conversa fica presa à tela (create.css, até 960px). */
const narrow = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 960px)').matches;

/** Tela de toque: o teclado não abre sozinho ao entrar (cobria as primeiras mensagens). */
const touchScreen = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

/**
 * O nome dentro da resposta: "não, o nome é mcmax" → "Mcmax"; "se chama Cantina da Nona" →
 * "Cantina da Nona". Tudo em minúsculas ganha a primeira letra maiúscula de cada palavra.
 */
export function nameFromReply(reply: string): string {
  let t = reply
    .trim()
    .replace(/^(n[aã]o|nao|na verdade|errado|negativo)[\s,.!-]*/i, '')
    .replace(
      /^(o\s+)?(nome|restaurante|loja)(\s+(dele|da loja|do restaurante|certo|correto))?\s*(é|e|eh|:|=)\s*/i,
      '',
    )
    .replace(/^(se\s+)?chama(-se)?\s+/i, '')
    .replace(/^(é|e|eh)\s+/i, '')
    .replace(/^["'“”]+|["'“”.!]+$/g, '')
    .trim();
  if (t && t === t.toLowerCase())
    t = t
      .split(' ')
      .map((w) => (w.length > 2 || /^[a-z]/.test(w) ? w[0]!.toUpperCase() + w.slice(1) : w))
      .join(' ');
  return t;
}

/** O cardápio da IA vira a lista editável (com a foto que ela achou e o estoque sugerido). */
function catsFrom(r: Composed): EditCat[] {
  return r.menu.categories
    .filter((c) => c.items.length)
    .map((c) => ({
      key: newKey('c'),
      name: c.name,
      items: c.items.map((i) => ({
        key: newKey('i'),
        name: i.name,
        description: i.description ?? '',
        price: toBr(i.price),
        imageUrl: i.imageUrl ?? null,
        ...(i.stock !== undefined ? { stock: i.stock } : {}),
      })),
    }));
}

const nameKey = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Página nova do mesmo cardápio depois de a pessoa mexer: só entra o que ainda não está. */
function mergeCats(cur: EditCat[], next: EditCat[]): EditCat[] {
  const out = cur.map((c) => ({ ...c, items: [...c.items] }));
  const seen = new Set(out.flatMap((c) => c.items.map((i) => nameKey(i.name))));
  for (const c of next) {
    let into = out.find((x) => nameKey(x.name) === nameKey(c.name));
    for (const it of c.items) {
      if (seen.has(nameKey(it.name))) continue;
      if (!into) {
        into = { ...c, items: [] };
        out.push(into);
      }
      into.items.push(it);
      seen.add(nameKey(it.name));
    }
  }
  return out;
}

export function CreatePage() {
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [log, setLog] = useState<Msg[]>([]);
  const [step, setStep] = useState<Step>('intro');
  const [typing, setTyping] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [trail, setTrail] = useState<Mark[]>([]);
  const [session] = useState(siteSession);
  const [result, setResult] = useState<Composed | null>(null);
  // O que a conversa já combinou.
  const [name, setName] = useState('');
  const [cats, setCats] = useState<EditCat[]>([]);
  const [brand, setBrand] = useState<{
    logo: string | null;
    /** Logo trocado aqui (vai junto da criação); o da IA fica no rascunho. */
    own: boolean;
    color: string;
    accent: string;
  }>({ logo: null, own: false, color: '#e23a00', accent: '#f2b705' });
  const [sell, setSell] = useState<Set<SellKey>>(new Set(['delivery', 'pickup']));
  const [whats, setWhats] = useState('');
  const [address, setAddress] = useState('');
  // Endereço pelo CEP e o ponto no mapa (0.286).
  const [addr, setAddr] = useState<{
    cep: string;
    street: string;
    number: string;
    district: string;
  }>({ cep: '', street: '', number: '', district: '' });
  const [spot, setSpot] = useState<Spot | null>(null);
  const [located, setLocated] = useState<{ lat: number; lng: number } | null>(null);
  const [tables, setTables] = useState<TableSetup>(TABLES_DEFAULT);
  // Logo pela IA (0.286; 0.326 em quatro formas): o original segue em `brand.logo`.
  const [polish, setPolish] = useState<{
    from: string;
    mode: LogoMode;
    state: 'working' | 'done' | 'failed';
    url?: string;
    photo?: string;
    use: boolean;
    error?: string;
  } | null>(null);
  // "Criar com IA" vale uma vez por restaurante (0.326).
  const [logoMade, setLogoMade] = useState(false);
  // Fotos dos itens refeitas pela IA (0.326): o antes e o depois de cada item.
  const [shots, setShots] = useState<{
    state: 'working' | 'done';
    done: number;
    total: number;
    ok: number;
    use: boolean;
  } | null>(null);
  const shotsSaved = useRef(
    new Map<
      string,
      { before: Pick<EditItem, 'imageUrl' | 'photo'>; after: { imageUrl: string; photo: string } }
    >(),
  );
  const shotsRun = useRef<Promise<unknown>>(Promise.resolve());
  // WhatsApp por QR Code (0.326): desde a 0.349 o QR aparece na hora, ainda na conversa, numa
  // reserva do id do restaurante que vai nascer (`waToken`, vai junto no cadastro).
  const [waWant, setWaWant] = useState(false);
  // Mensagem depois da qual o QR do WhatsApp fica na conversa (0.352.1): no fim da conversa ele
  // empurrava as perguntas seguintes para cima, fora da vista.
  const [waAfter, setWaAfter] = useState<number | null>(null);
  const waToken = useRef<string | null>(null);
  const [waPhone, setWaPhone] = useState<string | null>(null);
  const loadEarlyWa = useCallback(async (start: boolean) => {
    const r = await earlyWhatsapp(waToken.current, start || !waToken.current);
    if (r.token) waToken.current = r.token;
    return r;
  }, []);
  // Cancelar a criação (0.349): apaga tudo, sem cópia.
  const [cancelAsk, setCancelAsk] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  // Humor do panda do topo por um instante (comemora cada confirmação).
  const [cheer, setCheer] = useState<PandaMood | null>(null);
  const [eta, setEta] = useState<[number, number] | null>(null);
  const [owner, setOwner] = useState<Owner>({
    name: '',
    email: '',
    document: '',
    legalName: '',
    company: '',
  });
  // CNPJ completo: a razão social vem da Receita (pelo CNPJá), sem a pessoa digitar. O endereço
  // que ficou para depois na conversa também vem de lá (no mesmo jeito do endereço perguntado,
  // "Rua, número - bairro"), e a cidade e a UF quando o mapa não achou; a pessoa ajusta na Loja
  // online. O restaurante nasce com o CNPJ no cadastro, e a nota fiscal começa por ele.
  const cnpjFound = useCnpjAutofill('site', owner.document, (r) => {
    if (r.razaoSocial) setOwner((o) => ({ ...o, legalName: r.razaoSocial }));
    const e = r.endereco;
    if (!address.trim() && e.logradouro) {
      setAddress(
        `${e.logradouro}${e.numero ? `, ${e.numero}` : ''}${e.bairro ? ` - ${e.bairro}` : ''}`,
      );
      setAddr({ cep: e.cep, street: e.logradouro, number: e.numero, district: e.bairro });
    }
    if (e.municipio || e.uf)
      setPlace((p) => ({ city: p.city || e.municipio || null, state: p.state || e.uf || null }));
  });
  const [place, setPlace] = useState<{ city: string | null; state: string | null }>({
    city: null,
    state: null,
  });
  // O que a pessoa já mexeu (a leitura nova da IA não passa por cima).
  const touched = useRef({ name: false, menu: false, brand: false, whats: false, address: false });
  /** Cores escolhidas à mão: nenhum logo novo (mandado ou da IA) troca as cores depois. */
  const colorPicked = useRef(false);
  // Campo de mandar coisas (texto e arquivos).
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [seeing, setSeeing] = useState<File | null>(null);
  const [firstText, setFirstText] = useState('');
  const [answer, setAnswer] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Criação.
  const [created, setCreated] = useState<Created | null>(null);
  const [state, setState] = useState<'creating' | 'ready' | 'failed' | 'slow'>('creating');
  const [reachable, setReachable] = useState(false);
  const [contract, setContract] = useState<ContractState | null>(null);
  const [copied, setCopied] = useState(false);

  const seq = useRef(0);
  const logLen = useRef(0);
  const timers = useRef<number[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const logoPicker = useRef<HTMLInputElement>(null);
  // Páginas do cardápio mandadas (fotos e PDFs): a IA acha o logo nelas (0.326).
  const menuFiles = useRef<File[]>([]);
  const logoSeq = useRef(0);
  const started = useRef(false);
  // Rascunho começado por uma foto ou pelo logo antes de a IA ler algo (sem `result` ainda).
  const draftClaim = useRef<string | null>(null);
  // Fotos dos itens sobem uma de cada vez (a primeira pode criar o rascunho).
  const photoQueue = useRef<Promise<unknown>>(Promise.resolve());
  const claimNow = () => result?.claim ?? draftClaim.current;

  const push = useCallback((from: Msg['from'], t: string, f?: File[]) => {
    logLen.current++;
    setLog((cur) => [...cur, { id: ++seq.current, from, text: t, ...(f ? { files: f } : {}) }]);
    // Cada resposta da pessoa: o panda do topo comemora por um instante.
    if (from === 'me' && !reduced()) {
      setCheer('joy');
      timers.current.push(window.setTimeout(() => setCheer(null), 1400));
    }
  }, []);

  /** O mascote fala as frases em sequência e libera a resposta do passo. */
  const say = useCallback(
    (lines: string[], next: Step) => {
      const gap = reduced() ? 0 : 480;
      setTyping(true);
      lines.forEach((line, i) =>
        timers.current.push(
          window.setTimeout(
            () => {
              push('bot', line);
              if (i === lines.length - 1) {
                const at = logLen.current;
                setTyping(false);
                setStep(next);
                setTrail((t) => [...t, { step: next, end: at }]);
              }
            },
            gap * (i + 1),
          ),
        ),
      );
    },
    [push],
  );

  // Título da página e a configuração do site (IA ligada, dias de teste).
  useEffect(() => {
    document.title = 'Criar meu restaurante · Comandou';
    void loadSiteConfig().then(setConfig);
    window.scrollTo(0, 0);
    // Celular: a conversa fica presa à tela (create.css) e a página de trás não rola.
    document.documentElement.classList.add('stc-open');
    // A página de trás nunca fica rolada sem o teclado: rolada, a conversa presa à tela saía do
    // lugar e o toque caía fora dos botões (iPhone, 0.352.1).
    const root = document.documentElement;
    const pin = () => {
      if (window.scrollY !== 0 && !root.classList.contains('cm-kb-open') && narrow())
        window.scrollTo(0, 0);
    };
    window.addEventListener('scroll', pin, { passive: true });
    const pending = timers.current;
    return () => {
      window.removeEventListener('scroll', pin);
      document.documentElement.classList.remove('stc-open');
      pending.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  // Celular: a conversa rola por dentro (create.css). Quando o teclado abre e a conversa
  // encolhe, quem estava no fim continua vendo a última mensagem.
  useEffect(() => {
    const el = thread.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let atEnd = true;
    const onScroll = () => {
      atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    };
    const ro = new ResizeObserver(() => {
      if (atEnd) el.scrollTop = el.scrollHeight;
    });
    // O que cresce depois de aparecer (o mapa que carrega, a foto, a cena da loja) também
    // mantém quem estava no fim vendo o fim.
    const watch = () => {
      for (const c of Array.from(el.children)) ro.observe(c);
    };
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(watch);
    el.addEventListener('scroll', onScroll, { passive: true });
    ro.observe(el);
    watch();
    mo?.observe(el, { childList: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
      mo?.disconnect();
    };
  }, []);

  // Acompanha o fim da conversa. No celular quem rola é a conversa (create.css): rola só ela.
  // O scrollIntoView rolava a página inteira no iPhone e a conversa presa à tela subia junto,
  // com os botões fora do lugar do toque ("quebra ao subir, não consigo clicar", 0.352.1).
  useEffect(() => {
    const el = thread.current;
    const behavior = reduced() ? 'auto' : 'smooth';
    if (el && el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY !== 'visible')
      el.scrollTo({ top: el.scrollHeight, behavior });
    else end.current?.scrollIntoView({ block: 'end', behavior });
  }, [log.length, typing, step, reading, polish?.state, spot]);

  // Sair da página no meio perde a conversa: o navegador pergunta antes.
  const dirty = log.length > 2 && !created;
  useEffect(() => {
    if (!dirty) return;
    const on = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', on);
    return () => window.removeEventListener('beforeunload', on);
  }, [dirty]);

  // ---------------------------------------------------------------- leitura pela IA

  /** O que a IA achou entra no combinado (sem passar por cima do que a pessoa já mexeu). */
  const fill = (r: Composed) => {
    setResult(r);
    const t = touched.current;
    if (!t.name && r.site.name) setName(r.site.name);
    const next = catsFrom(r);
    if (next.length) setCats((cur) => (t.menu && cur.length ? mergeCats(cur, next) : next));
    if (!t.brand)
      setBrand((b) => ({
        ...b,
        logo: b.own ? b.logo : (r.site.logoUrl ?? b.logo),
        color: r.site.brandColor ?? b.color,
        accent: r.site.accentColor ?? b.accent,
      }));
    if (!t.whats && r.store.whatsapp) setWhats(maskPhone(r.store.whatsapp));
    if (!t.address && r.store.address) setAddress(r.store.address);
    setPlace({ city: r.store.city, state: r.store.state });
    setOwner((o) => ({
      ...o,
      document: o.document || maskDocument(r.legal.document ?? ''),
      legalName: o.legalName || r.legal.legalName || '',
    }));
  };

  /** O que a IA montou de estoque (insumos e fichas), contado no passo do cardápio. */
  const stockNote = useRef<string | null>(null);
  /** Estoque sugerido pela IA (o sistema usa para começar o controle de estoque). */
  const suggestStock = async (claim: string, tries = 0): Promise<void> => {
    try {
      const r = await post<{ busy: boolean; menu: Composed['menu'] }>('stock', { claim });
      const byName = new Map<string, { qty: number; min: number } | null>();
      for (const c of r.menu.categories)
        for (const i of c.items) if (i.stock !== undefined) byName.set(nameKey(i.name), i.stock);
      setCats((cur) =>
        cur.map((c) => ({
          ...c,
          items: c.items.map((i) =>
            i.stock === undefined && byName.has(nameKey(i.name))
              ? { ...i, stock: byName.get(nameKey(i.name)) }
              : i,
          ),
        })),
      );
      // Estoque por insumos (0.324): conta uma vez o que montou, com os primeiros insumos.
      const supplies = r.menu.supplies ?? [];
      const withRecipe = r.menu.categories.reduce(
        (n, c) => n + c.items.filter((i) => i.recipe?.length).length,
        0,
      );
      if (supplies.length && withRecipe && !stockNote.current) {
        const some = supplies
          .slice(0, 3)
          .map((x) => x.name.toLocaleLowerCase('pt-BR'))
          .join(', ');
        stockNote.current = `Também deixei o estoque montado: ${supplies.length} ${supplies.length === 1 ? 'insumo' : 'insumos'} (${some}…) e a ficha técnica de ${withRecipe} ${withRecipe === 1 ? 'item' : 'itens'}. Cada venda já desconta os ingredientes; as quantidades você confere no Estoque.`;
      }
      if (r.busy && tries < 8) window.setTimeout(() => void suggestStock(claim, tries + 1), 2500);
    } catch {
      /* sem sugestão agora: o estoque fica para depois */
    }
  };

  /** Itens escritos com o preço (um por linha) direto no cardápio, sem IA. Devolve quantos. */
  const addTyped = (t: string) => {
    const typed = parseItems(t, 200).filter((i) => i.price);
    if (!typed.length) return 0;
    touched.current.menu = true;
    setCats((cur) =>
      mergeCats(cur, [
        {
          key: newKey('c'),
          name: 'Cardápio',
          items: typed.map((i) => ({
            key: newKey('i'),
            name: i.name,
            description: '',
            price: i.price ?? '',
            imageUrl: null,
          })),
        },
      ]),
    );
    return typed.length;
  };

  /** Manda o texto e os arquivos para a IA, um de cada vez, e soma no rascunho. */
  const send = async (t: string, list: File[]): Promise<Composed | null> => {
    let claim = result?.claim ?? draftClaim.current ?? undefined;
    let last: Composed | null = null;
    let failed: string | null = null;
    // Primeiro os arquivos: o texto costuma falar deles ("o nome está no PDF").
    for (const [n, f] of list.entries()) {
      setReading(
        list.length > 1 ? `Lendo os arquivos (${n + 1} de ${list.length})` : readingLabel(f),
      );
      if (menuFiles.current.length < 4) menuFiles.current.push(f);
      try {
        last = await composeFile(f, { session, claim });
        claim = last.claim;
        fill(last);
      } catch (e) {
        failed = e instanceof TypeError ? 'Sem conexão agora' : (e as Error).message;
      }
    }
    if (t.trim()) {
      setReading(
        linksOf(t).length ? 'Abrindo os links e lendo o texto' : 'Lendo o que você escreveu',
      );
      try {
        last = await post<Composed>('compose', {
          text: t.trim().slice(0, 6000),
          session,
          ...(claim ? { claim } : {}),
        });
        claim = last.claim;
        fill(last);
      } catch (e) {
        // A IA caiu: o que foi escrito com o preço (um por linha) entra assim mesmo, sem IA.
        if (!addTyped(t)) failed = (e as Error).message;
      }
    }
    setReading(null);
    if (last?.menu.stockPending) void suggestStock(last.claim);
    if (failed) setError(failed);
    return last ?? result;
  };

  /** Primeira mensagem (ou "mandar mais"): lê e segue para o próximo passo que falta. */
  const sendParts = async (t: string, list: File[], back: Step | null) => {
    push(
      'me',
      t.trim() || (list.length === 1 ? 'Mandei um arquivo' : 'Mandei os arquivos'),
      list.length ? [...list] : undefined,
    );
    if (!firstText && t.trim()) setFirstText(t.trim());
    setText('');
    setFiles([]);
    setError(null);
    if (!config?.ai) {
      // Sem IA no site: os itens escritos com o preço (um por linha) entram no cardápio.
      const typed = addTyped(t);
      if (back === 'menu')
        return say(
          typed
            ? [`Anotei ${typed} ${typed === 1 ? 'item' : 'itens'}. Confira:`]
            : ['Não achei itens com preço. Escreva um por linha, assim: X-Burger 28,90'],
          typed ? 'menu' : 'more',
        );
      return askName(null);
    }
    const r = await send(t, list);
    if (back === 'menu') return askMenu(r, true);
    const got = r
      ? [
          r.menu.items > 0 &&
            `${r.menu.items} ${r.menu.items === 1 ? 'item' : 'itens'} em ${r.menu.categories.length} ${r.menu.categories.length === 1 ? 'categoria' : 'categorias'}`,
          r.site.logoUrl && 'o logo',
          r.store.address && 'o endereço',
          r.store.whatsapp && 'o WhatsApp',
          r.legal.document && (r.legal.document.length === 14 ? 'o CNPJ' : 'o CPF'),
        ].filter((x): x is string => !!x)
      : [];
    askName(r, got.length ? `Pronto, li tudo! Achei ${got.join(', ')}.` : undefined);
  };

  // Chegou da página inicial com o campo preenchido: já começa lendo.
  useEffect(() => {
    if (started.current || !config) return;
    started.current = true;
    // Voltou para a página com o restaurante recém-criado: mostra o login de novo.
    try {
      const saved = sessionStorage.getItem(STORE_KEY);
      if (saved) {
        setCreated(JSON.parse(saved) as Created);
        setStep('creating');
        return;
      }
    } catch {
      /* sem armazenamento */
    }
    const h = takeHandoff();
    const hello = [
      'Oi! Eu sou o Comandou. 🐼',
      'Vou montar o seu restaurante com você agora. Quando ele for criado, já abre pronto para vender: cardápio, logo, cores e tudo mais.',
    ];
    // Sem IA no site, só o texto (os itens com preço) entra; arquivos ficam para o sistema.
    if (h && (config.ai || h.text.trim())) {
      say(hello, 'intro');
      const list = config.ai ? h.files.slice(0, MAX_FILES) : [];
      timers.current.push(window.setTimeout(() => void sendParts(h.text, list, null), 1100));
      return;
    }
    say(
      [
        ...hello,
        config.ai
          ? 'Me manda o que você tiver: o link do site, Instagram ou Google Maps, o cardápio (foto, PDF, Word, Excel ou texto), o logo e o CNPJ. Pode ser tudo junto.'
          : 'Para começar: como o seu restaurante se chama?',
      ],
      config.ai ? 'intro' : 'name',
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  // ---------------------------------------------------------------- perguntas

  const askName = (r: Composed | null, lead?: string) => {
    const found = touched.current.name ? name : (r?.site.name ?? name);
    if (found) return say([...(lead ? [lead] : []), `O nome do restaurante é "${found}"?`], 'name');
    say([...(lead ? [lead] : []), 'Como o seu restaurante se chama?'], 'name');
  };

  const askMenu = (r: Composed | null, again = false, lead?: string) => {
    // O estado do cardápio ainda não atualizou nesta chamada: conta pelo que a IA devolveu.
    const n = touched.current.menu
      ? countItems(cats) + (r ? countItems(catsFrom(r)) : 0)
      : r
        ? r.menu.items
        : countItems(cats);
    if (n)
      return say(
        again
          ? ['Somei ao cardápio. Confira aqui embaixo:']
          : [
              ...(lead ? [lead] : []),
              `Montei o seu cardápio com ${n} ${n === 1 ? 'item' : 'itens'}.`,
              ...(stockNote.current ? [stockNote.current] : []),
              'Confira os nomes e os preços e mude o que quiser. Pode tirar, pôr item e mudar a descrição.',
              'Toque na câmera de cada item para pôr ou trocar a foto dele.',
            ],
        'menu',
      );
    say(
      [
        config?.ai
          ? 'Ainda não tenho o seu cardápio. Me manda a foto ou o PDF dele, ou escreva os itens com o preço (um por linha).'
          : 'Escreva os itens do cardápio com o preço, um por linha (ex.: X-Burger 28,90).',
      ],
      'more',
    );
  };

  const askBrand = () =>
    say(
      [
        brand.logo
          ? 'Agora a cara da loja. Esse é o seu logo? E as cores, combinam?'
          : 'Agora a cara da loja: o logo e as cores. Mande o arquivo, peça para eu criar um logo, deixar o seu mais bonito ou achar ele no cardápio.',
      ],
      'brand',
    );
  const askSell = () => say(['Como você vende? Pode marcar mais de um.'], 'sell');
  const askTables = () =>
    say(
      [
        'Vamos montar o salão. Quantas mesas você tem?',
        'Escolha também os lugares, a taxa de serviço e quem leva o pedido à mesa.',
      ],
      'tables',
    );
  const askWhats = () =>
    say(
      [
        whats
          ? `O WhatsApp da loja é ${whats}? Ele aparece para o cliente no cardápio.`
          : 'Qual é o WhatsApp da loja? Ele aparece para o cliente no cardápio.',
      ],
      'whats',
    );
  const askWaQr = () =>
    say(
      [
        'Quer receber os pedidos e as conversas desse WhatsApp direto no Comandou?',
        'Se quiser, o QR Code aparece aqui na hora: é só escanear com o celular do restaurante.',
      ],
      'waqr',
    );
  const askAddress = (lead: string[] = []) =>
    say(
      [
        ...lead,
        ...(address
          ? [`A loja fica em "${address}"?`, 'Se não for, me diga o CEP que eu acho a rua.']
          : ['E o endereço da loja? Me diga o CEP que eu acho a rua e mostro no mapa.']),
      ],
      'address',
    );
  const askEta = (lead: string[] = []) =>
    sell.has('delivery') || sell.has('pickup')
      ? say([...lead, 'Quanto tempo leva, em média, para um pedido ficar pronto?'], 'eta')
      : askOwner(lead);
  const askOwner = (lead: string[] = []) =>
    say(
      [
        ...lead,
        'Ficou ótimo! Por último, os seus dados para o login.',
        `O e-mail recebe a senha${config?.trialDays ? ` e o teste vale ${config.trialDays} dias, sem cartão` : ''}.`,
      ],
      'owner',
    );

  // ---------------------------------------------------------------- respostas

  const answerName = (v: string) => {
    const said = v.trim().replace(/\s+/g, ' ');
    const t = nameFromReply(said);
    if (t.length < 2) return;
    touched.current.name = true;
    setName(t.slice(0, 80));
    setAnswer('');
    push('me', said);
    askMenu(result, false, `Anotado: ${t}.`);
  };
  const confirmName = () => {
    push('me', 'Sim, é esse');
    askMenu(result);
  };
  const menuDone = () => {
    const n = countItems(cats);
    const off = missingPrice(cats);
    push(
      'me',
      n ? `Cardápio conferido (${n} ${n === 1 ? 'item' : 'itens'})` : 'Monto o cardápio depois',
    );
    if (off)
      push(
        'bot',
        `${off === 1 ? '1 item ficou' : `${off} itens ficaram`} sem preço: ${off === 1 ? 'ele entra' : 'eles entram'} quando você colocar o preço no sistema.`,
      );
    askBrand();
  };
  const brandDone = () => {
    push('me', brand.logo ? 'O logo e as cores estão certos' : 'As cores estão certas');
    askSell();
  };
  const sellDone = () => {
    push(
      'me',
      SELL.filter((s) => sell.has(s.key))
        .map((s) => s.label)
        .join(', '),
    );
    if (sell.has('tables')) return askTables();
    askWhats();
  };
  const tablesDone = () => {
    push('me', tablesLine(tables));
    askWhats();
  };
  const whatsDone = (v: string | null) => {
    touched.current.whats = true;
    if (v !== null) setWhats(v);
    setAnswer('');
    const phone = v === null ? '' : v || whats;
    push('me', v === null ? 'Depois eu coloco' : phone);
    // Com o número: oferece conectar pelo QR Code assim que o restaurante existir (0.326).
    if (phone.replace(/\D/g, '').length >= 10) askWaQr();
    else askAddress();
  };
  const waQrDone = (want: boolean) => {
    setWaWant(want);
    push('me', want ? 'Sim, quero conectar' : 'Agora não');
    setWaAfter(want ? seq.current : null);
    // Voltou e desistiu: o WhatsApp reservado é desligado (o restaurante nasce sem ele).
    if (!want && waToken.current) {
      const token = waToken.current;
      waToken.current = null;
      setWaPhone(null);
      void cancelCreation({ claims: [], whatsapp: token, trial: null }).catch(() => undefined);
    }
    askAddress(
      want
        ? [
            'O QR Code está logo acima. Escaneie quando puder: enquanto isso, sigo com as perguntas.',
          ]
        : [],
    );
  };
  const addressDone = (v: string | null) => {
    touched.current.address = true;
    if (v !== null) setAddress(v);
    setAnswer('');
    push('me', v === null ? 'Depois eu coloco' : v || address);
    askEta();
  };

  /**
   * Procura o ponto no mapa e mostra o mapa na conversa (0.286, pedido do David: "o chat disse
   * que não encontrou o endereço... preciso que ele encontre de qualquer maneira"). Sem ponto:
   * tenta só a cidade; sem nada, o endereço fica guardado e o mapa é marcado depois.
   */
  const findOnMap = async (
    q: { street?: string; number?: string; district?: string; cep?: string },
    full: string,
  ) => {
    touched.current.address = true;
    setAddress(full);
    setLocated(null);
    setReading('Procurando no mapa');
    const city = place.city ?? undefined;
    const state = place.state ?? undefined;
    let found: Spot | null = null;
    try {
      found = await locateAddress({ ...q, city, state });
      if (!found && (q.cep || (city && q.street)))
        found = await locateAddress({ street: q.street, cep: q.cep, city, state });
    } catch {
      found = null;
    }
    setReading(null);
    setSpot(found);
    if (!found)
      return askEta([
        'Não consegui achar esse endereço no mapa agora.',
        'Guardei do jeito que você escreveu. Depois você marca a loja no mapa em Entregas.',
      ]);
    say(
      [
        found.precision === 'house'
          ? 'Achei! Sua loja fica aqui:'
          : 'Achei a rua. Arraste o pino até a porta da loja, se precisar:',
      ],
      'map',
    );
  };
  const cepDone = async (raw: string) => {
    const cep = raw.replace(/\D/g, '');
    if (cep.length !== 8) return;
    setAnswer('');
    push('me', maskCep(cep));
    setReading('Procurando o CEP');
    let a: Awaited<ReturnType<typeof findCep>> = null;
    try {
      a = await findCep(cep);
    } catch {
      a = null;
    }
    setReading(null);
    if (!a)
      return say(
        ['Não achei esse CEP. Escreva a rua, o número, o bairro e a cidade que eu procuro.'],
        'street',
      );
    setAddr({ cep, street: a.street, number: '', district: a.district });
    setPlace({ city: a.city || place.city, state: a.state || place.state });
    if (!a.street)
      return say(
        [`Esse CEP é de ${a.city}/${a.state}. Qual é a rua e o número da loja?`],
        'street',
      );
    say(
      [
        `Achei: ${a.street}${a.district ? `, ${a.district}` : ''}, ${a.city}/${a.state}.`,
        'Qual é o número?',
      ],
      'number',
    );
  };
  const numberDone = (v: string | null) => {
    const number = (v ?? '').trim().slice(0, 12);
    setAnswer('');
    push('me', number || 'Sem número');
    setAddr((x) => ({ ...x, number }));
    const full = `${addr.street}${number ? `, ${number}` : ''}${addr.district ? ` - ${addr.district}` : ''}`;
    void findOnMap({ street: addr.street, number, district: addr.district, cep: addr.cep }, full);
  };
  const streetDone = (v: string | null) => {
    if (v === null) return addressDone(null);
    const text = v.trim();
    if (text.length < 4) return;
    setAnswer('');
    push('me', text);
    const p = splitAddress(text);
    if (p.city) setPlace((cur) => ({ ...cur, city: p.city }));
    void findOnMap(
      { street: p.street, number: p.number, district: p.district },
      text.slice(0, 300),
    );
  };
  /** "Sim, é aí": o endereço que a IA achou vai para o mapa. */
  const addressKnown = () => {
    push('me', 'Sim, é aí');
    const p = splitAddress(address);
    void findOnMap({ ...p, cep: addr.cep || undefined }, address);
  };
  const mapDone = () => {
    if (spot) setLocated(located ?? { lat: spot.lat, lng: spot.lng });
    push('me', 'Sim, é aqui');
    askEta();
  };
  const etaDone = (e: [number, number]) => {
    setEta(e);
    push('me', `${e[0]} a ${e[1]} minutos`);
    askOwner();
  };

  /** Volta um passo: a conversa volta ao ponto da pergunta e as respostas ficam guardadas. */
  const back = () => {
    if (trail.length < 2 || typing || reading || busy) return;
    const rest = trail.slice(0, -1);
    const prev = rest[rest.length - 1]!;
    logLen.current = prev.end;
    setTrail(rest);
    setLog((cur) => cur.slice(0, prev.end));
    setStep(prev.step);
    setAnswer('');
  };

  // ---------------------------------------------------------------- fotos e logo

  const patchItem = (key: string, patch: Partial<EditItem>) =>
    setCats((cur) =>
      cur.map((c) => ({
        ...c,
        items: c.items.map((i) => (i.key === key ? { ...i, ...patch } : i)),
      })),
    );

  /** Foto de um item: aparece na hora (prévia) e sobe para o rascunho em seguida. */
  const addPhoto = async (key: string, file: File) => {
    setError(null);
    let shot: Awaited<ReturnType<typeof itemPhoto>>;
    try {
      shot = await itemPhoto(file);
    } catch {
      return setError('Não consegui abrir essa foto. Tente um JPG ou PNG.');
    }
    touched.current.menu = true;
    patchItem(key, { imageUrl: shot.url, photo: null, sending: true });
    const up = photoQueue.current.then(async () => {
      try {
        const r = await sendPhoto(shot.blob, { session, claim: claimNow() });
        draftClaim.current ??= r.claim;
        patchItem(key, { photo: r.photo, sending: false });
      } catch (e) {
        patchItem(key, { sending: false });
        setError(
          e instanceof TypeError
            ? 'Sem conexão: a foto aparece aqui, mas não foi guardada.'
            : (e as Error).message,
        );
      }
    });
    photoQueue.current = up;
  };

  /**
   * Logo com a IA (0.286; 0.326 em quatro formas, pedido do David: "ou por PDF, ou para a IA criar
   * a logo uma única vez, ou melhorar a logo que foi importada, ou identificar a logo no cardápio
   * e importar melhorando a resolução"). A pessoa escolhe a forma e depois entre o original e o
   * da IA. Nada roda sozinho: cada forma é um toque.
   */
  const runLogo = async (mode: LogoMode, input: Blob | null = null) => {
    if (polish?.state === 'working') return;
    const from = `${mode}:${++logoSeq.current}`;
    setError(null);
    setPolish({ from, mode, state: 'working', use: false });
    try {
      const o = { session, claim: claimNow(), name: name.trim() || undefined };
      let r: Awaited<ReturnType<typeof polishLogo>>;
      if (mode === 'new') {
        r = await newLogo({ ...o, kind: kindOf(cats) });
        setLogoMade(true);
      } else if (mode === 'polish') r = await polishLogo(brand.own ? brand.logo : null, o);
      else {
        // Achar no cardápio: a primeira página mandada; sem página, o logo que a IA já achou.
        let page = input;
        if (!page && menuFiles.current[0]) page = await menuPage(menuFiles.current[0]);
        r = await polishLogo(page, { ...o, fromMenu: !!page });
      }
      draftClaim.current ??= r.claim;
      setPolish((p) =>
        p?.from === from ? { from, mode, state: 'done', url: r.url, photo: r.photo, use: true } : p,
      );
      // Logo novo sem cores escolhidas: as cores da loja saem dele.
      if (!touched.current.brand && !colorPicked.current) {
        const [c1, c2] = await logoColors(r.url).catch(() => [] as string[]);
        if (c1 && !colorPicked.current)
          setBrand((cur) => ({ ...cur, color: c1, accent: c2 && c2 !== c1 ? c2 : cur.accent }));
      }
    } catch (e) {
      const msg = e instanceof TypeError ? 'Sem conexão agora.' : (e as Error).message;
      setPolish((p) =>
        p?.from === from ? { from, mode, state: 'failed', use: false, error: msg } : p,
      );
    }
  };

  /**
   * Fotos profissionais com a IA (0.326, pedido do David: "não usar exatamente as imagens e sim
   * criar elas de uma maneira mais bonita... melhorar a qualidade, o fundo, a nitidez"): cada foto
   * que veio do cardápio volta como foto de estúdio, duas de cada vez. Dá para voltar às
   * originais (e de novo às da IA) sem gastar outra vez.
   */
  const withPhotos = cats.flatMap((c) => c.items).filter((i) => i.imageUrl && i.name.trim());
  const enhanceAll = () => {
    if (shots?.state === 'working') return;
    const saved = shotsSaved.current;
    const todo = withPhotos
      .filter((i) => !saved.has(i.key) || saved.get(i.key)!.after.imageUrl !== i.imageUrl)
      .slice(0, Math.max(0, MAX_AI_PHOTOS - saved.size));
    if (!todo.length) return;
    setError(null);
    setShots({ state: 'working', done: 0, total: todo.length, ok: 0, use: true });
    const one = async (it: EditItem) => {
      patchItem(it.key, { sending: true });
      try {
        const r = await enhancePhoto(it.imageUrl!, { session, claim: claimNow(), name: it.name });
        draftClaim.current ??= r.claim;
        saved.set(it.key, {
          before: { imageUrl: it.imageUrl, photo: it.photo },
          after: { imageUrl: r.url, photo: r.photo },
        });
        patchItem(it.key, { imageUrl: r.url, photo: r.photo, sending: false });
        setShots((s) => s && { ...s, done: s.done + 1, ok: s.ok + 1 });
        return true;
      } catch (e) {
        patchItem(it.key, { sending: false });
        setShots((s) => s && { ...s, done: s.done + 1 });
        // Acabou o limite ou a IA caiu: as que faltam ficam como estão.
        if (!(e instanceof TypeError)) setError((e as Error).message);
        return false;
      }
    };
    const run = (async () => {
      const queue = [...todo];
      // A primeira sozinha quando ainda não há rascunho (ela cria o rascunho).
      if (!claimNow()) {
        const first = queue.shift()!;
        if (!(await one(first)) && !claimNow()) queue.length = 0;
      }
      const lane = async () => {
        for (let it = queue.shift(); it; it = queue.shift()) await one(it);
      };
      await Promise.all([lane(), lane()]);
      touched.current.menu = true;
      // Nenhuma deu certo: o cartão volta ao começo (o erro aparece embaixo) para tentar de novo.
      setShots((s) =>
        s && saved.size ? { ...s, state: 'done', ok: saved.size, use: true } : null,
      );
    })();
    shotsRun.current = run;
  };
  /** Troca entre as fotos da IA e as originais (sem chamar a IA de novo). */
  const toggleShots = (use: boolean) => {
    for (const [key, v] of shotsSaved.current)
      patchItem(key, use ? { ...v.after } : { imageUrl: v.before.imageUrl, photo: v.before.photo });
    setShots((s) => s && { ...s, use });
  };
  const shownLogo = polish?.use && polish.url ? polish.url : brand.logo;

  // ---------------------------------------------------------------- criar

  const ownerIssues = {
    name: owner.name.trim().length >= 2 ? null : 'Escreva o seu nome.',
    email: EMAIL.test(owner.email.trim()) ? null : 'Confira o e-mail: falta alguma parte.',
    // O CNPJ novo (desde 07/2026) pode ter letras.
    document:
      !normalizeDocument(owner.document) || DOCUMENT_PATTERN.test(normalizeDocument(owner.document))
        ? null
        : 'CPF tem 11 números e CNPJ tem 14.',
  };
  const show = (k: keyof typeof ownerIssues) => (tried ? (ownerIssues[k] ?? undefined) : undefined);

  const create = async () => {
    setTried(true);
    if (ownerIssues.name || ownerIssues.email || ownerIssues.document || busy) return;
    setBusy(true);
    setError(null);
    try {
      // Foto ainda subindo (ou a IA refazendo as fotos): espera terminar (vai junto no combinado).
      await photoQueue.current;
      await shotsRun.current;
      const claim = claimNow();
      const doc = normalizeDocument(owner.document);
      const phone = whats.replace(/\D/g, '');
      const c = await post<Created>('trials', {
        ...(waWant && waToken.current ? { whatsapp: waToken.current } : {}),
        restaurant: (name.trim() || 'Meu restaurante').slice(0, 80),
        name: owner.name.trim(),
        email: owner.email.trim(),
        phone: phone.length >= 10 ? phone : null,
        document: doc || null,
        legalName: documentKind(doc) === 'cnpj' ? owner.legalName.trim() || null : null,
        city: place.city,
        state: place.state,
        source: firstText
          ? { kind: 'compose', value: firstText.slice(0, 6000) }
          : { kind: 'none', value: '' },
        ...(claim ? { aiSite: claim } : {}),
        session,
        setup: {
          categories: cats
            .map((c) => ({
              name: c.name.trim() || 'Cardápio',
              items: c.items
                .filter((i) => i.name.trim())
                .map((i) => ({
                  name: i.name.trim().slice(0, 120),
                  description: i.description.trim().slice(0, 400) || null,
                  price: fromBr(i.price),
                  ...(i.photo ? { imageUrl: i.photo } : {}),
                  ...(i.stock !== undefined ? { stock: i.stock } : {}),
                })),
            }))
            .filter((c) => c.items.length),
          store: {
            brandColor: brand.color,
            accentColor: brand.accent,
            logoUrl: polish?.use && polish.photo ? polish.photo : brand.own ? brand.logo : null,
            whatsapp: phone.length >= 10 ? phone : null,
            address: address.trim() || null,
            cep: addr.cep || null,
            city: place.city,
            state: place.state,
            location: located,
          },
          sell: {
            delivery: sell.has('delivery'),
            pickup: sell.has('pickup'),
            tables: sell.has('tables'),
          },
          tables: sell.has('tables') ? tables : null,
          eta: eta ? { min: eta[0], max: eta[1] } : null,
        },
        company: owner.company,
      });
      push('me', 'Criar meu restaurante');
      setState('creating');
      setReachable(false);
      setContract(null);
      setCreated(c);
      setStep('creating');
      try {
        sessionStorage.setItem(STORE_KEY, JSON.stringify(c));
      } catch {
        /* sem armazenamento: o login segue na tela e no e-mail */
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Acompanha a criação e depois confere se o endereço novo já responde.
  useEffect(() => {
    if (!created || state === 'ready' || state === 'failed') return;
    let alive = true;
    let n = 0;
    const poll = async () => {
      if (!alive) return;
      n++;
      try {
        const r = await fetch(`/api/v1/public/site/trials/${created.token}`, {
          headers: { Accept: 'application/json' },
        });
        if (r.status === 404) return setState('ready');
        const s = (await r.json()) as { state: 'creating' | 'ready' | 'failed' };
        if (!alive) return;
        if (s.state === 'ready') return setState('ready');
        if (s.state === 'failed') {
          setState('failed');
          try {
            sessionStorage.removeItem(STORE_KEY);
          } catch {
            /* segue */
          }
          return;
        }
      } catch {
        /* rede oscilou: tenta de novo */
      }
      if (n > 60) setState('slow');
      window.setTimeout(poll, n < 10 ? 1200 : 3000);
    };
    void poll();
    return () => {
      alive = false;
    };
  }, [created]);

  const loadContract = async () => {
    if (!created) return;
    setContract((c) => ({ url: c?.url ?? null, signed: false, reason: null, loading: true }));
    try {
      const r = await post<{ url: string | null; signed: boolean; reason: string | null }>(
        `trials/${created.token}/contract`,
        {},
      );
      setContract({ ...r, loading: false });
    } catch (e) {
      setContract({ url: null, signed: false, reason: (e as Error).message, loading: false });
    }
  };
  useEffect(() => {
    if (created && state === 'ready' && !contract) void loadContract();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [created, state]);

  useEffect(() => {
    if (!created || state !== 'ready' || reachable) return;
    let alive = true;
    let n = 0;
    const ping = () => {
      if (!alive) return;
      n++;
      const img = new Image();
      img.onload = () => alive && setReachable(true);
      img.onerror = () => (n > 20 ? alive && setReachable(true) : window.setTimeout(ping, 3000));
      img.src = `${created.url}/favicon.svg?t=${Date.now()}`;
    };
    ping();
    return () => {
      alive = false;
    };
  }, [created, state, reachable]);

  /**
   * Cancelar (0.349, pedido do David: "vai dar rollback e excluir tudo, sem backup sem nada"):
   * antes do cadastro apaga os rascunhos e o WhatsApp reservado; depois, exclui o restaurante
   * inteiro. Volta para o início do site.
   */
  const cancelAll = async () => {
    if (cancelling) return;
    setCancelling(true);
    setCancelError(null);
    for (const t of timers.current) window.clearTimeout(t);
    try {
      await cancelCreation({
        claims: [...new Set([result?.claim, draftClaim.current].filter((c): c is string => !!c))],
        whatsapp: waToken.current,
        trial: created?.token ?? null,
      });
      try {
        sessionStorage.removeItem(STORE_KEY);
      } catch {
        /* segue */
      }
      window.location.assign('/');
    } catch (e) {
      setCancelError((e as Error).message);
      setCancelling(false);
    }
  };

  const enter = () => {
    if (!created) return;
    try {
      sessionStorage.removeItem(STORE_KEY);
    } catch {
      /* segue */
    }
    window.location.assign(`${created.url}/entrar#${created.entry}`);
  };
  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(
        `${created.url}\nLogin: ${created.email}\nSenha: ${created.password}`,
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* os dados estão na tela */
    }
  };

  // ---------------------------------------------------------------- tela

  const base = window.location.host.replace(/^www\./, '');
  const slug = created?.slug ?? slugPreview(name);
  const at = typing || reading ? null : step;
  const progress =
    step === 'more'
      ? ORDER.indexOf('menu')
      : step === 'waqr'
        ? ORDER.indexOf('whats')
        : step === 'number' || step === 'street'
          ? ORDER.indexOf('address')
          : step === 'failed'
            ? ORDER.indexOf('creating')
            : Math.max(0, ORDER.indexOf(step));
  // A obra do panda anda no seu ritmo e só mostra o "está no ar" quando acabou de construir.
  const { beat, built } = useBuildBeat(!!created && state !== 'failed', state === 'ready');
  const phase =
    created && state === 'ready' && built
      ? 'ready'
      : created && state === 'failed'
        ? 'failed'
        : null;

  const composer = (hint: string, onSend: () => void, extra?: ReactNode) => (
    <form
      className="stc-compose"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() || files.length) onSend();
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        // Qualquer arquivo (0.350.2): a leitura decide pelo conteúdo no envio.
        const list = [...e.dataTransfer.files].filter((f) => f.size > 0);
        if (list.length) setFiles((cur) => [...cur, ...list].slice(0, MAX_FILES));
      }}
    >
      {files.length > 0 && (
        <div className="stc-compose__files">
          {files.map((f, i) => (
            <AttachmentThumb
              key={`${f.name}-${i}`}
              file={f}
              onOpen={() => setSeeing(f)}
              onRemove={() => setFiles((cur) => cur.filter((_, k) => k !== i))}
            />
          ))}
        </div>
      )}
      <textarea
        className="stc-compose__text"
        aria-label="Mensagem"
        rows={2}
        maxLength={6000}
        autoFocus={!touchScreen()}
        placeholder={hint}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault();
            setFiles((cur) => [...cur, ...e.clipboardData.files].slice(0, MAX_FILES));
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && (text.trim() || files.length)) {
            e.preventDefault();
            onSend();
          }
        }}
      />
      <div className="stc-compose__bar">
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept={FILE_ACCEPT}
          onChange={(e) => {
            const list = [...(e.target.files ?? [])];
            if (list.length) setFiles((cur) => [...cur, ...list].slice(0, MAX_FILES));
            e.target.value = '';
          }}
        />
        {config?.ai && (
          <button
            type="button"
            className="stc-compose__attach"
            onClick={() => picker.current?.click()}
            disabled={files.length >= MAX_FILES}
          >
            <Paperclip size={17} aria-hidden /> Anexar
          </button>
        )}
        {linksOf(text).map((l) => (
          <span key={l} className="stc-link">
            {shortLink(l)}
          </span>
        ))}
        {extra}
        <button
          type="submit"
          className="onb-send"
          aria-label="Enviar"
          disabled={!text.trim() && !files.length}
        >
          <ArrowUp size={16} aria-hidden />
        </button>
      </div>
    </form>
  );

  const input = (
    placeholder: string,
    done: (v: string | null) => void,
    o: { tel?: boolean; value: string; skip?: string; mode?: 'numeric' },
  ) => (
    <form
      className="onb-input"
      onSubmit={(e) => {
        e.preventDefault();
        done(answer.trim() || o.value);
      }}
    >
      <input
        autoFocus={!touchScreen()}
        type={o.tel ? 'tel' : 'text'}
        inputMode={o.tel ? 'tel' : o.mode}
        aria-label={placeholder}
        placeholder={o.value || placeholder}
        value={answer}
        maxLength={o.tel ? 20 : 300}
        onChange={(e) => setAnswer(o.tel ? maskPhone(e.target.value) : e.target.value)}
      />
      <button type="button" className="onb-skip" onClick={() => done(null)}>
        {o.skip ?? 'Depois'}
      </button>
      <button
        type="submit"
        className="onb-send"
        aria-label="Enviar"
        disabled={!answer.trim() && !o.value}
      >
        <ArrowUp size={16} aria-hidden />
      </button>
    </form>
  );

  // WhatsApp na hora (0.349): o QR fica na conversa até conectar ou o restaurante nascer.
  const waCard =
    waWant && !created ? (
      <div className="stc-card stc-wacard">
        <WhatsQr load={loadEarlyWa} auto onConnected={setWaPhone} />
      </div>
    ) : null;

  let reply: ReactNode = null;
  if (at === 'intro')
    reply = composer(
      'Cole o link, escreva o cardápio ou anexe um arquivo…',
      () => void sendParts(text, files, null),
      <button
        type="button"
        className="onb-skip"
        onClick={() => {
          push('me', 'Prefiro ir respondendo');
          askName(null);
        }}
      >
        Não tenho agora
      </button>,
    );
  else if (at === 'more')
    reply = composer(
      'Anexe a foto ou o PDF, ou escreva os itens com o preço…',
      () => void sendParts(text, files, 'menu'),
      <button
        type="button"
        className="onb-skip"
        onClick={() => (countItems(cats) ? askMenu(result) : menuDone())}
      >
        {countItems(cats) ? 'Voltar ao cardápio' : 'Monto depois'}
      </button>,
    );
  else if (at === 'name')
    reply = (
      <>
        {name && !answer && (
          <div className="onb-choices stc-confirm">
            <Button onClick={confirmName}>Sim, é esse</Button>
          </div>
        )}
        <form
          className="onb-input"
          onSubmit={(e) => {
            e.preventDefault();
            answerName(answer);
          }}
        >
          <input
            autoFocus={!touchScreen()}
            aria-label="Nome do restaurante"
            placeholder={name ? 'Ou escreva outro nome' : 'Nome do restaurante'}
            value={answer}
            maxLength={80}
            onChange={(e) => setAnswer(e.target.value)}
          />
          <button
            type="submit"
            className="onb-send"
            aria-label="Enviar"
            disabled={answer.trim().length < 2}
          >
            <ArrowUp size={16} aria-hidden />
          </button>
        </form>
      </>
    );
  else if (at === 'menu')
    reply = (
      <div className="onb-choices">
        <Button onClick={menuDone}>Está certo, continuar</Button>
        {config?.ai && (
          <Button
            variant="secondary"
            icon={<Paperclip size={15} />}
            onClick={() => say(['Pode mandar: eu leio e somo ao cardápio.'], 'more')}
          >
            Mandar mais páginas
          </Button>
        )}
      </div>
    );
  else if (at === 'brand')
    reply = (
      <div className="onb-choices">
        <Button onClick={brandDone}>Está certo</Button>
      </div>
    );
  else if (at === 'sell')
    reply = (
      <div className="onb-choices">
        {SELL.map((s) => (
          <button
            key={s.key}
            type="button"
            className="onb-chip"
            aria-pressed={sell.has(s.key)}
            onClick={() =>
              setSell((cur) => {
                const n = new Set(cur);
                if (!n.delete(s.key)) n.add(s.key);
                return n;
              })
            }
          >
            {sell.has(s.key) && <Check size={14} aria-hidden />}
            {s.label}
          </button>
        ))}
        <Button disabled={sell.size === 0} onClick={sellDone}>
          Continuar
        </Button>
      </div>
    );
  else if (at === 'whats')
    reply = (
      <>
        {whats && !answer && (
          <div className="onb-choices stc-confirm">
            <Button onClick={() => whatsDone(whats)}>Sim, é esse</Button>
          </div>
        )}
        {input('(11) 99999-9999', whatsDone, { tel: true, value: whats })}
      </>
    );
  else if (at === 'waqr')
    reply = (
      <div className="onb-choices">
        <Button onClick={() => waQrDone(true)}>Sim, quero conectar</Button>
        <Button variant="secondary" onClick={() => waQrDone(false)}>
          Agora não
        </Button>
      </div>
    );
  else if (at === 'tables')
    reply = (
      <div className="onb-choices">
        <Button onClick={tablesDone}>Continuar</Button>
      </div>
    );
  else if (at === 'address')
    reply = (
      <>
        <div className="onb-choices stc-confirm">
          {address && !answer && <Button onClick={addressKnown}>Sim, é aí</Button>}
          <button
            type="button"
            className="onb-chip"
            onClick={() => {
              push('me', 'Não sei o CEP');
              say(['Sem problema. Escreva a rua, o número, o bairro e a cidade.'], 'street');
            }}
          >
            Não sei o CEP
          </button>
        </div>
        <form
          className="onb-input"
          onSubmit={(e) => {
            e.preventDefault();
            void cepDone(answer);
          }}
        >
          <input
            autoFocus={!touchScreen()}
            inputMode="numeric"
            autoComplete="postal-code"
            aria-label="CEP da loja"
            placeholder="CEP da loja (00000-000)"
            value={answer}
            maxLength={9}
            onChange={(e) => setAnswer(maskCep(e.target.value))}
          />
          <button type="button" className="onb-skip" onClick={() => addressDone(null)}>
            Depois
          </button>
          <button
            type="submit"
            className="onb-send"
            aria-label="Procurar o CEP"
            disabled={answer.replace(/\D/g, '').length !== 8}
          >
            <ArrowUp size={16} aria-hidden />
          </button>
        </form>
      </>
    );
  else if (at === 'number')
    reply = input('Número', numberDone, { value: '', skip: 'Sem número', mode: 'numeric' });
  else if (at === 'street')
    reply = input('Rua, número, bairro e cidade', streetDone, { value: '' });
  else if (at === 'map')
    reply = (
      <div className="onb-choices">
        <Button icon={<MapPin size={15} />} onClick={mapDone}>
          Sim, é aqui
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            push('me', 'Mudar o endereço');
            setSpot(null);
            say(['Tudo bem. Qual é o CEP da loja?'], 'address');
          }}
        >
          Mudar o endereço
        </Button>
      </div>
    );
  else if (at === 'eta')
    reply = (
      <div className="onb-choices">
        {ETAS.map((e) => (
          <button
            key={e[0]}
            type="button"
            className="onb-chip"
            aria-pressed={eta?.[0] === e[0]}
            onClick={() => etaDone(e)}
          >
            {e[0]} a {e[1]} min
          </button>
        ))}
      </div>
    );

  return (
    <div className="stc">
      <header className="stc-head">
        <button
          type="button"
          className="onb-back"
          aria-label="Voltar ao passo anterior"
          hidden={trail.length < 2 || !!created}
          disabled={!!typing || !!reading || busy}
          onClick={back}
        >
          <ArrowLeft size={16} aria-hidden />
          Voltar
        </button>
        <a
          className="stc-brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            if (dirty && !window.confirm('Sair agora? A conversa ainda não virou restaurante.'))
              return;
            goTo('/');
          }}
        >
          <LivePanda
            size={34}
            badge
            mood={
              phase === 'ready'
                ? 'joy'
                : (cheer ?? (reading ? 'thinking' : typing ? 'talking' : 'idle'))
            }
          />
          <span>
            <strong>Comandou</strong>
            <small>
              {reading
                ? `${reading}…`
                : typing
                  ? 'Escrevendo…'
                  : phase === 'ready'
                    ? 'Seu restaurante está no ar'
                    : 'Criando o seu restaurante'}
            </small>
          </span>
        </a>
        {slug && (
          <span className="stc-addr" title="O endereço do seu restaurante">
            <b>{slug}</b>.{base}
          </span>
        )}
        {(log.length > 2 || created) && (
          <Button
            variant="ghost"
            size="sm"
            className="stc-cancel"
            icon={<X size={15} aria-hidden />}
            onClick={() => setCancelAsk(true)}
          >
            Cancelar
          </Button>
        )}
        <div className="onb-progress" aria-hidden>
          <i style={{ width: `${Math.round((progress / (ORDER.length - 1)) * 100)}%` }} />
        </div>
      </header>

      <div className="stc-body">
        <main className="stc-chat">
          <div ref={thread} className="onb-thread stc-thread" aria-live="polite">
            {log.map((m, i) => (
              <Fragment key={m.id}>
                <div className={`onb-msg onb-msg--${m.from}`}>
                  {m.from === 'bot' &&
                    (log[i - 1]?.from === 'bot' ? (
                      <span className="onb-msg__gap" />
                    ) : (
                      <Mascot size={36} badge className="onb-msg__avatar" />
                    ))}
                  <p>
                    {m.text}
                    {m.files?.length ? (
                      <span className="stc-msg-files">
                        {m.files.map((f, k) => (
                          <AttachmentThumb
                            key={`${f.name}-${k}`}
                            file={f}
                            onOpen={() => setSeeing(f)}
                          />
                        ))}
                      </span>
                    ) : null}
                  </p>
                </div>
                {m.id === waAfter && waCard}
              </Fragment>
            ))}

            {/* Sem a mensagem de origem (voltou na conversa): o QR fica no fim. */}
            {!log.some((m) => m.id === waAfter) && waCard}

            {/* Cartões que ficam na conversa enquanto o passo está aberto. */}
            {at === 'menu' && cats.length > 0 && (
              <div className="onb-card stc-card">
                {config?.ai && (withPhotos.length > 0 || shots) && (
                  <div className="stc-shots" data-state={shots?.state}>
                    <span className="stc-shots__ic" aria-hidden>
                      <Sparkles size={18} />
                    </span>
                    <div className="stc-shots__text">
                      <strong>Fotos profissionais com IA</strong>
                      <span aria-live="polite">
                        {shots?.state === 'working'
                          ? `Refazendo as fotos: ${shots.done} de ${shots.total}…`
                          : shots?.state === 'done'
                            ? shots.use
                              ? `Pronto: ${shots.ok} ${shots.ok === 1 ? 'foto nova' : 'fotos novas'}, com fundo e luz de estúdio.`
                              : 'Voltei para as fotos que vieram do cardápio.'
                            : `Refaço ${Math.min(withPhotos.length, MAX_AI_PHOTOS)} ${withPhotos.length === 1 ? 'foto' : 'fotos'} do cardápio com fundo bonito, luz e nitidez de estúdio.`}
                      </span>
                      {shots?.state === 'working' && (
                        <i className="stc-shots__bar" aria-hidden>
                          <b
                            style={{ width: `${Math.round((shots.done / shots.total) * 100)}%` }}
                          />
                        </i>
                      )}
                    </div>
                    {!shots ? (
                      <Button size="sm" icon={<WandSparkles size={15} />} onClick={enhanceAll}>
                        Melhorar as fotos
                      </Button>
                    ) : shots.state === 'done' && shots.ok > 0 ? (
                      <Button size="sm" variant="secondary" onClick={() => toggleShots(!shots.use)}>
                        {shots.use ? 'Ver as originais' : 'Usar as da IA'}
                      </Button>
                    ) : null}
                  </div>
                )}
                <MenuEditor
                  cats={cats}
                  onChange={(c) => {
                    touched.current.menu = true;
                    setCats(c);
                  }}
                  onPhoto={(key, f) => void addPhoto(key, f)}
                />
              </div>
            )}

            {at === 'brand' && (
              <div className="onb-card stc-card stc-brandcard">
                <div className="stc-logos" data-polish={polish?.state}>
                  <button
                    type="button"
                    className="stc-logo"
                    aria-pressed={polish?.state === 'done' ? !polish.use : undefined}
                    data-working={polish?.state === 'working' || undefined}
                    onClick={() =>
                      polish?.state === 'done'
                        ? setPolish({ ...polish, use: false })
                        : logoPicker.current?.click()
                    }
                    aria-label={
                      polish?.state === 'done'
                        ? brand.logo
                          ? 'Usar o logo original'
                          : 'Ficar sem logo'
                        : brand.logo
                          ? 'Trocar o logo'
                          : 'Mandar o logo'
                    }
                  >
                    {brand.logo ? (
                      <img src={brand.logo} alt="Logo" />
                    ) : (
                      <Upload size={22} aria-hidden />
                    )}
                    <small>
                      {polish?.state === 'done'
                        ? brand.logo
                          ? 'Original'
                          : 'Sem logo'
                        : brand.logo
                          ? 'Trocar'
                          : 'Mandar logo'}
                    </small>
                    {polish?.state === 'working' && (
                      <span className="stc-logo__magic" aria-hidden>
                        <i />
                        <Sparkles size={16} />
                      </span>
                    )}
                  </button>
                  {polish?.state === 'done' && polish.url && (
                    <button
                      type="button"
                      key={polish.from}
                      className="stc-logo stc-logo--ai"
                      aria-pressed={polish.use}
                      aria-label="Usar o logo feito pela IA"
                      onClick={() => setPolish({ ...polish, use: true })}
                    >
                      <img src={polish.url} alt="Logo feito pela IA" />
                      <small>
                        <Sparkles size={12} aria-hidden /> Com IA
                      </small>
                    </button>
                  )}
                </div>
                {polish && (
                  <p className="stc-logos__note" aria-live="polite">
                    {polish.state === 'working'
                      ? LOGO_WORKING[polish.mode]
                      : polish.state === 'done'
                        ? LOGO_DONE[polish.mode]
                        : `${polish.error ?? 'Não deu agora.'} Fica o original.`}
                  </p>
                )}
                {/* As quatro formas de chegar no logo (0.326). */}
                <div className="stc-ways" role="group" aria-label="Como fazer o logo">
                  {(
                    [
                      {
                        mode: 'file',
                        Icon: ImageUp,
                        title: 'Enviar arquivo',
                        sub: 'Imagem ou PDF',
                        off: false,
                        go: () => logoPicker.current?.click(),
                      },
                      {
                        mode: 'new',
                        Icon: WandSparkles,
                        title: 'Criar com IA',
                        sub: logoMade ? 'Já criado' : 'Um logo do zero',
                        off: !config?.ai || logoMade,
                        go: () => void runLogo('new'),
                      },
                      {
                        mode: 'polish',
                        Icon: Sparkles,
                        title: 'Melhorar o logo',
                        sub: brand.logo ? 'Mais nítido' : 'Mande o logo antes',
                        off: !config?.ai || !brand.logo,
                        go: () => void runLogo('polish'),
                      },
                      {
                        mode: 'menu',
                        Icon: ScanSearch,
                        title: 'Achar no cardápio',
                        sub:
                          menuFiles.current.length || (brand.logo && !brand.own)
                            ? 'Em alta resolução'
                            : 'Mande o cardápio antes',
                        off:
                          !config?.ai || !(menuFiles.current.length || (brand.logo && !brand.own)),
                        go: () => void runLogo('menu'),
                      },
                    ] as const
                  ).map((w) => (
                    <button
                      key={w.mode}
                      type="button"
                      className="stc-way"
                      disabled={w.off || polish?.state === 'working'}
                      data-working={
                        (polish?.state === 'working' && polish.mode === w.mode) || undefined
                      }
                      onClick={w.go}
                    >
                      <span className="stc-way__ic" aria-hidden>
                        {polish?.state === 'working' && polish.mode === w.mode ? (
                          <Spinner inline label="" />
                        ) : (
                          <w.Icon size={20} />
                        )}
                      </span>
                      <strong>{w.title}</strong>
                      <small>{w.sub}</small>
                    </button>
                  ))}
                </div>
                <input
                  ref={logoPicker}
                  type="file"
                  hidden
                  accept="image/png,image/jpeg,image/webp,application/pdf,.pdf"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    // PDF (0.326): a primeira página vai para a IA, que tira o logo dela.
                    if (isPdf(f)) {
                      if (!config?.ai) return setError('Mande o logo como imagem (PNG ou JPG).');
                      try {
                        const page = await menuPage(f);
                        touched.current.brand = true;
                        void runLogo('file', page);
                      } catch {
                        setError('Não consegui abrir esse PDF. Tente o logo como imagem.');
                      }
                      return;
                    }
                    try {
                      const logo = await smallLogo(f);
                      const [a, b] = colorPicked.current
                        ? []
                        : await logoColors(logo).catch(() => [] as string[]);
                      touched.current.brand = true;
                      setPolish(null);
                      setBrand((cur) => ({
                        logo,
                        own: true,
                        color: a ?? cur.color,
                        accent: b && b !== a ? b : cur.accent,
                      }));
                    } catch {
                      setError('Não consegui abrir essa imagem. Tente um PNG ou JPG.');
                    }
                  }}
                />
                <div className="stc-colors">
                  {(
                    [
                      ['color', 'Principal'],
                      ['accent', 'Destaque'],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k} className="stc-color">
                      <input
                        type="color"
                        value={brand[k]}
                        aria-label={`Cor ${label.toLowerCase()}`}
                        onChange={(e) => {
                          touched.current.brand = true;
                          colorPicked.current = true;
                          setBrand((b) => ({ ...b, [k]: e.target.value }));
                        }}
                      />
                      <span>
                        <strong>{label}</strong>
                        <small>{brand[k]}</small>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {at === 'tables' && (
              <div className="onb-card stc-card">
                <TablesCard value={tables} onChange={setTables} />
              </div>
            )}

            {spot && (at === 'map' || step === 'map') && (
              <div className="onb-card stc-card stc-map">
                <Suspense fallback={<div className="stc-map__canvas" />}>
                  <PlaceMap
                    point={located ?? spot}
                    zoom={MAP_ZOOM[spot.precision]}
                    onMove={(lat, lng) => setLocated({ lat, lng })}
                  />
                </Suspense>
                <p className="stc-map__label">
                  <MapPin size={15} aria-hidden />
                  <span>
                    <strong>{name || 'Sua loja'}</strong>
                    {address}
                    {place.city ? ` · ${place.city}${place.state ? `/${place.state}` : ''}` : ''}
                  </span>
                </p>
              </div>
            )}

            {at === 'owner' && (
              <form
                className="onb-card stc-card stc-owner"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  void create();
                }}
              >
                {error && <Alert tone="danger">{error}</Alert>}
                <TextField
                  label="Seu nome"
                  name="name"
                  autoComplete="name"
                  autoFocus={!touchScreen()}
                  maxLength={120}
                  value={owner.name}
                  error={show('name')}
                  onChange={(e) => setOwner({ ...owner, name: e.target.value })}
                />
                <TextField
                  label="E-mail"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  hint="O login e a senha chegam aqui."
                  maxLength={254}
                  value={owner.email}
                  error={show('email')}
                  onChange={(e) => setOwner({ ...owner, email: e.target.value })}
                />
                <TextField
                  label="CNPJ ou CPF"
                  name="document"
                  {...DOCUMENT_KEYBOARD}
                  maxLength={18}
                  hint={cnpjFound.hint ?? 'Para o contrato do teste, que você assina pelo celular.'}
                  value={owner.document}
                  error={show('document')}
                  onChange={(e) => setOwner({ ...owner, document: maskDocument(e.target.value) })}
                />
                {documentKind(owner.document) === 'cnpj' && (
                  <TextField
                    label="Razão social"
                    name="legalName"
                    autoComplete="organization"
                    maxLength={160}
                    value={owner.legalName}
                    onChange={(e) => setOwner({ ...owner, legalName: e.target.value })}
                  />
                )}
                {/* Campo que gente não vê nem preenche; robô preenche e o cadastro é recusado. */}
                <input
                  className="st-hp"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden
                  value={owner.company}
                  onChange={(e) => setOwner({ ...owner, company: e.target.value })}
                />
                <p className="stc-owner__addr">
                  Seu endereço: <b>{slug || 'seurestaurante'}</b>.{base}
                </p>
                <Button type="submit" size="lg" block loading={busy}>
                  Criar meu restaurante
                </Button>
                <p className="stc-owner__legal">
                  Como cuidamos dos seus dados:{' '}
                  <a href="/privacidade" target="_blank" rel="noopener">
                    Política de privacidade
                  </a>
                  .
                </p>
              </form>
            )}

            {created && phase !== 'failed' && (
              <div className={`onb-card stc-card${phase === 'ready' ? ' stc-ready' : ''}`}>
                <BuildScene
                  name={name}
                  beat={beat}
                  done={phase === 'ready'}
                  color={brand.color}
                  logo={shownLogo}
                />
                {phase === 'ready' ? (
                  <>
                    <strong className="stc-card__title">
                      🎉 {name || 'Seu restaurante'} está no ar!
                    </strong>
                    <p>
                      {created.emailOn
                        ? `Mandei o login para ${created.email}.`
                        : 'Guarde esses dados: eles aparecem só agora.'}{' '}
                      Ao entrar, eu já deixo o cardápio, o logo, as cores e tudo o que combinamos
                      aplicados.
                    </p>
                    <dl className="st-cred">
                      <div>
                        <dt>Endereço</dt>
                        <dd>{created.url.replace(/^https?:\/\//, '')}</dd>
                      </div>
                      <div>
                        <dt>Login</dt>
                        <dd>{created.email}</dd>
                      </div>
                      <div>
                        <dt>Senha</dt>
                        <dd className="st-cred__pass">{created.password}</dd>
                      </div>
                    </dl>
                    {contract && (
                      <div className="st-contract" data-signed={contract.signed || undefined}>
                        <FileSignature size={22} aria-hidden className="st-contract__ic" />
                        <div className="st-contract__text">
                          <strong>
                            {contract.signed
                              ? 'Contrato assinado'
                              : contract.url
                                ? 'Seu contrato está pronto'
                                : contract.loading
                                  ? 'Gerando o contrato'
                                  : 'Contrato do teste'}
                          </strong>
                          <span>
                            {contract.signed
                              ? 'Recebemos a sua assinatura. A via final chega por e-mail.'
                              : contract.url
                                ? 'Leia e assine pelo celular ou computador. Leva um minuto.'
                                : contract.loading
                                  ? 'Gerando o contrato…'
                                  : (contract.reason ?? 'O contrato chega por e-mail.')}
                          </span>
                        </div>
                        {contract.url && !contract.signed && (
                          <a
                            className="cm-btn cm-btn--secondary"
                            href={contract.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Assinar contrato
                          </a>
                        )}
                      </div>
                    )}
                    <WhatsQr token={created.token} auto={waWant} />
                    <div className="stc-ready__foot">
                      <Button
                        variant="secondary"
                        icon={<Copy size={15} />}
                        onClick={() => void copy()}
                      >
                        {copied ? 'Copiado' : 'Copiar login'}
                      </Button>
                      <Button size="lg" onClick={enter} loading={!reachable}>
                        {reachable ? 'Abrir meu restaurante' : 'Preparando o endereço'}
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <strong className="stc-card__title">
                      Criando {name || 'o seu restaurante'}
                    </strong>
                    <ol className="stc-build" aria-live="polite">
                      {BUILD_STEPS.map((s, i) => {
                        const now = Math.min(BUILD_STEPS.length - 1, Math.max(0, beat - 1));
                        return (
                          <li key={s} className={i < now ? 'is-done' : i === now ? 'is-now' : ''}>
                            <span>
                              {i < now ? (
                                <Check size={13} strokeWidth={3} />
                              ) : i === now ? (
                                <Spinner inline label="" />
                              ) : null}
                            </span>
                            {s}
                          </li>
                        );
                      })}
                      {state === 'slow' && (
                        <li className="stc-build__slow">
                          Está demorando mais que o normal. Pode fechar: o login chega no seu
                          e-mail.
                        </li>
                      )}
                    </ol>
                  </>
                )}
              </div>
            )}

            {phase === 'failed' && (
              <div className="onb-card stc-card">
                <Alert tone="danger">
                  Não consegui criar o restaurante agora. Tente de novo em alguns minutos ou fale
                  com a gente.
                </Alert>
                <Button
                  onClick={() => {
                    setCreated(null);
                    setState('creating');
                    setStep('owner');
                  }}
                >
                  Tentar de novo
                </Button>
              </div>
            )}

            {(typing || reading) && (
              <div className="onb-msg onb-msg--bot" aria-label="Comandou está escrevendo">
                <LivePanda
                  size={36}
                  badge
                  mood={reading ? 'thinking' : 'talking'}
                  className="onb-msg__avatar stc-live-avatar"
                />
                {reading ? (
                  <p className="stc-reading">
                    <span className="stc-reading__doc" aria-hidden>
                      <i />
                      <i />
                      <i />
                      <b />
                    </span>
                    {reading}…
                  </p>
                ) : (
                  <p className="onb-typing">
                    <i />
                    <i />
                    <i />
                  </p>
                )}
              </div>
            )}
            {error && at !== 'owner' && (
              <p className="stc-error" role="alert">
                {error}
              </p>
            )}
            <div ref={end} className="stc-end" />
          </div>
          {reply && <footer className="onb-reply stc-reply">{reply}</footer>}
        </main>
      </div>
      <Modal
        open={cancelAsk}
        onClose={() => !cancelling && setCancelAsk(false)}
        title={created ? 'Excluir o restaurante?' : 'Cancelar a criação?'}
        footer={
          <>
            <Button variant="ghost" disabled={cancelling} onClick={() => setCancelAsk(false)}>
              Continuar criando
            </Button>
            <Button variant="danger" loading={cancelling} onClick={() => void cancelAll()}>
              {created ? 'Excluir tudo' : 'Apagar tudo'}
            </Button>
          </>
        }
      >
        <p className="stc-cancel__text">
          {created
            ? `O restaurante ${created.slug} é excluído inteiro na hora: cardápio, login e tudo o que foi combinado aqui. Não fica cópia nem backup.`
            : 'Tudo o que você mandou e combinou nesta conversa é apagado na hora: textos, cardápio, fotos e logo. Não fica cópia.'}
          {waWant && (waPhone || waToken.current)
            ? ' O WhatsApp conectado também é desligado.'
            : ''}
        </p>
        {cancelling && created && (
          <p className="stc-cancel__hint" aria-live="polite">
            Apagando… se o restaurante ainda estiver nascendo, espero ele terminar e apago em
            seguida.
          </p>
        )}
        {cancelError && (
          <p className="stc-error" role="alert">
            {cancelError}
          </p>
        )}
      </Modal>
      <FilePreviewModal file={seeing} onClose={() => setSeeing(null)} />
    </div>
  );
}
