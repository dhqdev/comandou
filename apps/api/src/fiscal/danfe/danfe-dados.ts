import { elements, findAll, findEl, parseXml, textIn, textOf, type XmlEl } from '../emissor/xml';

/**
 * O que o DANFE da NF-e (modelo 55) mostra, lido do XML autorizado (`nfeProc`) ou da `NFe` sem
 * protocolo. Serve para a nota que o Comandou emitiu e para a nota recebida de um fornecedor:
 * tudo sai do XML, nada do banco.
 */
export interface DanfeEndereco {
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  municipio: string;
  uf: string;
  cep: string;
  fone: string;
}

export interface DanfeItem {
  codigo: string;
  descricao: string;
  /** Informação adicional do produto (`infAdProd`). */
  info: string;
  ncm: string;
  /** Origem + CST, ou origem + CSOSN no Simples. */
  cst: string;
  cfop: string;
  unidade: string;
  quantidade: string;
  valorUnitario: string;
  valorTotal: string;
  desconto: string;
  baseIcms: string;
  valorIcms: string;
  valorIpi: string;
  aliquotaIcms: string;
  aliquotaIpi: string;
}

export interface DanfeDados {
  chave: string;
  modelo: string;
  numero: string;
  serie: string;
  /** 0 entrada, 1 saída. */
  tipo: string;
  naturezaOperacao: string;
  /** 1 produção, 2 homologação. */
  ambiente: string;
  /** Tipo de emissão (1 normal; 6 e 7 SVC). */
  tipoEmissao: string;
  dataEmissao: string;
  dataSaida: string;
  contingencia: { quando: string; motivo: string } | null;
  emitente: {
    documento: string;
    nome: string;
    fantasia: string;
    ie: string;
    ieSt: string;
    endereco: DanfeEndereco;
  };
  destinatario: {
    documento: string;
    nome: string;
    ie: string;
    endereco: DanfeEndereco;
  } | null;
  totais: {
    baseIcms: string;
    valorIcms: string;
    baseIcmsSt: string;
    valorIcmsSt: string;
    produtos: string;
    frete: string;
    seguro: string;
    desconto: string;
    outras: string;
    ipi: string;
    tributos: string;
    nota: string;
  };
  transporte: {
    modalidade: string;
    documento: string;
    nome: string;
    ie: string;
    endereco: string;
    municipio: string;
    uf: string;
    placa: string;
    placaUf: string;
    antt: string;
    volumes: {
      quantidade: string;
      especie: string;
      marca: string;
      numeracao: string;
      pesoBruto: string;
      pesoLiquido: string;
    };
  };
  duplicatas: { numero: string; vencimento: string; valor: string }[];
  fatura: { numero: string; original: string; desconto: string; liquido: string } | null;
  itens: DanfeItem[];
  infoComplementar: string;
  infoFisco: string;
  protocolo: { numero: string; quando: string } | null;
}

export class DanfeXmlInvalido extends Error {}

const doc = (el: XmlEl | undefined) =>
  textIn(el, 'CNPJ') || textIn(el, 'CPF') || textIn(el, 'idEstrangeiro');

/** Texto de um filho direto (o `CNPJ` do emitente não pode ser confundido com outro mais fundo). */
const direto = (el: XmlEl | undefined, name: string) =>
  el ? textOf(elements(el).find((c) => c.name === name)) : '';

function endereco(el: XmlEl | undefined): DanfeEndereco {
  return {
    logradouro: textIn(el, 'xLgr'),
    numero: textIn(el, 'nro'),
    complemento: textIn(el, 'xCpl'),
    bairro: textIn(el, 'xBairro'),
    municipio: textIn(el, 'xMun'),
    uf: textIn(el, 'UF'),
    cep: textIn(el, 'CEP'),
    fone: textIn(el, 'fone'),
  };
}

/** O grupo do ICMS do item (ICMS00, ICMSSN102…), qualquer que seja. */
function grupoIcms(imposto: XmlEl | undefined): XmlEl | undefined {
  const icms = imposto ? elements(imposto).find((c) => c.name === 'ICMS') : undefined;
  return icms ? elements(icms)[0] : undefined;
}

function item(det: XmlEl): DanfeItem {
  const prod = findEl(det, 'prod');
  const imposto = findEl(det, 'imposto');
  const icms = grupoIcms(imposto);
  const ipi = imposto ? findEl(imposto, 'IPI') : undefined;
  const ipiTrib = ipi ? findEl(ipi, 'IPITrib') : undefined;
  const orig = direto(icms, 'orig');
  return {
    codigo: direto(prod, 'cProd'),
    descricao: direto(prod, 'xProd'),
    info: direto(det, 'infAdProd'),
    ncm: direto(prod, 'NCM'),
    cst: orig + (direto(icms, 'CSOSN') || direto(icms, 'CST')),
    cfop: direto(prod, 'CFOP'),
    unidade: direto(prod, 'uCom'),
    quantidade: direto(prod, 'qCom'),
    valorUnitario: direto(prod, 'vUnCom'),
    valorTotal: direto(prod, 'vProd'),
    desconto: direto(prod, 'vDesc'),
    baseIcms: direto(icms, 'vBC'),
    valorIcms: direto(icms, 'vICMS'),
    valorIpi: direto(ipiTrib, 'vIPI'),
    aliquotaIcms: direto(icms, 'pICMS'),
    aliquotaIpi: direto(ipiTrib, 'pIPI'),
  };
}

/** Lê o DANFE do XML. Recusa o que não é NF-e modelo 55 (a NFC-e tem o cupom). */
export function lerDanfe(xml: string): DanfeDados {
  let root: XmlEl;
  try {
    root = parseXml(xml);
  } catch (e) {
    throw new DanfeXmlInvalido(`XML ilegível: ${(e as Error).message}`);
  }
  const inf = root.name === 'infNFe' ? root : findEl(root, 'infNFe');
  if (!inf) throw new DanfeXmlInvalido('O arquivo não é uma NF-e (falta o infNFe)');
  const ide = findEl(inf, 'ide');
  const modelo = textIn(ide, 'mod');
  if (modelo !== '55') throw new DanfeXmlInvalido('O DANFE em PDF é só da NF-e (modelo 55)');
  const emit = findEl(inf, 'emit');
  const dest = findEl(inf, 'dest');
  const tot = findEl(inf, 'ICMSTot');
  const transp = findEl(inf, 'transp');
  const transporta = transp ? findEl(transp, 'transporta') : undefined;
  const veic = transp ? findEl(transp, 'veicTransp') : undefined;
  const vol = transp ? findEl(transp, 'vol') : undefined;
  const cobr = findEl(inf, 'cobr');
  const fat = cobr ? findEl(cobr, 'fat') : undefined;
  const infAdic = findEl(inf, 'infAdic');
  const prot = findEl(root, 'infProt');
  const obs = infAdic
    ? findAll(infAdic, 'obsCont').map((o) => `${o.attrs.xCampo ?? ''}: ${textIn(o, 'xTexto')}`)
    : [];
  const dhCont = textIn(ide, 'dhCont');
  return {
    chave: (inf.attrs.Id ?? '').replace(/^NFe/i, ''),
    modelo,
    numero: textIn(ide, 'nNF'),
    serie: textIn(ide, 'serie'),
    tipo: textIn(ide, 'tpNF'),
    naturezaOperacao: textIn(ide, 'natOp'),
    ambiente: textIn(ide, 'tpAmb'),
    tipoEmissao: textIn(ide, 'tpEmis'),
    dataEmissao: textIn(ide, 'dhEmi'),
    dataSaida: textIn(ide, 'dhSaiEnt'),
    contingencia: dhCont ? { quando: dhCont, motivo: textIn(ide, 'xJust') } : null,
    emitente: {
      documento: direto(emit, 'CNPJ') || direto(emit, 'CPF'),
      nome: direto(emit, 'xNome'),
      fantasia: direto(emit, 'xFant'),
      ie: direto(emit, 'IE'),
      ieSt: direto(emit, 'IEST'),
      endereco: endereco(emit ? findEl(emit, 'enderEmit') : undefined),
    },
    destinatario: dest
      ? {
          documento: doc(dest),
          nome: direto(dest, 'xNome'),
          ie: direto(dest, 'IE'),
          endereco: endereco(findEl(dest, 'enderDest')),
        }
      : null,
    totais: {
      baseIcms: textIn(tot, 'vBC'),
      valorIcms: textIn(tot, 'vICMS'),
      baseIcmsSt: textIn(tot, 'vBCST'),
      valorIcmsSt: textIn(tot, 'vST'),
      produtos: textIn(tot, 'vProd'),
      frete: textIn(tot, 'vFrete'),
      seguro: textIn(tot, 'vSeg'),
      desconto: textIn(tot, 'vDesc'),
      outras: textIn(tot, 'vOutro'),
      ipi: textIn(tot, 'vIPI'),
      tributos: textIn(tot, 'vTotTrib'),
      nota: textIn(tot, 'vNF'),
    },
    transporte: {
      modalidade: textIn(transp, 'modFrete'),
      documento: doc(transporta),
      nome: textIn(transporta, 'xNome'),
      ie: textIn(transporta, 'IE'),
      endereco: textIn(transporta, 'xEnder'),
      municipio: textIn(transporta, 'xMun'),
      uf: textIn(transporta, 'UF'),
      placa: textIn(veic, 'placa'),
      placaUf: textIn(veic, 'UF'),
      antt: textIn(veic, 'RNTC'),
      volumes: {
        quantidade: textIn(vol, 'qVol'),
        especie: textIn(vol, 'esp'),
        marca: textIn(vol, 'marca'),
        numeracao: textIn(vol, 'nVol'),
        pesoBruto: textIn(vol, 'pesoB'),
        pesoLiquido: textIn(vol, 'pesoL'),
      },
    },
    fatura: fat
      ? {
          numero: textIn(fat, 'nFat'),
          original: textIn(fat, 'vOrig'),
          desconto: textIn(fat, 'vDesc'),
          liquido: textIn(fat, 'vLiq'),
        }
      : null,
    duplicatas: cobr
      ? findAll(cobr, 'dup').map((d) => ({
          numero: textIn(d, 'nDup'),
          vencimento: textIn(d, 'dVenc'),
          valor: textIn(d, 'vDup'),
        }))
      : [],
    itens: findAll(inf, 'det').map(item),
    infoComplementar: [textIn(infAdic, 'infCpl'), ...obs].filter(Boolean).join(' '),
    infoFisco: textIn(infAdic, 'infAdFisco'),
    protocolo:
      prot && textIn(prot, 'nProt')
        ? { numero: textIn(prot, 'nProt'), quando: textIn(prot, 'dhRecbto') }
        : null,
  };
}
