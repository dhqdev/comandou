import { composeNote, type ComposeInput, type ComposeItem } from '../src/fiscal/fiscal-compose';
import type { FiscalRule } from '../src/fiscal/fiscal-rules.service';
import type { QrConfig } from '../src/fiscal/emissor/nfe';
import type { EmitenteXml, NotaXmlInput } from '../src/fiscal/emissor/nfe-xml';

/**
 * Notas de exemplo para os testes do emissor próprio: regra fiscal, item e o JSON do
 * `composeNote` (o mesmo que a Focus recebe), mais o emitente e o QR Code de São Paulo.
 */

export const rule = (o: Partial<FiscalRule> = {}): FiscalRule => ({
  id: 'r1',
  code: 'P1',
  name: 'Comida',
  scope: 'all',
  active: true,
  isDefault: true,
  cfop: '5102',
  cfopInterstate: null,
  icmsCst: '102',
  icmsOrigin: 0,
  icmsRate: null,
  icmsBaseReduction: null,
  pisCst: '49',
  pisRate: null,
  cofinsCst: '49',
  cofinsRate: null,
  ipiCst: null,
  ipiRate: null,
  ibsCbsCst: null,
  ibsCbsClass: null,
  cbsRate: null,
  ibsUfRate: null,
  ibsMunRate: null,
  benefitCode: null,
  approxTaxRate: null,
  notes: null,
  ...o,
});

export const item = (r: FiscalRule, o: Partial<ComposeItem> = {}): ComposeItem => ({
  id: 'i1',
  productId: 'p1',
  name: 'X-Burguer',
  quantity: '1',
  totalCents: 3000,
  ncm: '21069090',
  cest: null,
  unit: null,
  legacyCfop: null,
  legacyCode: null,
  origin: 0,
  rule: r,
  source: 'default',
  ...o,
});

type Order = ComposeInput['order'];
export function compose(
  o: Omit<Partial<ComposeInput>, 'order'> & { order?: Partial<Order> } = {},
  conferir = true,
) {
  const items = o.items ?? [item(rule())];
  const subtotal = items.reduce((a, i) => a + i.totalCents, 0);
  const order: Order = {
    channel: 'counter',
    source: 'pos',
    subtotalCents: subtotal,
    discountCents: 0,
    surchargeCents: 0,
    deliveryFeeCents: 0,
    totalCents: subtotal,
    ...o.order,
  };
  const res = composeNote({
    kind: 'nfce',
    cnpj: '12345678000195',
    issuerUf: 'SP',
    regime: 1,
    items,
    payments: [{ method: 'cash', net: (order.totalCents / 100).toFixed(2) }],
    settings: {
      defaultCfop: '5102',
      defaultCode: '102',
      defaultNcm: null,
      nature: 'VENDA AO CONSUMIDOR',
      additionalInfo: null,
      strictRules: true,
    },
    recipient: null,
    operation: {},
    ...o,
    order,
  });
  if (conferir && res.issues.length)
    throw new Error(`Nota de teste com problemas: ${JSON.stringify(res.issues)}`);
  return res.payload;
}

export const emitente = (o: Partial<EmitenteXml> = {}): EmitenteXml => ({
  cnpj: '12345678000195',
  razao: 'Lanchonete Teste Ltda',
  fantasia: 'Lanchonete do Zé',
  ie: '123456789012',
  crt: 1,
  endereco: {
    logradouro: 'Rua das Flores',
    numero: '100',
    bairro: 'Centro',
    cMun: '3550308',
    municipio: 'São Paulo',
    uf: 'SP',
    cep: '01001-000',
    fone: '(11) 3333-4444',
  },
  ...o,
});

export const nota = (
  conteudo: Record<string, unknown>,
  o: Partial<NotaXmlInput> = {},
): NotaXmlInput => ({
  modelo: '65',
  tpAmb: 2,
  serie: 2,
  numero: 1,
  cNF: '12345678',
  tpEmis: 1,
  dhEmi: '2026-12-08T12:30:00-03:00',
  emitente: emitente(),
  conteudo,
  respTec: {
    cnpj: '11222333000181',
    contato: 'Suporte Comandou',
    email: 'fiscal@comandou.com.br',
    fone: '11999998888',
  },
  verProc: 'Comandou 0.364.0',
  ...o,
});

export const QR: QrConfig = {
  url: 'https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode',
  urlChave: 'https://www.homologacao.nfce.fazenda.sp.gov.br/consulta',
  versao: 3,
  csc: { id: '000001', codigo: 'A1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6' },
};
