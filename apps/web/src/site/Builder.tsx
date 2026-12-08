import { ArrowRight, Globe, Instagram, Link2, MapPin, Paperclip, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Button, LivePanda, type PandaMood } from '../design-system';
import { FILE_ACCEPT, linksOf, MAX_FILES, shortLink } from './create/create-api';
import { AttachmentThumb, FilePreviewModal } from './create/FilePreview';
import { handOff } from './create/handoff';
import { goTo } from './fx';
import { COMPOSE_HASH, type SiteConfig } from './host';
import { calmMotion } from './motion';

/**
 * Barra de criar do topo do site (0.282): a pessoa escreve, cola links e anexa fotos e PDF do
 * restaurante e, ao mandar, vai para a conversa de criar (/criar), que já começa lendo tudo. Lá a
 * IA pergunta o que é cada coisa e o restaurante nasce pronto.
 *
 * Desde a 0.285.2 é a peça do meio da primeira tela, sem o celular ao lado (pedido do dono:
 * "deixar no centro a barra de envio... efeitos bem bonitos"). Na 0.358.1 (pedido do David:
 * "melhor e maior junto com o texto, um efeito diferente, e não esqueça do mobile") ficou maior,
 * com a letra maior, e o efeito virou uma aurora: o contorno corre nos tons da marca e, no
 * computador, uma luz segue o mouse pelo contorno. O brilho desfocado em volta (que pulsava a cada
 * tecla) saiu na 0.364, pedido do David: "retire o efeito em volta da barra". Brilho que passa no
 * botão e o panda espiando atrás seguem. Fora da tela os efeitos param; com "reduzir movimento",
 * tudo parado. Arquivo arrastado para a aba pode ser solto em qualquer lugar (`usePageDrop`).
 */

/** Aviso de "Testar grátis" (menu do site): a barra ganha o foco e o contorno acende. */
const COMPOSE_EVENT = 'st:compose';
export const askCompose = () => window.dispatchEvent(new Event(COMPOSE_EVENT));

/** Exemplos que o campo escreve sozinho enquanto está vazio. */
const EXAMPLES = [
  'Cole o site, o link do Google Maps ou do iFood…',
  'Escreva o cardápio: X-Burger 28,90 · Batata 18,00',
  'Anexe a foto do cardápio e o logo pelo clipe',
  'Mande o CNPJ, o endereço e o horário da loja',
];

/** Texto de exemplo que se escreve e se apaga no campo vazio (direto no atributo). */
function useTypedPlaceholder(
  ref: RefObject<HTMLTextAreaElement | null>,
  phrases: string[],
  active: boolean,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !active || calmMotion()) return;
    let phrase = 0;
    let chars = 0;
    let erasing = false;
    let t = 0;
    const tick = () => {
      const full = phrases[phrase] ?? '';
      if (!erasing) {
        chars += 1;
        if (chars >= full.length) {
          erasing = true;
          el.placeholder = full;
          t = window.setTimeout(tick, 1800);
          return;
        }
      } else {
        chars -= 2;
        if (chars <= 0) {
          chars = 0;
          erasing = false;
          phrase = (phrase + 1) % phrases.length;
          el.placeholder = '';
          t = window.setTimeout(tick, 350);
          return;
        }
      }
      el.placeholder = full.slice(0, chars);
      t = window.setTimeout(tick, erasing ? 22 : 40 + Math.random() * 35);
    };
    el.placeholder = phrases[0] ?? '';
    t = window.setTimeout(() => {
      chars = (phrases[0] ?? '').length;
      erasing = true;
      tick();
    }, 2200);
    return () => {
      window.clearTimeout(t);
      el.placeholder = phrases[0] ?? '';
    };
  }, [ref, phrases, active]);
}

/** Fora da tela, a luz do contorno e o brilho do botão param (`data-off`). */
function usePauseOffscreen(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) => {
      if (e) el.toggleAttribute('data-off', !e.isIntersecting);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
}

/**
 * No computador (mouse), uma luz acompanha o ponteiro pelo contorno e por dentro da barra: acende
 * quando o mouse chega perto (`data-near`) e escreve a posição em `--mx`/`--my`, uma vez por
 * quadro. Fora da tela (`data-off`) não faz nada.
 */
const NEAR_PX = 120;
function useLightFollow(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let raf = 0;
    let x = 0;
    let y = 0;
    const paint = () => {
      raf = 0;
      if (el.hasAttribute('data-off')) return;
      const r = el.getBoundingClientRect();
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const near = Math.hypot(dx, dy) < NEAR_PX;
      el.toggleAttribute('data-near', near);
      if (!near) return;
      el.style.setProperty('--mx', `${Math.round(x - r.left)}px`);
      el.style.setProperty('--my', `${Math.round(y - r.top)}px`);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      x = e.clientX;
      y = e.clientY;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const away = () => el.removeAttribute('data-near');
    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', away);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', away);
    };
  }, [ref]);
}

/**
 * Arrastar arquivo para dentro da aba: a página inteira vira lugar de soltar (`on` liga). Conta
 * entradas e saídas (cada filho dispara as suas) para saber quando o arquivo saiu da janela; só
 * reage a arquivo (texto ou link arrastado de dentro da página segue normal).
 */
export function usePageDrop(
  on: boolean,
  setDrag: (v: boolean) => void,
  onFiles: (f: FileList) => void,
) {
  const got = useRef(onFiles);
  got.current = onFiles;
  useEffect(() => {
    if (!on) return;
    let depth = 0;
    const isFile = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!isFile(e)) return;
      e.preventDefault();
      depth += 1;
      setDrag(true);
    };
    const over = (e: DragEvent) => {
      if (!isFile(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!isFile(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDrag(false);
    };
    const drop = (e: DragEvent) => {
      if (!isFile(e)) return;
      e.preventDefault();
      depth = 0;
      setDrag(false);
      if (e.dataTransfer?.files.length) got.current(e.dataTransfer.files);
    };
    const end = () => {
      depth = 0;
      setDrag(false);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('dragend', end);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('dragend', end);
      setDrag(false);
    };
  }, [on, setDrag]);
}

const linkIcon = (u: string) =>
  /maps\.app\.goo\.gl|google\.[a-z.]+\/maps|goo\.gl\/maps/i.test(u)
    ? MapPin
    : /instagram\.com/i.test(u)
      ? Instagram
      : /ifood|aiqfome|99food|rappi/i.test(u)
        ? Link2
        : Globe;

export function Builder({ config }: { config: SiteConfig | null }) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [seeing, setSeeing] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [mood, setMood] = useState<PandaMood>('idle');
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const calm = useRef<number | undefined>(undefined);
  const closed = config && !config.signup;
  useTypedPlaceholder(field, EXAMPLES, !text && !files.length && !closed);
  usePauseOffscreen(root);
  useLightFollow(root);

  const links = useMemo(() => linksOf(text), [text]);

  // "Testar grátis" de qualquer lugar da página: a rolagem volta ao topo e a barra é chamada
  // (cursor no campo, contorno acendendo uma vez com `data-call`). Também quando a pessoa tenta
  // mandar a barra vazia.
  const [call, setCall] = useState(0);
  const callT = useRef(0);
  const callAttention = (focusLater: boolean) => {
    window.clearTimeout(callT.current);
    setCall((c) => c + 1);
    if (!focusLater) field.current?.focus();
    callT.current = window.setTimeout(() => {
      if (focusLater) field.current?.focus({ preventScroll: true });
      setCall(0);
    }, 1200);
  };
  useEffect(() => {
    const on = () => callAttention(true);
    window.addEventListener(COMPOSE_EVENT, on);
    // Chegou pelo "Testar grátis" da página /precos (`/#comecar`): chama a barra uma vez.
    if (window.location.hash === COMPOSE_HASH) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      window.setTimeout(on, 350);
    }
    return () => {
      window.clearTimeout(callT.current);
      window.removeEventListener(COMPOSE_EVENT, on);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // O panda reage (chegou foto ou PDF) e volta ao normal sozinho.
  const react = (m: PandaMood) => {
    window.clearTimeout(calm.current);
    setMood(m);
    calm.current = window.setTimeout(() => setMood('idle'), 2600);
  };
  useEffect(() => () => window.clearTimeout(calm.current), []);

  const addFiles = (list: FileList | File[]) => {
    // Qualquer arquivo (0.350.2): foto, PDF, Word, Excel, texto… a leitura decide no envio.
    const picked = Array.from(list).filter((f) => f.size > 0);
    if (!picked.length) return;
    setFiles((cur) => [...cur, ...picked].slice(0, MAX_FILES));
    react('happy');
  };

  const has = !!text.trim() || files.length > 0;

  /**
   * Vai para a conversa de criar levando o que já foi escrito e anexado. Com a barra vazia não vai
   * (0.357, pedido do David): o campo ganha o foco e o contorno pisca, pedindo o que mandar.
   */
  const start = () => {
    if (!has) return callAttention(false);
    handOff({ text: text.trim(), files });
    goTo('/criar');
  };

  // Arrastou um arquivo para a aba (0.364, pedido do David): pode soltar em qualquer lugar da
  // página, o arquivo vai para a barra e o cursor volta para o campo.
  usePageDrop(!closed, setDrag, (list) => {
    addFiles(list);
    root.current?.scrollIntoView({ block: 'center', behavior: calmMotion() ? 'auto' : 'smooth' });
    field.current?.focus({ preventScroll: true });
  });

  return (
    <div
      ref={root}
      className="st-build"
      id="criar"
      data-ready={has || undefined}
      data-drag={drag || undefined}
      data-call={call || undefined}
    >
      <span className="st-build__peek">
        <LivePanda size={64} mood={closed ? 'sleep' : mood} />
      </span>
      <div className="st-build__frame">
        <span className="st-build__beam" aria-hidden />
        <span className="st-build__spot" aria-hidden />
        <div className="st-build__in">
          <form
            className="st-compose"
            onSubmit={(e) => {
              e.preventDefault();
              start();
            }}
          >
            <textarea
              ref={field}
              className="st-compose__text"
              aria-label="Conte sobre o seu restaurante"
              rows={3}
              maxLength={6000}
              placeholder={EXAMPLES[0]}
              value={text}
              disabled={!!closed}
              onChange={(e) => {
                setText(e.target.value);
              }}
              onPaste={(e) => {
                if (e.clipboardData.files.length) {
                  e.preventDefault();
                  addFiles(e.clipboardData.files);
                }
              }}
              onKeyDown={(e) => {
                // Enter manda (Shift+Enter pula linha); vazio, não manda nada.
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (has) start();
                }
              }}
            />
            {(files.length > 0 || links.length > 0) && (
              <div className="st-compose__chips" aria-label="O que vai junto">
                {links.map((l) => {
                  const Ic = linkIcon(l);
                  return (
                    <span key={l} className="st-chip">
                      <Ic size={14} aria-hidden />
                      {shortLink(l)}
                    </span>
                  );
                })}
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
            <div className="st-compose__bar">
              <input
                ref={picker}
                type="file"
                hidden
                multiple
                accept={FILE_ACCEPT}
                onChange={(e) => {
                  if (e.target.files) addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="st-compose__attach"
                aria-label="Anexar arquivo"
                title="Anexar arquivo: foto, PDF, Word, Excel ou texto (logo, cardápio, fachada, cartão do CNPJ)"
                disabled={!!closed || files.length >= MAX_FILES || !config?.ai}
                onClick={() => picker.current?.click()}
              >
                <Paperclip size={20} aria-hidden />
              </button>
              <span className="st-compose__hint">
                {config?.ai
                  ? 'Texto, links, fotos, PDF e outros arquivos. Tudo junto ou aos poucos.'
                  : 'Cole o link do site ou escreva os itens com o preço.'}
              </span>
              <Button
                type="submit"
                size="lg"
                className="st-build__go st-press"
                disabled={!!closed}
                aria-disabled={!has || undefined}
              >
                {config?.ai && has ? 'Criar com IA' : 'Criar meu restaurante'}
                {config?.ai && has ? (
                  <Sparkles size={19} aria-hidden className="st-build__spark" />
                ) : (
                  <ArrowRight size={20} aria-hidden className="st-arrow__i" />
                )}
              </Button>
            </div>
          </form>
          {drag &&
            createPortal(
              <div className="st-page-drop" aria-hidden>
                <span className="st-page-drop__card">
                  <Paperclip size={22} aria-hidden />
                  Solte em qualquer lugar para anexar
                </span>
              </div>,
              document.body,
            )}
          <FilePreviewModal file={seeing} onClose={() => setSeeing(null)} />
          {closed && (
            <div className="st-build__under">
              <span>O cadastro pelo site está fechado no momento. Fale com a gente.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
