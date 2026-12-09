import { Module } from '@nestjs/common';
import { PlatformModule } from '../platform/platform.module';
import { PlatformWhatsAppModule } from '../platform-whatsapp/platform-whatsapp.module';
import { ServerAgentClient } from '../platform/server-agent.service';
import { TelegramAlerts } from './telegram-alerts.service';
import { TelegramBot } from './telegram-bot.service';
import { TelegramClient } from './telegram.client';
import {
  TelegramController,
  TelegramCredentialController,
  TelegramWebhookController,
} from './telegram.controller';
import { TelegramSender } from './telegram-sender.service';
import { TelegramService } from './telegram.service';
import { TelegramVm } from './telegram-vm.service';

/**
 * Super Admin › Telegram: o bot do painel (menu em botões, leituras da VM e do sistema, ações
 * com confirmação), os avisos automáticos e o resumo do dia. As leituras do sistema são as do
 * menu do WhatsApp (PlatformWaChecks); a VM vem do agente do servidor.
 */
@Module({
  imports: [PlatformModule, PlatformWhatsAppModule],
  controllers: [TelegramController, TelegramCredentialController, TelegramWebhookController],
  providers: [
    ServerAgentClient,
    TelegramClient,
    TelegramSender,
    TelegramVm,
    TelegramAlerts,
    TelegramBot,
    TelegramService,
  ],
  exports: [TelegramClient],
})
export class PlatformTelegramModule {}
