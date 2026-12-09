/**
 * Dados de uma empresa pelo CNPJ (consulta do CNPJá, 0.381): o mesmo formato para todas as telas
 * que pedem CNPJ (nota fiscal, dados do restaurante, cliente, contrato, criação pelo site). A
 * tradução da resposta do CNPJá fica aqui, pura e testada; a chamada fica na API (`CnpjService`).
 */
export interface CnpjInfo {
  /** O CNPJ só com letras e números (o novo pode ter letras). */
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  /** Situação na Receita ("Ativa", "Baixada"…) e se está ativa. */
  situacao: string | null;
  ativa: boolean;
  /** Data de abertura (AAAA-MM-DD). */
  abertura: string | null;
  naturezaJuridica: string | null;
  porte: string | null;
  /** Optante pelo Simples Nacional e MEI (null = a consulta não trouxe). */
  simples: boolean | null;
  mei: boolean | null;
  /** Regime da nota fiscal: 1 Simples Nacional, 3 Regime normal, 4 MEI. */
  regimeTributario: 1 | 3 | 4;
  endereco: {
    logradouro: string;
    numero: string;
    complemento: string | null;
    bairro: string;
    municipio: string;
    uf: string;
    cep: string;
    /** Código IBGE do município (7 números), quando veio. */
    ibge: string | null;
  };
  telefone: string | null;
  email: string | null;
  /** Atividade principal (CNAE) e as secundárias. */
  cnae: { codigo: string; descricao: string } | null;
  cnaesSecundarios: { codigo: string; descricao: string }[];
  /** Inscrição estadual ativa no estado da empresa (só números), quando veio. */
  inscricaoEstadual: string | null;
  inscricoes: { uf: string; numero: string; ativa: boolean }[];
  /** De onde veio: chave comercial do CNPJá ou a consulta aberta (sem Simples nem IE às vezes). */
  fonte: 'cnpja' | 'cnpja_aberta';
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const str = (v: unknown, max = 200): string =>
  typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '';
const orNull = (s: string) => s || null;
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);

/** "(11) 3456-7890" / "(11) 98765-4321" a partir de DDD e número. */
function phoneOf(p: Obj): string | null {
  const area = str(p.area).replace(/\D/g, '');
  const n = str(p.number).replace(/\D/g, '');
  if (!area || n.length < 8) return null;
  const cut = n.length - 4;
  return `(${area}) ${n.slice(0, cut)}-${n.slice(cut)}`;
}

const activity = (a: unknown) => {
  const o = obj(a);
  const codigo = str(o.id).replace(/\D/g, '');
  return codigo ? { codigo, descricao: str(o.text, 300) } : null;
};

/**
 * Resposta do CNPJá (`GET /office/{cnpj}`, comercial ou aberta) no formato do Comandou. Campo que
 * não veio fica vazio ou null; nunca inventa. `fonte` diz qual consulta respondeu.
 */
export function fromCnpja(body: unknown, fonte: CnpjInfo['fonte']): CnpjInfo {
  const b = obj(body);
  const company = obj(b.company);
  const a = obj(b.address);
  const status = obj(b.status);
  const uf = str(a.state, 2).toUpperCase();
  const simples = bool(obj(company.simples).optant);
  const mei = bool(obj(company.simei).optant);
  const regs = (Array.isArray(b.registrations) ? b.registrations : []).map(obj);
  const inscricoes = regs
    .map((r) => ({
      uf: str(r.state, 2).toUpperCase(),
      numero: str(r.number, 20).replace(/[^0-9A-Za-z]/g, ''),
      ativa: r.enabled !== false,
    }))
    .filter((r) => r.uf && r.numero);
  const ie = inscricoes.find((r) => r.uf === uf && r.ativa)?.numero ?? null;
  const phones = (Array.isArray(b.phones) ? b.phones : []).map((p) => phoneOf(obj(p)));
  const emails = (Array.isArray(b.emails) ? b.emails : [])
    .map((e) => str(obj(e).address, 120).toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  const ibge = str(a.municipality).replace(/\D/g, '');
  const statusText = str(status.text, 40);
  return {
    cnpj: str(b.taxId, 20)
      .toUpperCase()
      .replace(/[^0-9A-Z]/g, ''),
    razaoSocial: str(company.name, 150),
    nomeFantasia: orNull(str(b.alias, 150)),
    situacao: orNull(statusText),
    // CNPJá: status id 2 = Ativa.
    ativa: status.id === 2 || /^ativa$/i.test(statusText),
    abertura: /^\d{4}-\d{2}-\d{2}/.test(str(b.founded)) ? str(b.founded).slice(0, 10) : null,
    naturezaJuridica: orNull(str(obj(company.nature).text, 120)),
    porte: orNull(str(obj(company.size).text, 60)),
    simples,
    mei,
    regimeTributario: mei ? 4 : simples ? 1 : 3,
    endereco: {
      logradouro: str(a.street, 120),
      numero: str(a.number, 20) || 'S/N',
      complemento: orNull(str(a.details, 60)),
      bairro: str(a.district, 60),
      municipio: str(a.city, 60),
      uf,
      cep: str(a.zip).replace(/\D/g, '').slice(0, 8),
      ibge: ibge.length === 7 ? ibge : null,
    },
    telefone: phones.find((p): p is string => !!p) ?? null,
    email: emails[0] ?? null,
    cnae: activity(b.mainActivity),
    cnaesSecundarios: (Array.isArray(b.sideActivities) ? b.sideActivities : [])
      .map(activity)
      .filter((x): x is { codigo: string; descricao: string } => !!x)
      .slice(0, 20),
    inscricaoEstadual: ie,
    inscricoes,
    fonte,
  };
}
