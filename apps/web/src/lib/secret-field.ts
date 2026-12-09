/**
 * Campo de segredo que não é login (CSRT, CSC, senha do certificado, token): o navegador e os
 * gerenciadores de senha não preenchem com a senha salva do painel. Só `autoComplete="off"` não
 * basta: o Chrome ignora em campo de senha e cola a senha do login (0.380, Super Admin › Emissor
 * fiscal › Configuração apareceu com o CSRT já cheio de bolinhas).
 */
export const SECRET_FIELD = {
  type: 'password',
  autoComplete: 'new-password',
  'data-1p-ignore': 'true',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
} as const;

/** Campo de texto ao lado de um segredo: não vira "usuário" para o gerenciador de senhas. */
export const NOT_LOGIN_FIELD = {
  autoComplete: 'off',
  'data-1p-ignore': 'true',
  'data-lpignore': 'true',
  'data-form-type': 'other',
} as const;
