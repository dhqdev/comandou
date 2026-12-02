import { postAge } from '@comandou/shared';
import { ChevronLeft, Gift, Heart } from 'lucide-react';
import { type CSSProperties, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { sizedMedia } from '../../../lib/media';
import { useStore } from '../context';
import { Photo } from '../ui';
import * as C from './api';
import { back, go } from './motion';
import { Avatar, FollowButton, setMineUnseen, useNeedAccount } from './parts';

function line(a: C.ActivityItem, store: string) {
  const who = a.actor?.name ?? store;
  switch (a.kind) {
    case 'like':
      return { who, text: 'curtiu o seu post' };
    case 'comment':
      return { who, text: `comentou: ${a.text ?? ''}` };
    case 'reply':
      return { who, text: `respondeu: ${a.text ?? ''}` };
    case 'house':
      return { who: store, text: `respondeu: ${a.text ?? ''}` };
    case 'follow':
      return { who, text: 'começou a seguir você' };
    case 'points':
      return { who: `+${a.points ?? 0} pts`, text: 'pelo seu post de um pedido' };
  }
}

/**
 * Avisos da comunidade (`/pedir/atividade`): quem curtiu, comentou, respondeu ou seguiu, a resposta
 * da loja e os pontos ganhos. O que chegou desde a última visita vem em "Novos".
 */
export function ActivityScreen() {
  const { menu, account } = useStore();
  const navigate = useNavigate();
  const need = useNeedAccount();
  const [data, setData] = useState<{ items: C.ActivityItem[]; seenAt: string | null } | null>(null);
  const logged = !!account?.customer;
  useEffect(() => {
    if (!logged) return;
    C.activity().then(
      (r) => {
        setData(r);
        void C.markSeen().then(
          () => setMineUnseen(0),
          () => undefined,
        );
      },
      () => setData({ items: [], seenAt: null }),
    );
  }, [logged]);
  const since = data?.seenAt ? new Date(data.seenAt).getTime() : 0;
  const fresh =
    data?.items.filter((a) => new Date(a.at).getTime() > since && a.kind !== 'points') ?? [];
  const old = data?.items.filter((a) => !fresh.includes(a)) ?? [];
  const store = menu.restaurant.name;

  const row = (a: C.ActivityItem, i: number) => {
    const l = line(a, store);
    const open = () => {
      if (a.postId) go(navigate, `/pedir/post/${a.postId}`, 'up');
      else if (a.actor) go(navigate, `/pedir/perfil/${a.actor.handle}`, 'push');
    };
    return (
      <li
        key={`${a.kind}-${a.at}-${i}`}
        className="cy-act-row"
        style={{ '--i': Math.min(i, 10) } as CSSProperties}
      >
        <button type="button" className="cy-act-row__main" onClick={open}>
          {a.kind === 'points' ? (
            <span className="cy-act-row__icon" data-kind="points" aria-hidden>
              <Gift size={20} />
            </span>
          ) : a.actor ? (
            <span className="cy-act-row__av">
              <Avatar avatar={a.actor.avatar} size={44} />
              {a.kind === 'like' && (
                <span className="cy-act-row__badge" aria-hidden>
                  <Heart size={11} fill="currentColor" />
                </span>
              )}
            </span>
          ) : (
            <Photo src={menu.restaurant.logoUrl} alt="" className="cy-act-row__logo" w={320} />
          )}
          <span className="cy-act-row__text">
            <strong>{l.who}</strong> {l.text}
            <time dateTime={a.at}> · {postAge(a.at)}</time>
          </span>
        </button>
        {a.kind === 'follow' && a.actor ? (
          <FollowButton handle={a.actor.handle} following={a.actor.following} size="sm" />
        ) : a.thumbUrl ? (
          <img
            className="cy-act-row__thumb"
            src={sizedMedia(a.thumbUrl, 320)}
            alt=""
            loading="lazy"
          />
        ) : null}
      </li>
    );
  };

  return (
    <div className="cy-page">
      <div className="cy-topbar">
        <button
          type="button"
          className="cy-iconbtn"
          aria-label="Voltar"
          onClick={() => back(navigate, '/pedir')}
        >
          <ChevronLeft size={22} />
        </button>
        <strong>Avisos da comunidade</strong>
      </div>
      {!logged ? (
        <div className="cy-empty">
          <strong>Entre para ver os seus avisos</strong>
          <span>Quem curtiu, comentou e começou a seguir você aparece aqui.</span>
          <button type="button" className="cy-empty__btn" onClick={() => need()}>
            Entrar
          </button>
        </div>
      ) : !data ? (
        <div className="cy-activity">
          {Array.from({ length: 5 }, (_, i) => (
            <span key={i} className="cy-sk cy-sk--row" />
          ))}
        </div>
      ) : !data.items.length ? (
        <div className="cy-empty">
          <strong>Nada por aqui ainda</strong>
          <span>Poste uma foto do seu pedido: as curtidas e os comentários chegam aqui.</span>
          <button
            type="button"
            className="cy-empty__btn"
            onClick={() => go(navigate, '/pedir/publicar', 'up')}
          >
            Fazer um post
          </button>
        </div>
      ) : (
        <div className="cy-activity">
          {fresh.length > 0 && (
            <>
              <h2 className="cy-activity__title">Novos</h2>
              <ul>{fresh.map(row)}</ul>
            </>
          )}
          {old.length > 0 && (
            <>
              <h2 className="cy-activity__title">{fresh.length ? 'Antes' : 'Recentes'}</h2>
              <ul>{old.map((a, i) => row(a, i + fresh.length))}</ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
