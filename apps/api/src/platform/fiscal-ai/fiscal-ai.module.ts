import { Module } from '@nestjs/common';
import { TicketsModule } from '../../tickets/tickets.module';
import { PlatformModule } from '../platform.module';
import { PlatformFiscalAiController } from './fiscal-ai.controller';
import { FiscalAskService } from './fiscal-ask.service';
import { FiscalDailyService } from './fiscal-daily.service';
import { FiscalSourceReader } from './source-reader';

/**
 * IA do Emissor fiscal (0.377): leitura diária das 7h e Pergunte à IA, pela chave do sistema
 * (fonte `emissor` em Tokens de IA). Guia: docs/emissor-fiscal.md.
 */
@Module({
  imports: [PlatformModule, TicketsModule],
  controllers: [PlatformFiscalAiController],
  providers: [FiscalDailyService, FiscalAskService, FiscalSourceReader],
  exports: [FiscalDailyService],
})
export class FiscalAiModule {}
