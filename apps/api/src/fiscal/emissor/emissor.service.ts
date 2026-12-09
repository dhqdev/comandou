import { readFileSync } from 'node:fs';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { normalizeAccessKey, normalizeDocument } from '@comandou/shared';
import { RELEASES } from '@comandou/shared/releases';
import {
  enderecoSefaz,
  isUf,
  qrCodeNfce,
  regrasDoEstado,
  SEFAZ_WEBSERVICES,
  UF_IBGE,
  type SefazAmbiente,
  type SefazServico,
  type Uf,
  urlChaveNfce,
} from '@comandou/shared/sefaz';
import { open } from '../../common/secret-box';
import { one, q } from '../../common/sql';
import { ENV, type Env } from '../../config/env';
import { DatabaseService, type Tx } from '../../database/database.service';
import { CepService } from '../../store/cep.service';
import type { FocusResponse } from '../focus.client';
import { abrirPfx, type Certificado, CertificadoInvalido } from './assinatura';
import { lerChave, sortearCnf } from './chave';
import {
  CSTAT_PARADA,
  contingenciaPara,
  dadosContingencia,
  decidirSemResposta,
  type ModoContingencia,
  resolverOriginal,
  type TpEmis,
} from './contingencia';
import {
  distDFeInt,
  lerDistribuicao,
  MANIFESTACAO,
  MANIFESTACAO_OK,
  manifestacaoAssinada,
  type RetornoDistribuicao,
  type TipoManifestacao,
} from './distribuicao';
import { dataHoraSefaz, digitos, fusoDaUf } from './formatos';
import {
  devolverNumero,
  guardarXml,
  lerVersoes,
  lerXml,
  type Modelo,
  numeroFicaLivre,
  proximoNumero,
  SERIE_PROPRIA,
} from './guarda';
import {
  consSitNFe,
  consStatServ,
  envEvento,
  eventoAssinado,
  EventoInvalido,
  inutNFe,
  procEventoNFe,
  procInutNFe,
  TP_EVENTO,
} from './mensagens';
import { enviNFe, idLoteAgora, nfeProc, type NotaAssinada, notaAssinada } from './nfe';
import {
  type EmitenteXml,
  nfceDeEntrega,
  NotaInvalida,
  type NotaXmlInput,
  SIMPLES_RTC_PADRAO,
} from './nfe-xml';
import {
  lerAutorizacao,
  lerConsulta,
  lerEvento,
  lerInutilizacao,
  lerStatus,
  type Protocolo,
  type RetornoConsulta,
  type RetornoStatus,
  versaoAutorizada,
} from './retorno';
import { type ConfigVisivel, listaDePendencias, pendenciasDoEmissor } from './pendencias';
import { icpBrasilCa } from './icp-brasil';
import { EmissorDaPlataforma } from './plataforma';
import { type CscGuardado, SEGREDO } from './segredos';
import { SoapFault } from './soap';
import {
  SefazForaDoAr,
  SefazSemResposta,
  SefazServicoDesativado,
  TransporteHttps,
  type TransporteSefaz,
} from './transporte';

/**
 * Emissor fiscal próprio: o Comandou fala direto com a SEFAZ, no lugar da Focus NFe.
 *
 * Responde no mesmo formato da Focus (`FocusResponse`) para o `FiscalService` reaproveitar tudo
 * o que já existe: a fila, o `apply` (situação, auditoria, cupom, e-mail), a contingência e as
 * telas. Regras de cada passo:
 *
 * - Número e chave são gravados (com o XML assinado) ANTES de enviar, na mesma transação que pega
 *   o número. Série própria (2), para nunca repetir número da Focus. Dois trabalhos da mesma nota
 *   ao mesmo tempo não pegam dois números: a gravação só vale se a chave ainda for a que o
 *   trabalho leu.
 * - Sem resposta depois de enviar: consulta pela chave antes de qualquer reenvio. Se a consulta
 *   também falhar, a venda sai em contingência com OUTRO número e a chave fica "a conferir"
 *   (`fiscal_key_checks`), resolvida quando a SEFAZ voltar.
 * - SEFAZ fora (a nota não chegou): a NFC-e sai em contingência off-line (tpEmis 9) com o mesmo
 *   número; a NF-e vai para a SVC do estado.
 * - 656 (consumo indevido): nada sai daquele restaurante por uma hora.
 *
 * Segredos (certificado, senha, CSC) são abertos só na memória, na hora de assinar, e nunca vão
 * para log, auditoria ou resposta.
 */

/** O restaurante não tem o que o emissor precisa (a mensagem diz o que falta, para a tela). */
export class EmissorNaoConfigurado extends Error {}
/** Não deu para falar com a SEFAZ agora (cancelamento, carta de correção): tente de novo. */
export class EmissorIndisponivel extends Error {}
/** Outro trabalho já pegou esta nota (número e chave mudaram no meio). */
class OutroEnvio extends Error {}

/** O que o `FiscalService` faz com o envio. */
export type ResultadoEnvio =
  /** A SEFAZ respondeu (ou a nota saiu em contingência): aplicar como a resposta da Focus. */
  | { tipo: 'resposta'; res: FocusResponse }
  /** Saiu e não houve resposta: fica "processando" e a consulta pela chave decide. */
  | { tipo: 'consultar'; mensagem: string }
  /** Não saiu: tentar de novo daqui a `ms` (SEFAZ fora sem contingência, 656). */
  | { tipo: 'esperar'; mensagem: string; ms: number }
  /** Falta configuração (certificado, cadastro): a nota fica com erro até corrigir. */
  | { tipo: 'erro'; mensagem: string }
  /** Nada a fazer (a nota já não está pendente ou outro trabalho está com ela). */
  | { tipo: 'nada' };

/** Resultado da consulta de uma nota "processando", "cancelando" ou já fechada. */
export type ResultadoConsulta =
  | { tipo: 'resposta'; res: FocusResponse }
  /** A SEFAZ não tem a nota (217): pode emitir de novo, com o mesmo número. */
  | { tipo: 'nao_chegou' }
  /** A SEFAZ não respondeu: tentar depois. */
  | { tipo: 'sem_resposta'; mensagem: string };

/** O que a tela e o `assertReady` sabem sem abrir nada cifrado. */
export type { ConfigVisivel };

interface ConfigRow extends ConfigVisivel {
  enabled: boolean;
  /** Série das notas do emissor do Comandou deste restaurante (dada pelo Super Admin). */
  own_series: number;
  environment: SefazAmbiente;
  own_cert_enc: Buffer | null;
  own_cert_password_enc: Buffer | null;
  own_csc_homolog_enc: Buffer | null;
  own_csc_prod_enc: Buffer | null;
  own_paused_until: Date | null;
  contingency_offline: boolean;
}

/** Nota como o emissor lê (a `access_key` é a atual: muda quando a nota é montada de novo). */
export interface DocOwn {
  id: string;
  kind: Modelo;
  environment: SefazAmbiente;
  status: string;
  provider: string;
  provider_status: string | null;
  sefaz_status: string | null;
  request_payload: Record<string, unknown>;
  access_key: string | null;
  number: string | null;
  series: string | null;
  protocol: string | null;
  contingency: boolean;
  contingency_settled_at: Date | null;
  issued_at: Date | null;
}

const DOC_COLS = `id, kind, environment, status, provider, provider_status, sefaz_status, request_payload,
  access_key, number, series, protocol, contingency, contingency_settled_at, issued_at`;

const CONFIG_COLS = `enabled, environment, cnpj, company, ibge_code, own_series, own_cert_set, own_cert_enc,
  own_cert_password_enc, own_csc_homolog_enc, own_csc_prod_enc, own_paused_until, contingency_offline`;

/** Emitente aberto para uma operação (só na memória, durante a chamada). */
interface Emissor {
  tenantId: string;
  uf: Uf;
  cnpj: string;
  ambiente: SefazAmbiente;
  tpAmb: 1 | 2;
  emitente: EmitenteXml;
  cert: Certificado;
  csc: { id: string; codigo: string } | null;
  contingenciaOffline: boolean;
  /** Série das notas novas deste restaurante no emissor do Comandou. */
  serie: number;
}

/** A nota do jeito que se envia ou se adota (sem os totais). */
type Nota = Pick<NotaAssinada, 'chave' | 'xml' | 'qrCode' | 'urlChave'>;

/** Marcas em `provider_status` (o que se sabe do último envio do emissor próprio). */
export const ENVIANDO = 'enviando';
export const NAO_RECEBIDA = 'nao_recebida';

const AUTORIZADA = new Set(['100', '150']);
const DENEGADA = new Set(['110', '301', '302', '303']);
const CANCELADA = new Set(['101', '151', '155']);
const EVENTO_OK = new Set(['135', '136', '155']);

const modeloDe = (k: Modelo) => (k === 'nfe' ? '55' : '65') as '55' | '65';
const modeloDaChave = (chave: string) => chave.slice(20, 22) as '55' | '65';
const comPrefixo = (chave: string) => `NFe${chave}`;
const verProc = () => `Comandou ${RELEASES[0]!.version}`;
const desescapar = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

/** Nota assinada lida do banco (QR Code e consulta saem de dentro dela). */
function notaGuardada(chave: string, xml: string): Nota {
  const qr = /<qrCode>([^<]*)<\/qrCode>/.exec(xml)?.[1];
  const url = /<urlChave>([^<]*)<\/urlChave>/.exec(xml)?.[1];
  return {
    chave,
    xml,
    qrCode: qr ? desescapar(qr) : null,
    urlChave: url ? desescapar(url) : null,
  };
}

@Injectable()
export class EmissorProprioService {
  private readonly logger = new Logger('EmissorProprio');
  private transporte: TransporteSefaz;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly cep: CepService,
    private readonly plataforma: EmissorDaPlataforma,
  ) {
    // Cadeia da ICP-Brasil que vai junto (assets/fiscal) e, se houver, o arquivo do servidor
    // (para uma autoridade nova antes da próxima versão do Comandou).
    const ca = [...icpBrasilCa()];
    if (env.SEFAZ_CA_FILE) {
      try {
        ca.push(readFileSync(env.SEFAZ_CA_FILE, 'utf8'));
      } catch (err) {
        this.logger.error(`SEFAZ_CA_FILE não abriu: ${(err as Error).message}`);
      }
    }
    if (!ca.length) this.logger.warn('Cadeia da ICP-Brasil não encontrada (assets/fiscal)');
    this.transporte = new TransporteHttps({
      timeoutMs: env.SEFAZ_TIMEOUT_MS,
      ca,
      // http:// só para a SEFAZ simulada (a configuração recusa a variável em produção).
      permitirHttp: !!env.SEFAZ_SIMULADA_URL && env.NODE_ENV !== 'production',
    });
  }

  /** Troca a conexão (testes com uma SEFAZ falsa na memória). */
  usarTransporte(t: TransporteSefaz) {
    this.transporte = t;
  }

  /** Simulação ligada (para avisos na tela e no Super Admin). */
  get simulada() {
    return !!this.env.SEFAZ_SIMULADA_URL;
  }

  // ---------------------------------------------------------------- configuração do restaurante

  private config(tx: Tx): Promise<ConfigRow | undefined> {
    return one<ConfigRow>(tx, `SELECT ${CONFIG_COLS} FROM tenant_fiscal_settings`);
  }

  private async ler(tenantId: string, docId: string) {
    return this.db.withTenant({ tenantId }, async (tx) => ({
      d: await one<DocOwn>(tx, `SELECT ${DOC_COLS} FROM fiscal_documents WHERE id = $1`, [docId]),
      s: await this.config(tx),
    }));
  }

  /**
   * O que falta para o emissor próprio emitir (lista vazia = pronto). Não abre o certificado:
   * serve para a tela e para recusar a nota antes de criar.
   */
  pendencias(s: ConfigVisivel | null | undefined): string[] {
    return pendenciasDoEmissor(s, !!this.env.INTEGRATIONS_KEY);
  }

  /** As mesmas pendências, com o campo da tela onde cada uma se arruma. */
  pendenciasComLugar(s: ConfigVisivel | null | undefined) {
    return listaDePendencias(s, !!this.env.INTEGRATIONS_KEY);
  }

  /** Abre o certificado guardado (só na memória) e confere que é do CNPJ da empresa. */
  private abrirCertificado(tenantId: string, s: ConfigRow): { cert: Certificado; cnpj: string } {
    const key = this.env.INTEGRATIONS_KEY;
    if (!key || !s.own_cert_enc || !s.own_cert_password_enc)
      throw new EmissorNaoConfigurado(
        'Envie o certificado digital A1 da empresa em Fiscal › Configuração.',
      );
    let cert: Certificado;
    try {
      cert = abrirPfx(
        Buffer.from(open(key, s.own_cert_enc, SEGREDO.certificado(tenantId)), 'base64'),
        open(key, s.own_cert_password_enc, SEGREDO.senha(tenantId)),
      );
    } catch (err) {
      throw new EmissorNaoConfigurado(
        err instanceof CertificadoInvalido
          ? `${err.message} Envie o certificado de novo em Fiscal › Configuração.`
          : 'O certificado guardado não abriu: envie o certificado de novo em Fiscal › Configuração.',
      );
    }
    if (cert.validoAte.getTime() < Date.now())
      throw new EmissorNaoConfigurado(
        `O certificado digital venceu em ${cert.validoAte.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}: envie o novo em Fiscal › Configuração.`,
      );
    const cnpj = normalizeDocument(s.cnpj);
    if (cert.cnpj && cert.cnpj !== cnpj)
      throw new EmissorNaoConfigurado(
        'O certificado digital é de outro CNPJ: envie o certificado da empresa em Fiscal › Configuração.',
      );
    return { cert, cnpj };
  }

  /** Abre o emitente (certificado só na memória). Lança `EmissorNaoConfigurado` com o motivo. */
  private abrir(tenantId: string, s: ConfigRow | undefined, kind: Modelo): Emissor {
    const falta = this.pendencias(s);
    if (!s || falta.length)
      throw new EmissorNaoConfigurado(
        `Para emitir pelo emissor do Comandou falta ${falta.join(', ')}: confira em Fiscal › Configuração.`,
      );
    const key = this.env.INTEGRATIONS_KEY!;
    const { cert, cnpj } = this.abrirCertificado(tenantId, s);
    const c = s.company as Record<string, unknown>;
    const uf = String(c.uf).toUpperCase() as Uf;
    const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
    let csc: Emissor['csc'] = null;
    const cscEnc = s.environment === 'producao' ? s.own_csc_prod_enc : s.own_csc_homolog_enc;
    if (cscEnc && kind === 'nfce') {
      try {
        const v = JSON.parse(
          open(key, cscEnc, SEGREDO.csc(tenantId, s.environment)),
        ) as CscGuardado;
        if (v.id && v.csc) csc = { id: v.id, codigo: v.csc };
      } catch {
        this.logger.warn('CSC guardado não abriu (a contingência da NFC-e fica sem ele)');
      }
    }
    const crt = Number(c.regimeTributario);
    return {
      tenantId,
      uf,
      cnpj,
      ambiente: s.environment,
      tpAmb: s.environment === 'producao' ? 1 : 2,
      emitente: {
        cnpj,
        razao: str(c.nome),
        fantasia: str(c.nomeFantasia) || null,
        ie: digitos(c.inscricaoEstadual),
        im: str(c.inscricaoMunicipal) || null,
        crt: ([1, 2, 3, 4].includes(crt) ? crt : 1) as 1 | 2 | 3 | 4,
        endereco: {
          logradouro: str(c.logradouro),
          numero: str(c.numero) || 'S/N',
          complemento: str(c.complemento) || null,
          bairro: str(c.bairro) || 'Centro',
          cMun: s.ibge_code!,
          municipio: str(c.municipio),
          uf,
          cep: str(c.cep),
          fone: str(c.telefone) || null,
        },
      },
      cert,
      csc,
      contingenciaOffline: s.contingency_offline,
      serie: s.own_series ?? SERIE_PROPRIA,
    };
  }

  /** Endereço do serviço: a tabela dos estados, ou a SEFAZ simulada com os mesmos nomes. */
  private endereco(e: Emissor, modelo: '55' | '65', servico: SefazServico, svc = false) {
    const end = enderecoSefaz({ uf: e.uf, modelo, ambiente: e.ambiente, servico, svc });
    const base = this.env.SEFAZ_SIMULADA_URL?.replace(/\/$/, '');
    if (!end || !base) return end;
    return { ...end, url: `${base}/sefaz/${end.autorizador}/${end.operation}` };
  }

  /**
   * Código IBGE do município do cliente: pelo CEP do endereço e, sem CEP (ou sem resposta dos
   * serviços de CEP), o do próprio restaurante quando o cliente é da mesma cidade e estado (o
   * caso comum do delivery). Null = não deu para saber; a montagem da nota diz o que falta.
   */
  private async municipioDoCliente(e: Emissor, c: Record<string, unknown>): Promise<string | null> {
    const cep = String(c.cep_destinatario ?? '');
    if (cep) {
      const porCep = await this.cep.ibgeOf(cep).catch(() => null);
      if (porCep) return porCep;
    }
    const end = e.emitente.endereco;
    const mesmaUf = String(c.uf_destinatario ?? '').toUpperCase() === end.uf;
    return mesmaUf && mesmoNome(String(c.municipio_destinatario ?? ''), end.municipio)
      ? end.cMun
      : null;
  }

  /** QR Code e consulta da NFC-e (na simulação, a página de consulta dela). */
  private qr(e: Emissor) {
    const base = this.env.SEFAZ_SIMULADA_URL?.replace(/\/$/, '');
    const oficial = qrCodeNfce(e.uf, e.ambiente);
    return {
      url: base ? `${base}/sefaz/consulta` : oficial.url,
      urlChave: base ? `${base}/sefaz/consulta` : urlChaveNfce(e.uf, e.ambiente),
      // Versão 3 nos dois ambientes (sem CSC); a contingência off-line sai na 2, com o CSC.
      versao: oficial.versao,
      csc: e.csc,
    };
  }

  private async enviar(
    e: Emissor,
    modelo: '55' | '65',
    servico: SefazServico,
    mensagem: string,
    svc = false,
  ): Promise<string> {
    const end = this.endereco(e, modelo, servico, svc);
    if (!end)
      throw new SefazServicoDesativado(
        `A SEFAZ de ${e.uf} não oferece este serviço para ${modelo === '65' ? 'NFC-e' : 'NF-e'}`,
      );
    const r = await this.transporte.enviar(end, mensagem, e.cert);
    if (r.status >= 500 && !/Fault|ret[A-Z]/.test(r.corpo))
      throw new SefazForaDoAr(`A SEFAZ respondeu com erro ${r.status}`);
    return r.corpo;
  }

  // ---------------------------------------------------------------- situação da SEFAZ

  /**
   * Consulta a situação do serviço (NfeStatusServico) da SEFAZ do restaurante, com o certificado
   * dele (a SEFAZ exige o TLS mútuo até nesta consulta). Para o Super Admin › Emissor fiscal ›
   * Estados: lança `EmissorNaoConfigurado`, `SefazForaDoAr`, `SefazSemResposta` ou
   * `SefazServicoDesativado` como o envio da nota.
   */
  async statusServico(
    tenantId: string,
    kind: Modelo,
  ): Promise<RetornoStatus & { uf: Uf; ambiente: 'homologacao' | 'producao'; ms: number }> {
    const s = await this.db.withTenant({ tenantId }, (tx) => this.config(tx));
    const e = this.abrir(tenantId, s, kind);
    const modelo = modeloDe(kind);
    const end = this.endereco(e, modelo, 'NfeStatusServico');
    if (!end)
      throw new SefazServicoDesativado(
        `A SEFAZ de ${e.uf} não oferece a consulta de status para ${modelo === '65' ? 'NFC-e' : 'NF-e'}`,
      );
    const r = await this.transporte.enviar(end, consStatServ(e.uf, e.tpAmb), e.cert);
    if (r.status >= 500 && !/Fault|ret[A-Z]/.test(r.corpo))
      throw new SefazForaDoAr(`A SEFAZ respondeu com erro ${r.status}`);
    return { ...lerStatus(r.corpo), uf: e.uf, ambiente: e.ambiente, ms: r.ms };
  }

  // ---------------------------------------------------------------- notas recebidas

  /**
   * Restaurante como destinatário, para o Ambiente Nacional: só o certificado, o CNPJ e o estado
   * (não precisa de CSC, série nem nada da emissão). Lança `EmissorNaoConfigurado`.
   */
  private async destinatario(tenantId: string) {
    const s = await this.db.withTenant({ tenantId }, (tx) => this.config(tx));
    if (!s?.cnpj)
      throw new EmissorNaoConfigurado('Configure o CNPJ da empresa em Fiscal › Configuração.');
    const { cert, cnpj } = this.abrirCertificado(tenantId, s);
    const uf = String((s.company as Record<string, unknown> | null)?.uf ?? '').toUpperCase();
    if (!isUf(uf))
      throw new EmissorNaoConfigurado('Falta o estado (UF) da empresa em Fiscal › Configuração.');
    return {
      cert,
      cnpj,
      uf,
      ambiente: s.environment,
      tpAmb: (s.environment === 'producao' ? 1 : 2) as 1 | 2,
    };
  }

  /** Serviço do Ambiente Nacional (na simulação, a SEFAZ simulada). */
  private enderecoAn(ambiente: SefazAmbiente, servico: 'NfeDistribuicaoDFe' | 'RecepcaoEvento') {
    const end = SEFAZ_WEBSERVICES['55'].AN?.[ambiente]?.[servico];
    if (!end) throw new SefazServicoDesativado('O Ambiente Nacional não oferece este serviço');
    const base = this.env.SEFAZ_SIMULADA_URL?.replace(/\/$/, '');
    return base ? { ...end, url: `${base}/sefaz/AN/${end.operation}` } : end;
  }

  /**
   * Distribuição de DF-e: as notas (e eventos) emitidas contra o CNPJ do restaurante depois do
   * `ultNSU`, ou a nota de uma chave. Lança `EmissorNaoConfigurado`, `SefazForaDoAr`,
   * `SefazSemResposta` como o envio da nota.
   */
  async distribuicao(
    tenantId: string,
    p: { ultNSU: string | number } | { chave: string },
  ): Promise<RetornoDistribuicao & { ambiente: SefazAmbiente; cnpj: string }> {
    const d = await this.destinatario(tenantId);
    const end = this.enderecoAn(d.ambiente, 'NfeDistribuicaoDFe');
    const msg = distDFeInt({
      tpAmb: d.tpAmb,
      cUFAutor: String(UF_IBGE[d.uf]),
      cnpj: d.cnpj,
      ...('chave' in p ? { chave: p.chave } : { ultNSU: p.ultNSU }),
    });
    const r = await this.transporte.enviar(end, msg, d.cert);
    if (r.status >= 500 && !/Fault|ret[A-Z]/.test(r.corpo))
      throw new SefazForaDoAr(`A SEFAZ respondeu com erro ${r.status}`);
    return { ...lerDistribuicao(r.corpo), ambiente: d.ambiente, cnpj: d.cnpj };
  }

  /**
   * Manifestação do destinatário no Ambiente Nacional. `ok` quando registrada (ou já registrada
   * antes); `procXml` é o evento com o retorno, para guardar.
   */
  async manifestar(
    tenantId: string,
    chave: string,
    tipo: TipoManifestacao,
    justificativa: string | null,
  ): Promise<{
    ok: boolean;
    cStat: string;
    xMotivo: string;
    nProt: string | null;
    procXml: string | null;
  }> {
    const d = await this.destinatario(tenantId);
    const ev = manifestacaoAssinada(
      {
        tipo,
        chave,
        tpAmb: d.tpAmb,
        cnpj: d.cnpj,
        dhEvento: dataHoraSefaz(new Date(), fusoDaUf(d.uf)),
        justificativa,
      },
      d.cert,
    );
    const end = this.enderecoAn(d.ambiente, 'RecepcaoEvento');
    const r = await this.transporte.enviar(end, envEvento(ev.xml, idLoteAgora()), d.cert);
    if (r.status >= 500 && !/Fault|ret[A-Z]/.test(r.corpo))
      throw new SefazForaDoAr(`A SEFAZ respondeu com erro ${r.status}`);
    const ret = lerEvento(r.corpo);
    const e = ret.evento;
    if (!e || ret.cStatLote !== '128')
      return {
        ok: false,
        cStat: ret.cStatLote,
        xMotivo: ret.xMotivoLote,
        nProt: null,
        procXml: null,
      };
    const ok =
      MANIFESTACAO_OK.has(e.cStat) && (!e.tpEvento || e.tpEvento === MANIFESTACAO[tipo].tp);
    return {
      ok,
      cStat: e.cStat,
      xMotivo: e.xMotivo,
      nProt: e.nProt,
      procXml: ok && e.cStat !== '573' ? procEventoNFe(ev.xml, e.xml) : null,
    };
  }

  // ---------------------------------------------------------------- emissão

  /** Envia uma nota "pendente" do emissor próprio. */
  async emitir(tenantId: string, docId: string): Promise<ResultadoEnvio> {
    const { d, s } = await this.ler(tenantId, docId);
    if (!d || d.status !== 'pending' || d.provider !== 'comandou') return { tipo: 'nada' };
    let e: Emissor;
    try {
      e = this.abrir(tenantId, s, d.kind);
    } catch (err) {
      if (err instanceof EmissorNaoConfigurado) return { tipo: 'erro', mensagem: err.message };
      throw err;
    }
    const pausa = s!.own_paused_until;
    if (pausa && pausa.getTime() > Date.now()) return this.pausado(pausa);
    try {
      return await this.emitirAberto(e, d, s!);
    } catch (err) {
      if (err instanceof OutroEnvio) return { tipo: 'nada' };
      throw err;
    }
  }

  private async emitirAberto(e: Emissor, d: DocOwn, s: ConfigRow): Promise<ResultadoEnvio> {
    // Tentativa anterior com a mesma nota: o que se sabe dela decide o número.
    let reusar: { numero: number; cNF: string } | null = null;
    if (d.access_key && d.number) {
      const chave = normalizeAccessKey(d.access_key);
      const k = lerChave(chave);
      if (d.provider_status !== NAO_RECEBIDA) {
        // Pode ter chegado (o trabalho caiu no meio, ou a nota foi corrigida depois de recusada):
        // consulta antes de qualquer reenvio.
        const c = await this.consultaSegura(e, chave);
        if (!c || CSTAT_PARADA.has(c.cStat)) return this.semResposta(e, d, chave, s, false);
        if (c.cStat !== '217') return { tipo: 'resposta', res: await this.adotar(e, d, chave, c) };
      }
      reusar = { numero: k.numero, cNF: k.cNF };
    }
    let nota: NotaAssinada;
    try {
      nota = await this.prepararNota(e, d, { tpEmis: 1, reusar });
    } catch (err) {
      if (err instanceof NotaInvalida)
        return { tipo: 'resposta', res: recusada(null, err.message) };
      throw err;
    }
    return this.transmitir(e, d, nota, s);
  }

  private pausado(ate: Date): ResultadoEnvio {
    const hora = ate.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo',
    });
    return {
      tipo: 'esperar',
      mensagem: `A SEFAZ pediu para parar os envios por uma hora (consumo indevido). A nota sai sozinha depois das ${hora}.`,
      ms: Math.max(60_000, ate.getTime() - Date.now() + 5_000),
    };
  }

  /**
   * Monta, assina e grava a nota (XML assinado, chave, número, série e hora) numa transação só.
   * Sem `reusar`, pega o próximo número da série própria. Só grava se a nota ainda estiver
   * pendente e com a chave que este trabalho leu; senão desfaz tudo (o número volta).
   */
  private async prepararNota(
    e: Emissor,
    d: DocOwn,
    o: {
      tpEmis: TpEmis;
      reusar: { numero: number; cNF: string } | null;
      contingencia?: { dhCont: string; xJust: string } | null;
    },
  ): Promise<NotaAssinada> {
    const modelo = modeloDe(d.kind);
    const c = d.request_payload;
    // Código do município do cliente: obrigatório no endereço da NF-e e da NFC-e de entrega
    // (sem ele a NFC-e de delivery voltava recusada, rejeição 788).
    let destCMun: string | null = null;
    if ((modelo === '55' || nfceDeEntrega({ modelo, conteudo: c })) && c.logradouro_destinatario)
      destCMun = await this.municipioDoCliente(e, c);
    // Responsável técnico (e o CSRT do estado) da configuração da plataforma.
    const respTec = await this.plataforma.respTec(e.uf);
    // Datas das mudanças do leiaute saem do calendário fiscal (a daily mantém em dia).
    const simplesRtcDesde = await this.plataforma.dataDeProducao('simples_rtc', SIMPLES_RTC_PADRAO);
    // Nota montada de novo (mesmo número) fica na série em que nasceu.
    const serie = o.reusar && d.series ? Number(d.series) : e.serie;
    const nota = await this.db.withTenant({ tenantId: e.tenantId }, async (tx) => {
      const numero =
        o.reusar?.numero ??
        (await proximoNumero(tx, {
          tenantId: e.tenantId,
          kind: d.kind,
          environment: e.ambiente,
          series: serie,
        }));
      const agora = new Date();
      const input: NotaXmlInput = {
        modelo,
        tpAmb: e.tpAmb,
        serie,
        numero,
        cNF: o.reusar?.cNF ?? sortearCnf(numero),
        tpEmis: o.tpEmis,
        dhEmi: dataHoraSefaz(agora, fusoDaUf(e.uf)),
        simplesRtcDesde,
        contingencia: o.contingencia ?? null,
        emitente: e.emitente,
        conteudo: c,
        destCMun,
        respTec,
        verProc: verProc(),
      };
      const n = notaAssinada(input, e.cert, modelo === '65' ? this.qr(e) : null);
      const r = await tx.$client.query(
        `UPDATE fiscal_documents
            SET access_key = $2, number = $3, series = $4, issued_at = $5, provider_status = $6,
                attempts = attempts + 1
          WHERE id = $1 AND status = 'pending' AND access_key IS NOT DISTINCT FROM $7`,
        [d.id, comPrefixo(n.chave), String(numero), String(serie), agora, ENVIANDO, d.access_key],
      );
      if (!r.rowCount) throw new OutroEnvio('outro trabalho já está com esta nota');
      await guardarXml(tx, {
        tenantId: e.tenantId,
        kind: 'signed',
        documentId: d.id,
        accessKey: n.chave,
        xml: n.xml,
        emitidaEm: agora,
      });
      return n;
    });
    d.access_key = comPrefixo(nota.chave);
    d.number = String(lerChave(nota.chave).numero);
    d.provider_status = ENVIANDO;
    return nota;
  }

  private async marcar(tenantId: string, d: DocOwn, providerStatus: string) {
    d.provider_status = providerStatus;
    await this.db.withTenant({ tenantId }, (tx) =>
      tx.$client.query(`UPDATE fiscal_documents SET provider_status = $2 WHERE id = $1`, [
        d.id,
        providerStatus,
      ]),
    );
  }

  /** Envia a nota já assinada (normal ou SVC) e trata a resposta. */
  private async transmitir(
    e: Emissor,
    d: DocOwn,
    nota: Nota,
    s: ConfigRow,
    o: { svc?: boolean; ultimaChance?: boolean } = {},
  ): Promise<ResultadoEnvio> {
    let raw: string;
    try {
      raw = await this.enviar(
        e,
        modeloDe(d.kind),
        'NfeAutorizacao',
        enviNFe(nota.xml, idLoteAgora()),
        o.svc,
      );
    } catch (err) {
      if (err instanceof SefazForaDoAr) {
        await this.marcar(e.tenantId, d, NAO_RECEBIDA);
        return o.ultimaChance
          ? esperar(
              'A SEFAZ e a contingência estão fora do ar: a nota sai sozinha quando voltarem.',
            )
          : this.semSefaz(e, d, nota, s);
      }
      if (err instanceof SefazSemResposta)
        return o.ultimaChance ? consultar() : this.semResposta(e, d, nota.chave, s, !!o.svc);
      if (err instanceof SefazServicoDesativado) {
        await this.marcar(e.tenantId, d, NAO_RECEBIDA);
        return {
          tipo: 'erro',
          mensagem: `O serviço de autorização da SEFAZ (${e.uf}) não respondeu no endereço conhecido: avise o suporte do Comandou.`,
        };
      }
      throw err;
    }
    let r: ReturnType<typeof lerAutorizacao>;
    try {
      r = lerAutorizacao(raw);
    } catch (err) {
      if (err instanceof SoapFault) {
        await this.marcar(e.tenantId, d, NAO_RECEBIDA);
        return {
          tipo: 'resposta',
          res: recusada(null, `A SEFAZ recusou a mensagem: ${err.message}`),
        };
      }
      // Resposta que não dá para ler: não sabemos se autorizou.
      return o.ultimaChance ? consultar() : this.semResposta(e, d, nota.chave, s, !!o.svc);
    }
    if (r.cStat === '104' && r.prot) return this.protocolo(e, d, nota, r.prot, s, o);
    if (CSTAT_PARADA.has(r.cStat)) {
      await this.marcar(e.tenantId, d, NAO_RECEBIDA);
      return o.ultimaChance
        ? esperar('A SEFAZ está parada: a nota sai sozinha quando ela voltar.')
        : this.semSefaz(e, d, nota, s);
    }
    if (r.cStat === '656') return this.parar(e, d);
    if (r.cStat === '103' || r.cStat === '105') return consultar();
    // Lote recusado inteiro (225, 252, 129…): a nota não foi registrada.
    return { tipo: 'resposta', res: recusada(r.cStat, r.xMotivo, nota.chave) };
  }

  /** 656: a SEFAZ pediu para parar. Nada sai deste restaurante por uma hora. */
  private async parar(e: Emissor, d: DocOwn): Promise<ResultadoEnvio> {
    const ate = new Date(Date.now() + 3_600_000);
    d.provider_status = NAO_RECEBIDA;
    await this.db.withTenant({ tenantId: e.tenantId }, async (tx) => {
      await tx.$client.query(`UPDATE tenant_fiscal_settings SET own_paused_until = $1`, [ate]);
      await tx.$client.query(`UPDATE fiscal_documents SET provider_status = $2 WHERE id = $1`, [
        d.id,
        NAO_RECEBIDA,
      ]);
    });
    this.logger.warn(`SEFAZ respondeu 656 (consumo indevido): envios parados por uma hora`);
    return this.pausado(ate);
  }

  /** Protocolo da nota (autorizada, denegada, duplicada ou recusada). */
  private async protocolo(
    e: Emissor,
    d: DocOwn,
    nota: Nota,
    p: Protocolo,
    s: ConfigRow,
    o: { svc?: boolean; ultimaChance?: boolean },
  ): Promise<ResultadoEnvio> {
    const st = p.cStat;
    if (AUTORIZADA.has(st) || DENEGADA.has(st)) {
      await this.guardarProc(e.tenantId, d.id, nota.chave, nota.xml, p.xml);
      return {
        tipo: 'resposta',
        res: AUTORIZADA.has(st) ? autorizada(nota, p) : denegada(nota.chave, p),
      };
    }
    if (st === '204') {
      // A SEFAZ já tem esta chave: adota o que ela tem.
      const c = await this.consultaSegura(e, nota.chave);
      if (c && c.cStat !== '217' && !CSTAT_PARADA.has(c.cStat))
        return { tipo: 'resposta', res: await this.adotar(e, d, nota.chave, c) };
      return consultar();
    }
    if (st === '539') {
      // O número já foi usado com outra chave (tentativa anterior que autorizou sem resposta).
      const outra = /chNFe:?\s*([0-9A-Z]{44})/i.exec(p.xMotivo)?.[1];
      if (outra) {
        const c = await this.consultaSegura(e, outra);
        if (c?.prot && AUTORIZADA.has(c.prot.cStat))
          return { tipo: 'resposta', res: await this.adotar(e, d, outra, c) };
      }
      // Número gasto por outra nota: a próxima tentativa pega outro.
      await this.db.withTenant({ tenantId: e.tenantId }, (tx) =>
        tx.$client.query(
          `UPDATE fiscal_documents SET access_key = NULL, number = NULL, series = NULL WHERE id = $1`,
          [d.id],
        ),
      );
      return { tipo: 'resposta', res: recusada(st, p.xMotivo) };
    }
    if (CSTAT_PARADA.has(st)) {
      await this.marcar(e.tenantId, d, NAO_RECEBIDA);
      return o.ultimaChance
        ? esperar('A SEFAZ está parada: a nota sai sozinha quando ela voltar.')
        : this.semSefaz(e, d, nota, s);
    }
    if (st === '656') return this.parar(e, d);
    if (st === '103' || st === '105') return consultar();
    return { tipo: 'resposta', res: recusada(st, p.xMotivo, nota.chave) };
  }

  private async guardarProc(
    tenantId: string,
    docId: string,
    chave: string,
    nfe: string,
    prot: string,
  ) {
    await this.db.withTenant({ tenantId }, (tx) =>
      guardarXml(tx, {
        tenantId,
        kind: 'proc',
        documentId: docId,
        accessKey: chave,
        xml: nfeProc(nfe, prot),
        emitidaEm: new Date(),
      }),
    );
  }

  /** Modo de contingência que vale para este restaurante e esta nota (ou nenhum). */
  private modo(e: Emissor, d: DocOwn): ModoContingencia | null {
    const m = contingenciaPara(e.uf, modeloDe(d.kind));
    if (!m) return null;
    if (m.tpEmis === 9 && (!e.contingenciaOffline || !e.csc)) return null;
    return m;
  }

  /**
   * A SEFAZ está fora (a nota não chegou): NFC-e em contingência off-line com o MESMO número;
   * NF-e na SVC. Sem contingência, espera a SEFAZ voltar.
   */
  private async semSefaz(e: Emissor, d: DocOwn, nota: Nota, s: ConfigRow): Promise<ResultadoEnvio> {
    const modo = this.modo(e, d);
    if (!modo) {
      const semCsc =
        d.kind === 'nfce' && e.contingenciaOffline && !e.csc && !!contingenciaPara(e.uf, '65');
      return esperar(
        semCsc
          ? 'A SEFAZ está fora do ar e falta o CSC para a contingência: a nota sai sozinha quando a SEFAZ voltar.'
          : 'A SEFAZ está fora do ar: a nota sai sozinha quando ela voltar.',
      );
    }
    const k = lerChave(nota.chave);
    return this.contingencia(e, d, modo, { numero: k.numero, cNF: k.cNF }, s);
  }

  /** Emite a nota em contingência (com o número dado ou um novo). */
  private async contingencia(
    e: Emissor,
    d: DocOwn,
    modo: ModoContingencia,
    reusar: { numero: number; cNF: string } | null,
    s: ConfigRow,
  ): Promise<ResultadoEnvio> {
    let nota: NotaAssinada;
    try {
      nota = await this.prepararNota(e, d, {
        tpEmis: modo.tpEmis,
        reusar,
        contingencia: dadosContingencia(dataHoraSefaz(new Date(), fusoDaUf(e.uf))),
      });
    } catch (err) {
      if (err instanceof NotaInvalida)
        return { tipo: 'resposta', res: recusada(null, err.message) };
      throw err;
    }
    if (modo.tpEmis === 9) {
      this.logger.log(`NFC-e ${lerChave(nota.chave).numero} em contingência off-line (${e.uf})`);
      return { tipo: 'resposta', res: offline(nota) };
    }
    // NF-e: a SVC autoriza na hora.
    return this.transmitir(e, d, nota, s, { svc: true, ultimaChance: true });
  }

  /**
   * A nota saiu e não houve resposta: consulta pela chave. Autorizada → adota; não chegou →
   * reenvia a mesma; a consulta também falhou → contingência com OUTRO número (esta chave fica
   * a conferir) ou, sem contingência, "processando" até a consulta responder.
   */
  private async semResposta(
    e: Emissor,
    d: DocOwn,
    chave: string,
    s: ConfigRow,
    svc: boolean,
  ): Promise<ResultadoEnvio> {
    const c = await this.consultaSegura(e, chave);
    const modo = this.modo(e, d);
    const decisao = decidirSemResposta(c, modo);
    switch (decisao.acao) {
      case 'adotar':
        return { tipo: 'resposta', res: await this.adotar(e, d, chave, c!) };
      case 'reenviar': {
        await this.marcar(e.tenantId, d, NAO_RECEBIDA);
        const signed = await this.db.withTenant({ tenantId: e.tenantId }, (tx) =>
          lerXml(tx, d.id, 'signed', chave),
        );
        if (!signed) return esperar('A nota não chegou na SEFAZ: será enviada de novo.', 5_000);
        return this.transmitir(e, d, notaGuardada(chave, signed), s, { svc, ultimaChance: true });
      }
      case 'contingencia': {
        const k = lerChave(chave);
        await this.db.withTenant({ tenantId: e.tenantId }, (tx) =>
          tx.$client.query(
            `INSERT INTO fiscal_key_checks (tenant_id, document_id, kind, environment, access_key, series, number)
             VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (tenant_id, access_key) DO NOTHING`,
            [e.tenantId, d.id, d.kind, e.ambiente, chave, k.serie, k.numero],
          ),
        );
        this.logger.warn(
          `nota ${k.numero} sem resposta da SEFAZ: saiu em contingência com outro número`,
        );
        return this.contingencia(e, d, modo!, null, s);
      }
      default:
        return consultar();
    }
  }

  // ---------------------------------------------------------------- consulta

  /** Consulta pela chave; `null` quando a SEFAZ não respondeu. */
  private async consultaSegura(e: Emissor, chave: string): Promise<RetornoConsulta | null> {
    const tpEmis = lerChave(chave).tpEmis;
    try {
      const raw = await this.enviar(
        e,
        modeloDaChave(chave),
        'NfeConsultaProtocolo',
        consSitNFe(chave, e.tpAmb),
        tpEmis === 6 || tpEmis === 7,
      );
      return lerConsulta(raw);
    } catch (err) {
      this.logger.warn(`consulta da nota sem resposta: ${(err as Error).message}`);
      return null;
    }
  }

  /** Adota o que a SEFAZ tem para a chave (autorizada, cancelada, denegada ou recusada). */
  private async adotar(
    e: Emissor,
    d: DocOwn,
    chave: string,
    c: RetornoConsulta,
  ): Promise<FocusResponse> {
    const prot = c.prot;
    const st = prot?.cStat ?? c.cStat;
    // A versão assinada que a SEFAZ recebeu (o resumo do protocolo diz qual), não só a mais nova.
    const versao = versaoAutorizada(
      await this.db.withTenant({ tenantId: e.tenantId }, (tx) =>
        lerVersoes(tx, d.id, 'signed', chave),
      ),
      prot?.digVal ?? null,
    );
    if (versao && !versao.confere)
      this.logger.warn(
        `nota ${chave}: a SEFAZ autorizou uma versão que não está guardada (resumo ${prot?.digVal})`,
      );
    const signed = versao?.xml ?? null;
    if (signed && prot && (AUTORIZADA.has(st) || DENEGADA.has(st)))
      await this.guardarProc(e.tenantId, d.id, chave, signed, prot.xml);
    const nota = notaGuardada(chave, signed ?? '');
    if (AUTORIZADA.has(st) && prot) {
      await this.guardarEventos(e.tenantId, d.id, chave, c);
      await this.atualizarChave(e.tenantId, d, chave);
      const res = autorizada(nota, prot);
      if (CANCELADA.has(c.cStat)) {
        res.body.status = 'cancelado';
        res.body.status_sefaz = c.cStat;
        res.body.mensagem_sefaz = c.xMotivo;
      }
      return res;
    }
    if (DENEGADA.has(st) && prot) return denegada(chave, prot);
    return recusada(st, prot?.xMotivo ?? c.xMotivo, chave);
  }

  /** A nota adotada pode ser de outra tentativa (539): a chave do documento passa a ser ela. */
  private async atualizarChave(tenantId: string, d: DocOwn, chave: string) {
    if (normalizeAccessKey(d.access_key) === chave) return;
    await this.db.withTenant({ tenantId }, (tx) =>
      tx.$client.query(`UPDATE fiscal_documents SET access_key = $2, number = $3 WHERE id = $1`, [
        d.id,
        comPrefixo(chave),
        String(lerChave(chave).numero),
      ]),
    );
    d.access_key = comPrefixo(chave);
  }

  private async guardarEventos(tenantId: string, docId: string, chave: string, c: RetornoConsulta) {
    const ok = c.eventos.filter((ev) => EVENTO_OK.has(ev.cStat));
    if (!ok.length) return;
    await this.db.withTenant({ tenantId }, async (tx) => {
      for (const ev of ok)
        await guardarXml(tx, {
          tenantId,
          kind: 'event',
          documentId: docId,
          accessKey: chave,
          eventType: ev.tpEvento,
          sequence: ev.nSeq || 1,
          xml: ev.procXml,
          emitidaEm: new Date(),
        });
    });
  }

  /** Consulta a nota pela chave e diz como ela está na SEFAZ. */
  async consultar(tenantId: string, docId: string): Promise<ResultadoConsulta> {
    const { d, s } = await this.ler(tenantId, docId);
    if (!d?.access_key) return { tipo: 'nao_chegou' };
    let e: Emissor;
    try {
      e = this.abrir(tenantId, s, d.kind);
    } catch (err) {
      if (err instanceof EmissorNaoConfigurado)
        return { tipo: 'sem_resposta', mensagem: err.message };
      throw err;
    }
    const chave = normalizeAccessKey(d.access_key);
    const c = await this.consultaSegura(e, chave);
    if (!c || CSTAT_PARADA.has(c.cStat))
      return { tipo: 'sem_resposta', mensagem: 'A SEFAZ não respondeu a consulta da nota' };
    if (c.cStat === '217') {
      if (d.status === 'processing') await this.marcar(tenantId, d, NAO_RECEBIDA);
      return { tipo: 'nao_chegou' };
    }
    return { tipo: 'resposta', res: await this.adotar(e, d, chave, c) };
  }

  // ---------------------------------------------------------------- contingência

  /**
   * Transmite a NFC-e emitida em contingência off-line (a mesma nota, com a mesma chave). Lança
   * erro para a fila tentar de novo enquanto a SEFAZ não recebe.
   */
  async transmitirContingencia(tenantId: string, docId: string): Promise<FocusResponse> {
    const { d, s } = await this.ler(tenantId, docId);
    if (!d?.access_key) throw new Error('nota em contingência sem chave');
    const e = this.abrir(tenantId, s, d.kind);
    const chave = normalizeAccessKey(d.access_key);
    const signed = await this.db.withTenant({ tenantId }, (tx) =>
      lerXml(tx, d.id, 'signed', chave),
    );
    if (!signed) throw new Error('nota em contingência sem o XML assinado');
    const nota = notaGuardada(chave, signed);
    let raw: string;
    try {
      raw = await this.enviar(
        e,
        modeloDe(d.kind),
        'NfeAutorizacao',
        enviNFe(signed, idLoteAgora()),
      );
    } catch (err) {
      if (err instanceof SefazSemResposta) {
        const c = await this.consultaSegura(e, chave);
        if (c?.prot && AUTORIZADA.has(c.prot.cStat))
          return this.contingenciaRecebida(e, d, nota, c.prot);
      }
      throw new Error(`a SEFAZ ainda não recebeu a contingência: ${(err as Error).message}`);
    }
    const r = lerAutorizacao(raw);
    const p = r.prot;
    if (CSTAT_PARADA.has(r.cStat) || (p && CSTAT_PARADA.has(p.cStat)))
      throw new Error('a SEFAZ ainda está parada');
    if (r.cStat === '656' || p?.cStat === '656')
      throw new Error('a SEFAZ pediu para esperar (656)');
    if (r.cStat !== '104' || !p) return recusada(r.cStat, r.xMotivo, chave);
    if (AUTORIZADA.has(p.cStat)) return this.contingenciaRecebida(e, d, nota, p);
    if (p.cStat === '204') {
      const c = await this.consultaSegura(e, chave);
      if (c?.prot && AUTORIZADA.has(c.prot.cStat))
        return this.contingenciaRecebida(e, d, nota, c.prot);
      throw new Error('nota em duplicidade sem a consulta responder');
    }
    if (DENEGADA.has(p.cStat)) {
      await this.guardarProc(tenantId, d.id, chave, signed, p.xml);
      return denegada(chave, p);
    }
    return recusada(p.cStat, p.xMotivo, chave);
  }

  private async contingenciaRecebida(e: Emissor, d: DocOwn, nota: Nota, p: Protocolo) {
    await this.guardarProc(e.tenantId, d.id, nota.chave, nota.xml, p.xml);
    // A nota da contingência já vale: as chaves "a conferir" desta venda podem ser resolvidas.
    await this.resolverPendencias(e, {
      ...d,
      status: 'authorized',
      contingency_settled_at: new Date(),
    }).catch((err: Error) =>
      this.logger.warn(`notas a conferir ficaram para depois: ${err.message}`),
    );
    const res = autorizada(nota, p);
    res.body.contingencia_offline = true;
    res.body.contingencia_offline_efetivada = true;
    return res;
  }

  /**
   * Chaves "a conferir" de um restaurante (até 20 notas por vez, cada uma no máximo a cada 10
   * minutos). Chamada pela varredura das notas paradas. Devolve quantas notas foram olhadas.
   */
  async conferirChaves(tenantId: string): Promise<number> {
    const docs = await this.db.withTenant({ tenantId }, (tx) =>
      q<DocOwn>(
        tx,
        `SELECT ${DOC_COLS} FROM fiscal_documents d
          WHERE d.id IN (SELECT document_id FROM fiscal_key_checks
                          WHERE resolved_at IS NULL AND attempts < 200
                            AND (checked_at IS NULL OR checked_at < now() - interval '10 minutes'))
            AND NOT (d.contingency AND d.contingency_settled_at IS NULL)
          LIMIT 20`,
      ),
    );
    if (!docs.length) return 0;
    const s = await this.db.withTenant({ tenantId }, (tx) => this.config(tx));
    for (const d of docs) {
      let e: Emissor;
      try {
        e = this.abrir(tenantId, s, d.kind);
      } catch {
        return 0; // sem certificado não dá para consultar: fica para quando houver
      }
      await this.resolverPendencias(e, d);
    }
    return docs.length;
  }

  /**
   * Chaves "a conferir" de uma nota: pergunta à SEFAZ e resolve. Autorizada lá → cancela por
   * substituição (NFC-e, apontando a nota que vale) ou cancela (NF-e); não existe → inutiliza
   * (ou registra o número pulado, onde o estado não tem inutilização).
   */
  private async resolverPendencias(e: Emissor, d: DocOwn): Promise<void> {
    const abertas = await this.db.withTenant({ tenantId: e.tenantId }, (tx) =>
      q<{ id: string; access_key: string; number: number; series: number }>(
        tx,
        `SELECT id, access_key, number, series FROM fiscal_key_checks
          WHERE document_id = $1 AND resolved_at IS NULL ORDER BY created_at`,
        [d.id],
      ),
    );
    const vale =
      d.status === 'authorized' && (!d.contingency || d.contingency_settled_at) && d.access_key
        ? normalizeAccessKey(d.access_key)
        : null;
    for (const k of abertas) {
      if (k.access_key === vale) continue;
      const c = await this.consultaSegura(e, k.access_key);
      const acao = resolverOriginal(c, e.uf);
      let resolution: string | null = null;
      let note: string | null = null;
      if (acao === 'substituir') {
        if (!vale || !c?.prot?.nProt)
          note =
            'A SEFAZ autorizou esta chave e a venda não tem outra nota que valha: cancele esta nota ou fale com a contabilidade.';
        else {
          const r = await this.evento(e, k.access_key, {
            tipo: d.kind === 'nfce' ? 'substituicao' : 'cancelamento',
            nSeq: 1,
            nProt: c.prot.nProt,
            texto: 'Nota refeita em contingencia por falta de resposta da SEFAZ no envio',
            chaveSubstituta: d.kind === 'nfce' ? vale : undefined,
            docId: d.id,
          }).catch((err: Error) => ({ cStat: '', xMotivo: err.message, nProt: null }));
          if (EVENTO_OK.has(r.cStat)) resolution = 'substituida';
          else note = `${r.cStat} ${r.xMotivo}`.trim().slice(0, 500);
        }
      } else if (acao === 'inutilizar') {
        const r = await this.inutilizarFaixa(e, {
          kind: d.kind,
          serie: k.series,
          inicio: k.number,
          fim: k.number,
          justificativa: 'Numero pulado: nota sem resposta da SEFAZ refeita em contingencia',
        }).catch((err: Error) => ({ cStat: '', xMotivo: err.message, nProt: null, proc: null }));
        if (r.cStat === '102' && r.proc) {
          await this.registrarInutilizacao(e, d.kind, k.series, k.number, r.nProt, r.proc);
          resolution = 'inutilizada';
        } else note = `${r.cStat} ${r.xMotivo}`.trim().slice(0, 500);
      } else if (acao === 'registrar_pulo') resolution = 'pulada';
      else if (acao === 'nada') resolution = 'nada';
      await this.db.withTenant({ tenantId: e.tenantId }, (tx) =>
        tx.$client.query(
          `UPDATE fiscal_key_checks
              SET attempts = attempts + 1, checked_at = now(), resolution = $2, note = $3,
                  resolved_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END
            WHERE id = $1`,
          [k.id, resolution, note],
        ),
      );
    }
  }

  /** Inutilização feita pelo próprio emissor (número pulado): entra em Fiscal › Inutilizações. */
  private async registrarInutilizacao(
    e: Emissor,
    kind: Modelo,
    series: number,
    number: number,
    protocol: string | null,
    proc: string,
  ) {
    await this.db.withTenant({ tenantId: e.tenantId }, async (tx) => {
      const v = await one<{ id: string }>(
        tx,
        `INSERT INTO fiscal_voids (tenant_id, kind, environment, series, number_from, number_to, reason,
            status, sefaz_status, sefaz_message, protocol)
         VALUES ($1,$2,$3,$4,$5,$5,$6,'authorized','102','Inutilizacao de numero homologado',$7)
         RETURNING id`,
        [
          e.tenantId,
          kind,
          e.ambiente,
          series,
          number,
          'Número pulado: a nota saiu sem resposta da SEFAZ e foi refeita em contingência',
          protocol,
        ],
      );
      await guardarXml(tx, {
        tenantId: e.tenantId,
        kind: 'void',
        voidId: v!.id,
        xml: proc,
        emitidaEm: new Date(),
      });
    });
  }

  // ---------------------------------------------------------------- eventos

  private async evento(
    e: Emissor,
    chave: string,
    o: {
      tipo: 'cancelamento' | 'substituicao' | 'correcao';
      nSeq: number;
      nProt?: string;
      texto: string;
      chaveSubstituta?: string;
      docId: string;
    },
  ): Promise<{ cStat: string; xMotivo: string; nProt: string | null }> {
    const ev = eventoAssinado(
      {
        tipo: o.tipo,
        chave,
        tpAmb: e.tpAmb,
        cnpj: e.cnpj,
        dhEvento: dataHoraSefaz(new Date(), fusoDaUf(e.uf)),
        nSeq: o.nSeq,
        nProt: o.nProt,
        texto: o.texto,
        chaveSubstituta: o.chaveSubstituta,
        verAplic: verProc(),
      },
      e.cert,
    );
    let raw: string;
    try {
      raw = await this.enviar(
        e,
        modeloDaChave(chave),
        'RecepcaoEvento',
        envEvento(ev.xml, idLoteAgora()),
      );
    } catch (err) {
      if (
        err instanceof SefazForaDoAr ||
        err instanceof SefazSemResposta ||
        err instanceof SefazServicoDesativado
      )
        throw new EmissorIndisponivel(err.message);
      throw err;
    }
    let r: ReturnType<typeof lerEvento>;
    try {
      r = lerEvento(raw);
    } catch (err) {
      if (err instanceof SoapFault)
        return { cStat: '', xMotivo: `A SEFAZ recusou a mensagem: ${err.message}`, nProt: null };
      throw new EmissorIndisponivel('A resposta da SEFAZ veio incompleta');
    }
    const ret = r.evento;
    if (!ret) {
      if (CSTAT_PARADA.has(r.cStatLote)) throw new EmissorIndisponivel(r.xMotivoLote);
      return { cStat: r.cStatLote, xMotivo: r.xMotivoLote, nProt: null };
    }
    if (EVENTO_OK.has(ret.cStat))
      await this.db.withTenant({ tenantId: e.tenantId }, (tx) =>
        guardarXml(tx, {
          tenantId: e.tenantId,
          kind: 'event',
          documentId: o.docId,
          accessKey: chave,
          eventType: TP_EVENTO[o.tipo],
          sequence: o.nSeq,
          xml: procEventoNFe(ev.xml, ret.xml),
          emitidaEm: new Date(),
        }),
      );
    return { cStat: ret.cStat, xMotivo: ret.xMotivo, nProt: ret.nProt };
  }

  /** Abre o emitente para um evento da nota. */
  private async paraEvento(tenantId: string, docId: string) {
    const { d, s } = await this.ler(tenantId, docId);
    if (!d?.access_key) throw new EmissorNaoConfigurado('Nota sem chave de acesso');
    return { d, e: this.abrir(tenantId, s, d.kind), chave: normalizeAccessKey(d.access_key) };
  }

  /**
   * Cancela uma nota autorizada (evento 110111). Resposta no formato da Focus: `cancelado` ou
   * `autorizado` com o motivo da recusa. SEFAZ fora → `EmissorIndisponivel`.
   */
  async cancelar(tenantId: string, docId: string, motivo: string): Promise<FocusResponse> {
    const { d, e, chave } = await this.paraEvento(tenantId, docId);
    if (!d.protocol) throw new EmissorNaoConfigurado('Nota sem protocolo de autorização');
    let r: { cStat: string; xMotivo: string };
    try {
      r = await this.evento(e, chave, {
        tipo: 'cancelamento',
        nSeq: 1,
        nProt: d.protocol,
        texto: motivo,
        docId,
      });
    } catch (err) {
      if (err instanceof EventoInvalido)
        return { http: 422, body: { status: 'autorizado', mensagem_sefaz: err.message } };
      throw err;
    }
    if (EVENTO_OK.has(r.cStat))
      return {
        http: 200,
        body: { status: 'cancelado', status_sefaz: r.cStat, mensagem_sefaz: r.xMotivo },
      };
    if (r.cStat === '573' || r.cStat === '218' || r.cStat === '420') {
      // Já cancelada lá (evento repetido): a consulta confirma e guarda o evento.
      const c = await this.consultaSegura(e, chave);
      if (c && CANCELADA.has(c.cStat)) {
        await this.guardarEventos(tenantId, docId, chave, c);
        return {
          http: 200,
          body: { status: 'cancelado', status_sefaz: c.cStat, mensagem_sefaz: c.xMotivo },
        };
      }
    }
    return {
      http: 422,
      body: { status: 'autorizado', status_sefaz: r.cStat, mensagem_sefaz: r.xMotivo },
    };
  }

  /**
   * Carta de correção (110110, só NF-e). A última carta vale por todas, então o texto enviado
   * junta as correções anteriores com a nova (até 1000 letras).
   */
  async cartaCorrecao(
    tenantId: string,
    docId: string,
    texto: string,
    nSeq: number,
    anteriores: string[],
  ): Promise<FocusResponse> {
    const { e, chave } = await this.paraEvento(tenantId, docId);
    const junto = [...anteriores, texto].join('; ');
    if (junto.length > 1000)
      return {
        http: 422,
        body: {
          status: 'erro',
          mensagem_sefaz:
            'As correções desta nota juntas passam de 1000 letras (a última carta repete as anteriores).',
        },
      };
    let r: { cStat: string; xMotivo: string };
    try {
      r = await this.evento(e, chave, { tipo: 'correcao', nSeq, texto: junto, docId });
    } catch (err) {
      if (err instanceof EventoInvalido)
        return { http: 422, body: { status: 'erro', mensagem_sefaz: err.message } };
      throw err;
    }
    const ok = r.cStat === '135' || r.cStat === '136';
    return {
      http: ok ? 200 : 422,
      body: {
        status: ok ? 'autorizado' : 'erro',
        status_sefaz: r.cStat,
        mensagem_sefaz: r.xMotivo,
        numero_carta_correcao: nSeq,
      },
    };
  }

  // ---------------------------------------------------------------- inutilização

  private async inutilizarFaixa(
    e: Emissor,
    o: { kind: Modelo; serie: number; inicio: number; fim: number; justificativa: string },
  ): Promise<{ cStat: string; xMotivo: string; nProt: string | null; proc: string | null }> {
    if (!regrasDoEstado(e.uf).inutilizacao.valor)
      return {
        cStat: '',
        xMotivo: `A SEFAZ de ${e.uf} não tem mais o serviço de inutilização: o número fica registrado como pulado.`,
        nProt: null,
        proc: null,
      };
    const modelo = modeloDe(o.kind);
    const inut = inutNFe(
      {
        uf: e.uf,
        tpAmb: e.tpAmb,
        cnpj: e.cnpj,
        ano: dataHoraSefaz(new Date(), fusoDaUf(e.uf)).slice(2, 4),
        modelo,
        serie: o.serie,
        inicio: o.inicio,
        fim: o.fim,
        justificativa: o.justificativa,
      },
      e.cert,
    );
    let raw: string;
    try {
      raw = await this.enviar(e, modelo, 'NfeInutilizacao', inut.xml);
    } catch (err) {
      throw new EmissorIndisponivel((err as Error).message);
    }
    const r = lerInutilizacao(raw);
    return {
      cStat: r.cStat,
      xMotivo: r.xMotivo,
      nProt: r.nProt,
      proc: r.cStat === '102' ? procInutNFe(inut.xml, r.xml) : null,
    };
  }

  /** Inutiliza uma faixa da série própria (tela Fiscal › Inutilizações). */
  async inutilizar(
    tenantId: string,
    o: { kind: Modelo; serie: number; inicio: number; fim: number; motivo: string },
  ) {
    const s = await this.db.withTenant({ tenantId }, (tx) => this.config(tx));
    const e = this.abrir(tenantId, s, o.kind);
    return this.inutilizarFaixa(e, {
      kind: o.kind,
      serie: o.serie,
      inicio: o.inicio,
      fim: o.fim,
      justificativa: o.motivo,
    });
  }

  /** Guarda o XML da inutilização homologada (depois que o registro dela existe). */
  async guardarInutilizacao(tx: Tx, tenantId: string, voidId: string, xml: string) {
    await guardarXml(tx, { tenantId, kind: 'void', voidId, xml, emitidaEm: new Date() });
  }

  /**
   * Nota do emissor próprio descartada depois de recusada (ou com erro): o número que a SEFAZ
   * recusou sem registrar volta para a próxima nota. Quando não dá para saber, a chave fica "a
   * conferir": a varredura pergunta à SEFAZ e inutiliza o número se ele não virou nota.
   */
  async liberarNumero(tx: Tx, tenantId: string, d: DocOwn) {
    const serie = Number(d.series);
    if (d.provider !== 'comandou' || !d.number || !serie) return;
    if (d.sefaz_status && numeroFicaLivre(d.sefaz_status)) {
      await devolverNumero(
        tx,
        { tenantId, kind: d.kind, environment: d.environment, series: serie },
        Number(d.number),
      );
      return;
    }
    if (!d.access_key) return;
    await tx.$client.query(
      `INSERT INTO fiscal_key_checks (tenant_id, document_id, kind, environment, access_key, series, number)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (tenant_id, access_key) DO NOTHING`,
      [
        tenantId,
        d.id,
        d.kind,
        d.environment,
        normalizeAccessKey(d.access_key),
        serie,
        Number(d.number),
      ],
    );
  }

  /** O XML da nota para baixar: o nfeProc (ou a nota assinada, na contingência pendente). */
  async xmlDaNota(tx: Tx, docId: string): Promise<string | null> {
    return (await lerXml(tx, docId, 'proc')) ?? (await lerXml(tx, docId, 'signed'));
  }
}

// ---------------------------------------------------------------- respostas no formato da Focus

function autorizada(nota: Nota, p: Protocolo): FocusResponse {
  const k = lerChave(nota.chave);
  return {
    http: 200,
    body: {
      status: 'autorizado',
      status_sefaz: p.cStat,
      mensagem_sefaz: p.xMotivo,
      chave_nfe: comPrefixo(nota.chave),
      numero: String(k.numero),
      serie: String(k.serie),
      protocolo: p.nProt ?? undefined,
      qrcode_url: nota.qrCode ?? undefined,
      url_consulta_nf: nota.urlChave ?? undefined,
      contingencia_offline: false,
      contingencia_offline_efetivada: true,
    },
  };
}

function offline(nota: Nota): FocusResponse {
  const k = lerChave(nota.chave);
  return {
    http: 200,
    body: {
      status: 'autorizado',
      mensagem_sefaz: 'Emitida em contingência: a SEFAZ recebe quando voltar',
      chave_nfe: comPrefixo(nota.chave),
      numero: String(k.numero),
      serie: String(k.serie),
      qrcode_url: nota.qrCode ?? undefined,
      url_consulta_nf: nota.urlChave ?? undefined,
      contingencia_offline: true,
      contingencia_offline_efetivada: false,
    },
  };
}

function denegada(chave: string, p: Protocolo): FocusResponse {
  const k = lerChave(chave);
  return {
    http: 200,
    body: {
      status: 'denegado',
      status_sefaz: p.cStat,
      mensagem_sefaz: p.xMotivo,
      chave_nfe: comPrefixo(chave),
      numero: String(k.numero),
      serie: String(k.serie),
      protocolo: p.nProt ?? undefined,
    },
  };
}

/** Recusa: o número fica com a nota (corrigir e emitir de novo usa o mesmo, se estiver livre). */
function recusada(cStat: string | null, motivo: string, chave?: string): FocusResponse {
  const k = chave ? lerChave(chave) : null;
  return {
    http: 200,
    body: {
      status: 'erro_autorizacao',
      ...(cStat ? { status_sefaz: cStat } : {}),
      mensagem_sefaz: motivo.slice(0, 500),
      ...(k ? { numero: String(k.numero), serie: String(k.serie) } : {}),
    },
  };
}

function esperar(mensagem: string, ms = 60_000): ResultadoEnvio {
  return { tipo: 'esperar', mensagem, ms };
}

function consultar(): ResultadoEnvio {
  return {
    tipo: 'consultar',
    mensagem: 'A SEFAZ não respondeu: o Comandou consulta a nota antes de enviar de novo.',
  };
}

/** Mesmo nome de cidade, sem olhar acento, caixa e espaços ("São Paulo" = "sao  paulo"). */
function mesmoNome(a: string, b: string): boolean {
  const norm = (v: string) =>
    v
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  return !!norm(a) && norm(a) === norm(b);
}
