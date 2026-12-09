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
  /**
   * De onde veio: chave comercial do CNPJá, a consulta aberta dele (sem Simples nem IE às vezes) ou
   * a BrasilAPI (reserva quando o CNPJá não responde; sem inscrição estadual).
   */
  fonte: 'cnpja' | 'cnpja_aberta' | 'brasilapi';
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

/** Situação cadastral da Receita pelo código (BrasilAPI / dados abertos da Receita). */
const SITUACAO_RECEITA: Record<number, string> = {
  1: 'Nula',
  2: 'Ativa',
  3: 'Suspensa',
  4: 'Inapta',
  8: 'Baixada',
};

const title = (s: string) =>
  s
    .toLowerCase()
    .replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase())
    .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (m) => m.toLowerCase());

/**
 * Resposta da BrasilAPI (`GET /api/cnpj/v1/{cnpj}`, dados abertos da Receita) no formato do
 * Comandou: a reserva quando o CNPJá não responde. Não traz inscrição estadual; o Simples e o MEI
 * vêm quando a Receita informa (null = não veio).
 */
export function fromBrasilApi(body: unknown): CnpjInfo {
  const b = obj(body);
  const uf = str(b.uf, 2).toUpperCase();
  const simples = bool(b.opcao_pelo_simples);
  const mei = bool(b.opcao_pelo_mei);
  const codigo = Number(b.situacao_cadastral);
  const situacao =
    SITUACAO_RECEITA[codigo] ?? (orNull(title(str(b.descricao_situacao_cadastral, 40))) || null);
  const tipo = str(b.descricao_tipo_de_logradouro, 30);
  const rua = str(b.logradouro, 120);
  const logradouro =
    tipo && rua && !rua.toUpperCase().startsWith(tipo.toUpperCase()) ? `${tipo} ${rua}` : rua;
  const fone = str(b.ddd_telefone_1).replace(/\D/g, '');
  const ibge = str(b.codigo_municipio_ibge).replace(/\D/g, '');
  const email = str(b.email, 120).toLowerCase();
  const cnae = (c: unknown, d: unknown) => {
    const n = str(c).replace(/\D/g, '');
    return n && n !== '0' ? { codigo: n.padStart(7, '0'), descricao: str(d, 300) } : null;
  };
  return {
    cnpj: str(b.cnpj, 20)
      .toUpperCase()
      .replace(/[^0-9A-Z]/g, ''),
    razaoSocial: str(b.razao_social, 150),
    nomeFantasia: orNull(str(b.nome_fantasia, 150)),
    situacao,
    ativa: codigo === 2 || /^ativa$/i.test(str(b.descricao_situacao_cadastral)),
    abertura: /^\d{4}-\d{2}-\d{2}/.test(str(b.data_inicio_atividade))
      ? str(b.data_inicio_atividade).slice(0, 10)
      : null,
    naturezaJuridica: orNull(str(b.natureza_juridica, 120)),
    porte: orNull(str(b.porte, 60) || str(b.descricao_porte, 60)),
    simples,
    mei,
    regimeTributario: mei ? 4 : simples ? 1 : 3,
    endereco: {
      logradouro: title(logradouro),
      numero: str(b.numero, 20) || 'S/N',
      complemento: orNull(str(b.complemento, 60)),
      bairro: title(str(b.bairro, 60)),
      municipio: title(str(b.municipio, 60)),
      uf,
      cep: str(b.cep).replace(/\D/g, '').slice(0, 8),
      ibge: ibge.length === 7 ? ibge : null,
    },
    telefone:
      fone.length >= 10
        ? `(${fone.slice(0, 2)}) ${fone.slice(2, fone.length - 4)}-${fone.slice(-4)}`
        : null,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
    cnae: cnae(b.cnae_fiscal, b.cnae_fiscal_descricao),
    cnaesSecundarios: (Array.isArray(b.cnaes_secundarios) ? b.cnaes_secundarios : [])
      .map((x) => cnae(obj(x).codigo, obj(x).descricao))
      .filter((x): x is { codigo: string; descricao: string } => !!x)
      .slice(0, 20),
    inscricaoEstadual: null,
    inscricoes: [],
    fonte: 'brasilapi',
  };
}
