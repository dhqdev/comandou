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

  it('o Paraná exige o CSRT; os prazos cuidadosos valem no resto', () => {
    expect(regrasDoEstado('PR').csrt.valor).toBe('exigido');
    expect(regrasDoEstado('SP').csrt.valor).toBe('a_conferir');
    expect(regrasDoEstado('SP').cancelarNfceMinutos.valor).toBe(30);
    expect(regrasDoEstado('SP').cancelarNfeHoras.valor).toBe(24);
    // CSC pelo serviço da SEFAZ só onde a tabela tem o CscNFCe.
    expect(regrasDoEstado('AM').csc.valor.porServico).toBe(true);
    expect(regrasDoEstado('SP').csc.valor.porServico).toBe(false);
  });

  it('o resumo do Super Admin conta o que falta conferir e diz de onde vieram os endereços', () => {
    const r = resumoDosEstados();
    expect(r).toHaveLength(27);
    const pr = r.find((e) => e.uf === 'PR')!;
    expect(pr.nome).toBe('Paraná');
    expect(pr.aConferir).toBeLessThan(r.find((e) => e.uf === 'SP')!.aConferir + 1);
    expect(SEFAZ_FONTE.baixadoEm).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Object.values(SEFAZ_FONTE.arquivos).every((a) => /^[0-9a-f]{64}$/.test(a.sha256))).toBe(
      true,
    );
  });
});
