import { ChevronLeft, Search, X } from 'lucide-react';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useStore } from '../context';
import * as C from './api';
import { back, go } from './motion';
import { Avatar, FollowButton } from './parts';
import './people.css';

/**
 * Buscar pessoas da comunidade dentro do cardápio (0.316, pedido do David: "deixe a pessoa
 * pesquisar outras pessoas dentro do cardápio e ver suas postagens"). Procura pelo @ ou pelo
 * nome, sem acento; sem texto mostra quem mais posta. Tocar abre o perfil com os posts.
 */
export function PeopleScreen() {
  const navigate = useNavigate();
  const { menu } = useStore();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [list, setList] = useState<C.PersonResult[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const seq = useRef(0);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const n = ++seq.current;
    setFailed(false);
    const term = q.trim();
    const t = window.setTimeout(
      () => {
        C.people(term).then(
          (r) => n === seq.current && setList(r),
          () => n === seq.current && setFailed(true),
        );
        // A busca fica no link: voltar do perfil mostra a mesma lista.
        setParams(term ? { q: term } : {}, { replace: true });
      },
      term ? 220 : 0,
    );
    return () => window.clearTimeout(t);
  }, [q, retry]);

  const term = q.trim();
  const follow = !!menu.community?.allowFollow;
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
        <label className="cy-search" style={{ flex: 1 }}>
          <Search size={18} aria-hidden />
          <span className="cm-sr-only">Buscar pessoas</span>
          <input
            ref={field}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={40}
            value={q}
            placeholder="Buscar pelo @ ou pelo nome"
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button
              type="button"
              aria-label="Limpar"
              onClick={() => {
                setQ('');
                field.current?.focus();
              }}
            >
              <X size={14} strokeWidth={2.6} />
            </button>
          )}
        </label>
      </div>
      <div className="cy-people">
        <p className="cy-people__label">{term ? 'Pessoas' : 'Quem mais posta aqui'}</p>
        {failed ? (
          <div className="cy-empty cy-empty--flat">
            <strong>Não deu para buscar agora</strong>
            <button type="button" className="cy-empty__btn" onClick={() => setRetry((n) => n + 1)}>
              Tentar de novo
            </button>
          </div>
        ) : !list ? (
          <div className="cy-people__list" aria-busy="true">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="cy-person">
                <span className="cy-sk cy-sk--av" />
                <span className="cy-sk cy-sk--line" />
              </div>
            ))}
          </div>
        ) : list.length === 0 ? (
          <div className="cy-empty cy-empty--flat">
            <strong>{term ? `Ninguém com “${term}”` : 'Ainda não tem ninguém por aqui'}</strong>
            <span>
              {term
                ? 'Confira o @ ou procure pelo primeiro nome.'
                : 'Quem posta do que pediu aparece aqui.'}
            </span>
          </div>
        ) : (
          <div className="cy-people__list">
            {list.map((p, i) => (
              <div
                key={p.handle}
                className="cy-person"
                style={{ '--i': Math.min(i, 10) } as CSSProperties}
              >
                <button
                  type="button"
                  className="cy-person__who"
                  onClick={(e) =>
                    go(navigate, `/pedir/perfil/${p.handle}`, 'push', { from: e.currentTarget })
                  }
                >
                  <Avatar avatar={p.avatar} size={48} />
                  <span className="cy-person__text">
                    <strong>{p.mine ? `${p.name} (você)` : p.name}</strong>
                    <small>
                      @{p.handle}
                      {p.posts > 0 ? ` · ${p.posts} ${p.posts === 1 ? 'post' : 'posts'}` : ''}
                    </small>
                  </span>
                </button>
                {follow && !p.mine && (
                  <FollowButton handle={p.handle} following={p.followedByMe} size="sm" />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
