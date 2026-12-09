import { TerminalGateway } from './terminal.gateway';
import { PlatformPasswordResetService } from './platform-password-reset.service';
import { Module } from '@nestjs/common';
import { HealthModule } from '../health/health.module';
import {
  PlatformAiController,
  PlatformAuthController,
  PlatformCepController,
  PlatformChannelsController,
  PlatformController,
  PlatformCredentialsController,
  PlatformReceiveController,
  PlatformServerController,
} from './platform.controller';
import { ReleaseFeed, ServerAgentClient } from './server-agent.service';
import { PlatformService } from './platform.service';
import { PlatformBackupService } from './platform-backup.service';
import { PlatformAiService } from './platform-ai.service';
import { PlatformCredentialsService } from './platform-credentials.service';
import { FocusClient } from '../fiscal/focus.client';
import { PlatformDatabasesService } from './platform-databases.service';
import { PlatformDbServersService } from './platform-db-servers.service';
import { PlatformMigrationsService } from './platform-migrations.service';
import { PlatformReceiveService } from './platform-receive.service';
import { PlatformVersionsService } from './platform-versions.service';
import { ContractSignController, ContractsController } from './contracts/contracts.controller';
import { ContractsService } from './contracts/contracts.service';
import { QuotesController } from './quotes/quotes.controller';
import { QuotesService } from './quotes/quotes.service';
import {
  PlatformSiteAiController,
  PlatformSiteController,
  PublicSiteController,
} from './site/site.controller';
import { SiteAiService } from './site/site-ai.service';
import { SiteService } from './site/site.service';
import { PlatformSitesService } from './platform-sites.service';
import { GatewayClient } from '../messaging/gateway.client';
import { PlatformKitchenService } from './platform-kitchen.service';
import { CepService } from '../store/cep.service';
import { GeocoderService } from '../delivery/geocoder.service';
import { PlatformChannelsService } from './platform-channels.service';
import { PlatformCacheService } from './platform-cache.service';
import { PlatformFiscalController } from './platform-fiscal.controller';
import { PlatformFiscalService } from './platform-fiscal.service';
import { PlatformFiscalPanelService } from './platform-fiscal-panel.service';
import { SupportDeskModule } from '../support-desk/support-desk.module';

/** Painel Super Admin (admin.<domínio base>): caminho privilegiado separado e auditado. */
@Module({
  // Suporte: o aviso de certificado do Emissor fiscal também vai como mensagem na conversa.
  imports: [HealthModule, SupportDeskModule],
  controllers: [
    PlatformAuthController,
    PlatformCepController,
    PlatformChannelsController,
    PlatformController,
    PlatformAiController,
    PlatformCredentialsController,
    PlatformServerController,
    PlatformReceiveController,
    ContractsController,
    QuotesController,
    ContractSignController,
    PublicSiteController,
    PlatformSiteController,
    PlatformSiteAiController,
    PlatformFiscalController,
  ],
  providers: [
    PlatformService,
    PlatformPasswordResetService,
    PlatformBackupService,
    PlatformAiService,
    PlatformCredentialsService,
    FocusClient,
    PlatformDatabasesService,
    PlatformDbServersService,
    PlatformMigrationsService,
    PlatformReceiveService,
    PlatformVersionsService,
    ContractsService,
    QuotesService,
    SiteService,
    SiteAiService,
    PlatformSitesService,
    PlatformKitchenService,
    CepService,
    // Mapa da conversa de criar no site (0.286): acha o restaurante pelo CEP e pelo número.
    GeocoderService,
    PlatformChannelsService,
    PlatformCacheService,
    PlatformFiscalService,
    PlatformFiscalPanelService,
    GatewayClient,
    ServerAgentClient,
    ReleaseFeed,
    TerminalGateway,
  ],
  // O menu do Super Admin pelo WhatsApp (platform-whatsapp) lê pelos mesmos serviços das telas.
  exports: [
    PlatformService,
    PlatformBackupService,
    PlatformCacheService,
    PlatformDatabasesService,
    PlatformDbServersService,
    PlatformVersionsService,
    PlatformSitesService,
    PlatformFiscalService,
    PlatformFiscalPanelService,
  ],
})
export class PlatformModule {}
