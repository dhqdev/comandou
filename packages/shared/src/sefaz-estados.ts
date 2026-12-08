/**
 * Os 27 estados para o emissor fiscal próprio: código do IBGE, quem autoriza a nota, endereços
 * (da tabela gerada `sefaz-enderecos.ts`) e as regras de cada um, sempre com a fonte e a data em
 * que foram conferidas.
 *
 * Regra com `situacao: 'a_conferir'` ainda não foi conferida na fonte oficial (os sites do governo
 * não abrem de onde o Comandou é construído): o emissor usa o valor mais cuidadoso, segue sempre
 * a resposta da SEFAZ e o Super Admin mostra o que falta conferir em Emissor fiscal › Estados.
 * Conferiu? Troque para `'conferido'`, ponha a data em `conferidoEm` e o link em `link`.
 */
import {
  NFCE_QR,
  NFCE_URL_CHAVE,
  SEFAZ_AUTORIZADORES,
  SEFAZ_FONTE,
  SEFAZ_SVC,
  SEFAZ_WEBSERVICES,
  type SefazAmbiente,
  type SefazEndereco,
  type SefazModelo,
} from './sefaz-enderecos';

/** Código do IBGE de cada estado (os 2 primeiros números da chave de acesso, `cUF`). */
export const UF_IBGE = {
  RO: 11,
  AC: 12,
  AM: 13,
  RR: 14,
  PA: 15,
  AP: 16,
  TO: 17,
  MA: 21,
  PI: 22,
  CE: 23,
  RN: 24,
  PB: 25,
  PE: 26,
  AL: 27,
  SE: 28,
  BA: 29,
  MG: 31,
  ES: 32,
  RJ: 33,
  SP: 35,
  PR: 41,
  SC: 42,
  RS: 43,
  MS: 50,
  MT: 51,
  GO: 52,
  DF: 53,
} as const;

export type Uf = keyof typeof UF_IBGE;

export const UF_NOMES: Record<Uf, string> = {
  AC: 'Acre',
  AL: 'Alagoas',
  AM: 'Amazonas',
  AP: 'Amapá',
  BA: 'Bahia',
  CE: 'Ceará',
  DF: 'Distrito Federal',
  ES: 'Espírito Santo',
  GO: 'Goiás',
  MA: 'Maranhão',
  MG: 'Minas Gerais',
  MS: 'Mato Grosso do Sul',
  MT: 'Mato Grosso',
  PA: 'Pará',
  PB: 'Paraíba',
  PE: 'Pernambuco',
  PI: 'Piauí',
  PR: 'Paraná',
  RJ: 'Rio de Janeiro',
  RN: 'Rio Grande do Norte',
  RO: 'Rondônia',
  RR: 'Roraima',
  RS: 'Rio Grande do Sul',
  SC: 'Santa Catarina',
  SE: 'Sergipe',
  SP: 'São Paulo',
  TO: 'Tocantins',
};

/** Siglas em ordem alfabética. */
export const UFS = (Object.keys(UF_NOMES) as Uf[]).sort();

export const isUf = (v: unknown): v is Uf => typeof v === 'string' && v in UF_IBGE;

/** Estado pelo código do IBGE (`cUF`), ou `null`. */
export function ufDoCodigo(code: number | string): Uf | null {
  const n = Number(code);
  return (Object.keys(UF_IBGE) as Uf[]).find((uf) => UF_IBGE[uf] === n) ?? null;
}

/** Serviços SOAP que o emissor usa. */
export type SefazServico =
  | 'NfeAutorizacao'
  | 'NfeRetAutorizacao'
  | 'NfeConsultaProtocolo'
  | 'NfeStatusServico'
  | 'NfeInutilizacao'
  | 'RecepcaoEvento'
  | 'NfeConsultaCadastro'
  | 'CscNFCe';

export const MODELO_NOME: Record<SefazModelo, string> = { '55': 'NF-e', '65': 'NFC-e' };

/** Quem autoriza a nota do estado: a sigla dele (SEFAZ própria) ou SVRS / SVAN. */
export function autorizadorDe(uf: Uf, modelo: SefazModelo): string {
  return SEFAZ_AUTORIZADORES[modelo][uf]!;
}

/**
 * Endereço de um serviço da SEFAZ. `svc: true` pede a contingência SVC (SVC-AN ou SVC-RS, só
 * NF-e modelo 55; a NFC-e não tem SVC e devolve `null`). Sem o serviço, `null`.
 */
export function enderecoSefaz(p: {
  uf: Uf;
  modelo: SefazModelo;
  ambiente: SefazAmbiente;
  servico: SefazServico;
  svc?: boolean;
}): (SefazEndereco & { autorizador: string }) | null {
  if (p.svc && p.modelo === '65') return null;
  const autorizador = p.svc ? SEFAZ_SVC[p.uf]! : autorizadorDe(p.uf, p.modelo);
  const s = SEFAZ_WEBSERVICES[p.modelo][autorizador]?.[p.ambiente]?.[p.servico];
  return s ? { ...s, autorizador } : null;
}

/** Endereço do QR Code da NFC-e e a versão que o estado anuncia para o ambiente. */
export function qrCodeNfce(uf: Uf, ambiente: SefazAmbiente) {
  return NFCE_QR[uf]![ambiente];
}

/** Endereço da consulta pela chave (`urlChave`), como o estado publica. */
export function urlChaveNfce(uf: Uf, ambiente: SefazAmbiente) {
  return NFCE_URL_CHAVE[uf]![ambiente];
}

/** A SEFAZ do estado oferece o serviço de pedir o CSC (CscNFCe)? */
export const cscPorServico = (uf: Uf) =>
  !!enderecoSefaz({ uf, modelo: '65', ambiente: 'producao', servico: 'CscNFCe' });

// ---------------------------------------------------------------------------------- regras

export type SituacaoRegra = 'conferido' | 'a_conferir';

/** Uma regra do estado, com de onde veio e quando foi conferida. */
export interface RegraUf<T> {
  valor: T;
  /** Lei, nota técnica ou manual onde a regra está. */
  fonte: string;
  link?: string;
  /** AAAA-MM-DD em que alguém conferiu na fonte; `null` = ainda não. */
  conferidoEm: string | null;
  situacao: SituacaoRegra;
  /** O que o emissor faz com isso, em palavras simples. */
  nota?: string;
}

export type ExigenciaRespTec = 'exigido' | 'aceito';
export type ExigenciaCsrt = 'exigido' | 'nao_exigido';

export interface RegrasDoEstado {
  /** Prazo para cancelar a NFC-e, em minutos depois de autorizada. */
  cancelarNfceMinutos: RegraUf<number>;
  /** Prazo para cancelar a NF-e, em horas. */
  cancelarNfeHoras: RegraUf<number>;
  /** Aceita o cancelamento por substituição da NFC-e (evento 110112)? `null` = a conferir. */
  cancelamentoPorSubstituicao: RegraUf<boolean | null>;
  /** O estado ainda tem o serviço de inutilização de números? */
  inutilizacao: RegraUf<boolean>;
  /** Até quando inutilizar números pulados (onde o serviço existe). */
  inutilizarAte: RegraUf<string>;
  /** Grupo do responsável técnico (`infRespTec`). */
  responsavelTecnico: RegraUf<ExigenciaRespTec>;
  /** Código de segurança do responsável técnico (CSRT, o `hashCSRT`). */
  csrt: RegraUf<ExigenciaCsrt>;
  /** Contingência off-line da NFC-e (`tpEmis` 9) e o prazo para transmitir depois. */
  contingenciaOffline: RegraUf<{ permitida: boolean; transmitirEmHoras: number }>;
  /** Como o restaurante consegue o CSC (código de segurança do contribuinte) da NFC-e. */
  csc: RegraUf<{ comoObter: string; porServico: boolean }>;
  /** O CSC de homologação é outro, diferente do de produção? `null` = a conferir. */
  cscHomologacaoSeparado: RegraUf<boolean | null>;
}

const A_CONFERIR = { conferidoEm: null, situacao: 'a_conferir' } as const;
/** Conferido na pesquisa das SEFAZ de 08/12/2026 (resumida no pedido do emissor próprio). */
const PESQUISA = {
  fonte: 'Pesquisa das SEFAZ de 08/12/2026 (Claude Doc "Pesquisa SEFAZ")',
  link: 'https://claude.ai/artifact/We6UXQzfCfsjxjEx98aWTR',
  conferidoEm: '2026-12-08',
  situacao: 'conferido',
} as const;

/** Prazo de cancelamento da NF-e diferente das 24 horas (pesquisa de 08/12/2026). */
const NFE_CANCEL_HORAS: Partial<Record<Uf, number>> = {
  MT: 8,
  PR: 168,
  RS: 168,
  RO: 720,
  PI: 1440,
};
/** Estados sem o serviço de inutilização desde 01/11/2026 (pesquisa de 08/12/2026). */
const SEM_INUTILIZACAO = new Set<Uf>(['AC', 'BA', 'SP']);
/** Estados que exigem o grupo do responsável técnico (pesquisa de 08/12/2026). */
const RESP_TEC_EXIGIDO = new Set<Uf>(['AL', 'AM', 'MS', 'PE', 'PR', 'SC', 'TO']);
/** Estados que exigem o CSRT (pesquisa de 08/12/2026). */
const CSRT_EXIGIDO = new Set<Uf>(['PR']);
/** Estados que recusam a NFC-e em contingência off-line (rejeição 702). */
const SEM_OFFLINE = new Set<Uf>(['SC']);

function padrao(uf: Uf): RegrasDoEstado {
  const porServico = cscPorServico(uf);
  const nfeHoras = NFE_CANCEL_HORAS[uf] ?? 24;
  return {
    cancelarNfceMinutos: {
      valor: 30,
      ...PESQUISA,
      nota: 'Depois de 30 minutos a SEFAZ recusa o cancelamento (cStat 501) e a tela explica.',
    },
    cancelarNfeHoras: {
      valor: nfeHoras,
      ...PESQUISA,
      nota:
        nfeHoras === 24
          ? 'Regra nacional. Depois do prazo, só com pedido de cancelamento extemporâneo na SEFAZ.'
          : `Prazo próprio do estado (${nfeHoras} horas), no lugar das 24 horas da regra nacional.`,
    },
    cancelamentoPorSubstituicao: {
      valor: null,
      fonte: 'MOC NFC-e, evento 110112',
      ...A_CONFERIR,
      nota: 'Usado quando a mesma venda saiu duas vezes (uma em contingência). Se o estado recusar, o emissor cancela pelo evento comum.',
    },
    inutilizacao: {
      valor: !SEM_INUTILIZACAO.has(uf),
      ...PESQUISA,
      nota: SEM_INUTILIZACAO.has(uf)
        ? 'O estado tirou o serviço em 01/11/2026: número pulado fica sem inutilizar e o Comandou não tenta.'
        : 'Número pulado na sequência é inutilizado pelo emissor.',
    },
    inutilizarAte: {
      valor: 'até o dia 10 do mês seguinte',
      fonte: 'Ajuste SINIEF 07/2005, cláusula décima quarta',
      ...A_CONFERIR,
    },
    responsavelTecnico: {
      valor: RESP_TEC_EXIGIDO.has(uf) ? 'exigido' : 'aceito',
      ...PESQUISA,
      nota: 'O Comandou manda o grupo sempre (com o CNPJ do Comandou): onde não é exigido, é aceito.',
    },
    csrt: {
      valor: CSRT_EXIGIDO.has(uf) ? 'exigido' : 'nao_exigido',
      ...PESQUISA,
      nota: CSRT_EXIGIDO.has(uf)
        ? 'Sem o CSRT a nota é recusada. O Comandou precisa se cadastrar como responsável técnico na SEFAZ do estado e guardar o CSRT no Super Admin (pendência).'
        : 'O emissor manda o hashCSRT só se houver CSRT cadastrado para o estado.',
    },
    contingenciaOffline: {
      valor: { permitida: !SEM_OFFLINE.has(uf), transmitirEmHoras: 24 },
      fonte: SEM_OFFLINE.has(uf)
        ? 'Código do Comandou de antes do emissor próprio (rejeição 702 da SEFAZ-SC)'
        : 'Ajuste SINIEF 19/2016 e MOC NFC-e (contingência off-line, tpEmis 9); prazo de 24 horas pela pesquisa de 08/12/2026',
      ...A_CONFERIR,
      nota: SEM_OFFLINE.has(uf)
        ? 'Sem contingência off-line: com a SEFAZ fora, a nota espera e é enviada quando ela voltar.'
        : 'O emissor transmite assim que a SEFAZ volta e avisa o Super Admin bem antes das 24 horas.',
    },
    csc: {
      valor: {
        comoObter: porServico
          ? 'No portal da SEFAZ do estado ou pelo serviço CscNFCe, com o certificado do restaurante.'
          : 'No portal da SEFAZ do estado, entrando com o certificado digital do restaurante.',
        porServico,
      },
      fonte: porServico
        ? 'Tabela de serviços do nfephp (serviço CscNFCe do estado)'
        : 'Portal da SEFAZ do estado',
      ...(porServico
        ? { conferidoEm: SEFAZ_FONTE.baixadoEm, situacao: 'conferido' as const }
        : A_CONFERIR),
      nota: 'Com o QR Code versão 3 o CSC só é usado na contingência (versão 2).',
    },
    cscHomologacaoSeparado: {
      valor: null,
      fonte: 'Portal da SEFAZ do estado',
      ...A_CONFERIR,
      nota: 'O Comandou guarda um CSC por ambiente; se o estado usar o mesmo, basta repetir.',
    },
  };
}

/** Regras de um estado. */
export function regrasDoEstado(uf: Uf): RegrasDoEstado {
  return padrao(uf);
}

/** Linha da tabela do Super Admin › Emissor fiscal › Estados. */
export interface EstadoResumo {
  uf: Uf;
  nome: string;
  codigo: number;
  autorizadorNfce: string;
  autorizadorNfe: string;
  svc: 'SVCAN' | 'SVCRS';
  qr: Record<SefazAmbiente, { url: string; versao: number }>;
  urlChave: Record<SefazAmbiente, string>;
  regras: RegrasDoEstado;
  /** Quantas regras ainda estão "a conferir". */
  aConferir: number;
}

export function resumoDoEstado(uf: Uf): EstadoResumo {
  const regras = regrasDoEstado(uf);
  return {
    uf,
    nome: UF_NOMES[uf],
    codigo: UF_IBGE[uf],
    autorizadorNfce: autorizadorDe(uf, '65'),
    autorizadorNfe: autorizadorDe(uf, '55'),
    svc: SEFAZ_SVC[uf]!,
    qr: NFCE_QR[uf]!,
    urlChave: NFCE_URL_CHAVE[uf]!,
    regras,
    aConferir: Object.values(regras).filter((r) => r.situacao === 'a_conferir').length,
  };
}

export const resumoDosEstados = () => UFS.map(resumoDoEstado);
