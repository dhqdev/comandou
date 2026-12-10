import { PAYMENT_CODES } from '@comandou/shared';
import { UF_IBGE, type Uf } from '@comandou/shared/sefaz';
import { createHash } from 'node:crypto';
import { montarChave } from './chave';
import { aammDe, aliquota, centavos, digitos, dinheiro, dinheiroOpc, quantidade } from './formatos';
import { clean, join, tag, val } from './xml';

/** Namespace do leiaute da NF-e. */
export const NFE_NS = 'http://www.portalfiscal.inf.br/nfe';
export const VERSAO = '4.00';

/** Texto que a SEFAZ exige em homologação no nome do cliente e no 1º item da NFC-e. */
export const HOMOLOG_DEST = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
export const HOMOLOG_ITEM = 'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';

/**
 * Data em que os campos do Simples da NT 2026.005 (`tpRegimeIBSCBS`, `cAtivSN`, `gTribSN`)
 * começam a valer em produção (antes dela só vão em homologação). A data que vale é a do
 * calendário fiscal (`platform_fiscal_calendar`, chave `simples_rtc`), que o emissor passa em
 * `simplesRtcDesde`; esta é só a reserva para quando o calendário não abre (e para os testes).
 */
export const SIMPLES_RTC_PADRAO = '2026-12-14';

/** Erro de montagem: o conteúdo da nota não cabe no leiaute (mensagem para a tela). */
export class NotaInvalida extends Error {}

export interface EnderecoXml {
  logradouro: string;
  numero: string;
  complemento?: string | null;
  bairro: string;
  /** Código IBGE do município (7 dígitos), da consulta de CEP. */
  cMun: string;
  municipio: string;
  uf: Uf;
  cep: string;
  fone?: string | null;
}

export interface EmitenteXml {
  cnpj: string;
  razao: string;
  fantasia?: string | null;
  /** Inscrição estadual (só números). */
  ie: string;
  im?: string | null;
  cnae?: string | null;
  /** 1 Simples, 2 Simples com excesso de sublimite, 3 regime normal, 4 MEI. */
  crt: 1 | 2 | 3 | 4;
  endereco: EnderecoXml;
  /**
   * NT 2026.005: regime do IBS/CBS. Vazio = o caso comum (Simples pelo DAS, ou regime normal).
   * 1 = Simples que optou pelo regime regular do IBS/CBS; 2, 3 e 4 = regime normal com a opção
   * pelo Simples pendente (veja `regraSimplesRtc`).
   */
  tpRegimeIBSCBS?: '1' | '2' | '3' | '4' | null;
  /** NT 2026.005: atividade do Simples em cada item (01 revenda/industrializados, Anexo I). */
  cAtivSN?: '01' | '02' | '03' | '04' | '90' | null;
}

export interface RespTecXml {
  cnpj: string;
  contato: string;
  email: string;
  fone: string;
  /** CSRT do estado (só onde a SEFAZ exige): id e o código. Abertos só na memória. */
  csrt?: { id: string; codigo: string } | null;
}

/** Alíquotas do Simples para o grupo gTribSN (NT 2026.005), quando o restaurante informou. */
export interface SimplesRtc {
  pIBSSN?: string | null;
  pCBSSN: string;
}

/**
 * O que a NT 2026.005 manda informar em cada combinação de CRT e `tpRegimeIBSCBS` (tabela de
 * preenchimento da nota técnica):
 * - `cAtivSN`: a atividade do Simples vai em cada item;
 * - `grupo`: o gIBSCBS (valores pelo regime regular) vai normal, com as alíquotas zeradas, ou não
 *   vai; `'sem'` = o item nem leva o IBSCBS (MEI);
 * - `trib`: o gTribSN leva o IBS e a CBS do Simples, só a CBS, ou não vai.
 */
export interface RegraSimplesRtc {
  cAtivSN: boolean;
  tpRegime: '1' | '2' | '3' | '4' | null;
  grupo: 'normal' | 'zerado' | 'nenhum' | 'sem';
  trib: 'ambos' | 'cbs' | null;
}

export function regraSimplesRtc(
  crt: 1 | 2 | 3 | 4,
  tp: '1' | '2' | '3' | '4' | null | undefined,
): RegraSimplesRtc {
  const t = tp ?? null;
  if (crt === 4) return { cAtivSN: false, tpRegime: null, grupo: 'sem', trib: null };
  if (crt === 3) {
    if (t === '1')
      throw new NotaInvalida(
        'O regime do IBS/CBS "Simples com regime regular" não vale para empresa do regime normal: confira o quadro Reforma tributária em Fiscal › Padrões fiscais.',
      );
    if (!t) return { cAtivSN: false, tpRegime: null, grupo: 'normal', trib: null };
    return {
      cAtivSN: true,
      tpRegime: t,
      grupo: 'normal',
      trib: t === '2' ? 'ambos' : t === '3' ? 'cbs' : null,
    };
  }
  if (t && t !== '1')
    throw new NotaInvalida(
      'A opção pendente pelo Simples só vale para empresa do regime normal: confira o quadro Reforma tributária em Fiscal › Padrões fiscais.',
    );
  if (t === '1') return { cAtivSN: true, tpRegime: '1', grupo: 'normal', trib: null };
  return crt === 1
    ? { cAtivSN: true, tpRegime: null, grupo: 'nenhum', trib: 'ambos' }
    : { cAtivSN: true, tpRegime: null, grupo: 'zerado', trib: 'cbs' };
}

export interface NotaXmlInput {
  modelo: '55' | '65';
  /** 1 produção, 2 homologação. */
  tpAmb: 1 | 2;
  serie: number;
  numero: number;
  cNF: string;
  /** 1 normal, 6 SVC-AN, 7 SVC-RS, 9 contingência off-line da NFC-e. */
  tpEmis: number;
  /** Data e hora de emissão já no fuso (`dataHoraSefaz`). */
  dhEmi: string;
  /** Produção dos campos do Simples da NT 2026.005 (AAAA-MM-DD, do calendário fiscal). */
  simplesRtcDesde?: string;
  /** Entrada em contingência (tpEmis 6, 7 ou 9): quando e por quê (15 a 256 letras). */
  contingencia?: { dhCont: string; xJust: string } | null;
  emitente: EmitenteXml;
  /** Conteúdo da nota no formato do `fiscal-compose` (o mesmo JSON que vai para a Focus). */
  conteudo: Record<string, unknown>;
  /** Código IBGE do município do cliente (da consulta do CEP), para o endereço do destinatário. */
  destCMun?: string | null;
  respTec?: RespTecXml | null;
  /** Programa que emitiu ("Comandou 0.364.0"). */
  verProc: string;
  /** Alíquotas do Simples (gTribSN), se houver. */
  simplesRtc?: SimplesRtc | null;
}

type Item = Record<string, string | undefined>;
type Pagamento = Record<string, string | undefined>;

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));

const ICMS_CST_GRUPO: Record<string, string> = {
  '00': 'ICMS00',
  '20': 'ICMS20',
  '40': 'ICMS40',
  '41': 'ICMS40',
  '50': 'ICMS40',
  '60': 'ICMS60',
  '90': 'ICMS90',
  '102': 'ICMSSN102',
  '103': 'ICMSSN102',
  '300': 'ICMSSN102',
  '400': 'ICMSSN102',
  '500': 'ICMSSN500',
  '900': 'ICMSSN900',
};

/** CST/CSOSN que o emissor próprio sabe montar (os outros pedem dados de ICMS-ST que não temos). */
export const ICMS_SUPORTADOS = Object.keys(ICMS_CST_GRUPO);

/** IBS/CBS sem o grupo de valores (isenção e imunidade/não incidência). */
const IBSCBS_SEM_GRUPO = new Set(['400', '410']);

/** Totais calculados (centavos), que também conferem com o pedido. */
export interface TotaisNota {
  vProd: number;
  vDesc: number;
  vOutro: number;
  vFrete: number;
  vBC: number;
  vICMS: number;
  vPIS: number;
  vCOFINS: number;
  vIPI: number;
  vNF: number;
  vTotTrib: number;
  vBCIBSCBS: number;
  vIBSUF: number;
  vIBSMun: number;
  vCBS: number;
  vIBSSN: number;
  vCBSSN: number;
  temIbsCbs: boolean;
  temSimplesRtc: boolean;
}

function icms(item: Item, t: TotaisNota): string {
  const cst = s(item.icms_situacao_tributaria);
  const grupo = ICMS_CST_GRUPO[cst];
  if (!grupo)
    throw new NotaInvalida(
      `O ${cst.length === 3 ? 'CSOSN' : 'CST'} ${cst} do ICMS ainda não sai pelo emissor próprio. Use outro padrão fiscal ou emita pela Focus.`,
    );
  const orig = s(item.icms_origem) || '0';
  const code = cst.length === 3 ? val('CSOSN', cst) : val('CST', cst);
  const vBC = centavos(item.icms_base_calculo);
  const vICMS = centavos(item.icms_valor);
  const temBase = item.icms_aliquota !== undefined && item.icms_aliquota !== '';
  const base = () =>
    join(
      val('modBC', s(item.icms_modalidade_base_calculo) || '3'),
      grupo === 'ICMS20' || (grupo !== 'ICMS00' && item.icms_reducao_base_calculo)
        ? val('pRedBC', aliquota(item.icms_reducao_base_calculo))
        : '',
      val('vBC', dinheiro(vBC)),
      val('pICMS', aliquota(item.icms_aliquota)),
      val('vICMS', dinheiro(vICMS)),
    );
  let inner: string;
  switch (grupo) {
    case 'ICMS00':
    case 'ICMS20':
      if (!temBase) throw new NotaInvalida(`O CST ${cst} do ICMS precisa da alíquota.`);
      inner = join(val('orig', orig), code, base());
      t.vBC += vBC;
      t.vICMS += vICMS;
      break;
    case 'ICMS90':
    case 'ICMSSN900':
      inner = join(
        grupo === 'ICMS90' || orig ? val('orig', orig) : '',
        code,
        temBase
          ? join(
              val('modBC', s(item.icms_modalidade_base_calculo) || '3'),
              val('vBC', dinheiro(vBC)),
              item.icms_reducao_base_calculo
                ? val('pRedBC', aliquota(item.icms_reducao_base_calculo))
                : '',
              val('pICMS', aliquota(item.icms_aliquota)),
              val('vICMS', dinheiro(vICMS)),
            )
          : '',
      );
      if (temBase) {
        t.vBC += vBC;
        t.vICMS += vICMS;
      }
      break;
    default:
      inner = join(val('orig', orig), code);
  }
  return tag('ICMS', tag(grupo, inner));
}

/** PIS ou COFINS pelo CST (alíquota, não tributado ou outras). */
function pisCofins(item: Item, imposto: 'PIS' | 'COFINS', t: TotaisNota): string {
  const k = imposto.toLowerCase();
  const cst = s(item[`${k}_situacao_tributaria`]) || '49';
  const vBC = centavos(item[`${k}_base_calculo`]);
  const v = centavos(item[`${k}_valor`]);
  const p = aliquota(item[`${k}_aliquota_porcentual`] ?? 0);
  if (cst === '03')
    throw new NotaInvalida(
      `O CST 03 do ${imposto} (por quantidade) ainda não sai pelo emissor próprio.`,
    );
  if (imposto === 'PIS') t.vPIS += v;
  else t.vCOFINS += v;
  const pre = imposto === 'PIS' ? 'PIS' : 'COFINS';
  if (cst === '01' || cst === '02')
    return tag(
      imposto,
      tag(
        `${pre}Aliq`,
        join(
          val('CST', cst),
          val('vBC', dinheiro(vBC)),
          val(`p${pre}`, p),
          val(`v${pre}`, dinheiro(v)),
        ),
      ),
    );
  if (['04', '05', '06', '07', '08', '09'].includes(cst))
    return tag(imposto, tag(`${pre}NT`, val('CST', cst)));
  return tag(
    imposto,
    tag(
      `${pre}Outr`,
      join(
        val('CST', cst),
        val('vBC', dinheiro(vBC)),
        val(`p${pre}`, p),
        val(`v${pre}`, dinheiro(v)),
      ),
    ),
  );
}

function ipi(item: Item, t: TotaisNota): string {
  const cst = s(item.ipi_situacao_tributaria);
  if (!cst) return '';
  const cEnq = s(item.ipi_codigo_enquadramento_legal) || '999';
  if (['00', '49', '50', '99'].includes(cst)) {
    const v = centavos(item.ipi_valor);
    t.vIPI += v;
    return tag(
      'IPI',
      join(
        val('cEnq', cEnq),
        tag(
          'IPITrib',
          join(
            val('CST', cst),
            val('vBC', dinheiro(centavos(item.ipi_base_calculo))),
            val('pIPI', aliquota(item.ipi_aliquota ?? 0)),
            val('vIPI', dinheiro(v)),
          ),
        ),
      ),
    );
  }
  return tag('IPI', join(val('cEnq', cEnq), tag('IPINT', val('CST', cst))));
}

/**
 * IBS/CBS do item (reforma tributária). A base é a do conteúdo menos a gorjeta: a taxa de
 * serviço sai da base do IBS/CBS no regime de bares e restaurantes.
 */
function ibsCbs(
  item: Item,
  gorjeta: number,
  rtc: RegraSimplesRtc | null,
  simples: SimplesRtc | null | undefined,
  t: TotaisNota,
): string {
  const cst = s(item.ibs_cbs_situacao_tributaria);
  if (!cst || rtc?.grupo === 'sem') return '';
  const cClass = s(item.ibs_cbs_classificacao_tributaria);
  if (!/^\d{3}$/.test(cst) || !/^\d{6}$/.test(cClass))
    throw new NotaInvalida(
      'O IBS/CBS do item precisa do CST (3 números) e da classificação (6 números).',
    );
  t.temIbsCbs = true;
  let grupo = '';
  // Simples sem regime regular (CRT 1): o IBS e a CBS saem só pelo gTribSN.
  const zerado = rtc?.grupo === 'zerado';
  if (
    rtc?.grupo !== 'nenhum' &&
    !IBSCBS_SEM_GRUPO.has(cst) &&
    item.ibs_cbs_base_calculo !== undefined
  ) {
    const base = Math.max(0, centavos(item.ibs_cbs_base_calculo) - gorjeta);
    const red = (k: 'cbs' | 'ibs_uf' | 'ibs_mun') =>
      !zerado && item[`${k}_percentual_reducao_aliquota`] !== undefined
        ? tag(
            'gRed',
            join(
              val('pRedAliq', aliquota(item[`${k}_percentual_reducao_aliquota`])),
              val('pAliqEfet', aliquota(item[`${k}_aliquota_efetiva`])),
            ),
          )
        : '';
    // O valor sai da alíquota efetiva (com a redução) sobre a base sem a gorjeta.
    // Excesso de sublimite sem regime regular (CRT 2): o grupo vai com as alíquotas zeradas.
    const pct = (k: 'cbs' | 'ibs_uf' | 'ibs_mun') =>
      aliquota(zerado ? 0 : (item[`${k}_aliquota`] ?? 0));
    const valor = (k: 'cbs' | 'ibs_uf' | 'ibs_mun') => {
      if (zerado) return 0;
      const rate = Number(item[`${k}_aliquota_efetiva`] ?? item[`${k}_aliquota`] ?? 0);
      return Math.round((base * rate) / 100);
    };
    const vUF = valor('ibs_uf');
    const vMun = valor('ibs_mun');
    const vCBS = valor('cbs');
    t.vBCIBSCBS += base;
    t.vIBSUF += vUF;
    t.vIBSMun += vMun;
    t.vCBS += vCBS;
    grupo = tag(
      'gIBSCBS',
      join(
        val('vBC', dinheiro(base)),
        tag(
          'gIBSUF',
          join(val('pIBSUF', pct('ibs_uf')), red('ibs_uf'), val('vIBSUF', dinheiro(vUF))),
        ),
        tag(
          'gIBSMun',
          join(val('pIBSMun', pct('ibs_mun')), red('ibs_mun'), val('vIBSMun', dinheiro(vMun))),
        ),
        val('vIBS', dinheiro(vUF + vMun)),
        tag('gCBS', join(val('pCBS', pct('cbs')), red('cbs'), val('vCBS', dinheiro(vCBS)))),
      ),
    );
  }
  let sn = '';
  // gTribSN: só com a alíquota do Simples que o contador informou (sem ela, o grupo não vai; a
  // SEFAZ ainda não recusa por isso). Na CBS só (excesso de sublimite) o IBS fica de fora.
  if (rtc?.trib && simples?.pCBSSN) {
    const base = Math.max(0, centavos(item.ibs_cbs_base_calculo ?? item.valor_bruto) - gorjeta);
    const comIbs = rtc.trib === 'ambos' && !!simples.pIBSSN;
    const vIBS = comIbs ? Math.round((base * Number(simples.pIBSSN)) / 100) : 0;
    const vCBS = Math.round((base * Number(simples.pCBSSN)) / 100);
    t.vIBSSN += vIBS;
    t.vCBSSN += vCBS;
    t.temSimplesRtc = true;
    sn = tag(
      'gTribSN',
      join(
        comIbs
          ? tag(
              'gIBSSN',
              join(val('pIBSSN', aliquota(simples.pIBSSN)), val('vIBSSN', dinheiro(vIBS))),
            )
          : '',
        tag('gCBSSN', join(val('pCBSSN', aliquota(simples.pCBSSN)), val('vCBSSN', dinheiro(vCBS)))),
      ),
    );
  }
  return tag('IBSCBS', join(val('CST', cst), val('cClassTrib', cClass), grupo, sn));
}

/** A NFC-e é de entrega a domicílio (`indPres` 4)? Aí o cliente e o endereço são obrigatórios. */
export function nfceDeEntrega(n: Pick<NotaXmlInput, 'modelo' | 'conteudo'>): boolean {
  return n.modelo === '65' && s(n.conteudo.presenca_comprador) === '4';
}

/** Destinatário (cliente). Na homologação o nome é o texto fixo que a SEFAZ exige. */
function dest(n: NotaXmlInput): string {
  const c = n.conteudo;
  const cnpj = s(c.cnpj_destinatario);
  const cpf = s(c.cpf_destinatario);
  const nome = s(c.nome_destinatario);
  // NFC-e de entrega sem cliente: a SEFAZ recusa (787). Para aqui, antes de gastar o envio.
  const entrega = nfceDeEntrega(n);
  if (entrega && !cnpj && !cpf)
    throw new NotaInvalida(
      'NFC-e de entrega precisa do CPF ou CNPJ do cliente (a SEFAZ recusa sem ele, rejeição 787).',
    );
  if (!cnpj && !cpf && !nome) return '';
  if (!cnpj && !cpf && n.modelo === '65') return '';
  const id = cnpj ? val('CNPJ', cnpj) : cpf ? val('CPF', cpf) : '';
  if (!id) throw new NotaInvalida('O destinatário precisa de CPF ou CNPJ.');
  // Número vazio vira "S/N": endereço sem número continua sendo endereço.
  const temEnd = !!(c.logradouro_destinatario && c.municipio_destinatario);
  // Entrega a domicílio sem o endereço do cliente: a SEFAZ recusa (788, regra E05-20).
  if (entrega && !temEnd)
    throw new NotaInvalida(
      'NFC-e de entrega precisa do endereço do cliente (rua e cidade). A SEFAZ recusa sem ele (rejeição 788).',
    );
  let end = '';
  if (temEnd) {
    if (!n.destCMun) {
      // Na NF-e e na NFC-e de entrega o endereço é obrigatório: sem o código do município
      // (que sai do CEP) a nota voltaria recusada. Na NFC-e de balcão o endereço é opcional.
      if (n.modelo === '55' || entrega)
        throw new NotaInvalida(
          'Falta o código do município do cliente: confira o CEP do endereço.',
        );
    } else {
      const uf = s(c.uf_destinatario).toUpperCase();
      end = tag(
        'enderDest',
        join(
          val('xLgr', clean(c.logradouro_destinatario, 60)),
          val('nro', clean(c.numero_destinatario, 60) || 'S/N'),
          val('xCpl', clean(c.complemento_destinatario, 60)),
          val('xBairro', clean(c.bairro_destinatario, 60) || 'Centro'),
          val('cMun', n.destCMun),
          val('xMun', clean(c.municipio_destinatario, 60)),
          val('UF', uf),
          val('CEP', digitos(c.cep_destinatario).slice(0, 8)),
          val('cPais', '1058'),
          val('xPais', 'Brasil'),
          val('fone', digitos(c.telefone_destinatario).slice(0, 14)),
        ),
      );
    }
  }
  const ind = s(c.indicador_inscricao_estadual_destinatario) || '9';
  return tag(
    'dest',
    join(
      id,
      val('xNome', n.tpAmb === 2 ? HOMOLOG_DEST : clean(nome, 60)),
      end,
      val('indIEDest', n.modelo === '65' ? '9' : ind),
      ind === '1' ? val('IE', digitos(c.inscricao_estadual_destinatario)) : '',
      n.modelo === '55' && s(c.email_destinatario)
        ? val('email', clean(c.email_destinatario, 60))
        : '',
    ),
  );
}

function det(
  n: NotaXmlInput,
  item: Item,
  i: number,
  gorjeta: number,
  t: TotaisNota,
  rtc: RegraSimplesRtc | null,
): string {
  const vProd = centavos(item.valor_bruto);
  const vDesc = centavos(item.valor_desconto);
  const vOutro = centavos(item.valor_outras_despesas);
  const vFrete = centavos(item.valor_frete);
  const vTotTrib = centavos(item.valor_total_tributos);
  t.vProd += vProd;
  t.vDesc += vDesc;
  t.vOutro += vOutro;
  t.vFrete += vFrete;
  t.vTotTrib += vTotTrib;
  const ncm = digitos(item.codigo_ncm);
  if (!/^\d{8}$/.test(ncm) && ncm !== '00')
    throw new NotaInvalida(`O item "${clean(item.descricao, 60)}" está sem NCM de 8 números.`);
  const cfop = digitos(item.cfop);
  if (!/^[1235-7]\d{3}$/.test(cfop)) throw new NotaInvalida(`CFOP ${cfop} inválido.`);
  const unidade = clean(item.unidade_comercial || 'UN', 6) || 'UN';
  const unidadeTrib = clean(item.unidade_tributavel || unidade, 6) || unidade;
  const xProd =
    n.tpAmb === 2 && n.modelo === '65' && i === 0 ? HOMOLOG_ITEM : clean(item.descricao, 120);
  const prod = tag(
    'prod',
    join(
      val('cProd', clean(item.codigo_produto, 60) || String(i + 1)),
      val('cEAN', 'SEM GTIN'),
      val('xProd', xProd || 'Item'),
      val('NCM', ncm),
      val('CEST', digitos(item.cest)),
      val('cBenef', clean(item.codigo_beneficio_fiscal, 10)),
      val('CFOP', cfop),
      val('uCom', unidade),
      val('qCom', quantidade(s(item.quantidade_comercial) || '1')),
      val('vUnCom', s(item.valor_unitario_comercial)),
      val('vProd', dinheiro(vProd)),
      val('cEANTrib', 'SEM GTIN'),
      val('uTrib', unidadeTrib),
      val('qTrib', quantidade(s(item.quantidade_tributavel || item.quantidade_comercial) || '1')),
      val('vUnTrib', s(item.valor_unitario_tributavel || item.valor_unitario_comercial)),
      val('vFrete', dinheiroOpc(vFrete)),
      val('vDesc', dinheiroOpc(vDesc)),
      val('vOutro', dinheiroOpc(vOutro)),
      val('indTot', s(item.inclui_no_total) || '1'),
      rtc?.cAtivSN ? val('cAtivSN', n.emitente.cAtivSN ?? '01') : '',
    ),
  );
  const imposto = tag(
    'imposto',
    join(
      vTotTrib ? val('vTotTrib', dinheiro(vTotTrib)) : '',
      icms(item, t),
      n.modelo === '55' ? ipi(item, t) : '',
      pisCofins(item, 'PIS', t),
      pisCofins(item, 'COFINS', t),
      ibsCbs(item, gorjeta, rtc, n.simplesRtc, t),
    ),
  );
  return tag('det', join(prod, imposto), { nItem: i + 1 });
}

function pag(n: NotaXmlInput): string {
  const lista = (n.conteudo.formas_pagamento as Pagamento[] | undefined) ?? [];
  if (!lista.length) return tag('pag', tag('detPag', join(val('tPag', '90'), val('vPag', '0.00'))));
  const troco = centavos(n.conteudo.valor_troco);
  return tag(
    'pag',
    join(
      lista
        .map((p) => {
          const tPag = s(p.forma_pagamento) || PAYMENT_CODES.other!;
          return tag(
            'detPag',
            join(
              val('tPag', tPag),
              tPag === '99' ? val('xPag', clean(p.descricao_pagamento || 'Outros', 60)) : '',
              val('vPag', dinheiro(centavos(p.valor_pagamento))),
              // Grupo do cartão (e do Pix dinâmico): ordem do leiaute, o que faltar fica de fora.
              p.tipo_integracao
                ? tag(
                    'card',
                    join(
                      val('tpIntegra', p.tipo_integracao),
                      val('CNPJ', s(p.cnpj_credenciadora)),
                      val('tBand', s(p.bandeira_operadora)),
                      val('cAut', clean(s(p.numero_autorizacao), 128)),
                    ),
                  )
                : '',
            ),
          );
        })
        .join(''),
      // Troco do dinheiro: a soma dos vPag menos o vTroco é o valor da nota.
      troco > 0 ? val('vTroco', dinheiro(troco)) : '',
    ),
  );
}

/** Totais da nota a partir dos itens. */
function total(n: NotaXmlInput, t: TotaisNota): string {
  t.vNF = t.vProd - t.vDesc + t.vOutro + t.vFrete + t.vIPI;
  const icmsTot = tag(
    'ICMSTot',
    join(
      val('vBC', dinheiro(t.vBC)),
      val('vICMS', dinheiro(t.vICMS)),
      val('vICMSDeson', '0.00'),
      val('vFCP', '0.00'),
      val('vBCST', '0.00'),
      val('vST', '0.00'),
      val('vFCPST', '0.00'),
      val('vFCPSTRet', '0.00'),
      val('vProd', dinheiro(t.vProd)),
      val('vFrete', dinheiro(t.vFrete)),
      val('vSeg', '0.00'),
      val('vDesc', dinheiro(t.vDesc)),
      val('vII', '0.00'),
      val('vIPI', dinheiro(t.vIPI)),
      val('vIPIDevol', '0.00'),
      val('vPIS', dinheiro(t.vPIS)),
      val('vCOFINS', dinheiro(t.vCOFINS)),
      val('vOutro', dinheiro(t.vOutro)),
      val('vNF', dinheiro(t.vNF)),
      t.vTotTrib ? val('vTotTrib', dinheiro(t.vTotTrib)) : '',
    ),
  );
  const ibsCbsTot =
    t.temIbsCbs || t.temSimplesRtc
      ? tag(
          'IBSCBSTot',
          join(
            val('vBCIBSCBS', dinheiro(t.vBCIBSCBS)),
            t.vBCIBSCBS || t.vIBSUF || t.vIBSMun
              ? tag(
                  'gIBS',
                  join(
                    tag(
                      'gIBSUF',
                      join(
                        val('vDif', '0.00'),
                        val('vDevTrib', '0.00'),
                        val('vIBSUF', dinheiro(t.vIBSUF)),
                      ),
                    ),
                    tag(
                      'gIBSMun',
                      join(
                        val('vDif', '0.00'),
                        val('vDevTrib', '0.00'),
                        val('vIBSMun', dinheiro(t.vIBSMun)),
                      ),
                    ),
                    val('vIBS', dinheiro(t.vIBSUF + t.vIBSMun)),
                    val('vCredPres', '0.00'),
                    val('vCredPresCondSus', '0.00'),
                  ),
                )
              : '',
            t.vBCIBSCBS || t.vCBS
              ? tag(
                  'gCBS',
                  join(
                    val('vDif', '0.00'),
                    val('vDevTrib', '0.00'),
                    val('vCBS', dinheiro(t.vCBS)),
                    val('vCredPres', '0.00'),
                    val('vCredPresCondSus', '0.00'),
                  ),
                )
              : '',
            t.temSimplesRtc
              ? tag(
                  'gTribSN',
                  join(val('vIBSSN', dinheiro(t.vIBSSN)), val('vCBSSN', dinheiro(t.vCBSSN))),
                )
              : '',
          ),
        )
      : '';
  return tag('total', join(icmsTot, ibsCbsTot));
}

/** hashCSRT: SHA-1 do CSRT junto com a chave de acesso, em Base64. */
export function hashCsrt(csrt: string, chave: string): string {
  return createHash('sha1')
    .update(csrt + chave, 'utf8')
    .digest('base64');
}

function respTec(r: RespTecXml | null | undefined, chave: string): string {
  if (!r) return '';
  return tag(
    'infRespTec',
    join(
      val('CNPJ', r.cnpj),
      val('xContato', clean(r.contato, 60)),
      val('email', clean(r.email, 60)),
      val('fone', digitos(r.fone).slice(0, 14)),
      r.csrt
        ? join(
            val('idCSRT', r.csrt.id.padStart(2, '0')),
            val('hashCSRT', hashCsrt(r.csrt.codigo, chave)),
          )
        : '',
    ),
  );
}

/**
 * A regra da NT 2026.005 que vale nesta nota (null = ainda não vale: produção antes da data do
 * calendário fiscal, e a nota sai como antes).
 */
export function simplesRtcDaNota(
  n: Pick<NotaXmlInput, 'tpAmb' | 'dhEmi' | 'emitente' | 'simplesRtcDesde'>,
): RegraSimplesRtc | null {
  return naData(n) ? regraSimplesRtc(n.emitente.crt, n.emitente.tpRegimeIBSCBS) : null;
}

/** Os campos do Simples da NT 2026.005 vão nesta nota? */
export function usaSimplesRtc(
  n: Pick<NotaXmlInput, 'tpAmb' | 'dhEmi' | 'emitente' | 'simplesRtcDesde'>,
): boolean {
  const r = simplesRtcDaNota(n);
  return !!r && (r.cAtivSN || !!r.tpRegime);
}
const naData = (n: Pick<NotaXmlInput, 'tpAmb' | 'dhEmi' | 'simplesRtcDesde'>) =>
  n.tpAmb === 2 || n.dhEmi.slice(0, 10) >= (n.simplesRtcDesde ?? SIMPLES_RTC_PADRAO);

export interface InfNFeMontada {
  chave: string;
  /** `<infNFe Id="NFe…" versao="4.00">…</infNFe>`, canônico, sem o xmlns (vem do NFe). */
  infNFe: string;
  totais: TotaisNota;
}

/** Monta o `infNFe` (a parte assinada) a partir do conteúdo do `fiscal-compose`. */
export function montarInfNFe(n: NotaXmlInput): InfNFeMontada {
  const e = n.emitente;
  const c = n.conteudo;
  const uf = e.endereco.uf;
  if (!UF_IBGE[uf]) throw new NotaInvalida('UF do restaurante inválida.');
  if (!/^\d{7}$/.test(e.endereco.cMun))
    throw new NotaInvalida('Falta o código IBGE do município do restaurante (consulte pelo CEP).');
  const chave = montarChave({
    uf,
    aamm: aammDe(n.dhEmi),
    cnpj: e.cnpj,
    modelo: n.modelo,
    serie: n.serie,
    numero: n.numero,
    tpEmis: n.tpEmis,
    cNF: n.cNF,
  });
  const nfce = n.modelo === '65';
  const rtc = simplesRtcDaNota(n);
  const indPres = s(c.presenca_comprador) || '1';
  const intermediado = s(c.indicador_intermediario) === '1';
  const t: TotaisNota = {
    vProd: 0,
    vDesc: 0,
    vOutro: 0,
    vFrete: 0,
    vBC: 0,
    vICMS: 0,
    vPIS: 0,
    vCOFINS: 0,
    vIPI: 0,
    vNF: 0,
    vTotTrib: 0,
    vBCIBSCBS: 0,
    vIBSUF: 0,
    vIBSMun: 0,
    vCBS: 0,
    vIBSSN: 0,
    vCBSSN: 0,
    temIbsCbs: false,
    temSimplesRtc: false,
  };
  const itens = (c.items as Item[] | undefined) ?? [];
  if (!itens.length) throw new NotaInvalida('A nota não tem itens.');
  if (itens.length > 990) throw new NotaInvalida('A nota passa de 990 itens.');
  const gorjetas = ((c.comandou_gorjeta_itens as string[] | undefined) ?? []).map(centavos);
  const refs = (c.notas_referenciadas as { chave_nfe?: string }[] | undefined) ?? [];

  const ide = tag(
    'ide',
    join(
      val('cUF', UF_IBGE[uf]),
      val('cNF', n.cNF),
      val('natOp', clean(c.natureza_operacao, 60) || 'Venda'),
      val('mod', n.modelo),
      val('serie', n.serie),
      val('nNF', n.numero),
      val('dhEmi', n.dhEmi),
      val('tpNF', nfce ? '1' : s(c.tipo_documento) || '1'),
      val('idDest', nfce ? '1' : s(c.local_destino) || '1'),
      val('cMunFG', e.endereco.cMun),
      val('tpImp', nfce ? '4' : '1'),
      val('tpEmis', n.tpEmis),
      val('cDV', chave.slice(43)),
      val('tpAmb', n.tpAmb),
      val('finNFe', nfce ? '1' : s(c.finalidade_emissao) || '1'),
      val('indFinal', nfce ? '1' : s(c.consumidor_final) || '1'),
      val('indPres', indPres),
      // Intermediador: informado quando a venda não é presencial (2, 3, 4 e 9) ou quando houve app.
      ['2', '3', '4', '9'].includes(indPres) || intermediado
        ? val('indIntermed', intermediado ? '1' : '0')
        : '',
      val('procEmi', '0'),
      val('verProc', clean(n.verProc, 20)),
      n.contingencia
        ? join(val('dhCont', n.contingencia.dhCont), val('xJust', clean(n.contingencia.xJust, 256)))
        : '',
      refs.map((r) => tag('NFref', val('refNFe', s(r.chave_nfe)))).join(''),
    ),
  );
  const end = e.endereco;
  const emit = tag(
    'emit',
    join(
      val('CNPJ', e.cnpj),
      val('xNome', clean(e.razao, 60)),
      val('xFant', clean(e.fantasia, 60)),
      tag(
        'enderEmit',
        join(
          val('xLgr', clean(end.logradouro, 60)),
          val('nro', clean(end.numero, 60)),
          val('xCpl', clean(end.complemento, 60)),
          val('xBairro', clean(end.bairro, 60)),
          val('cMun', end.cMun),
          val('xMun', clean(end.municipio, 60)),
          val('UF', uf),
          val('CEP', digitos(end.cep).slice(0, 8)),
          val('cPais', '1058'),
          val('xPais', 'Brasil'),
          val('fone', digitos(end.fone).slice(0, 14)),
        ),
      ),
      val('IE', digitos(e.ie) || 'ISENTO'),
      e.im ? join(val('IM', clean(e.im, 15)), val('CNAE', digitos(e.cnae))) : '',
      val('CRT', e.crt),
      rtc?.tpRegime ? val('tpRegimeIBSCBS', rtc.tpRegime) : '',
    ),
  );
  const detalhes = itens.map((it, i) => det(n, it, i, gorjetas[i] ?? 0, t, rtc)).join('');
  const totalXml = total(n, t);
  const transp = tag('transp', val('modFrete', nfce ? '9' : s(c.modalidade_frete) || '9'));
  const intermed = intermediado
    ? tag(
        'infIntermed',
        join(
          val('CNPJ', s(c.cnpj_intermediario)),
          val('idCadIntTran', clean(c.id_intermediario, 60)),
        ),
      )
    : '';
  const infCpl = clean(c.informacoes_adicionais_contribuinte, 5000);
  const infNFe = tag(
    'infNFe',
    join(
      ide,
      emit,
      dest(n),
      detalhes,
      totalXml,
      transp,
      pag(n),
      intermed,
      infCpl ? tag('infAdic', val('infCpl', infCpl)) : '',
      respTec(n.respTec, chave),
    ),
    { Id: `NFe${chave}`, versao: VERSAO },
  );
  return { chave, infNFe, totais: t };
}
