import { UF_IBGE, type Uf } from '@comandou/shared/sefaz';
import { assinar, type Certificado } from './assinatura';
import { lerChave } from './chave';
import { NFE_NS, VERSAO } from './nfe-xml';
import { clean, join, tag, val } from './xml';

/**
 * Mensagens para a SEFAZ além da nota: situação do serviço, consulta pela chave, eventos
 * (cancelamento, cancelamento por substituição, carta de correção) e inutilização.
 */

type Cert = Pick<Certificado, 'chave' | 'certBase64'>;

/** Situação do serviço do estado (NfeStatusServico). */
export function consStatServ(uf: Uf, tpAmb: 1 | 2): string {
  return tag(
    'consStatServ',
    join(val('tpAmb', tpAmb), val('cUF', UF_IBGE[uf]), val('xServ', 'STATUS')),
    {
      xmlns: NFE_NS,
      versao: VERSAO,
    },
  );
}

/** Consulta da nota pela chave (NfeConsultaProtocolo): antes de qualquer reenvio. */
export function consSitNFe(chave: string, tpAmb: 1 | 2): string {
  return tag(
    'consSitNFe',
    join(val('tpAmb', tpAmb), val('xServ', 'CONSULTAR'), val('chNFe', chave)),
    {
      xmlns: NFE_NS,
      versao: VERSAO,
    },
  );
}

export const EVENTO_VERSAO = '1.00';

/** Tipos de evento que o emissor próprio manda. */
export const TP_EVENTO = {
  cancelamento: '110111',
  substituicao: '110112',
  correcao: '110110',
} as const;
export type TipoEvento = keyof typeof TP_EVENTO;

/** Texto fixo da carta de correção (o leiaute aceita só este, sem acentos). */
export const CCE_COND_USO =
  'A Carta de Correcao e disciplinada pelo paragrafo 1o-A do art. 7o do Convenio S/N, de 15 de dezembro de 1970 e pode ser utilizada para regularizacao de erro ocorrido na emissao de documento fiscal, desde que o erro nao esteja relacionado com: I - as variaveis que determinam o valor do imposto tais como: base de calculo, aliquota, diferenca de preco, quantidade, valor da operacao ou da prestacao; II - a correcao de dados cadastrais que implique mudanca do remetente ou do destinatario; III - a data de emissao ou de saida.';

/** Até 20 cartas de correção por nota; cada nova substitui as anteriores. */
export const CCE_MAXIMO = 20;

export class EventoInvalido extends Error {}

export interface EventoInput {
  tipo: TipoEvento;
  chave: string;
  tpAmb: 1 | 2;
  /** CNPJ do emitente (o mesmo da chave). */
  cnpj: string;
  dhEvento: string;
  /** Sequência do evento (1 no cancelamento; 1 a 20 na carta de correção). */
  nSeq: number;
  /** Protocolo de autorização da nota (cancelamentos). */
  nProt?: string;
  /** Justificativa (cancelamentos, 15 a 255 letras) ou texto da correção (15 a 1000). */
  texto: string;
  /** Cancelamento por substituição: a chave da nota que substitui e a versão do programa. */
  chaveSubstituta?: string;
  verAplic?: string;
}

/** Id do evento: "ID" + tipo + chave + sequência com 2 números. */
export const idEvento = (tp: string, chave: string, nSeq: number) =>
  `ID${tp}${chave}${String(nSeq).padStart(2, '0')}`;

function detEvento(e: EventoInput, cUF: string): string {
  const just = clean(e.texto, e.tipo === 'correcao' ? 1000 : 255);
  if (just.length < 15)
    throw new EventoInvalido(
      e.tipo === 'correcao'
        ? 'Escreva a correção com pelo menos 15 letras.'
        : 'Escreva o motivo com pelo menos 15 letras.',
    );
  if (e.tipo === 'correcao')
    return tag(
      'detEvento',
      join(
        val('descEvento', 'Carta de Correcao'),
        val('xCorrecao', just),
        val('xCondUso', CCE_COND_USO),
      ),
      { versao: EVENTO_VERSAO },
    );
  if (!e.nProt) throw new EventoInvalido('Falta o protocolo de autorização da nota.');
  if (e.tipo === 'cancelamento')
    return tag(
      'detEvento',
      join(val('descEvento', 'Cancelamento'), val('nProt', e.nProt), val('xJust', just)),
      { versao: EVENTO_VERSAO },
    );
  if (!e.chaveSubstituta) throw new EventoInvalido('Falta a chave da nota que substitui.');
  return tag(
    'detEvento',
    join(
      val('descEvento', 'Cancelamento por substituicao'),
      val('cOrgaoAutor', cUF),
      val('tpAutor', '1'),
      val('verAplic', clean(e.verAplic ?? 'Comandou', 20)),
      val('nProt', e.nProt),
      val('xJust', just),
      val('chNFeRef', e.chaveSubstituta),
    ),
    { versao: EVENTO_VERSAO },
  );
}

export interface EventoAssinado {
  id: string;
  /** `<evento xmlns=…>` assinado. */
  xml: string;
}

/** Monta e assina um evento. O órgão é o estado da chave. */
export function eventoAssinado(e: EventoInput, cert: Cert): EventoAssinado {
  const k = lerChave(e.chave);
  if (e.tipo === 'correcao' && k.modelo !== '55')
    throw new EventoInvalido('Carta de correção só existe para NF-e.');
  if (e.tipo === 'correcao' && (e.nSeq < 1 || e.nSeq > CCE_MAXIMO))
    throw new EventoInvalido('A nota já tem 20 cartas de correção: não cabe outra.');
  const tp = TP_EVENTO[e.tipo];
  const id = idEvento(tp, e.chave, e.nSeq);
  const inf = tag(
    'infEvento',
    join(
      val('cOrgao', k.cUF),
      val('tpAmb', e.tpAmb),
      val('CNPJ', e.cnpj),
      val('chNFe', e.chave),
      val('dhEvento', e.dhEvento),
      val('tpEvento', tp),
      val('nSeqEvento', e.nSeq),
      val('verEvento', EVENTO_VERSAO),
      detEvento(e, k.cUF),
    ),
    { Id: id },
  );
  const { signature } = assinar(inf, NFE_NS, cert);
  return { id, xml: tag('evento', inf + signature, { xmlns: NFE_NS, versao: EVENTO_VERSAO }) };
}

/** Lote de um evento só (RecepcaoEvento). */
export function envEvento(evento: string, idLote: string): string {
  return tag('envEvento', val('idLote', idLote) + evento, { xmlns: NFE_NS, versao: EVENTO_VERSAO });
}

/** Evento com o retorno da SEFAZ: o XML que se guarda junto da nota. */
export function procEventoNFe(evento: string, retEvento: string): string {
  return tag('procEventoNFe', evento + retEvento, { xmlns: NFE_NS, versao: EVENTO_VERSAO });
}

export interface InutilizacaoInput {
  uf: Uf;
  tpAmb: 1 | 2;
  cnpj: string;
  /** Ano com 2 números ("26"). */
  ano: string;
  modelo: '55' | '65';
  serie: number;
  inicio: number;
  fim: number;
  justificativa: string;
}

/** Id da inutilização: "ID" + cUF + ano + CNPJ + modelo + série(3) + início(9) + fim(9). */
export const idInutilizacao = (i: InutilizacaoInput) =>
  `ID${UF_IBGE[i.uf]}${i.ano}${i.cnpj}${i.modelo}${String(i.serie).padStart(3, '0')}${String(i.inicio).padStart(9, '0')}${String(i.fim).padStart(9, '0')}`;

/** Pedido de inutilização assinado (só nos estados que ainda têm o serviço). */
export function inutNFe(i: InutilizacaoInput, cert: Cert): { id: string; xml: string } {
  const just = clean(i.justificativa, 255);
  if (just.length < 15) throw new EventoInvalido('Escreva o motivo com pelo menos 15 letras.');
  if (!/^\d{2}$/.test(i.ano)) throw new EventoInvalido('Ano com 2 números.');
  if (i.inicio < 1 || i.fim < i.inicio || i.fim > 999_999_999)
    throw new EventoInvalido('Faixa de números inválida.');
  const id = idInutilizacao(i);
  const inf = tag(
    'infInut',
    join(
      val('tpAmb', i.tpAmb),
      val('xServ', 'INUTILIZAR'),
      val('cUF', UF_IBGE[i.uf]),
      val('ano', i.ano),
      val('CNPJ', i.cnpj),
      val('mod', i.modelo),
      val('serie', i.serie),
      val('nNFIni', i.inicio),
      val('nNFFin', i.fim),
      val('xJust', just),
    ),
    { Id: id },
  );
  const { signature } = assinar(inf, NFE_NS, cert);
  return { id, xml: tag('inutNFe', inf + signature, { xmlns: NFE_NS, versao: VERSAO }) };
}

/** Inutilização com o retorno da SEFAZ (o XML que se guarda). */
export function procInutNFe(inut: string, retInut: string): string {
  return tag('procInutNFe', inut + retInut, { xmlns: NFE_NS, versao: VERSAO });
}
