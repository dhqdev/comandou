import { X509Certificate } from 'node:crypto';

/**
 * Certificado intermediário que o site esqueceu de mandar.
 *
 * Alguns sites oficiais (o Portal Nacional da NF-e, 0.381) mandam só o próprio certificado, sem o
 * da autoridade intermediária que o assinou. O navegador busca a intermediária sozinho, pelo
 * endereço que vem dentro do certificado (o "CA Issuers" do AIA); o Node não busca e para com
 * UNABLE_TO_GET_ISSUER_CERT_LOCALLY. O `safeFetch` faz o mesmo que o navegador, e esta função
 * decide se o arquivo baixado pode ser usado: só uma autoridade (CA) dentro da validade, que
 * assinou o certificado do site E que foi assinada por uma autoridade em que o servidor já confia.
 * Assim a intermediária baixada nunca vira uma confiança nova: ela só completa a cadeia.
 */
export function chooseIntermediate(
  childRaw: Buffer,
  candidate: Buffer,
  trusted: readonly string[],
  now = new Date(),
): string | null {
  let inter: X509Certificate;
  let child: X509Certificate;
  try {
    inter = new X509Certificate(candidate);
    child = new X509Certificate(childRaw);
  } catch {
    return null;
  }
  if (!inter.ca) return null;
  if (new Date(inter.validTo) < now || new Date(inter.validFrom) > now) return null;
  if (!child.checkIssued(inter) || !child.verify(inter.publicKey)) return null;
  const anchored = trusted.some((pem) => {
    try {
      const t = new X509Certificate(pem);
      return inter.checkIssued(t) && inter.verify(t.publicKey);
    } catch {
      return false;
    }
  });
  return anchored ? inter.toString() : null;
}

/** Os endereços "CA Issuers" do AIA de um certificado (como o Node devolve em `infoAccess`). */
export function caIssuerUrls(infoAccess: Record<string, string[] | undefined> | undefined) {
  return (infoAccess?.['CA Issuers - URI'] ?? [])
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 2);
}
