import { Camera, FileText, ImageOff, Images, RotateCcw, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Alert, Button, Skeleton, Spinner } from '../../design-system';
import { summaryText } from './menu-structure';
import {
  analyzeMenuFile,
  draftPrice,
  draftStock,
  existingNames,
  importStatus,
  readyDrafts,
  saveDrafts,
  toDrafts,
  WHY_OFF,
  type DraftItem,
  type ImportStatus,
  type SaveResult,
} from './menu-import';
import './menu-import.css';

/**
 * Importar o cardápio com IA: a pessoa manda a foto do cardápio, a foto de um prato ou o PDF,
 * a IA lê e devolve os itens; aqui ela confere, corrige e salva. Nada entra no cardápio sem
 * passar pela conferência. Usado em Cardápio › Itens e nos primeiros passos.
 */

type Kind = 'menu' | 'dish' | 'pdf';
type Stage =
  | { at: 'pick' }
  | { at: 'reading'; fileName: string }
  | { at: 'review' }
  | { at: 'saving'; done: number; total: number }
  | ({ at: 'done' } & SaveResult);

const PICKS: { kind: Kind; icon: typeof Camera; title: string; hint: string; accept: string }[] = [
  {
    kind: 'menu',
    icon: Images,
    title: 'Foto do cardápio',
    hint: 'Uma página por vez',
    accept: 'image/*',
  },
  {
    kind: 'dish',
    icon: Camera,
    title: 'Foto de um prato',
    hint: 'Vira a foto do item',
    accept: 'image/*',
  },
  { kind: 'pdf', icon: FileText, title: 'PDF', hint: 'Até 3 MB', accept: 'application/pdf' },
];

export function MenuImport({
  onSaved,
  onFinish,
}: {
  /** Chamado quando pelo menos um item entrou no cardápio. */
  onSaved?: (created: number) => void;
  /** Botão "Concluir" do fim (fechar a janela, seguir a conversa). */
  onFinish?: (created: number) => void;
}) {
  const [status, setStatus] = useState<ImportStatus | null>(null);
  const [stage, setStage] = useState<Stage>({ at: 'pick' });
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const inputs = useRef<Partial<Record<Kind, HTMLInputElement | null>>>({});

  useEffect(() => {
    importStatus().then(setStatus, () =>
      setStatus({ enabled: false, reason: 'platform', assistantName: 'Comandou' }),
    );
  }, []);

  const ready = readyDrafts(drafts).length;

  const read = async (kind: Kind, file: File | undefined) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    setStage({ at: 'reading', fileName: file.name });
    try {
      const [res, inMenu] = await Promise.all([analyzeMenuFile(file), existingNames()]);
      const list = toDrafts(res.categories, drafts, inMenu);
      if (list.length === 0) {
        setError('Não encontrei itens neste arquivo. Tente uma foto mais nítida e de perto.');
        setStage({ at: drafts.length ? 'review' : 'pick' });
        return;
      }
      if (res.partial)
        setNotice(
          'O cardápio é grande e li só até onde deu. Confira o fim da lista e mande o resto em "Outra página" (uma foto por página).',
        );
      // A foto do prato só vira foto do item quando ele é o único da conferência.
      setPhoto(kind === 'dish' && drafts.length === 0 ? file : null);
      setDrafts((cur) => [...cur, ...list]);
      setStage({ at: 'review' });
    } catch (e) {
      setError((e as Error).message);
      setStage({ at: drafts.length ? 'review' : 'pick' });
    }
  };

  const save = async () => {
    setError(null);
    setStage({ at: 'saving', done: 0, total: ready });
    try {
      const r = await saveDrafts(drafts, photo, (done, t) =>
        setStage({ at: 'saving', done, total: t }),
      );
      setTotal((n) => n + r.created);
      if (r.created > 0) onSaved?.(r.created);
      // O que entrou sai da conferência; o que falhou fica para tentar de novo.
      const saved = new Set(r.savedKeys);
      setDrafts((cur) => cur.filter((d) => !saved.has(d.key)));
      if (r.created > 0) setPhoto(null);
      setStage({ at: 'done', ...r });
    } catch (e) {
      setError((e as Error).message);
      setStage({ at: 'review' });
    }
  };

  const again = () => {
    setDrafts([]);
    setPhoto(null);
    setError(null);
    setNotice(null);
    setStage({ at: 'pick' });
  };
  // Depois de salvar, o que sobrou marcado na conferência é o que falhou ou ficou para trás.
  const left = stage.at === 'done' ? ready : 0;

  if (!status) return <Skeleton variant="form" />;
  if (!status.enabled && status.reason)
    return (
      <Alert tone="warning">
        {WHY_OFF[status.reason]} Enquanto isso, cadastre os itens em Cardápio › Itens.
      </Alert>
    );

  const pickers = (
    <div className="mi-picks">
      {PICKS.map((p) => (
        <button
          key={p.kind}
          type="button"
          className="mi-pick"
          onClick={() => inputs.current[p.kind]?.click()}
        >
          <p.icon size={18} aria-hidden />
          <span className="mi-pick__title">{p.title}</span>
          <span className="mi-pick__hint">{p.hint}</span>
          <input
            ref={(el) => {
              inputs.current[p.kind] = el;
            }}
            type="file"
            hidden
            accept={p.accept}
            aria-label={p.title}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void read(p.kind, f);
            }}
          />
        </button>
      ))}
    </div>
  );

  return (
    <div className="mi">
      {error && <Alert tone="danger">{error}</Alert>}
      {notice && stage.at === 'review' && <Alert tone="warning">{notice}</Alert>}

      {stage.at === 'pick' && pickers}

      {stage.at === 'reading' && (
        <div className="mi-wait" role="status">
          <Sparkles size={18} aria-hidden className="mi-wait__spark" />
          <div>
            <strong>Lendo {stage.fileName}</strong>
            <span>Leva alguns segundos. Pode deixar esta tela aberta.</span>
          </div>
        </div>
      )}

      {stage.at === 'review' && (
        <>
          <p className="mi-lead">
            Confira o que eu li. Corrija o que precisar e desmarque o que não quer cadastrar.
            {drafts.some((d) => !d.price) && ' Item sem preço só entra depois que você digitar.'}
            {drafts.some((d) => d.dup) &&
              ' Item que já está no cardápio vem desmarcado para não ficar repetido.'}
          </p>
          <DraftList drafts={drafts} setDrafts={setDrafts} />
          <div className="mi-foot">
            <Button variant="ghost" size="sm" icon={<RotateCcw size={14} />} onClick={again}>
              Começar de novo
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<Images size={14} />}
              onClick={() => inputs.current.menu?.click()}
            >
              Outra página
            </Button>
            <Button disabled={ready === 0} onClick={save}>
              {ready === 0
                ? 'Nada para salvar'
                : `Salvar ${ready} ${ready === 1 ? 'item' : 'itens'}`}
            </Button>
          </div>
          {/* Os campos de arquivo continuam montados para "Outra página". */}
          <div hidden>{pickers}</div>
        </>
      )}

      {stage.at === 'saving' && (
        <div className="mi-wait" role="status">
          <Spinner inline label="Salvando" />
          <div>
            <strong>
              Salvando {stage.done} de {stage.total}
            </strong>
            <progress max={stage.total} value={stage.done} />
          </div>
        </div>
      )}

      {stage.at === 'done' && (
        <>
          <Alert tone={stage.created > 0 ? 'info' : 'warning'}>
            {stage.created > 0
              ? `${stage.created} ${stage.created === 1 ? 'item entrou' : 'itens entraram'} no cardápio, no PDV e na loja online.`
              : 'Nenhum item foi salvo.'}
          </Alert>
          {summaryText(stage.structure) && (
            <Alert tone="info">{summaryText(stage.structure)}</Alert>
          )}
          {stage.stopped && <Alert tone="danger">Parei antes do fim: {stage.stopped}</Alert>}
          {stage.failed.length > 0 && (
            <ul className="mi-failed">
              {stage.failed.map((f, i) => (
                <li key={i}>
                  <strong>{f.name}</strong>: {f.message}
                </li>
              ))}
            </ul>
          )}
          <div className="mi-foot">
            <Button variant="secondary" size="sm" icon={<Images size={14} />} onClick={again}>
              Importar mais
            </Button>
            {left > 0 && (
              <Button
                variant="secondary"
                size="sm"
                icon={<RotateCcw size={14} />}
                onClick={() => setStage({ at: 'review' })}
              >
                {left === 1 ? 'Voltar ao item que faltou' : `Voltar aos ${left} que faltaram`}
              </Button>
            )}
            {onFinish && <Button onClick={() => onFinish(total)}>Concluir</Button>}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Lista da conferência: categorias e itens editáveis, com a caixinha de "cadastrar este" e,
 * quando houver, a miniatura da foto do item. Usada aqui e nos primeiros passos.
 */
export function DraftList({
  drafts,
  setDrafts,
}: {
  drafts: DraftItem[];
  setDrafts: Dispatch<SetStateAction<DraftItem[]>>;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, DraftItem[]>();
    for (const d of drafts) map.set(d.group, [...(map.get(d.group) ?? []), d]);
    return [...map.values()];
  }, [drafts]);
  const patch = (key: string, p: Partial<DraftItem>) =>
    setDrafts((cur) => cur.map((d) => (d.key === key ? { ...d, ...p } : d)));
  const renameCategory = (group: string, to: string) =>
    setDrafts((cur) => cur.map((d) => (d.group === group ? { ...d, category: to } : d)));
  const withThumbs = drafts.some((d) => d.thumb);
  const withStock = drafts.some((d) => d.stock !== undefined);

  return (
    <div className="mi-list">
      {groups.map((items) => (
        <section key={items[0]!.group} className="mi-group">
          <input
            className="mi-group__name"
            aria-label="Categoria"
            value={items[0]!.category}
            maxLength={60}
            onChange={(e) => renameCategory(items[0]!.group, e.target.value)}
          />
          {items.map((d) => (
            <div
              key={d.key}
              className="mi-row"
              data-off={!d.on || undefined}
              data-thumbs={withThumbs || undefined}
              data-stock={withStock || undefined}
            >
              <input
                type="checkbox"
                checked={d.on}
                aria-label={`Cadastrar ${d.name}`}
                onChange={(e) => patch(d.key, { on: e.target.checked })}
              />
              {withThumbs &&
                (d.thumb ? (
                  <span className="mi-row__thumb">
                    <img
                      src={d.thumb}
                      alt=""
                      loading="lazy"
                      onError={() => patch(d.key, { thumb: null, photoUrl: null })}
                    />
                    <button
                      type="button"
                      className="mi-row__thumb-x"
                      aria-label={`Tirar a foto de ${d.name}`}
                      onClick={() => patch(d.key, { thumb: null, photo: null, photoUrl: null })}
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </span>
                ) : (
                  <span className="mi-row__thumb mi-row__thumb--empty" aria-hidden>
                    <ImageOff size={16} />
                  </span>
                ))}
              <div className="mi-row__text">
                <input
                  className="mi-row__name"
                  aria-label="Nome do item"
                  value={d.name}
                  maxLength={120}
                  onChange={(e) => patch(d.key, { name: e.target.value })}
                />
                <input
                  className="mi-row__desc"
                  aria-label={`Descrição de ${d.name}`}
                  placeholder="Descrição (opcional)"
                  value={d.description}
                  maxLength={500}
                  onChange={(e) => patch(d.key, { description: e.target.value })}
                />
                {d.dup && (
                  <span className="mi-row__dup">
                    {d.dup === 'menu' ? 'Já está no cardápio' : 'Repetido nesta importação'}
                  </span>
                )}
              </div>
              <label className="mi-row__price">
                <span aria-hidden>R$</span>
                <input
                  inputMode="decimal"
                  aria-label={`Preço de ${d.name}`}
                  placeholder="0,00"
                  value={d.price}
                  aria-invalid={d.on && draftPrice(d.price) === null ? true : undefined}
                  onChange={(e) =>
                    patch(d.key, {
                      price: e.target.value,
                      on: d.on || draftPrice(e.target.value) !== null,
                    })
                  }
                />
              </label>
              {withStock && (
                <label
                  className="mi-row__price mi-row__stock"
                  title={
                    draftStock(d.stock)
                      ? `Estoque para começar${draftStock(d.stockMin) ? `; avisa com ${d.stockMin}` : ''}`
                      : 'Sem controle de estoque'
                  }
                >
                  <input
                    inputMode="numeric"
                    aria-label={`Estoque de ${d.name}`}
                    placeholder="—"
                    maxLength={5}
                    value={d.stock ?? ''}
                    onChange={(e) => patch(d.key, { stock: e.target.value.replace(/\D/g, '') })}
                  />
                  <span aria-hidden>un</span>
                </label>
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
