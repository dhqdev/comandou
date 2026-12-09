/**
 * SEFAZ simulada: recebe o SOAP 1.2 do emissor próprio do Comandou (apps/api/src/fiscal/emissor)
 * e responde como a SEFAZ responderia, com os cStat de verdade (100, 104, 108, 135, 204, 217,
 * 225, 252, 539, 656, 778…). Só para desenvolvimento e testes: nenhuma nota daqui vale.
 *
 * Confere o básico de cada nota: assinatura presente, chave com o dígito certo, ambiente de
 * homologação (2). Os centavos do total escolhem o que acontece (os mesmos atalhos da Focus
 * simulada, `CENTS_RULES` de sim.mjs). Sem dependências e sem rede: `handle(pedido)` devolve a
 * resposta; o servidor HTTP fica em server.mjs.
 */
import { CENTS_RULES, keyDigit } from './sim.mjs';

export const SEFAZ_MODES = {
  autorizar: 'Autorizar na hora',
  demorar: 'Não responder (a nota fica autorizada; o emissor consulta antes de reenviar)',
  recusar: 'Recusar (NCM inexistente, 778)',
  'recusar-cpf': 'Recusar (CPF do destinatário inválido, 237)',
  contingencia: 'Parada (108): a NFC-e sai em contingência off-line',
  consumo: 'Consumo indevido (656): parar de enviar por 1 hora',
  fora: 'Fora do ar (erro 503)',
  desativado: 'Serviço desativado (404)',
};

const NFE_NS = 'http://www.portalfiscal.inf.br/nfe';
const SOAP12 = 'http://www.w3.org/2003/05/soap-envelope';
const WSDL = 'http://www.portalfiscal.inf.br/nfe/wsdl/';

/** Primeiro texto de uma tag (sem prefixo), já sem entidades. */
function textOf(xml, tag) {
  const m = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${tag}>`).exec(xml);
  return m ? unesc(m[1].trim()) : '';
}
const unesc = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
/** Valor de um atributo do primeiro elemento com esse nome. */
function attrOf(xml, tag, attr) {
  const m = new RegExp(`<(?:\\w+:)?${tag}\\s[^>]*\\b${attr}="([^"]*)"`).exec(xml);
  return m ? m[1] : '';
}

const keyOk = (k) =>
  /^\d{6}[0-9A-Z]{12}\d{26}$/.test(k) && keyDigit(k.slice(0, 43)) === Number(k[43]);
const cents = (v) => Math.round(Number(v || 0) * 100) % 100;

export class SefazSim {
  constructor(opts = {}) {
    this.now = opts.now ?? (() => new Date());
    this.random = opts.random ?? Math.random;
    this.mode = 'autorizar';
    this.cancelRefuse = false;
    /** chave → nota autorizada (ou recusada) */
    this.notes = new Map();
    /** `${cnpj}:${mod}:${serie}:${nNF}` → chave autorizada */
    this.numbers = new Map();
    /** chave → quantas vezes caiu (atalho ,94) */
    this.drops = new Map();
    /** Contingência segurada (atalho ,93): notas em tpEmis 9 esperam "a SEFAZ voltou". */
    this.held = false;
    this.voided = [];
    this.log = [];
  }

  setMode(mode) {
    if (!(mode in SEFAZ_MODES)) return false;
    this.mode = mode;
    if (mode !== 'contingencia') this.held = false;
    return true;
  }

  /** A SEFAZ voltou: aceita as notas em contingência. */
  settle() {
    this.held = false;
    if (this.mode === 'contingencia') this.mode = 'autorizar';
  }

  reset() {
    this.notes.clear();
    this.numbers.clear();
    this.drops.clear();
    this.held = false;
    this.voided = [];
    this.log = [];
  }

  protocol(uf = '35') {
    return `1${uf}${String(Math.floor(this.random() * 1e12)).padStart(12, '0')}`;
  }

  stamp() {
    const d = new Date(this.now().getTime() - 3 * 3_600_000);
    return `${d.toISOString().slice(0, 19)}-03:00`;
  }

  /**
   * Trata um pedido: { operation, body } (operation = "NFeAutorizacao4" etc., tirado do caminho
   * ou da ação do SOAP). Resposta: { status, body, delay? } (`hang: true` = não responder).
   */
  handle({ operation, body }) {
    const res = this.route(operation, String(body ?? ''));
    this.log.unshift({
      at: this.now().toISOString(),
      operation,
      status: res.status,
      cStat: res.cStat ?? '',
    });
    this.log.length = Math.min(this.log.length, 80);
    return res;
  }

  route(operation, raw) {
    if (this.mode === 'fora') return { status: 503, body: '' };
    if (this.mode === 'desativado') return { status: 404, body: 'Not Found' };
    const msg = raw.includes('nfeDadosMsg') ? raw : '';
    if (!msg) return this.fault('Envelope SOAP sem nfeDadosMsg');
    const tpAmb = textOf(msg, 'tpAmb');
    switch (operation) {
      case 'NFeStatusServico4':
        return this.reply(operation, 'retConsStatServ', '4.00', {
          tpAmb,
          cStat: this.mode === 'contingencia' || this.held ? '108' : '107',
          xMotivo:
            this.mode === 'contingencia' || this.held
              ? 'Servico Paralisado Momentaneamente (curto prazo)'
              : 'Servico em Operacao',
          cUF: textOf(msg, 'cUF') || '35',
          dhRecbto: this.stamp(),
          tMed: '1',
        });
      case 'NFeAutorizacao4':
        return this.authorize(msg, tpAmb);
      case 'NFeConsultaProtocolo4':
        return this.consult(msg, tpAmb);
      case 'NFeRecepcaoEvento4':
        return this.event(msg, tpAmb);
      case 'NFeInutilizacao4':
        return this.voidRange(msg, tpAmb);
      default:
        return { status: 404, body: 'Not Found' };
    }
  }

  fault(text) {
    return {
      status: 500,
      body: `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="${SOAP12}"><soap:Body><soap:Fault><soap:Code><soap:Value>soap:Sender</soap:Value></soap:Code><soap:Reason><soap:Text xml:lang="pt">${esc(text)}</soap:Text></soap:Reason></soap:Fault></soap:Body></soap:Envelope>`,
    };
  }

  /** Resposta no envelope, com os campos na ordem dada (e pedaços prontos em `_xml`). */
  reply(operation, root, versao, fields, extra = '') {
    const inner = Object.entries(fields)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `<${k}>${esc(v)}</${k}>`)
      .join('');
    return {
      status: 200,
      cStat: fields.cStat,
      body: `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="${SOAP12}"><soap:Body><nfeResultMsg xmlns="${WSDL}${operation}"><${root} xmlns="${NFE_NS}" versao="${versao}">${inner}${extra}</${root}></nfeResultMsg></soap:Body></soap:Envelope>`,
    };
  }

  protXml(n) {
    return `<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>SEFAZ-SIMULADA</verAplic><chNFe>${n.chave}</chNFe><dhRecbto>${n.dhRecbto}</dhRecbto>${n.nProt ? `<nProt>${n.nProt}</nProt>` : ''}${n.digVal ? `<digVal>${n.digVal}</digVal>` : ''}<cStat>${n.cStat}</cStat><xMotivo>${esc(n.xMotivo)}</xMotivo></infProt></protNFe>`;
  }

  authorize(msg, tpAmb) {
    const lote = (cStat, xMotivo, prot = '') =>
      this.reply(
        'NFeAutorizacao4',
        'retEnviNFe',
        '4.00',
        { tpAmb, verAplic: 'SEFAZ-SIMULADA', cStat, xMotivo, cUF: '35', dhRecbto: this.stamp() },
        prot,
      );
    if (textOf(msg, 'indSinc') !== '1')
      return lote('129', 'Rejeicao: Lote de NF-e com indicativo de processamento assincrono');
    if (this.mode === 'consumo') return lote('656', 'Rejeicao: Consumo Indevido');
    const chave = attrOf(msg, 'infNFe', 'Id').replace(/^NFe/, '');
    if (!/<(?:\w+:)?Signature[\s>]/.test(msg) || !textOf(msg, 'SignatureValue'))
      return lote('225', 'Rejeicao: Falha no Schema XML do lote de NFe (sem assinatura)');
    if (!keyOk(chave))
      return lote('225', 'Rejeicao: Falha no Schema XML (chave de acesso invalida)');
    if (tpAmb !== '2')
      return lote('252', 'Rejeicao: Ambiente informado diverge do Ambiente de recebimento');
    const tpEmis = chave[34];
    const vNF = textOf(
      msg.slice(msg.indexOf('<ICMSTot') >= 0 ? msg.indexOf('<ICMSTot') : 0),
      'vNF',
    );
    const rule = CENTS_RULES[cents(vNF)];
    const mode = rule ?? this.mode;
    const cUF = chave.slice(0, 2);
    const base = { chave, dhRecbto: this.stamp() };

    // SEFAZ parada: a NFC-e normal volta 108; a de contingência espera "a SEFAZ voltou".
    if (tpEmis === '1' && (mode === 'contingencia' || this.mode === 'contingencia')) {
      this.held = true;
      return lote('108', 'Servico Paralisado Momentaneamente (curto prazo)');
    }
    if (tpEmis === '9' && this.held)
      return lote('108', 'Servico Paralisado Momentaneamente (curto prazo)');
    if (mode === 'cair-duas-vezes') {
      const n = (this.drops.get(chave) ?? 0) + 1;
      this.drops.set(chave, n);
      if (n <= 2) return { status: 503, body: '' };
    }

    const done = this.notes.get(chave);
    if (done && (done.cStat === '100' || done.cStat === '150' || done.cancelled))
      return lote(
        '104',
        'Lote processado',
        this.protXml({
          ...base,
          cStat: '204',
          xMotivo: `Rejeicao: Duplicidade de NF-e [nProt:${done.nProt}]`,
        }),
      );
    const numKey = `${chave.slice(6, 20)}:${chave.slice(20, 22)}:${chave.slice(22, 25)}:${chave.slice(25, 34)}`;
    const other = this.numbers.get(numKey);
    if (other && other !== chave)
      return lote(
        '104',
        'Lote processado',
        this.protXml({
          ...base,
          cStat: '539',
          xMotivo: `Rejeicao: Duplicidade de NF-e com diferenca na Chave de Acesso [chNFe:${other}]`,
        }),
      );

    // NFC-e de entrega a domicílio (indPres 4): cliente, endereço e transportador obrigatórios
    // (787, 788 e 786). Fora da entrega, a NFC-e não leva transportador (754).
    if (chave.slice(20, 22) === '65') {
      const entrega = textOf(msg, 'indPres') === '4';
      const dest = msg.match(/<dest>[\s\S]*?<\/dest>/)?.[0] ?? '';
      const transporta = msg.match(/<transporta>[\s\S]*?<\/transporta>/)?.[0] ?? '';
      const regra = !entrega
        ? transporta
          ? { cStat: '754', xMotivo: 'Rejeicao: NFC-e com dados do Transportador' }
          : null
        : !/<(CPF|CNPJ)>/.test(dest)
          ? {
              cStat: '787',
              xMotivo: 'Rejeicao: NFC-e de entrega a domicilio sem a identificacao do destinatario',
            }
          : !dest.includes('<enderDest>')
            ? {
                cStat: '788',
                xMotivo: 'Rejeicao: NFC-e de entrega a domicilio sem o endereco do destinatario',
              }
            : !/<(CPF|CNPJ)>/.test(transporta) || !transporta.includes('<xNome>')
              ? {
                  cStat: '786',
                  xMotivo: 'Rejeicao: NFC-e de entrega a domicilio sem dados do Transportador',
                }
              : null;
      if (regra) return lote('104', 'Lote processado', this.protXml({ ...base, ...regra }));
    }

    if (mode === 'recusar' || mode === 'recusar-cpf') {
      const r =
        mode === 'recusar'
          ? { cStat: '778', xMotivo: 'Rejeicao: Informado NCM inexistente' }
          : { cStat: '237', xMotivo: 'Rejeicao: CPF do destinatario invalido' };
      return lote('104', 'Lote processado', this.protXml({ ...base, ...r }));
    }

    const note = {
      ...base,
      cStat: '100',
      xMotivo: 'Autorizado o uso da NF-e',
      nProt: this.protocol(cUF),
      digVal: textOf(msg, 'DigestValue'),
      tpEmis,
      vNF,
      modelo: chave.slice(20, 22),
      numero: Number(chave.slice(25, 34)),
      serie: Number(chave.slice(22, 25)),
      cnpj: chave.slice(6, 20),
      events: [],
      createdAt: this.now().toISOString(),
    };
    this.notes.set(chave, note);
    this.numbers.set(numKey, chave);
    // "Demorar": a SEFAZ autoriza, mas a resposta não chega (o emissor tem de consultar).
    if (mode === 'demorar') return { status: 200, hang: true, cStat: '100', body: '' };
    return lote('104', 'Lote processado', this.protXml(note));
  }

  consult(msg, tpAmb) {
    const chave = textOf(msg, 'chNFe');
    const note = this.notes.get(chave);
    const fields = (cStat, xMotivo) => ({
      tpAmb,
      verAplic: 'SEFAZ-SIMULADA',
      cStat,
      xMotivo,
      cUF: chave.slice(0, 2) || '35',
      dhRecbto: this.stamp(),
      chNFe: chave,
    });
    if (this.mode === 'contingencia' && !note)
      return this.reply(
        'NFeConsultaProtocolo4',
        'retConsSitNFe',
        '4.00',
        fields('108', 'Servico Paralisado Momentaneamente (curto prazo)'),
      );
    if (!note || note.cStat !== '100')
      return this.reply(
        'NFeConsultaProtocolo4',
        'retConsSitNFe',
        '4.00',
        fields('217', 'Rejeicao: NF-e nao consta na base de dados da SEFAZ'),
      );
    const evs = note.events
      .map((e) => `<procEventoNFe versao="1.00">${e.evento}${e.ret}</procEventoNFe>`)
      .join('');
    return this.reply(
      'NFeConsultaProtocolo4',
      'retConsSitNFe',
      '4.00',
      note.cancelled
        ? fields('101', 'Cancelamento de NF-e homologado')
        : fields('100', 'Autorizado o uso da NF-e'),
      this.protXml(note) + evs,
    );
  }

  event(msg, tpAmb) {
    const chave = textOf(msg, 'chNFe');
    const tp = textOf(msg, 'tpEvento');
    const nSeq = textOf(msg, 'nSeqEvento') || '1';
    const note = this.notes.get(chave);
    const ret = (cStat, xMotivo, nProt = '') =>
      `<retEvento versao="1.00"><infEvento><tpAmb>${tpAmb}</tpAmb><verAplic>SEFAZ-SIMULADA</verAplic><cOrgao>${chave.slice(0, 2)}</cOrgao><cStat>${cStat}</cStat><xMotivo>${esc(xMotivo)}</xMotivo><chNFe>${chave}</chNFe><tpEvento>${tp}</tpEvento><nSeqEvento>${nSeq}</nSeqEvento><dhRegEvento>${this.stamp()}</dhRegEvento>${nProt ? `<nProt>${nProt}</nProt>` : ''}</infEvento></retEvento>`;
    const lote = (r) =>
      this.reply(
        'NFeRecepcaoEvento4',
        'retEnvEvento',
        '1.00',
        {
          idLote: textOf(msg, 'idLote'),
          tpAmb,
          verAplic: 'SEFAZ-SIMULADA',
          cOrgao: chave.slice(0, 2),
          cStat: '128',
          xMotivo: 'Lote de Evento Processado',
        },
        r,
      );
    if (!/<(?:\w+:)?Signature[\s>]/.test(msg))
      return lote(ret('225', 'Rejeicao: Falha no Schema XML (sem assinatura)'));
    if (!note || note.cStat !== '100')
      return lote(ret('217', 'Rejeicao: NF-e nao consta na base de dados da SEFAZ'));
    if ((tp === '110111' || tp === '110112') && note.cancelled)
      return lote(ret('218', 'Rejeicao: NF-e ja esta cancelada na base de dados da SEFAZ'));
    if ((tp === '110111' || tp === '110112') && this.cancelRefuse)
      return lote(ret('501', 'Rejeicao: Prazo de cancelamento superior ao previsto na Legislacao'));
    if (tp === '110112') {
      const ref = this.notes.get(textOf(msg, 'chNFeRef'));
      if (!ref || ref.cStat !== '100')
        return lote(ret('217', 'Rejeicao: NF-e substituta nao consta na base de dados da SEFAZ'));
    }
    if (tp === '110110' && note.modelo !== '55')
      return lote(ret('489', 'Rejeicao: Carta de Correcao so para NF-e'));
    const nProt = this.protocol(chave.slice(0, 2));
    const r = ret('135', 'Evento registrado e vinculado a NF-e', nProt);
    const ini = msg.search(/<(?:\w+:)?evento[\s>]/);
    const fim = msg.search(/<\/(?:\w+:)?envEvento>/);
    note.events.push({
      tp,
      nSeq,
      nProt,
      evento: ini >= 0 && fim > ini ? msg.slice(ini, fim) : '',
      ret: r,
    });
    if (tp === '110111' || tp === '110112') note.cancelled = true;
    return lote(r);
  }

  voidRange(msg, tpAmb) {
    if (!/<(?:\w+:)?Signature[\s>]/.test(msg))
      return this.reply(
        'NFeInutilizacao4',
        'retInutNFe',
        '4.00',
        {},
        `<infInut><tpAmb>${tpAmb}</tpAmb><cStat>225</cStat><xMotivo>Rejeicao: Falha no Schema XML</xMotivo></infInut>`,
      );
    const v = {
      modelo: textOf(msg, 'mod'),
      serie: Number(textOf(msg, 'serie')),
      de: Number(textOf(msg, 'nNFIni')),
      ate: Number(textOf(msg, 'nNFFin')),
      nProt: this.protocol(textOf(msg, 'cUF') || '35'),
    };
    this.voided.push(v);
    return this.reply(
      'NFeInutilizacao4',
      'retInutNFe',
      '4.00',
      {},
      `<infInut><tpAmb>${tpAmb}</tpAmb><verAplic>SEFAZ-SIMULADA</verAplic><cStat>102</cStat><xMotivo>Inutilizacao de numero homologado</xMotivo><cUF>${textOf(msg, 'cUF')}</cUF><ano>${textOf(msg, 'ano')}</ano><CNPJ>${textOf(msg, 'CNPJ')}</CNPJ><mod>${v.modelo}</mod><serie>${v.serie}</serie><nNFIni>${v.de}</nNFIni><nNFFin>${v.ate}</nNFFin><dhRecbto>${this.stamp()}</dhRecbto><nProt>${v.nProt}</nProt></infInut>`,
    );
  }
}

/** Operação pelo caminho (`/sefaz/NFeAutorizacao4`) ou pela ação do Content-Type. */
export function operationOf(path, contentType = '') {
  const p = /\/sefaz\/(?:[^/]+\/)*(NFe\w+4)\/?$/i.exec(path);
  if (p) return p[1];
  const a = /action="[^"]*\/wsdl\/(NFe\w+4)\//i.exec(contentType);
  return a ? a[1] : '';
}
