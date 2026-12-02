import { CSSProperties, useState } from 'react';
import { avatarColors } from '../../features/chat/util';

/** "Maria Souza" → "MS"; sem letra nenhuma → "#". */
export function initials(name: string) {
  const w = name
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!w.length) return '#';
  return (w[0]![0]! + (w.length > 1 ? w[w.length - 1]![0]! : '')).toUpperCase();
}

/**
 * Foto do perfil do cliente no WhatsApp (0.304). As iniciais ficam embaixo enquanto a foto
 * carrega, e ficam sozinhas quando o cliente não tem foto ou esconde de quem não está na agenda
 * dele (`hasAvatar === false`: nem pede). O endereço muda quando a foto muda (`avatarAt`).
 */
export function WaAvatar({
  chatId,
  seed,
  name,
  hasAvatar,
  avatarAt,
  size,
  className,
}: {
  chatId?: string | null;
  seed: string;
  name: string;
  hasAvatar?: boolean | null;
  avatarAt?: string | null;
  size?: number;
  className?: string;
}) {
  // Guarda o endereço que carregou (ou falhou): foto que já está no cache carrega antes de
  // qualquer efeito rodar, então nada de "zerar" num useEffect.
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [bg, fg] = avatarColors(seed);
  const url = chatId
    ? `/api/v1/messaging/inbox/chats/${chatId}/avatar?v=${encodeURIComponent(avatarAt ?? '0')}`
    : null;
  const photo = url && hasAvatar !== false && failed !== url;
  return (
    <span
      className={`wab__avatar${className ? ` ${className}` : ''}`}
      style={
        {
          background: bg,
          color: fg,
          ...(size ? { '--wab-av': `${size}px` } : {}),
        } as CSSProperties
      }
      data-photo={(photo && loaded === url) || undefined}
      aria-hidden
    >
      {initials(name)}
      {photo && (
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setLoaded(url)}
          onError={() => setFailed(url)}
        />
      )}
    </span>
  );
}
