import {
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  FileSignature,
  FileText,
  MapPin,
  Paperclip,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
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
  Spinner,
  TextField,
  type PandaMood,
} from '../../design-system';
import type { StorePreviewData } from '../../lib/store-preview';
import '../../features/onboarding/onboarding.css';
import { goTo } from '../fx';
import { loadSiteConfig, type SiteConfig } from '../host';
import { parseItems, slugPreview } from '../site-data';
import { BuildScene, useBuildBeat } from './BuildScene';
import {
  composeFile,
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
import { takeHandoff } from './handoff';
import {
  countItems,
  MenuEditor,
  missingPrice,
  newKey,
  type EditCat,
  type EditItem,
} from './MenuEditor';
import { StorePreview } from './StorePreview';
import { TABLES_DEFAULT, TablesCard, tablesLine, type TableSetup } from './TablesCard';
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
  | 'address'
  | 'number'
  | 'street'
  | 'map'
  | 'eta'
  | 'owner'
  | 'creating'
  | 'ready'
  | 'failed';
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

interface Msg {
  id: number;
  from: 'bot' | 'me';
  text: string;
  files?: string[];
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
  // Logo refeito pela IA (0.286): o original segue em `brand.logo`.
  const [polish, setPolish] = useState<{
    from: string;
    state: 'working' | 'done' | 'failed';
    url?: string;
    photo?: string;
    use: boolean;
  } | null>(null);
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
  const [place, setPlace] = useState<{ city: string | null; state: string | null }>({
    city: null,
    state: null,
  });
  // O que a pessoa já mexeu (a leitura nova da IA não passa por cima).
  const touched = useRef({ name: false, menu: false, brand: false, whats: false, address: false });
  // Campo de mandar coisas (texto e arquivos).
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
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
  const started = useRef(false);
  // Rascunho começado por uma foto ou pelo logo antes de a IA ler algo (sem `result` ainda).
  const draftClaim = useRef<string | null>(null);
  // Fotos dos itens sobem uma de cada vez (a primeira pode criar o rascunho).
  const photoQueue = useRef<Promise<unknown>>(Promise.resolve());
  const claimNow = () => result?.claim ?? draftClaim.current;

  const push = useCallback((from: Msg['from'], t: string, f?: string[]) => {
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
    const pending = timers.current;
    return () => {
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

  // Acompanha o fim da conversa.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: reduced() ? 'auto' : 'smooth' });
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
      if (r.busy && tries < 8) window.setTimeout(() => void suggestStock(claim, tries + 1), 2500);
    } catch {
      /* sem sugestão agora: o estoque fica para depois */
    }
  };

  /** Manda o texto e os arquivos para a IA, um de cada vez, e soma no rascunho. */
  const send = async (t: string, list: File[]): Promise<Composed | null> => {
    let claim = result?.claim ?? draftClaim.current ?? undefined;
    let last: Composed | null = null;
    let failed: string | null = null;
    // Primeiro os arquivos: o texto costuma falar deles ("o nome está no PDF").
    for (const [n, f] of list.entries()) {
      setReading(
        list.length > 1
          ? `Lendo os arquivos (${n + 1} de ${list.length})`
          : isPdf(f)
            ? 'Lendo o PDF página por página'
            : 'Lendo a foto',
      );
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
        failed = (e as Error).message;
      }
    }
    setReading(null);
    if (last?.menu.stockPending) void suggestStock(last.claim);
    if (failed) setError(failed);
    return last ?? result;
  };

  /** Primeira mensagem (ou "mandar mais"): lê e segue para o próximo passo que falta. */
  const sendParts = async (t: string, list: File[], back: Step | null) => {
    push('me', t.trim() || (list.length === 1 ? 'Mandei um arquivo' : 'Mandei os arquivos'), [
      ...list.map((f) => f.name),
    ]);
    if (!firstText && t.trim()) setFirstText(t.trim());
    setText('');
    setFiles([]);
    setError(null);
    if (!config?.ai) {
      // Sem IA no site: os itens escritos com o preço (um por linha) entram no cardápio.
      const typed = parseItems(t, 200).filter((i) => i.price);
      if (typed.length) {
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
      }
      if (back === 'menu')
        return say(
          typed.length
            ? [`Anotei ${typed.length} ${typed.length === 1 ? 'item' : 'itens'}. Confira:`]
            : ['Não achei itens com preço. Escreva um por linha, assim: X-Burger 28,90'],
          typed.length ? 'menu' : 'more',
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
          ? 'Me manda o que você tiver: o link do site, Instagram ou Google Maps, a foto ou o PDF do cardápio, o logo e o CNPJ. Pode ser tudo junto.'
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
          ? ['Somei ao cardápio. Confira ao lado e aqui embaixo:']
          : [
              ...(lead ? [lead] : []),
              `Montei o seu cardápio com ${n} ${n === 1 ? 'item' : 'itens'}. Ele já aparece ao lado, do jeito que o cliente vai ver.`,
              'Confira os nomes e os preços e mude o que quiser. Pode tirar, pôr item e mudar a descrição.',
              'Toque na câmera de cada item para pôr a foto dele.',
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
          : 'Agora a cara da loja: mande o seu logo (se tiver) e escolha as cores.',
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
  const askAddress = () =>
    say(
      address
        ? [`A loja fica em "${address}"?`, 'Se não for, me diga o CEP que eu acho a rua.']
        : ['E o endereço da loja? Me diga o CEP que eu acho a rua e mostro no mapa.'],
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
    push('me', v === null ? 'Depois eu coloco' : v || whats);
    askAddress();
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
   * Logo mais bonito com a IA (0.286, pedido do David): assim que a conversa chega no logo, a IA
   * redesenha o que veio (o enviado agora ou o que ela achou) e a pessoa escolhe entre os dois.
   */
  const polishNow = useCallback(
    async (logo: string, own: boolean) => {
      setPolish({ from: logo, state: 'working', use: false });
      try {
        const r = await polishLogo(own ? logo : null, {
          session,
          claim: result?.claim ?? draftClaim.current,
          name,
        });
        draftClaim.current ??= r.claim;
        setPolish((p) =>
          p?.from === logo
            ? { from: logo, state: 'done', url: r.url, photo: r.photo, use: true }
            : p,
        );
      } catch {
        setPolish((p) => (p?.from === logo ? { from: logo, state: 'failed', use: false } : p));
      }
    },
    [session, result?.claim, name],
  );
  useEffect(() => {
    if (step !== 'brand' || !config?.ai || !brand.logo || polish?.from === brand.logo) return;
    void polishNow(brand.logo, brand.own);
  }, [step, config?.ai, brand.logo, brand.own, polish?.from, polishNow]);
  const shownLogo = polish?.use && polish.url ? polish.url : brand.logo;

  // ---------------------------------------------------------------- criar

  const ownerIssues = {
    name: owner.name.trim().length >= 2 ? null : 'Escreva o seu nome.',
    email: EMAIL.test(owner.email.trim()) ? null : 'Confira o e-mail: falta alguma parte.',
    document: [0, 11, 14].includes(owner.document.replace(/\D/g, '').length)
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
      // Foto ainda subindo: espera terminar (vai junto no combinado).
      await photoQueue.current;
      const claim = claimNow();
      const doc = owner.document.replace(/\D/g, '');
      const phone = whats.replace(/\D/g, '');
      const c = await post<Created>('trials', {
        restaurant: (name.trim() || 'Meu restaurante').slice(0, 80),
        name: owner.name.trim(),
        email: owner.email.trim(),
        phone: phone.length >= 10 ? phone : null,
        document: doc || null,
        legalName: doc.length === 14 ? owner.legalName.trim() || null : null,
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

  // ---------------------------------------------------------------- prévia

  const preview: StorePreviewData | null = useMemo(() => {
    if (!name && !cats.length && !result) return null;
    return {
      name: name || 'Seu restaurante',
      // O mesmo texto que o primeiro acesso grava em "Sobre a loja".
      about: result?.site.about ?? result?.site.tagline ?? null,
      address: address || null,
      whatsapp: whats || null,
      logoUrl: shownLogo,
      coverUrl: result?.site.coverUrl ?? null,
      brandColor: brand.color,
      accentColor: brand.accent,
      delivery: sell.has('delivery'),
      pickup: sell.has('pickup'),
      tables: sell.has('tables'),
      city: place.city,
      state: place.state,
      etaMin: eta?.[0] ?? 30,
      etaMax: eta?.[1] ?? 45,
      categories: cats.map((c) => ({
        name: c.name,
        items: c.items
          .filter((i) => i.name.trim())
          .map((i) => ({
            name: i.name,
            description: i.description || null,
            price: fromBr(i.price) ?? '',
            imageUrl: i.imageUrl,
          })),
      })),
    };
  }, [name, cats, result, address, whats, brand, shownLogo, sell, eta, place]);

  // ---------------------------------------------------------------- tela

  const base = window.location.host.replace(/^www\./, '');
  const slug = created?.slug ?? slugPreview(name);
  const at = typing || reading ? null : step;
  const progress =
    step === 'more'
      ? ORDER.indexOf('menu')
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
        const list = [...e.dataTransfer.files].filter(
          (f) => isPdf(f) || f.type.startsWith('image/'),
        );
        if (list.length) setFiles((cur) => [...cur, ...list].slice(0, MAX_FILES));
      }}
    >
      {files.length > 0 && (
        <div className="stc-compose__files">
          {files.map((f, i) => (
            <span key={`${f.name}-${i}`} className="stc-file">
              <FileText size={14} aria-hidden /> {f.name.slice(0, 28)}
              <button
                type="button"
                aria-label={`Tirar ${f.name}`}
                onClick={() => setFiles((cur) => cur.filter((_, k) => k !== i))}
              >
                <X size={12} aria-hidden />
              </button>
            </span>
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
            <Paperclip size={17} aria-hidden /> Foto ou PDF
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
        autoFocus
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

  let reply: ReactNode = null;
  if (at === 'intro')
    reply = composer(
      'Cole o link, escreva o cardápio ou anexe a foto ou o PDF…',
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
            autoFocus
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
            autoFocus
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
        <div className="onb-progress" aria-hidden>
          <i style={{ width: `${Math.round((progress / (ORDER.length - 1)) * 100)}%` }} />
        </div>
      </header>

      <div className="stc-body">
        <main className="stc-chat">
          <div ref={thread} className="onb-thread stc-thread" aria-live="polite">
            {log.map((m, i) => (
              <div key={m.id} className={`onb-msg onb-msg--${m.from}`}>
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
                      {m.files.map((f) => (
                        <span key={f}>
                          <FileText size={13} aria-hidden /> {f.slice(0, 32)}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </p>
              </div>
            ))}

            {/* Cartões que ficam na conversa enquanto o passo está aberto. */}
            {at === 'menu' && cats.length > 0 && (
              <div className="onb-card stc-card">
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
                        ? 'Usar o logo original'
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
                        ? 'Original'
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
                      className="stc-logo stc-logo--ai"
                      aria-pressed={polish.use}
                      aria-label="Usar o logo melhorado pela IA"
                      onClick={() => setPolish({ ...polish, use: true })}
                    >
                      <img src={polish.url} alt="Logo melhorado pela IA" />
                      <small>
                        <Sparkles size={12} aria-hidden /> Com IA
                      </small>
                    </button>
                  )}
                </div>
                {polish && (
                  <p className="stc-logos__note" aria-live="polite">
                    {polish.state === 'working'
                      ? 'Deixando o seu logo mais bonito…'
                      : polish.state === 'done'
                        ? 'Fiz uma versão mais nítida do seu logo. Toque para escolher.'
                        : 'Não deu para melhorar o logo agora. Fica o original.'}
                    {polish.state === 'done' && (
                      <button
                        type="button"
                        className="stc-logos__swap"
                        onClick={() => logoPicker.current?.click()}
                      >
                        Mandar outro
                      </button>
                    )}
                  </p>
                )}
                <input
                  ref={logoPicker}
                  type="file"
                  hidden
                  accept="image/png,image/jpeg,image/webp"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    try {
                      const logo = await smallLogo(f);
                      const [a, b] = await logoColors(logo).catch(() => [] as string[]);
                      touched.current.brand = true;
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
                  autoFocus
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
                  inputMode="numeric"
                  maxLength={18}
                  hint="Para o contrato do teste, que você assina pelo celular."
                  value={owner.document}
                  error={show('document')}
                  onChange={(e) => setOwner({ ...owner, document: maskDocument(e.target.value) })}
                />
                {owner.document.replace(/\D/g, '').length === 14 && (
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
                  Seu endereço: <b>{slug || 'seu-restaurante'}</b>.{base}
                </p>
                <Button type="submit" size="lg" block loading={busy}>
                  Criar meu restaurante
                </Button>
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
        <StorePreview
          data={preview}
          hint={
            countItems(cats)
              ? 'Toque nos itens: é o cardápio de verdade. O que você muda na conversa aparece aqui.'
              : 'O cardápio aparece aqui quando eu ler os itens.'
          }
        />
      </div>
    </div>
  );
}
