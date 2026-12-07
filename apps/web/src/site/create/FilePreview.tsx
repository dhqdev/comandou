import { FileSpreadsheet, FileText, File as FileIcon, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Modal, Skeleton } from '../../design-system';
import { detectKind, type FileKind, fileLabel } from './any-file';
import { fileText, pdfPages } from './create-api';
import './file-preview.css';

/**
 * Prévia do que a pessoa anexou na criação (0.350.2, pedido do David: "uma parte para o cliente
 * ver a prévia do que está colocando, de imagem ou outros tipos de arquivos"). Miniatura no campo
 * e na mensagem enviada; tocar abre a janela com a foto grande, as páginas do PDF ou o texto que
 * será lido do documento. Tudo no próprio aparelho: nada vai para o servidor só para mostrar.
 */

interface Look {
  kind: FileKind;
  /** Miniatura (foto ou 1ª página do PDF), endereço local. */
  thumb: string | null;
  /** Trecho do texto (documento, planilha, texto). */
  text: string | null;
}

const cache = new WeakMap<File, Promise<Look>>();

/** Endereço local do arquivo (null onde o navegador não cria, como nos testes). */
const objUrl = (b: Blob) => {
  try {
    return URL.createObjectURL(b);
  } catch {
    return null;
  }
};

/** O que mostrar do arquivo, calculado uma vez por arquivo. */
function look(file: File): Promise<Look> {
  const hit = cache.get(file);
  if (hit) return hit;
  const p = (async (): Promise<Look> => {
    const kind = await detectKind(file);
    if (kind === 'image') return { kind, thumb: objUrl(file), text: null };
    if (kind === 'pdf') {
      const [page] = await pdfPages(file, 1, 360).catch(() => [] as Blob[]);
      return { kind, thumb: page ? objUrl(page) : null, text: null };
    }
    if (kind === 'office' || kind === 'text') {
      const text = await fileText(file, kind).catch(() => null);
      return { kind, thumb: null, text: text?.slice(0, 4000) ?? null };
    }
    // Desconhecido: talvez abra como imagem; se não, só o ícone.
    return { kind, thumb: objUrl(file), text: null };
  })().catch((): Look => ({ kind: 'unknown', thumb: null, text: null }));
  cache.set(file, p);
  return p;
}

function useLook(file: File | null) {
  const [l, setL] = useState<Look | null>(null);
  useEffect(() => {
    let on = true;
    setL(null);
    if (file) void look(file).then((v) => on && setL(v));
    return () => {
      on = false;
    };
  }, [file]);
  return l;
}

const ext = (name: string) => /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase() ?? '';

/** "Foto · PNG", "Documento · DOCX"; só "PDF" quando a extensão repetiria o tipo. */
function kindLine(file: File) {
  const label = fileLabel(file);
  const e = ext(file.name);
  return e && e !== label ? `${label} · ${e}` : label;
}

function Icon({ file, size }: { file: File; size: number }) {
  const label = fileLabel(file);
  return label === 'Planilha' ? (
    <FileSpreadsheet size={size} aria-hidden />
  ) : label === 'Documento' || label === 'PDF' ? (
    <FileText size={size} aria-hidden />
  ) : (
    <FileIcon size={size} aria-hidden />
  );
}

/** Miniatura do anexo: foto, 1ª página do PDF ou ícone com o tipo. Tocar abre a prévia. */
export function AttachmentThumb({
  file,
  onOpen,
  onRemove,
  state,
}: {
  file: File;
  onOpen: () => void;
  onRemove?: () => void;
  state?: 'reading' | 'failed' | 'ok';
}) {
  const l = useLook(file);
  const [broken, setBroken] = useState(false);
  const pic = l?.thumb && !broken ? l.thumb : null;
  return (
    <span className="fpv-att" data-state={state} title={file.name}>
      <button
        type="button"
        className="fpv-att__open"
        onClick={onOpen}
        aria-label={`Ver ${file.name}`}
      >
        <span className="fpv-att__pic" data-doc={!pic || undefined}>
          {pic ? (
            <img src={pic} alt="" onError={() => setBroken(true)} />
          ) : (
            <Icon file={file} size={18} />
          )}
        </span>
        <span className="fpv-att__text">
          <span className="fpv-att__name">{file.name}</span>
          <span className="fpv-att__kind">{kindLine(file)}</span>
        </span>
      </button>
      {onRemove && (
        <button
          type="button"
          className="fpv-att__x"
          aria-label={`Tirar ${file.name}`}
          onClick={onRemove}
        >
          <X size={12} aria-hidden />
        </button>
      )}
    </span>
  );
}

/** Janela da prévia: a foto grande, as páginas do PDF ou o texto que a IA vai ler. */
export function FilePreviewModal({ file, onClose }: { file: File | null; onClose: () => void }) {
  const l = useLook(file);
  const [pages, setPages] = useState<string[] | null>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
    setPages(null);
    if (!file || l?.kind !== 'pdf') return;
    let on = true;
    const urls: string[] = [];
    void pdfPages(file, 3, 1200)
      .then((bs) => {
        for (const b of bs) {
          const u = objUrl(b);
          if (u) urls.push(u);
        }
        if (on) setPages(urls);
      })
      .catch(() => on && setPages([]));
    return () => {
      on = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [file, l?.kind]);

  return (
    <Modal
      open={!!file}
      onClose={onClose}
      size="lg"
      title={file ? file.name : ''}
      className="fpv-modal"
    >
      {file && (
        <div className="fpv-body">
          <p className="fpv-meta">
            {kindLine(file)} · {size(file.size)}
          </p>
          {!l ? (
            <Skeleton variant="detail" />
          ) : l.kind === 'pdf' ? (
            pages === null ? (
              <Skeleton variant="detail" />
            ) : pages.length ? (
              <div className="fpv-pages">
                {pages.map((u, i) => (
                  <img key={u} src={u} alt={`Página ${i + 1}`} />
                ))}
              </div>
            ) : (
              <p className="fpv-empty">Não deu para mostrar as páginas, mas a IA lê o PDF.</p>
            )
          ) : l.thumb && !broken ? (
            <img
              className="fpv-photo"
              src={l.thumb}
              alt={file.name}
              onError={() => setBroken(true)}
            />
          ) : l.text ? (
            <>
              <p className="fpv-hint">É este texto que a IA vai ler:</p>
              <pre className="fpv-text">{l.text}</pre>
            </>
          ) : (
            <p className="fpv-empty">
              Este navegador não mostra a prévia deste arquivo. Ao enviar, o Comandou tenta ler
              assim mesmo.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

const size = (n: number) =>
  n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
