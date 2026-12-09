import { isUf } from '@comandou/shared/sefaz';

/** O que o emissor do Comandou precisa ver da configuração do restaurante (nada cifrado). */
export interface ConfigVisivel {
  cnpj: string | null;
  company: object | null;
  ibge_code: string | null;
  own_cert_set: boolean;
}

export type PendenciaChave = 'cnpj' | 'empresa' | 'uf' | 'ibge' | 'certificado' | 'chave';

/**
 * Uma coisa que falta, com o lugar onde se arruma: `focus` é o `data-search-id` do campo em
 * Fiscal › Configuração › Emissor do Comandou do restaurante (o link abre com `?foco=` e o campo
 * pisca); `null` quando não é no restaurante (a chave do servidor, em Super Admin › Credenciais).
 */
export interface Pendencia {
  key: PendenciaChave;
  text: string;
  focus: string | null;
}

/** Campo de cada pendência na tela do restaurante (os ids existem em `OwnEmitterTab.tsx`). */
export const PENDENCIA_FOCO: Record<PendenciaChave, string | null> = {
  cnpj: 'secao-empresa-proprio',
  empresa: 'secao-empresa-proprio',
  uf: 'secao-empresa-proprio',
  ibge: 'campo-ibge-proprio',
  certificado: 'campo-certificado-proprio',
  chave: null,
};

/**
 * O que falta para o emissor do Comandou emitir (lista vazia = pronto), com o lugar de cada uma.
 * Não abre o certificado: serve para a tela do restaurante, para a troca de emissor no Super Admin
 * e para recusar a nota antes de criar. `chaveDoServidor`: a INTEGRATIONS_KEY existe.
 */
export function listaDePendencias(
  s: ConfigVisivel | null | undefined,
  chaveDoServidor: boolean,
): Pendencia[] {
  const out: Pendencia[] = [];
  const add = (key: PendenciaChave, text: string) =>
    out.push({ key, text, focus: PENDENCIA_FOCO[key] });
  const c = (s?.company ?? null) as Record<string, unknown> | null;
  if (!s?.cnpj) add('cnpj', 'o CNPJ do restaurante');
  if (!c?.nome || !c.inscricaoEstadual || !c.logradouro || !c.municipio)
    add('empresa', 'os dados da empresa (razão social, inscrição estadual e endereço)');
  if (!c?.uf || !isUf(String(c.uf).toUpperCase())) add('uf', 'o estado (UF) da empresa');
  if (!s?.ibge_code) add('ibge', 'o código IBGE do município');
  if (!s?.own_cert_set) add('certificado', 'o certificado digital A1');
  if (!chaveDoServidor) add('chave', 'a chave de cifra do servidor (INTEGRATIONS_KEY)');
  return out;
}

/** O mesmo que `listaDePendencias`, só os textos (mensagens de erro e o retrato da IA). */
export function pendenciasDoEmissor(
  s: ConfigVisivel | null | undefined,
  chaveDoServidor: boolean,
): string[] {
  return listaDePendencias(s, chaveDoServidor).map((p) => p.text);
}
