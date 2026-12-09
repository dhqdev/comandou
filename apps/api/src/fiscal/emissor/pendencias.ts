import { isUf } from '@comandou/shared/sefaz';

/** O que o emissor do Comandou precisa ver da configuração do restaurante (nada cifrado). */
export interface ConfigVisivel {
  cnpj: string | null;
  company: object | null;
  ibge_code: string | null;
  own_cert_set: boolean;
}

/**
 * O que falta para o emissor do Comandou emitir (lista vazia = pronto), em palavras da tela.
 * Não abre o certificado: serve para a tela do restaurante, para a troca de emissor no Super Admin
 * e para recusar a nota antes de criar. `chaveDoServidor`: a INTEGRATIONS_KEY existe.
 */
export function pendenciasDoEmissor(
  s: ConfigVisivel | null | undefined,
  chaveDoServidor: boolean,
): string[] {
  const out: string[] = [];
  const c = (s?.company ?? null) as Record<string, unknown> | null;
  if (!s?.cnpj) out.push('o CNPJ do restaurante');
  if (!c?.nome || !c.inscricaoEstadual || !c.logradouro || !c.municipio)
    out.push('os dados da empresa (razão social, inscrição estadual e endereço)');
  if (!c?.uf || !isUf(String(c.uf).toUpperCase())) out.push('o estado (UF) da empresa');
  if (!s?.ibge_code) out.push('o código IBGE do município');
  if (!s?.own_cert_set) out.push('o certificado digital A1');
  if (!chaveDoServidor) out.push('a chave de cifra do servidor (INTEGRATIONS_KEY)');
  return out;
}
