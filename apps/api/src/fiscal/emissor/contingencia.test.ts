import { describe, expect, it } from 'vitest';
import {
  conferirAssinatura,
  pfxDeTeste,
  temFerramenta,
  validarXsd,
} from '../../../test/emissor-apoio';
import { compose, nota, QR } from '../../../test/emissor-notas';
import { abrirPfx } from './assinatura';
import { lerChave } from './chave';
import {
  contingenciaPara,
  dadosContingencia,
  decidirSemResposta,
  JUSTIFICATIVA_PADRAO,
  podeCancelar,
  prazoApertado,
  prazoTransmitir,
  resolverOriginal,
} from './contingencia';
import { enviNFe, notaAssinada } from './nfe';
import { NotaInvalida } from './nfe-xml';
import { findEl, parseXml, textIn } from './xml';

const xmllint = temFerramenta('xmllint');
const xmlsec = temFerramenta('xmlsec1');
const cert = abrirPfx(pfxDeTeste(), 'senha-teste');

describe('qual contingência', () => {
  it('NFC-e off-line (9), menos onde o estado recusa; NF-e pela SVC do estado', () => {
    expect(contingenciaPara('SP', '65')).toEqual({ tpEmis: 9, svc: null });
    expect(contingenciaPara('SC', '65')).toBeNull();
    expect(contingenciaPara('MG', '55')).toEqual({ tpEmis: 6, svc: 'SVCAN' });
    expect(contingenciaPara('BA', '55')).toEqual({ tpEmis: 7, svc: 'SVCRS' });
  });

  it('justificativa, prazo de 24 horas e aviso com 6 horas', () => {
    expect(dadosContingencia('2026-12-08T12:00:00-03:00').xJust).toBe(JUSTIFICATIVA_PADRAO);
    expect(dadosContingencia('x', 'curto').xJust).toBe(JUSTIFICATIVA_PADRAO);
    const em = new Date('2026-12-08T15:00:00Z');
    expect(prazoTransmitir(em, 'SP').toISOString()).toBe('2026-12-09T15:00:00.000Z');
    expect(prazoApertado(em, 'SP', new Date('2026-12-09T08:00:00Z'))).toBe(false);
    expect(prazoApertado(em, 'SP', new Date('2026-12-09T10:00:00Z'))).toBe(true);
    expect(podeCancelar({ tpEmis: 9, autorizada: false })).toBe(false);
    expect(podeCancelar({ tpEmis: 9, autorizada: true })).toBe(true);
  });

  it('sem resposta: consulta decide entre adotar, reenviar, contingência e esperar', () => {
    const off = contingenciaPara('SP', '65');
    expect(decidirSemResposta({ cStat: '100' }, off)).toEqual({ acao: 'adotar' });
    expect(decidirSemResposta({ cStat: '301' }, off)).toEqual({ acao: 'adotar' });
    expect(decidirSemResposta({ cStat: '217' }, off)).toEqual({ acao: 'reenviar' });
    expect(decidirSemResposta({ cStat: '108' }, off)).toEqual({ acao: 'contingencia' });
    expect(decidirSemResposta(null, off)).toEqual({ acao: 'contingencia' });
    expect(decidirSemResposta(null, null)).toEqual({ acao: 'esperar' });
  });

  it('a nota que ficou a conferir: substituir, inutilizar ou só registrar o pulo', () => {
    expect(resolverOriginal({ cStat: '100' }, 'MG')).toBe('substituir');
    expect(resolverOriginal({ cStat: '217' }, 'MG')).toBe('inutilizar');
    expect(resolverOriginal({ cStat: '217' }, 'SP')).toBe('registrar_pulo');
    expect(resolverOriginal(null, 'MG')).toBe('consultar_depois');
    expect(resolverOriginal({ cStat: '101' }, 'MG')).toBe('nada');
  });
});

describe('nota em contingência', () => {
  it('NFC-e off-line: tpEmis 9 na chave, dhCont/xJust, QR Code 2 com o DigestValue', () => {
    const n = nota(compose(), {
      tpEmis: 9,
      contingencia: dadosContingencia('2026-12-08T12:29:00-03:00'),
    });
    expect(() => notaAssinada(n, cert, { ...QR, csc: null })).toThrow(NotaInvalida);
    const r = notaAssinada(n, cert, QR);
    expect(lerChave(r.chave).tpEmis).toBe(9);
    const el = parseXml(r.xml);
    expect(textIn(findEl(el, 'ide')!, 'tpEmis')).toBe('9');
    expect(textIn(el, 'dhCont')).toBe('2026-12-08T12:29:00-03:00');
    expect(textIn(el, 'xJust')).toBe(JUSTIFICATIVA_PADRAO);
    const p = r.qrCode!.split('?p=')[1]!.split('|');
    expect(p[0]).toBe(r.chave);
    expect(p[1]).toBe('2');
    expect(p[3]).toBe('08');
    expect(p[5]).toBe(Buffer.from(r.digest).toString('hex'));
    if (xmllint) {
      const v = validarXsd(enviNFe(r.xml, '1'), 'enviNFe_v4.00.xsd');
      expect(v.saida).toContain('validates');
    }
    if (xmlsec) expect(conferirAssinatura(r.xml, 'infNFe').ok).toBe(true);
  });

  it.runIf(xmllint)('NF-e pela SVC-AN: tpEmis 6 e segue o XSD', () => {
    const recipient = {
      name: 'Empresa Cliente Ltda',
      cnpj: '11222333000181',
      ieIndicator: 9 as const,
      street: 'Rua B',
      number: '20',
      district: 'Centro',
      city: 'São Paulo',
      state: 'SP',
      cep: '01002000',
    };
    const n = nota(compose({ kind: 'nfe', recipient }), {
      modelo: '55',
      tpEmis: 6,
      contingencia: dadosContingencia(
        '2026-12-08T12:29:00-03:00',
        'Autorizadora do estado sem responder agora',
      ),
      destCMun: '3550308',
    });
    const r = notaAssinada(n, cert, null);
    expect(lerChave(r.chave).tpEmis).toBe(6);
    const v = validarXsd(enviNFe(r.xml, '1'), 'enviNFe_v4.00.xsd');
    expect(v.saida).toContain('validates');
  });
});
