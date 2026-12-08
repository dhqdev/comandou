/**
 * Endereços da SEFAZ de cada estado (NF-e 4.00 e NFC-e), o QR Code e a consulta da NFC-e e a SVC
 * de cada estado. GERADO por `node tools/sefaz-estados/gerar.mjs` a partir dos arquivos do
 * nfephp (sped-nfe). NÃO EDITE À MÃO: o teste refaz a tabela e falha se ela mudou. Para pegar
 * a versão nova: `node tools/sefaz-estados/gerar.mjs --baixar`.
 *
 * As regras de cada estado (prazos, CSC, CSRT, contingência) ficam em `sefaz-estados.ts`.
 */

export type SefazAmbiente = 'homologacao' | 'producao';
export type SefazModelo = '55' | '65';

/** Um serviço SOAP da SEFAZ. */
export interface SefazEndereco {
  url: string;
  operation: string;
  method: string;
  version: string;
}

export type SefazServicos = Partial<Record<string, SefazEndereco>>;

/** De onde veio a tabela: arquivo do nfephp, caminho lá e sha256 do que foi guardado. */
export const SEFAZ_FONTE = {
  origem: 'nfephp-org/sped-nfe',
  baixadoEm: '2026-12-08',
  arquivos: {
    'wsnfe_4.00_mod55.xml': {
      caminho: 'storage/wsnfe_4.00_mod55.xml',
      sha256: 'd9663a588febd320e4d4ac8059fd69845f9e19589f63fe585476eb90b441826f',
    },
    'wsnfe_4.00_mod65.xml': {
      caminho: 'storage/wsnfe_4.00_mod65.xml',
      sha256: 'c0c07b2bdc4824f636a9cd72e6f9052e9b38f412037132c5beaad9b6c20e71b6',
    },
    'autorizadores.json': {
      caminho: 'storage/autorizadores.json',
      sha256: 'ae05d67e99c1cca82fa016844a0c0ebca373f614b45f018c1c08566d1ec94800',
    },
    'uri_consulta_nfce.json': {
      caminho: 'storage/uri_consulta_nfce.json',
      sha256: 'ecaf97d50aa2b1566c9df949eabe7c4589ce919c78a4c5da2d6d6dcc798824b7',
    },
    'Contingency.php': {
      caminho: 'src/Factories/Contingency.php',
      sha256: '3f22a7f8636ab6897bc856e98ebb2bad71190cefc149662d87eefd8c654cd2d1',
    },
  },
} as const;

/** Quem autoriza a nota de cada estado (o próprio estado, SVRS ou SVAN), por modelo. */
export const SEFAZ_AUTORIZADORES: Record<SefazModelo, Record<string, string>> = {
  '55': {
    AC: 'SVRS',
    AL: 'SVRS',
    AM: 'AM',
    AP: 'SVRS',
    BA: 'BA',
    CE: 'SVRS',
    DF: 'SVRS',
    ES: 'SVRS',
    GO: 'GO',
    MA: 'SVAN',
    MG: 'MG',
    MS: 'MS',
    MT: 'MT',
    PA: 'SVRS',
    PB: 'SVRS',
    PE: 'PE',
    PI: 'SVRS',
    PR: 'PR',
    RJ: 'SVRS',
    RN: 'SVRS',
    RO: 'SVRS',
    RR: 'SVRS',
    RS: 'RS',
    SC: 'SVRS',
    SE: 'SVRS',
    SP: 'SP',
    TO: 'SVRS',
  },
  '65': {
    AC: 'SVRS',
    AL: 'SVRS',
    AM: 'AM',
    AP: 'SVRS',
    BA: 'SVRS',
    CE: 'SVRS',
    DF: 'SVRS',
    ES: 'SVRS',
    GO: 'GO',
    MA: 'SVRS',
    MG: 'MG',
    MS: 'MS',
    MT: 'MT',
    PA: 'SVRS',
    PB: 'SVRS',
    PE: 'SVRS',
    PI: 'SVRS',
    PR: 'PR',
    RJ: 'SVRS',
    RN: 'SVRS',
    RO: 'SVRS',
    RR: 'SVRS',
    RS: 'RS',
    SC: 'SVRS',
    SE: 'SVRS',
    SP: 'SP',
    TO: 'SVRS',
  },
};

/** Serviços SOAP de cada autorizador, por modelo e ambiente. */
export const SEFAZ_WEBSERVICES: Record<
  SefazModelo,
  Record<string, Partial<Record<SefazAmbiente, SefazServicos>>>
> = {
  '55': {
    AM: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://homnfe.sefaz.am.gov.br/services2/services/NfeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://homnfe.sefaz.am.gov.br/services2/services/NfeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://homnfe.sefaz.am.gov.br/services2/services/NfeConsulta4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://homnfe.sefaz.am.gov.br/services2/services/NfeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://homnfe.sefaz.am.gov.br/services2/services/NfeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://homnfe.sefaz.am.gov.br/services2/services/RecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.sefaz.am.gov.br/services2/services/NfeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.sefaz.am.gov.br/services2/services/NfeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.sefaz.am.gov.br/services2/services/NfeConsulta4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.sefaz.am.gov.br/services2/services/NfeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.sefaz.am.gov.br/services2/services/NfeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.sefaz.am.gov.br/services2/services/RecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
    },
    AN: {
      homologacao: {
        RecepcaoEvento: {
          url: 'https://hom1.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeDistribuicaoDFe: {
          url: 'https://hom1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
          operation: 'NFeDistribuicaoDFe',
          method: 'nfeDistDFeInteresse',
          version: '1.01',
        },
        NfeConsultaDest: {
          url: 'https://hom.nfe.fazenda.gov.br/NFeConsultaDest/NFeConsultaDest.asmx',
          operation: 'NfeConsultaDest',
          method: 'nfeConsultaNFDest',
          version: '1.01',
        },
        NfeDownloadNF: {
          url: 'https://hom.nfe.fazenda.gov.br/NfeDownloadNF/NfeDownloadNF.asmx',
          operation: 'NfeDownloadNF',
          method: 'nfeDownloadNF',
          version: '4.00',
        },
        RecepcaoEPEC: {
          url: 'https://hom.nfe.fazenda.gov.br/RecepcaoEvento/RecepcaoEvento.asmx',
          operation: 'RecepcaoEvento',
          method: 'nfeRecepcaoEvento',
          version: '4.00',
        },
      },
      producao: {
        RecepcaoEvento: {
          url: 'https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeDistribuicaoDFe: {
          url: 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
          operation: 'NFeDistribuicaoDFe',
          method: 'nfeDistDFeInteresse',
          version: '1.01',
        },
        NfeConsultaDest: {
          url: 'https://www.nfe.fazenda.gov.br/NFeConsultaDest/NFeConsultaDest.asmx',
          operation: 'NfeConsultaDest',
          method: 'nfeConsultaNFDest',
          version: '1.01',
        },
        NfeDownloadNF: {
          url: 'https://www.nfe.fazenda.gov.br/NfeDownloadNF/NfeDownloadNF.asmx',
          operation: 'NfeDownloadNF',
          method: 'nfeDownloadNF',
          version: '4.00',
        },
        RecepcaoEPEC: {
          url: 'https://www.nfe.fazenda.gov.br/RecepcaoEvento/RecepcaoEvento.asmx',
          operation: 'RecepcaoEvento',
          method: 'nfeRecepcaoEvento',
          version: '4.00',
        },
      },
    },
    BA: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://hnfe.sefaz.ba.gov.br/webservices/NFeStatusServico4/NFeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://hnfe.sefaz.ba.gov.br/webservices/NFeAutorizacao4/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://hnfe.sefaz.ba.gov.br/webservices/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://hnfe.sefaz.ba.gov.br/webservices/NFeInutilizacao4/NFeInutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://hnfe.sefaz.ba.gov.br/webservices/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://hnfe.sefaz.ba.gov.br/webservices/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://hnfe.sefaz.ba.gov.br/webservices/CadConsultaCadastro4/CadConsultaCadastro4.asmx',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro',
          version: '2.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.sefaz.ba.gov.br/webservices/NFeStatusServico4/NFeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.sefaz.ba.gov.br/webservices/NFeAutorizacao4/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.sefaz.ba.gov.br/webservices/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.sefaz.ba.gov.br/webservices/NFeInutilizacao4/NFeInutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.sefaz.ba.gov.br/webservices/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.sefaz.ba.gov.br/webservices/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://nfe.sefaz.ba.gov.br/webservices/CadConsultaCadastro4/CadConsultaCadastro4.asmx',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro',
          version: '2.00',
        },
      },
    },
    GO: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro',
          version: '2.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro',
          version: '2.00',
        },
      },
    },
    MG: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://hnfe.fazenda.mg.gov.br/nfe2/services/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro4',
          version: '2.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.fazenda.mg.gov.br/nfe2/services/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.fazenda.mg.gov.br/nfe2/services/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.fazenda.mg.gov.br/nfe2/services/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.fazenda.mg.gov.br/nfe2/services/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.fazenda.mg.gov.br/nfe2/services/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.fazenda.mg.gov.br/nfe2/services/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://nfe.fazenda.mg.gov.br/nfe2/services/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro4',
          version: '2.00',
        },
      },
    },
    MS: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://hom.nfe.sefaz.ms.gov.br/ws/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://hom.nfe.sefaz.ms.gov.br/ws/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://hom.nfe.sefaz.ms.gov.br/ws/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://hom.nfe.sefaz.ms.gov.br/ws/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://hom.nfe.sefaz.ms.gov.br/ws/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://hom.nfe.sefaz.ms.gov.br/ws/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://hom.nfe.sefaz.ms.gov.br/ws/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro',
          version: '2.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.sefaz.ms.gov.br/ws/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.sefaz.ms.gov.br/ws/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.sefaz.ms.gov.br/ws/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.sefaz.ms.gov.br/ws/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.sefaz.ms.gov.br/ws/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.sefaz.ms.gov.br/ws/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://nfe.sefaz.ms.gov.br/ws/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro',
          version: '2.00',
        },
      },
    },
    MT: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfews/v2/services/NfeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfews/v2/services/NfeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfews/v2/services/NfeConsulta4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfews/v2/services/NfeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfews/v2/services/NfeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfews/v2/services/RecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfews/v2/services/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro',
          version: '2.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.sefaz.mt.gov.br/nfews/v2/services/NfeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.sefaz.mt.gov.br/nfews/v2/services/NfeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.sefaz.mt.gov.br/nfews/v2/services/NfeConsulta4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.sefaz.mt.gov.br/nfews/v2/services/NfeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.sefaz.mt.gov.br/nfews/v2/services/NfeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.sefaz.mt.gov.br/nfews/v2/services/RecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://nfe.sefaz.mt.gov.br/nfews/v2/services/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro',
          version: '2.00',
        },
      },
    },
    PE: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro4',
          version: '2.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://nfe.sefaz.pe.gov.br/nfe-service/services/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro4',
          version: '2.00',
        },
      },
    },
    PR: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacao',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://homologacao.nfe.sefa.pr.gov.br/nfe/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro4',
          version: '2.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.sefa.pr.gov.br/nfe/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.sefa.pr.gov.br/nfe/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.sefa.pr.gov.br/nfe/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.sefa.pr.gov.br/nfe/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.sefa.pr.gov.br/nfe/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacao',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.sefa.pr.gov.br/nfe/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://nfe.sefa.pr.gov.br/nfe/CadConsultaCadastro4',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro4',
          version: '2.00',
        },
      },
    },
    RS: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://nfe-homologacao.sefazrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe-homologacao.sefazrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe-homologacao.sefazrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe-homologacao.sefazrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe-homologacao.sefazrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe-homologacao.sefazrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://cad.svrs.rs.gov.br/ws/cadconsultacadastro/cadconsultacadastro4.asmx',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro4',
          version: '2.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.sefazrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.sefazrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.sefazrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.sefazrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.sefazrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.sefazrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://cad.svrs.rs.gov.br/ws/cadconsultacadastro/cadconsultacadastro4.asmx',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro4',
          version: '2.00',
        },
      },
    },
    SP: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://homologacao.nfe.fazenda.sp.gov.br/ws/nfestatusservico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://homologacao.nfe.fazenda.sp.gov.br/ws/nfeautorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://homologacao.nfe.fazenda.sp.gov.br/ws/nfeconsultaprotocolo4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://homologacao.nfe.fazenda.sp.gov.br/ws/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://homologacao.nfe.fazenda.sp.gov.br/ws/nferetautorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://homologacao.nfe.fazenda.sp.gov.br/ws/nferecepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://homologacao.nfe.fazenda.sp.gov.br/ws/cadconsultacadastro4.asmx',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro',
          version: '2.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.fazenda.sp.gov.br/ws/nfestatusservico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.fazenda.sp.gov.br/ws/nfeautorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.fazenda.sp.gov.br/ws/nfeconsultaprotocolo4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.fazenda.sp.gov.br/ws/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.fazenda.sp.gov.br/ws/nferetautorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.fazenda.sp.gov.br/ws/nferecepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://nfe.fazenda.sp.gov.br/ws/cadconsultacadastro4.asmx',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro',
          version: '2.00',
        },
      },
    },
    SVAN: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeStatusServico4/NFeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeAutorizacao4/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeInutilizacao4/NFeInutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeStatusServico4/NFeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeAutorizacao4/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeInutilizacao4/NFeInutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
    },
    SVRS: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://cad-homologacao.svrs.rs.gov.br/ws/cadconsultacadastro/cadconsultacadastro4.asmx',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro4',
          version: '2.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.svrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.svrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.svrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.svrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.svrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://cad.svrs.rs.gov.br/ws/cadconsultacadastro/cadconsultacadastro4.asmx',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro4',
          version: '2.00',
        },
      },
    },
    SVCAN: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeStatusServico4/NFeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeAutorizacao4/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeInutilizacao4/NFeInutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://hom.sefazvirtual.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeStatusServico4/NFeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeAutorizacao4/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeInutilizacao4/NFeInutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://www.sefazvirtual.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
    },
    SVCRS: {
      homologacao: {
        NfeStatusServico: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe-homologacao.svrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
      producao: {
        NfeStatusServico: {
          url: 'https://nfe.svrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        NfeAutorizacao: {
          url: 'https://nfe.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.svrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.svrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.svrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.svrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        NfeConsultaCadastro: {
          url: 'https://cad.svrs.rs.gov.br/ws/cadconsultacadastro/cadconsultacadastro4.asmx',
          operation: 'CadConsultaCadastro4',
          method: 'consultaCadastro4',
          version: '2.00',
        },
      },
    },
  },
  '65': {
    AM: {
      homologacao: {
        NfeAutorizacao: {
          url: 'https://homnfce.sefaz.am.gov.br/nfce-services/services/NfeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://homnfce.sefaz.am.gov.br/nfce-services/services/NfeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://homnfce.sefaz.am.gov.br/nfce-services/services/NfeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://homnfce.sefaz.am.gov.br/nfce-services/services/NfeConsulta4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://homnfce.sefaz.am.gov.br/nfce-services/services/NfeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://homnfce.sefaz.am.gov.br/nfce-services/services/RecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        CscNFCe: {
          url: 'https://homnfce.sefaz.am.gov.br/nfce-services/services/CscNFCe',
          operation: 'CscNFCe',
          method: 'admCscNFCe',
          version: '1.00',
        },
      },
      producao: {
        NfeAutorizacao: {
          url: 'https://nfce.sefaz.am.gov.br/nfce-services/services/NfeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfce.sefaz.am.gov.br/nfce-services/services/NfeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfce.sefaz.am.gov.br/nfce-services/services/NfeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfce.sefaz.am.gov.br/nfce-services/services/NfeConsulta4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://nfce.sefaz.am.gov.br/nfce-services/services/NfeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfce.sefaz.am.gov.br/nfce-services/services/RecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        CscNFCe: {
          url: 'https://nfce.sefaz.am.gov.br/nfce-services/services/CscNFCe',
          operation: 'CscNFCe',
          method: 'admCscNFCe',
          version: '1.00',
        },
      },
    },
    GO: {
      homologacao: {
        NfeAutorizacao: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        CscNFCe: {
          url: 'https://homolog.sefaz.go.gov.br/nfe/services/v2/CscNFCe',
          operation: 'CscNFCe',
          method: 'admCscNFCe',
          version: '1.00',
        },
      },
      producao: {
        NfeAutorizacao: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        CscNFCe: {
          url: 'https://nfe.sefaz.go.gov.br/nfe/services/v2/CscNFCe',
          operation: 'CscNFCe',
          method: 'admCscNFCe',
          version: '1.00',
        },
      },
    },
    MG: {
      homologacao: {
        NfeAutorizacao: {
          url: 'https://hnfce.fazenda.mg.gov.br/nfce/services/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://hnfce.fazenda.mg.gov.br/nfce/services/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://hnfce.fazenda.mg.gov.br/nfce/services/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://hnfce.fazenda.mg.gov.br/nfce/services/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://hnfce.fazenda.mg.gov.br/nfce/services/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://hnfce.fazenda.mg.gov.br/nfce/services/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
      producao: {
        NfeAutorizacao: {
          url: 'https://nfce.fazenda.mg.gov.br/nfce/services/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfce.fazenda.mg.gov.br/nfce/services/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfce.fazenda.mg.gov.br/nfce/services/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfce.fazenda.mg.gov.br/nfce/services/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://nfce.fazenda.mg.gov.br/nfce/services/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfce.fazenda.mg.gov.br/nfce/services/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
    },
    MT: {
      homologacao: {
        NfeAutorizacao: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfcews/services/NfeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfcews/services/NfeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfcews/services/NfeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfcews/services/NfeConsulta4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfcews/services/NfeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://homologacao.sefaz.mt.gov.br/nfcews/services/RecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
      producao: {
        NfeAutorizacao: {
          url: 'https://nfce.sefaz.mt.gov.br/nfcews/services/NfeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfce.sefaz.mt.gov.br/nfcews/services/NfeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfce.sefaz.mt.gov.br/nfcews/services/NfeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfce.sefaz.mt.gov.br/nfcews/services/NfeConsulta4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://nfce.sefaz.mt.gov.br/nfcews/services/NfeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfce.sefaz.mt.gov.br/nfcews/services/RecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
    },
    MS: {
      homologacao: {
        NfeAutorizacao: {
          url: 'https://hom.nfce.sefaz.ms.gov.br/ws/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://hom.nfce.sefaz.ms.gov.br/ws/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://hom.nfce.sefaz.ms.gov.br/ws/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://hom.nfce.sefaz.ms.gov.br/ws/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://hom.nfce.sefaz.ms.gov.br/ws/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://hom.nfce.sefaz.ms.gov.br/ws/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
      producao: {
        NfeAutorizacao: {
          url: 'https://nfce.sefaz.ms.gov.br/ws/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfce.sefaz.ms.gov.br/ws/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfce.sefaz.ms.gov.br/ws/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfce.sefaz.ms.gov.br/ws/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://nfce.sefaz.ms.gov.br/ws/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfce.sefaz.ms.gov.br/ws/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
    },
    PR: {
      homologacao: {
        NfeAutorizacao: {
          url: 'https://homologacao.nfce.sefa.pr.gov.br/nfce/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://homologacao.nfce.sefa.pr.gov.br/nfce/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://homologacao.nfce.sefa.pr.gov.br/nfce/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://homologacao.nfce.sefa.pr.gov.br/nfce/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://homologacao.nfce.sefa.pr.gov.br/nfce/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://homologacao.nfce.sefa.pr.gov.br/nfce/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
      producao: {
        NfeAutorizacao: {
          url: 'https://nfce.sefa.pr.gov.br/nfce/NFeAutorizacao4',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfce.sefa.pr.gov.br/nfce/NFeRetAutorizacao4',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacao',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfce.sefa.pr.gov.br/nfce/NFeInutilizacao4',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfce.sefa.pr.gov.br/nfce/NFeConsultaProtocolo4',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://nfce.sefa.pr.gov.br/nfce/NFeStatusServico4',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfce.sefa.pr.gov.br/nfce/NFeRecepcaoEvento4',
          operation: 'NFeRecepcaoEvento',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
    },
    RS: {
      homologacao: {
        NfeAutorizacao: {
          url: 'https://nfce-homologacao.sefazrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfce-homologacao.sefazrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfce-homologacao.sefazrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfce-homologacao.sefazrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://nfce-homologacao.sefazrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfce-homologacao.sefazrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
      producao: {
        NfeAutorizacao: {
          url: 'https://nfce.sefazrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfce.sefazrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfce.sefazrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfce.sefazrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://nfce.sefazrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfce.sefazrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
    },
    SP: {
      homologacao: {
        NfeAutorizacao: {
          url: 'https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeInutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeConsultaProtocolo4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeRecepcaoEvento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        RecepcaoEPEC: {
          url: 'https://homologacao.nfce.epec.fazenda.sp.gov.br/EPECws/RecepcaoEPEC.asmx',
          operation: 'RecepcaoEvento',
          method: 'nfeRecepcaoEvento',
          version: '4.00',
        },
        EPECStatusServico: {
          url: 'https://homologacao.nfce.epec.fazenda.sp.gov.br/EPECws/EPECStatusServico.asmx',
          operation: 'NfeStatusServico2',
          method: 'nfeStatusServicoNF2',
          version: '4.00',
        },
      },
      producao: {
        NfeAutorizacao: {
          url: 'https://nfce.fazenda.sp.gov.br/ws/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfce.fazenda.sp.gov.br/ws/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfce.fazenda.sp.gov.br/ws/NFeInutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfce.fazenda.sp.gov.br/ws/NFeConsultaProtocolo4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://nfce.fazenda.sp.gov.br/ws/NFeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfce.fazenda.sp.gov.br/ws/NFeRecepcaoEvento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        RecepcaoEPEC: {
          url: 'https://nfce.epec.fazenda.sp.gov.br/EPECws/RecepcaoEPEC.asmx',
          operation: 'RecepcaoEvento',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
        EPECStatusServico: {
          url: 'https://nfce.epec.fazenda.sp.gov.br/EPECws/EPECStatusServico.asmx',
          operation: 'NfeStatusServico2',
          method: 'nfeStatusServicoNF2',
          version: '4.00',
        },
      },
    },
    SVRS: {
      homologacao: {
        NfeAutorizacao: {
          url: 'https://nfce-homologacao.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfce-homologacao.svrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfce-homologacao.svrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfce-homologacao.svrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://nfce-homologacao.svrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfce-homologacao.svrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
      producao: {
        NfeAutorizacao: {
          url: 'https://nfce.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx',
          operation: 'NFeAutorizacao4',
          method: 'nfeAutorizacaoLote',
          version: '4.00',
        },
        NfeRetAutorizacao: {
          url: 'https://nfce.svrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx',
          operation: 'NFeRetAutorizacao4',
          method: 'nfeRetAutorizacaoLote',
          version: '4.00',
        },
        NfeInutilizacao: {
          url: 'https://nfce.svrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx',
          operation: 'NFeInutilizacao4',
          method: 'nfeInutilizacaoNF',
          version: '4.00',
        },
        NfeConsultaProtocolo: {
          url: 'https://nfce.svrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx',
          operation: 'NFeConsultaProtocolo4',
          method: 'nfeConsultaNF',
          version: '4.00',
        },
        NfeStatusServico: {
          url: 'https://nfce.svrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
          operation: 'NFeStatusServico4',
          method: 'nfeStatusServicoNF',
          version: '4.00',
        },
        RecepcaoEvento: {
          url: 'https://nfce.svrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx',
          operation: 'NFeRecepcaoEvento4',
          method: 'nfeRecepcaoEvento',
          version: '1.00',
        },
      },
    },
  },
};

/** Endereço do QR Code da NFC-e (vai no `qrCode`) e a versão que o estado usa em cada ambiente. */
export const NFCE_QR: Record<string, Record<SefazAmbiente, { url: string; versao: number }>> = {
  AC: {
    homologacao: {
      url: 'http://www.hml.sefaznet.ac.gov.br/nfce/qrcode',
      versao: 3,
    },
    producao: {
      url: 'http://www.sefaznet.ac.gov.br/nfce/qrcode',
      versao: 2,
    },
  },
  AL: {
    homologacao: {
      url: 'http://nfce.sefaz.al.gov.br/QRCode/consultarNFCe.jsp',
      versao: 3,
    },
    producao: {
      url: 'http://nfce.sefaz.al.gov.br/QRCode/consultarNFCe.jsp',
      versao: 2,
    },
  },
  AM: {
    homologacao: {
      url: 'https://sistemas.sefaz.am.gov.br/nfceweb-hom/consultarNFCe.jsp',
      versao: 3,
    },
    producao: {
      url: 'https://sistemas.sefaz.am.gov.br/nfceweb/consultarNFCe.jsp',
      versao: 2,
    },
  },
  AP: {
    homologacao: {
      url: 'https://www.sefaz.ap.gov.br/nfcehml/nfce.php',
      versao: 3,
    },
    producao: {
      url: 'https://www.sefaz.ap.gov.br/nfce/nfcep.php',
      versao: 2,
    },
  },
  BA: {
    homologacao: {
      url: 'http://hnfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx',
      versao: 3,
    },
    producao: {
      url: 'http://nfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx',
      versao: 2,
    },
  },
  CE: {
    homologacao: {
      url: 'http://nfceh.sefaz.ce.gov.br/pages/ShowNFCe.html',
      versao: 3,
    },
    producao: {
      url: 'http://nfce.sefaz.ce.gov.br/pages/ShowNFCe.html',
      versao: 2,
    },
  },
  DF: {
    homologacao: {
      url: 'http://dec.fazenda.df.gov.br/ConsultarNFCe.aspx',
      versao: 3,
    },
    producao: {
      url: 'http://www.fazenda.df.gov.br/nfce/qrcode',
      versao: 2,
    },
  },
  ES: {
    homologacao: {
      url: 'http://homologacao.sefaz.es.gov.br/ConsultaNFCe/qrcode.aspx',
      versao: 3,
    },
    producao: {
      url: 'http://app.sefaz.es.gov.br/ConsultaNFCe/qrcode.aspx',
      versao: 2,
    },
  },
  GO: {
    homologacao: {
      url: 'https://nfewebhomolog.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe',
      versao: 3,
    },
    producao: {
      url: 'https://nfeweb.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe',
      versao: 2,
    },
  },
  MA: {
    homologacao: {
      url: 'http://www.hom.nfce.sefaz.ma.gov.br/portal/consultarNFCe.jsp',
      versao: 3,
    },
    producao: {
      url: 'http://www.nfce.sefaz.ma.gov.br/portal/consultarNFCe.jsp',
      versao: 2,
    },
  },
  MG: {
    homologacao: {
      url: 'https://portalsped.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml',
      versao: 3,
    },
    producao: {
      url: 'https://portalsped.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml',
      versao: 2,
    },
  },
  MS: {
    homologacao: {
      url: 'http://www.dfe.ms.gov.br/nfce/qrcode',
      versao: 3,
    },
    producao: {
      url: 'http://www.dfe.ms.gov.br/nfce/qrcode',
      versao: 2,
    },
  },
  MT: {
    homologacao: {
      url: 'http://homologacao.sefaz.mt.gov.br/nfce/consultanfce',
      versao: 3,
    },
    producao: {
      url: 'http://www.sefaz.mt.gov.br/nfce/consultanfce',
      versao: 2,
    },
  },
  PA: {
    homologacao: {
      url: 'https://appnfc.sefa.pa.gov.br/portal-homologacao/view/consultas/nfce/nfceForm.seam',
      versao: 3,
    },
    producao: {
      url: 'https://appnfc.sefa.pa.gov.br/portal/view/consultas/nfce/nfceForm.seam',
      versao: 2,
    },
  },
  PB: {
    homologacao: {
      url: 'http://www.sefaz.pb.gov.br/nfcehom',
      versao: 3,
    },
    producao: {
      url: 'http://www.sefaz.pb.gov.br/nfce',
      versao: 2,
    },
  },
  PE: {
    homologacao: {
      url: 'http://nfcehomolog.sefaz.pe.gov.br/nfce/consulta',
      versao: 3,
    },
    producao: {
      url: 'http://nfce.sefaz.pe.gov.br/nfce/consulta',
      versao: 2,
    },
  },
  PI: {
    homologacao: {
      url: 'http://www.sefaz.pi.gov.br/nfce/qrcode',
      versao: 3,
    },
    producao: {
      url: 'http://www.sefaz.pi.gov.br/nfce/qrcode',
      versao: 2,
    },
  },
  PR: {
    homologacao: {
      url: 'http://www.fazenda.pr.gov.br/nfce/qrcode',
      versao: 3,
    },
    producao: {
      url: 'http://www.fazenda.pr.gov.br/nfce/qrcode',
      versao: 2,
    },
  },
  RJ: {
    homologacao: {
      url: 'http://www4.fazenda.rj.gov.br/consultaNFCe/QRCode',
      versao: 3,
    },
    producao: {
      url: 'https://consultadfe.fazenda.rj.gov.br/consultaNFCe/QRCode',
      versao: 2,
    },
  },
  RN: {
    homologacao: {
      url: 'http://hom.nfce.set.rn.gov.br/consultarNFCe.aspx',
      versao: 3,
    },
    producao: {
      url: 'http://nfce.set.rn.gov.br/consultarNFCe.aspx',
      versao: 2,
    },
  },
  RO: {
    homologacao: {
      url: 'http://www.nfce.sefin.ro.gov.br/consultanfce/consulta.jsp',
      versao: 3,
    },
    producao: {
      url: 'http://www.nfce.sefin.ro.gov.br/consultanfce/consulta.jsp',
      versao: 2,
    },
  },
  RR: {
    homologacao: {
      url: 'http://200.174.88.103:8080/nfce/servlet/qrcode',
      versao: 3,
    },
    producao: {
      url: 'https://www.sefaz.rr.gov.br/servlet/qrcode',
      versao: 2,
    },
  },
  RS: {
    homologacao: {
      url: 'https://www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx',
      versao: 3,
    },
    producao: {
      url: 'https://www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx',
      versao: 2,
    },
  },
  SC: {
    homologacao: {
      url: 'https://hom.sat.sef.sc.gov.br/nfce/consulta',
      versao: 3,
    },
    producao: {
      url: 'https://sat.sef.sc.gov.br/nfce/consulta',
      versao: 2,
    },
  },
  SE: {
    homologacao: {
      url: 'http://www.hom.nfe.se.gov.br/nfce/qrcode',
      versao: 3,
    },
    producao: {
      url: 'http://www.nfce.se.gov.br/nfce/qrcode',
      versao: 2,
    },
  },
  SP: {
    homologacao: {
      url: 'https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode',
      versao: 3,
    },
    producao: {
      url: 'https://www.nfce.fazenda.sp.gov.br/qrcode',
      versao: 2,
    },
  },
  TO: {
    homologacao: {
      url: 'http://homologacao.sefaz.to.gov.br/nfce/qrcode',
      versao: 3,
    },
    producao: {
      url: 'http://www.sefaz.to.gov.br/nfce/qrcode',
      versao: 2,
    },
  },
};

/** Endereço de consulta pela chave (vai no `urlChave` e no cupom). */
export const NFCE_URL_CHAVE: Record<string, Record<SefazAmbiente, string>> = {
  AC: {
    homologacao: 'www.sefaznet.ac.gov.br/nfce/consulta',
    producao: 'www.sefaznet.ac.gov.br/nfce/consulta',
  },
  AL: {
    homologacao: 'www.sefaz.al.gov.br/nfce/consulta',
    producao: 'www.sefaz.al.gov.br/nfce/consulta',
  },
  AM: {
    homologacao: 'www.sefaz.am.gov.br/nfce/consulta',
    producao: 'www.sefaz.am.gov.br/nfce/consulta',
  },
  AP: {
    homologacao: 'www.sefaz.ap.gov.br/nfce/consulta',
    producao: 'www.sefaz.ap.gov.br/nfce/consulta',
  },
  BA: {
    homologacao: 'http://hinternet.sefaz.ba.gov.br/nfce/consulta',
    producao: 'http://www.sefaz.ba.gov.br/nfce/consulta',
  },
  CE: {
    homologacao: 'www.sefaz.ce.gov.br/nfce/consulta',
    producao: 'www.sefaz.ce.gov.br/nfce/consulta',
  },
  DF: {
    homologacao: 'www.fazenda.df.gov.br/nfce/consulta',
    producao: 'www.fazenda.df.gov.br/nfce/consulta',
  },
  ES: {
    homologacao: 'www.sefaz.es.gov.br/nfce/consulta',
    producao: 'www.sefaz.es.gov.br/nfce/consulta',
  },
  GO: {
    homologacao: 'www.nfce.go.gov.br/post/ver/214413/consulta-nfc-e-homologacao',
    producao: 'www.sefaz.go.gov.br/nfce/consulta',
  },
  MA: {
    homologacao: 'www.sefaz.ma.gov.br/nfce/consulta',
    producao: 'www.sefaz.ma.gov.br/nfce/consulta',
  },
  MG: {
    homologacao: 'https://hportalsped.fazenda.mg.gov.br/portalnfce',
    producao: 'https://portalsped.fazenda.mg.gov.br/portalnfce',
  },
  MS: {
    homologacao: 'http://www.dfe.ms.gov.br/nfce/consulta',
    producao: 'http://www.dfe.ms.gov.br/nfce/consulta',
  },
  MT: {
    homologacao: 'http://homologacao.sefaz.mt.gov.br/nfce/consultanfce',
    producao: 'http://www.sefaz.mt.gov.br/nfce/consultanfce',
  },
  PA: {
    homologacao: 'www.sefa.pa.gov.br/nfce/consulta',
    producao: 'www.sefa.pa.gov.br/nfce/consulta',
  },
  PB: {
    homologacao: 'www.sefaz.pb.gov.br/nfcehom',
    producao: 'www.sefaz.pb.gov.br/nfce/consulta',
  },
  PE: {
    homologacao: 'nfce.sefaz.pe.gov.br/nfce/consulta',
    producao: 'nfce.sefaz.pe.gov.br/nfce/consulta',
  },
  PI: {
    homologacao: 'www.sefaz.pi.gov.br/nfce/consulta',
    producao: 'www.sefaz.pi.gov.br/nfce/consulta',
  },
  PR: {
    homologacao: 'http://www.fazenda.pr.gov.br/nfce/consulta',
    producao: 'http://www.fazenda.pr.gov.br/nfce/consulta',
  },
  RJ: {
    homologacao: 'www.fazenda.rj.gov.br/nfce/consulta',
    producao: 'www.fazenda.rj.gov.br/nfce/consulta',
  },
  RN: {
    homologacao: 'www.set.rn.gov.br/nfce/consulta',
    producao: 'www.set.rn.gov.br/nfce/consulta',
  },
  RO: {
    homologacao: 'www.sefin.ro.gov.br/nfce/consulta',
    producao: 'www.sefin.ro.gov.br/nfce/consulta',
  },
  RR: {
    homologacao: 'www.sefaz.rr.gov.br/nfce/consulta',
    producao: 'www.sefaz.rr.gov.br/nfce/consulta',
  },
  RS: {
    homologacao: 'www.sefaz.rs.gov.br/nfce/consulta',
    producao: 'www.sefaz.rs.gov.br/nfce/consulta',
  },
  SC: {
    homologacao: 'https://hom.sat.sef.sc.gov.br/nfce/consulta',
    producao: 'https://sat.sef.sc.gov.br/nfce/consulta',
  },
  SE: {
    homologacao: 'http://www.hom.nfe.se.gov.br/nfce/consulta',
    producao: 'http://www.nfce.se.gov.br/nfce/consulta',
  },
  SP: {
    homologacao: 'https://www.homologacao.nfce.fazenda.sp.gov.br/NFCeConsultaPublica',
    producao: 'https://www.nfce.fazenda.sp.gov.br/NFCeConsultaPublica',
  },
  TO: {
    homologacao: 'http://homologacao.sefaz.to.gov.br/nfce/consulta.jsf',
    producao: 'www.sefaz.to.gov.br/nfce/consulta',
  },
};

/** SVC (contingência da NF-e modelo 55) de cada estado. A NFC-e não usa SVC. */
export const SEFAZ_SVC: Record<string, 'SVCAN' | 'SVCRS'> = {
  AC: 'SVCAN',
  AL: 'SVCAN',
  AM: 'SVCRS',
  AP: 'SVCAN',
  BA: 'SVCRS',
  CE: 'SVCAN',
  DF: 'SVCAN',
  ES: 'SVCAN',
  GO: 'SVCRS',
  MA: 'SVCRS',
  MG: 'SVCAN',
  MS: 'SVCRS',
  MT: 'SVCRS',
  PA: 'SVCAN',
  PB: 'SVCAN',
  PE: 'SVCRS',
  PI: 'SVCAN',
  PR: 'SVCRS',
  RJ: 'SVCAN',
  RN: 'SVCAN',
  RO: 'SVCAN',
  RR: 'SVCAN',
  RS: 'SVCAN',
  SC: 'SVCAN',
  SE: 'SVCAN',
  SP: 'SVCAN',
  TO: 'SVCAN',
};
