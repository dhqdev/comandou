import { Injectable } from '@nestjs/common';
import { MailService } from '../mail/mail.service';
import type { OutgoingAttachment } from '../mail/providers';
import { logoPng } from '../birthdays/birthday-image';

/** `cid:` da logo do restaurante no e-mail (o HTML aponta para ela). */
export const STORE_LOGO_CID = 'logo@restaurante';

export interface CustomerEmail {
  /** O que é o e-mail (aparece em Super Admin › E-mail › Envios). */
  event: string;
  tenantId: string;
  to: string;
  toName?: string | null;
  /** Nome do remetente: o restaurante. */
  fromName: string;
  subject: string;
  html: string;
  text: string;
  /** Logo do restaurante, já pronta por `logoAttachment` (vai embutida, `cid:`). */
  logo?: OutgoingAttachment | null;
}

/**
 * A logo da loja (Loja online › Aparência; sem logo, o ícone da aba) como anexo embutido do
 * e-mail: PNG de até 192 px (aparece com 80 px no topo, nítido em tela de celular), que todo leitor de e-mail abre (o WebP do sistema não abre no
 * Outlook). Embutida, aparece sem o cliente liberar imagens de fora.
 */
export async function logoAttachment(
  m: { type: string; bytes: Buffer } | null | undefined,
): Promise<OutgoingAttachment | null> {
  const png = await logoPng(m, 192);
  if (!png) return null;
  return {
    filename: png.type === 'image/png' ? 'logo.png' : 'logo.jpg',
    contentType: png.type,
    contentId: STORE_LOGO_CID,
    data: png.bytes,
  };
}

/**
 * E-mails para os clientes dos restaurantes (hoje, o código de nova senha). Saem pelo envio do
 * próprio Comandou (Super Admin › E-mail), com o nome e a logo do restaurante. O conteúdo
 * tem um código: fica cifrado na fila e é apagado assim que sai. Sem envio configurado, não
 * manda nada.
 */
@Injectable()
export class CustomerMailService {
  constructor(private readonly mail: MailService) {}

  /** Dá para mandar e-mail ao cliente? */
  ready() {
    return this.mail.ready();
  }

  /** Envia na hora; devolve false se não há envio configurado ou se o provedor não aceitou. */
  async send(m: CustomerEmail): Promise<boolean> {
    if (!(await this.mail.ready())) return false;
    try {
      const r = await this.mail.send({
        kind: m.event,
        tenantId: m.tenantId,
        from: { name: m.fromName },
        to: [{ email: m.to, name: m.toName ?? undefined }],
        subject: m.subject,
        html: m.html,
        text: m.text,
        sensitive: true,
        ...(m.logo ? { attachments: [m.logo] } : {}),
      });
      return r.ok;
    } catch {
      return false;
    }
  }
}
