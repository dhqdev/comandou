import { regrasDoEstado, SEFAZ_SVC, type Uf } from '@comandou/shared/sefaz';
import { clean } from './xml';

/**
 * Contingência do emissor próprio.
 *
 * NFC-e (modelo 65): off-line, `tpEmis` 9. A nota é assinada e impressa na hora (o cupom diz
 * "EMITIDA EM CONTINGÊNCIA"), e o emissor transmite a MESMA nota (mesma série, número, chave e
 * cNF) assim que a SEFAZ volta, em até 24 horas. Antes de autorizada ela não pode ser cancelada:
 * o cancelamento espera a autorização. Estados que recusam a off-line (rejeição 712, hoje SC)
 * ficam sem ela: a nota espera a SEFAZ voltar.
 *
 * NF-e (modelo 55): SVC, a SEFAZ virtual de contingência do estado (SVC-AN = `tpEmis` 6,
 * SVC-RS = `tpEmis` 7). A nota vai para outro endereço, autorizada lá na hora.
 *
 * Quando a nota normal (`tpEmis` 1) saiu e não houve resposta, a regra é consultar pela chave
 * antes de tudo (`decidirSemResposta`). Se a consulta também falha, a venda sai numa nota NOVA
 * em contingência (outro número) e a primeira fica "a conferir": se a SEFAZ a tiver autorizado,
 * ela é cancelada por substituição (evento 110112, apontando a nota da contingência); se não
 * existir lá, o número é inutilizado onde o estado ainda tem o serviço.
 */

export type TpEmis = 1 | 6 | 7 | 9;

export type ModoContingencia = { tpEmis: 9; svc: null } | { tpEmis: 6 | 7; svc: 'SVCAN' | 'SVCRS' };

/** Contingência possível para o estado e o modelo; `null` = sem contingência (a nota espera). */
export function contingenciaPara(uf: Uf, modelo: '55' | '65'): ModoContingencia | null {
  if (modelo === '65')
    return regrasDoEstado(uf).contingenciaOffline.valor.permitida ? { tpEmis: 9, svc: null } : null;
  const svc = SEFAZ_SVC[uf];
  if (svc === 'SVCAN') return { tpEmis: 6, svc };
  if (svc === 'SVCRS') return { tpEmis: 7, svc };
  return null;
}

/** Texto que vai no `xJust` da nota em contingência (15 a 256 letras). */
export const JUSTIFICATIVA_PADRAO =
  'SEFAZ do estado fora do ar ou sem resposta no momento da venda';

/** `dhCont` e `xJust` da nota em contingência. */
export function dadosContingencia(
  dhCont: string,
  motivo?: string | null,
): { dhCont: string; xJust: string } {
  const xJust = clean(motivo || JUSTIFICATIVA_PADRAO, 256);
  return { dhCont, xJust: xJust.length >= 15 ? xJust : JUSTIFICATIVA_PADRAO };
}

/** Até quando a NFC-e off-line precisa chegar à SEFAZ (pela regra do estado, 24 horas). */
export function prazoTransmitir(emitidaEm: Date, uf: Uf): Date {
  const horas = regrasDoEstado(uf).contingenciaOffline.valor.transmitirEmHoras;
  return new Date(emitidaEm.getTime() + horas * 3_600_000);
}

/** Faltam menos de 6 horas (ou já passou): o Super Admin recebe o aviso. */
export function prazoApertado(emitidaEm: Date, uf: Uf, agora = new Date()): boolean {
  return prazoTransmitir(emitidaEm, uf).getTime() - agora.getTime() < 6 * 3_600_000;
}

/** Nota que ainda não foi autorizada (contingência a transmitir) não pode ser cancelada. */
export function podeCancelar(n: { tpEmis: TpEmis; autorizada: boolean }): boolean {
  return n.autorizada;
}

/** Texto do cupom e do DANFE da nota emitida em contingência. */
export const AVISO_CONTINGENCIA = 'EMITIDA EM CONTINGÊNCIA';
/** Texto que acompanha no cupom da NFC-e off-line (Manual do DANFE NFC-e). */
export const AVISO_CONTINGENCIA_PENDENTE = 'Pendente de autorização';

/** cStat do lote que manda para a contingência (SEFAZ parada). */
export const CSTAT_PARADA = new Set(['108', '109']);

/**
 * O que fazer quando a nota normal saiu e a SEFAZ não respondeu, pelo resultado da consulta
 * pela chave (`null` = a consulta também falhou).
 */
export type DecisaoSemResposta =
  /** A SEFAZ tem a nota: adota o protocolo (100/150) ou a recusa (110, 301…). */
  | { acao: 'adotar' }
  /** A SEFAZ não tem a nota (217): pode reenviar a mesma, com a mesma chave. */
  | { acao: 'reenviar' }
  /** A SEFAZ continua sem responder: nota nova em contingência; esta fica a conferir. */
  | { acao: 'contingencia' }
  /** Sem contingência no estado: espera e consulta de novo. */
  | { acao: 'esperar' };

export function decidirSemResposta(
  consulta: { cStat: string } | null,
  modo: ModoContingencia | null,
): DecisaoSemResposta {
  if (consulta) {
    if (consulta.cStat === '217') return { acao: 'reenviar' };
    if (!CSTAT_PARADA.has(consulta.cStat)) return { acao: 'adotar' };
  }
  return modo ? { acao: 'contingencia' } : { acao: 'esperar' };
}

/**
 * A nota normal ficou "a conferir" e a venda saiu em contingência. Pelo resultado da consulta:
 * autorizada lá → cancelar por substituição; não existe → inutilizar (se o estado tiver o
 * serviço) ou só registrar o número pulado; sem resposta → consultar de novo depois.
 */
export function resolverOriginal(
  consulta: { cStat: string } | null,
  uf: Uf,
): 'substituir' | 'inutilizar' | 'registrar_pulo' | 'consultar_depois' | 'nada' {
  if (!consulta || CSTAT_PARADA.has(consulta.cStat)) return 'consultar_depois';
  if (consulta.cStat === '100' || consulta.cStat === '150') return 'substituir';
  if (consulta.cStat === '217')
    return regrasDoEstado(uf).inutilizacao.valor ? 'inutilizar' : 'registrar_pulo';
  return 'nada';
}
