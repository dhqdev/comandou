import { isValidCnpj, normalizeDocument, type CnpjInfo } from '@comandou/shared';
import { useEffect, useRef, useState } from 'react';
import { maskPhone } from '../../lib/br-format';
import { maskCep } from '../../lib/cep';

/**
 * Onde a consulta roda: cada lugar tem a sua rota (e o seu limite) na API.
 * - `app`: sistema do restaurante (nota fiscal, dados do restaurante, cliente);
 * - `platform`: Super Admin;
 * - `site`: criação do restaurante pelo site (volta só razão social, endereço e regime).
 */
export type CnpjScope = 'app' | 'platform' | 'site';

/** O que o site recebe: sem telefone, e-mail nem inscrições. */
export type CnpjFound = Pick<
  CnpjInfo,
  'cnpj' | 'razaoSocial' | 'nomeFantasia' | 'situacao' | 'ativa' | 'regimeTributario' | 'endereco'
> &
  Partial<CnpjInfo>;

const PATH: Record<CnpjScope, string> = {
  app: '/cnpj/',
  platform: '/platform/cnpj/',
  site: '/public/site/cnpj/',
};

/**
 * Busca os dados da empresa no CNPJá (pela API do Comandou, que guarda a chave). `fetch` simples
 * (é um GET com o cookie da sessão), para o site não carregar o cliente da API do sistema.
 */
export async function lookupCnpj(scope: CnpjScope, cnpj: string): Promise<CnpjFound> {
  const res = await fetch(`/api/v1${PATH[scope]}${encodeURIComponent(normalizeDocument(cnpj))}`, {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  });
  const body = (await res.json().catch(() => null)) as
    (CnpjFound & { message?: string | string[] }) | null;
  if (!res.ok) {
    const msg = Array.isArray(body?.message) ? body.message[0] : body?.message;
    throw new Error(
      res.status === 429
        ? 'muitas consultas seguidas, tente daqui a pouco'
        : msg || 'a consulta do CNPJ não respondeu',
    );
  }
  return body as CnpjFound;
}

/** "Rua X, 10 - apto 2 - Centro, Cidade/UF - CEP 00000-000" para campos de endereço numa linha. */
export function cnpjAddressLine(e: CnpjFound['endereco']) {
  const street = [e.logradouro, e.numero].filter(Boolean).join(', ');
  const place = [e.municipio, e.uf].filter(Boolean).join('/');
  return [street, e.complemento, e.bairro && place ? `${e.bairro}, ${place}` : e.bairro || place]
    .filter(Boolean)
    .concat(e.cep ? [`CEP ${maskCep(e.cep)}`] : [])
    .join(' - ');
}

/** Telefone que veio da Receita, já com a máscara da tela. */
export const cnpjPhone = (r: CnpjFound) => (r.telefone ? maskPhone(r.telefone) : '');

/** Situação na Receita em texto curto, para a dica do campo. */
export function cnpjSituation(r: CnpjFound) {
  if (r.ativa) return 'ativa na Receita';
  return r.situacao ? `${r.situacao.toLowerCase()} na Receita` : 'situação desconhecida na Receita';
}

type State =
  | { kind: 'idle' }
  | { kind: 'looking' }
  | { kind: 'found'; info: CnpjFound }
  | { kind: 'error'; message: string };

/**
 * Preenche o formulário quando o CNPJ fica completo e válido: consulta uma vez por CNPJ novo
 * (o que já veio salvo no formulário não é consultado de novo) e chama `onFound` com os dados.
 * Devolve a dica para o campo do CNPJ e `retry` para consultar de novo.
 */
export function useCnpjAutofill(
  scope: CnpjScope,
  value: string,
  onFound: (info: CnpjFound) => void,
  opts: {
    enabled?: boolean;
    /** O CNPJ já salvo (formulário que carrega depois): esse não é consultado sozinho. */
    saved?: string | null;
  } = {},
) {
  const doc = normalizeDocument(value ?? '');
  const valid = doc.length === 14 && isValidCnpj(doc);
  const enabled = opts.enabled !== false;
  const saved = normalizeDocument(opts.saved ?? '');
  // O CNPJ que veio salvo não é consultado sozinho: só o que a pessoa digitar.
  const last = useRef<string | null>(valid ? doc : null);
  const found = useRef(onFound);
  found.current = onFound;
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled || !valid) {
      if (!valid) setState({ kind: 'idle' });
      return;
    }
    if (tick === 0 && (last.current === doc || saved === doc)) return;
    last.current = doc;
    let alive = true;
    const t = window.setTimeout(async () => {
      setState({ kind: 'looking' });
      try {
        const info = await lookupCnpj(scope, doc);
        if (!alive) return;
        found.current(info);
        setState({ kind: 'found', info });
      } catch (e) {
        if (alive) setState({ kind: 'error', message: (e as Error).message });
      }
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [doc, valid, enabled, scope, tick, saved]);

  const hint =
    state.kind === 'looking'
      ? 'Buscando os dados da empresa…'
      : state.kind === 'found'
        ? `Dados preenchidos pelo CNPJ · ${cnpjSituation(state.info)}`
        : state.kind === 'error'
          ? `Não deu para buscar: ${state.message}`
          : undefined;

  return {
    state,
    hint,
    looking: state.kind === 'looking',
    /** Empresa que não está ativa na Receita: a tela avisa. */
    inactive: state.kind === 'found' && !state.info.ativa,
    retry: () => {
      last.current = null;
      setTick((n) => n + 1);
    },
  };
}
