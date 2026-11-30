import {
  ArrowRight,
  FileText,
  Globe,
  Instagram,
  Link2,
  MapPin,
  Paperclip,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type DragEvent, type RefObject } from 'react';
import { Button, LivePanda, type PandaMood } from '../design-system';
import { FILE_ACCEPT, isPdf, linksOf, MAX_FILES, shortLink } from './create/create-api';
import { handOff } from './create/handoff';
import { goTo } from './fx';
import type { SiteConfig } from './host';
import { calmMotion } from './motion';

/**
 * Barra de criar do topo do site (0.282): a pessoa escreve, cola links e anexa fotos e PDF do
 * restaurante e, ao mandar, vai para a conversa de criar (/criar), que já começa lendo tudo. Lá a
 * IA pergunta o que é cada coisa e o restaurante nasce pronto.
 *
 * Desde a 0.285.2 é a peça do meio da primeira tela, sem o celular ao lado (pedido do dono:
 * "deixar no centro a barra de envio... efeitos bem bonitos"): contorno com uma luz laranja que dá
 * a volta, halo suave embaixo, os dois mais fortes com o foco e quando já tem o que mandar, brilho
 * que passa no botão e o panda espiando atrás da barra. Fora da tela os efeitos param; com
 * "reduzir movimento", tudo parado.
 */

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

/** Fora da tela, a luz do contorno, o halo e o brilho do botão param (`data-off`). */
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
  const [drag, setDrag] = useState(false);
  const [mood, setMood] = useState<PandaMood>('idle');
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const calm = useRef<number | undefined>(undefined);
  const closed = config && !config.signup;
  useTypedPlaceholder(field, EXAMPLES, !text && !files.length && !closed);
  usePauseOffscreen(root);

  const links = useMemo(() => linksOf(text), [text]);

  // O panda reage (chegou foto ou PDF) e volta ao normal sozinho.
  const react = (m: PandaMood) => {
    window.clearTimeout(calm.current);
    setMood(m);
    calm.current = window.setTimeout(() => setMood('idle'), 2600);
  };
  useEffect(() => () => window.clearTimeout(calm.current), []);

  const addFiles = (list: FileList | File[]) => {
    const picked = Array.from(list).filter((f) => isPdf(f) || f.type.startsWith('image/'));
    if (!picked.length) return;
    setFiles((cur) => [...cur, ...picked].slice(0, MAX_FILES));
    react('happy');
  };

  /** Vai para a conversa de criar levando o que já foi escrito e anexado. */
  const start = () => {
    handOff({ text: text.trim(), files });
    goTo('/criar');
  };

  const has = !!text.trim() || files.length > 0;

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };

  return (
    <div
      ref={root}
      className="st-build"
      id="criar"
      data-ready={has || undefined}
      data-drag={drag || undefined}
    >
      <span className="st-build__halo" aria-hidden />
      <span className="st-build__peek">
        <LivePanda size={64} mood={closed ? 'sleep' : mood} />
      </span>
      <div className="st-build__frame">
        <span className="st-build__beam" aria-hidden />
        <div className="st-build__in">
          <form
            className="st-compose"
            onSubmit={(e) => {
              e.preventDefault();
              start();
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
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
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                if (e.clipboardData.files.length) {
                  e.preventDefault();
                  addFiles(e.clipboardData.files);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  start();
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
                  <span key={`${f.name}-${i}`} className="st-att" title={f.name}>
                    <span className="st-att__pdf">
                      <FileText size={18} aria-hidden />
                    </span>
                    <span className="st-att__label">{isPdf(f) ? 'PDF' : 'Foto'}</span>
                    <button
                      type="button"
                      className="st-att__x"
                      aria-label={`Tirar ${f.name}`}
                      onClick={() => setFiles((cur) => cur.filter((_, k) => k !== i))}
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </span>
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
                aria-label="Anexar foto ou PDF"
                title="Anexar foto ou PDF (logo, cardápio, fachada, cartão do CNPJ)"
                disabled={!!closed || files.length >= MAX_FILES || !config?.ai}
                onClick={() => picker.current?.click()}
              >
                <Paperclip size={18} aria-hidden />
              </button>
              <span className="st-compose__hint">
                {config?.ai
                  ? 'Texto, links, fotos e PDF. Tudo junto ou aos poucos.'
                  : 'Cole o link do site ou escreva os itens com o preço.'}
              </span>
              <Button type="submit" size="lg" className="st-build__go st-press" disabled={!!closed}>
                {config?.ai && has ? 'Criar com IA' : 'Criar meu restaurante'}
                {config?.ai && has ? (
                  <Sparkles size={17} aria-hidden className="st-build__spark" />
                ) : (
                  <ArrowRight size={18} aria-hidden className="st-arrow__i" />
                )}
              </Button>
            </div>
            {drag && <div className="st-compose__drop">Solte aqui as fotos ou o PDF</div>}
          </form>
          <div className="st-build__under">
            {closed ? (
              <span>O cadastro pelo site está fechado no momento. Fale com a gente.</span>
            ) : (
              <span>
                Ex.: o site ou o Instagram, o link do Google Maps, a foto do cardápio, o logo e o
                CNPJ.
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
