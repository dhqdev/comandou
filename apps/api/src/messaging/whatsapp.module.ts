import { Module } from '@nestjs/common';
import { GatewayClient } from './gateway.client';
import { WaInboxController } from './wa-inbox.controller';
import { WaInboxService } from './wa-inbox.service';
import { WhatsAppInboundService } from './whatsapp-inbound.service';
import { WhatsAppInternalController } from './whatsapp-internal.controller';

/**
 * Conexão do WhatsApp por QR Code (gateway Baileys): cliente do gateway (enviar, "digitando...",
 * lido, reação, online) e a entrada das mensagens recebidas. Quem atende o cliente importa este
 * módulo e se registra em WhatsAppInboundService.onMessage. A caixa de conversas do sistema
 * (WaInboxService) grava tudo o que passa no número, e quem envia registra nela o que mandou.
 */
@Module({
  controllers: [WhatsAppInternalController, WaInboxController],
  providers: [GatewayClient, WhatsAppInboundService, WaInboxService],
  exports: [GatewayClient, WhatsAppInboundService, WaInboxService],
})
export class WhatsAppModule {}
