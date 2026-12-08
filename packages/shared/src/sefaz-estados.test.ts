import { describe, expect, it } from 'vitest';
import {
  enderecoSefaz,
  NFCE_QR,
  qrCodeNfce,
  regrasDoEstado,
  resumoDosEstados,
  SEFAZ_FONTE,
  SEFAZ_SVC,
  ufDoCodigo,
  UF_IBGE,
  UFS,
  urlChaveNfce,
  type SefazServico,
} from './sefaz';

const AMBIENTES = ['homologacao', 'producao'] as const;
const NECESSARIOS: SefazServico[] = [
  'NfeAutorizacao',
  'NfeConsultaProtocolo',
  'NfeStatusServico',
  'NfeInutilizacao',
  'RecepcaoEvento',
];

describe('tabela dos 27 estados', () => {
  it('27 estados com o código do IBGE de cada um, sem repetir', () => {
    expect(UFS).toHaveLength(27);
    expect(new Set(Object.values(UF_IBGE)).size).toBe(27);
    expect(UF_IBGE.SP).toBe(35);
    expect(ufDoCodigo('43')).toBe('RS');
    expect(ufDoCodigo(99)).toBeNull();
  });

  it('todo estado tem os serviços da NFC-e e da NF-e nos dois ambientes, com https', () => {
    for (const uf of UFS)
      for (const modelo of ['55', '65'] as const)
        for (const ambiente of AMBIENTES)
          for (const servico of NECESSARIOS) {
            const e = enderecoSefaz({ uf, modelo, ambiente, servico });
            expect(e, `${uf} ${modelo} ${ambiente} ${servico}`).not.toBeNull();
            expect(e!.url).toMatch(/^https:\/\//);
          }
  });

  it('quem autoriza: SP pela própria SEFAZ, BA (NFC-e) pela SVRS, MA (NF-e) pela SVAN', () => {
    const sp = enderecoSefaz({
      uf: 'SP',
      modelo: '65',
      ambiente: 'producao',
      servico: 'NfeAutorizacao',
    });
    expect(sp!.autorizador).toBe('SP');
    expect(sp!.url).toContain('fazenda.sp.gov.br');
    const ba = enderecoSefaz({
      uf: 'BA',
      modelo: '65',
      ambiente: 'homologacao',
      servico: 'NfeAutorizacao',
    });
    expect(ba!.autorizador).toBe('SVRS');
    expect(ba!.url).toContain('svrs.rs.gov.br');
    expect(
      enderecoSefaz({ uf: 'MA', modelo: '55', ambiente: 'producao', servico: 'NfeAutorizacao' })!
        .autorizador,
    ).toBe('SVAN');
  });

  it('SVC só na NF-e: cada estado tem SVC-AN ou SVC-RS; a NFC-e não tem', () => {
    for (const uf of UFS) {
      expect(['SVCAN', 'SVCRS']).toContain(SEFAZ_SVC[uf]);
      const svc = enderecoSefaz({
        uf,
        modelo: '55',
        ambiente: 'producao',
        servico: 'NfeAutorizacao',
        svc: true,
      });
      expect(svc!.autorizador).toBe(SEFAZ_SVC[uf]);
      expect(
        enderecoSefaz({
          uf,
          modelo: '65',
          ambiente: 'producao',
          servico: 'NfeAutorizacao',
          svc: true,
        }),
      ).toBeNull();
    }
  });

  it('QR Code e consulta da NFC-e em todo estado e ambiente', () => {
    for (const uf of UFS)
      for (const ambiente of AMBIENTES) {
        expect(qrCodeNfce(uf, ambiente).url).toMatch(/^https?:\/\//);
        expect([2, 3]).toContain(qrCodeNfce(uf, ambiente).versao);
        expect(urlChaveNfce(uf, ambiente).length).toBeGreaterThan(8);
      }
    expect(Object.keys(NFCE_QR)).toHaveLength(27);
  });

  it('toda regra diz a fonte; regra conferida tem a data', () => {
    for (const uf of UFS)
      for (const [nome, r] of Object.entries(regrasDoEstado(uf))) {
        expect(r.fonte.length, `${uf} ${nome}`).toBeGreaterThan(5);
        if (r.situacao === 'conferido') expect(r.conferidoEm).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        else expect(r.conferidoEm).toBeNull();
      }
  });

  it('regras da pesquisa de 08/12/2026: prazos, inutilização, responsável técnico, CSRT', () => {
    expect(regrasDoEstado('SP').cancelarNfceMinutos.valor).toBe(30);
    const horas = Object.fromEntries(
      UFS.map((uf) => [uf, regrasDoEstado(uf).cancelarNfeHoras.valor]),
    );
    expect(horas).toMatchObject({ SP: 24, MT: 8, PR: 168, RS: 168, RO: 720, PI: 1440 });
    expect(UFS.filter((uf) => !regrasDoEstado(uf).inutilizacao.valor)).toEqual(['AC', 'BA', 'SP']);
    expect(UFS.filter((uf) => regrasDoEstado(uf).responsavelTecnico.valor === 'exigido')).toEqual([
      'AL',
      'AM',
      'MS',
      'PE',
      'PR',
      'SC',
      'TO',
    ]);
    expect(UFS.filter((uf) => regrasDoEstado(uf).csrt.valor === 'exigido')).toEqual(['PR']);
    expect(regrasDoEstado('SC').contingenciaOffline.valor.permitida).toBe(false);
    expect(regrasDoEstado('RS').contingenciaOffline.valor).toEqual({
      permitida: true,
      transmitirEmHoras: 24,
    });
    // CSC pelo serviço da SEFAZ só onde a tabela tem o CscNFCe.
    expect(regrasDoEstado('AM').csc.valor.porServico).toBe(true);
    expect(regrasDoEstado('SP').csc.valor.porServico).toBe(false);
  });

  it('endereços da SVRS que a pesquisa conferiu', () => {
    const svrs = (ambiente: 'homologacao' | 'producao') =>
      enderecoSefaz({ uf: 'RJ', modelo: '65', ambiente, servico: 'NfeAutorizacao' })!.url;
    expect(svrs('producao')).toBe(
      'https://nfce.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
    );
    expect(svrs('homologacao')).toBe(
      'https://nfce-homologacao.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
    );
  });

  it('o resumo do Super Admin conta o que falta conferir e diz de onde vieram os endereços', () => {
    const r = resumoDosEstados();
    expect(r).toHaveLength(27);
    const pr = r.find((e) => e.uf === 'PR')!;
    expect(pr.nome).toBe('Paraná');
    expect(pr.aConferir).toBeGreaterThan(0);
    expect(SEFAZ_FONTE.baixadoEm).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Object.values(SEFAZ_FONTE.arquivos).every((a) => /^[0-9a-f]{64}$/.test(a.sha256))).toBe(
      true,
    );
  });
});
