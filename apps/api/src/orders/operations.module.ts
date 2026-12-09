import { Module } from '@nestjs/common';
import { CourierPayController } from '../delivery/courier-pay.controller';
import { CourierPayService } from '../delivery/courier-pay.service';
import { DeliveryController } from '../delivery/delivery.controller';
import { DeliveryService } from '../delivery/delivery.service';
import { GeocoderService } from '../delivery/geocoder.service';
import { CepService } from '../store/cep.service';
import { ZonesController } from '../delivery/zones.controller';
import { ZonesService } from '../delivery/zones.service';
import { BankController } from '../finance/bank.controller';
import { FinanceCloseController } from '../finance/finance-close.controller';
import { FinanceController } from '../finance/finance.controller';
import { FiscalController } from '../fiscal/fiscal.controller';
import { FiscalService } from '../fiscal/fiscal.service';
import { EmissorProprioService } from '../fiscal/emissor/emissor.service';
import { SefazStatusService } from '../fiscal/emissor/sefaz-status.service';
import { FiscalExtraService } from '../fiscal/fiscal-extra.service';
import { NcmService } from '../fiscal/ncm.service';
import { FiscalOwnService } from '../fiscal/fiscal-own.service';
import { FiscalRulesService } from '../fiscal/fiscal-rules.service';
import { FocusClient } from '../fiscal/focus.client';
import { AgendaController } from '../agenda/agenda.controller';
import { AgendaService } from '../agenda/agenda.service';
import { BirthdaysController } from '../birthdays/birthdays.controller';
import { BirthdaysService } from '../birthdays/birthdays.service';
import { MessagingController } from '../messaging/messaging.controller';
import { WhatsAppModule } from '../messaging/whatsapp.module';
import { MessagingService } from '../messaging/messaging.service';
import { WhatsAppClient } from '../messaging/whatsapp.client';
import { PrintAgentController, PrintingController } from '../printing/printing.controller';
import { PrintingService } from '../printing/printing.service';
import { TemplateAiService } from '../printing/template-ai.service';
import { StockController } from '../stock/stock.controller';
import { StockService } from '../stock/stock.service';
import { StockCostsService } from '../stock/stock-costs.service';
import { StockOpsService } from '../stock/stock-ops.service';
import { StockSectionsController } from '../stock/stock-sections.controller';
import { UsersController } from '../users/users.controller';
import { StaffPayController } from '../users/staff-pay.controller';
import { StaffPayService } from '../users/staff-pay.service';
import { StaffAccountController } from '../users/account.controller';
import { CashController } from '../cash/cash.controller';
import { CashService } from '../cash/cash.service';
import { KitchenController } from '../kitchen/kitchen.controller';
import { KitchenService } from '../kitchen/kitchen.service';
import { ReportsController } from '../reports/reports.controller';
import {
  AccountReservationsController,
  PublicReservationsController,
  ReservationsController,
} from '../reservations/reservations.controller';
import { ReservationsService } from '../reservations/reservations.service';
import { SetupController } from '../setup/setup.controller';
import { SalonController, TabsController } from '../tables/tabs.controller';
import { TabsService } from '../tables/tabs.service';
import { TableSelfController, TableServiceController } from '../tables/table-self.controller';
import { TableSelfService } from '../tables/table-self.service';
import { WaitersController } from '../tables/waiters.controller';
import { AccountController, CustomersController } from '../store/account.controller';
import { StoreReviewsController } from '../store/reviews.controller';
import { MenuPixelReportController, StorePixelController } from '../store/pixel.controller';
import { CustomersService } from '../store/customers.service';
import { AccountPrivacyController, StaffPrivacyController } from '../store/privacy.controller';
import { PrivacyService } from '../store/privacy.service';
import { CustomerMailService } from '../store/customer-mail.service';
import { MediaController, StoreController } from '../store/store.controller';
import { PrivacyFactsService } from '../store/privacy-facts.service';
import { StoreVideosController } from '../store/store-videos.controller';
import { PixReceiptsController } from '../store/pix.controller';
import { PixService } from '../store/pix.service';
import { StoreService } from '../store/store.service';
import { SearchController } from '../search/search.controller';
import {
  PublicStoreChatController,
  SupportChatController,
} from '../store-chat/store-chat.controller';
import { StoreChatService } from '../store-chat/store-chat.service';
import { CommunityController, StoreCommunityController } from '../community/community.controller';
import { CommunityService } from '../community/community.service';
import { LoyaltyController } from '../loyalty/loyalty.controller';
import { CouponsController, StoreCouponsController } from '../coupons/coupons.controller';
import { CouponsService } from '../coupons/coupons.service';
import { AppContentController, StoreAppController } from '../app-content/app-content.controller';
import { AppContentService } from '../app-content/app-content.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import {
  OnlinePayAdminController,
  OnlinePayController,
  OnlinePayStoreController,
  PagBankCallbackController,
} from '../online-pay/online-pay.controller';
import { OnlinePayAdminService } from '../online-pay/online-pay-admin.service';
import { OnlinePayService } from '../online-pay/online-pay.service';
import { OrdersController, PaymentsController } from './orders.controller';
import { OrdersService } from './orders.service';

/** Operação e retaguarda do restaurante: pedidos, salão, cozinha, caixa, estoque, entregas, impressão, financeiro, equipe, nota fiscal, WhatsApp (com o parabéns de aniversário) e a agenda pessoal. */
@Module({
  imports: [WhatsAppModule],
  controllers: [
    StaffAccountController,
    OrdersController,
    PaymentsController,
    TabsController,
    TableSelfController,
    TableServiceController,
    SalonController,
    WaitersController,
    KitchenController,
    CashController,
    ReportsController,
    SetupController,
    StockController,
    StockSectionsController,
    DeliveryController,
    CourierPayController,
    ZonesController,
    PrintingController,
    PrintAgentController,
    FinanceController,
    FinanceCloseController,
    BankController,
    UsersController,
    StaffPayController,
    FiscalController,
    MessagingController,
    AgendaController,
    BirthdaysController,
    StoreController,
    MediaController,
    StoreVideosController,
    AccountController,
    AccountPrivacyController,
    StaffPrivacyController,
    CustomersController,
    StoreReviewsController,
    StoreCommunityController,
    CommunityController,
    StorePixelController,
    MenuPixelReportController,
    SearchController,
    ReservationsController,
    PublicReservationsController,
    AccountReservationsController,
    LoyaltyController,
    CouponsController,
    StoreCouponsController,
    AppContentController,
    StoreAppController,
    PublicStoreChatController,
    SupportChatController,
    PixReceiptsController,
    OnlinePayController,
    OnlinePayStoreController,
    PagBankCallbackController,
    OnlinePayAdminController,
  ],
  providers: [
    PrivacyFactsService,
    OrdersService,
    CashService,
    TabsService,
    KitchenService,
    StockService,
    StockCostsService,
    StockOpsService,
    PrintingService,
    TemplateAiService,
    DeliveryService,
    CourierPayService,
    StaffPayService,
    TableSelfService,
    ZonesService,
    GeocoderService,
    CepService,
    FiscalService,
    EmissorProprioService,
    SefazStatusService,
    FiscalRulesService,
    FiscalExtraService,
    NcmService,
    FiscalOwnService,
    FocusClient,
    MessagingService,
    AgendaService,
    BirthdaysService,
    WhatsAppClient,
    StoreService,
    CustomersService,
    PrivacyService,
    CustomerMailService,
    ReservationsService,
    LoyaltyService,
    CommunityService,
    CouponsService,
    AppContentService,
    StoreChatService,
    PixService,
    OnlinePayService,
    OnlinePayAdminService,
  ],
  // A camada dos aplicativos de delivery cria e move pedidos pelas mesmas regras.
  exports: [
    OrdersService,
    StoreService,
    CustomersService,
    ZonesService,
    GeocoderService,
    LoyaltyService,
  ],
})
export class OperationsModule {}
