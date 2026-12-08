/**
 * Contextos da cifra (common/secret-box) dos segredos do emissor próprio. O contexto prende o
 * valor ao restaurante (e ao ambiente, no CSC): copiado para outro restaurante, não abre.
 * Nunca registre estes valores em log, tela, auditoria ou prompt de IA.
 */
export const SEGREDO = {
  certificado: (tenantId: string) => `emissor-certificado:${tenantId}`,
  senha: (tenantId: string) => `emissor-senha:${tenantId}`,
  csc: (tenantId: string, ambiente: 'homologacao' | 'producao') =>
    `emissor-csc-${ambiente}:${tenantId}`,
  /** CSRT do responsável técnico (configuração da plataforma), por estado. */
  csrt: (uf: string) => `emissor-csrt:${uf}`,
};

/** CSC guardado: id (até 6 números) e o código. */
export interface CscGuardado {
  id: string;
  csc: string;
}
