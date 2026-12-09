import { Global, Module } from '@nestjs/common';
import { CnpjService } from '../cnpj/cnpj.service';
import { EmissorDaPlataforma } from '../fiscal/emissor/plataforma';
import { PlatformAuthService, PlatformHostGuard, PlatformSessionGuard } from './platform-auth';
import { PlatformDb } from './platform-db.service';

/**
 * Pool da plataforma e guardas do painel, compartilhados pelo painel e pela cobrança. A
 * configuração do emissor fiscal (`EmissorDaPlataforma`) mora aqui para ser uma só: o painel
 * esquece o cache ao salvar e o emissor do restaurante lê o mesmo objeto. O mesmo vale para a
 * consulta de CNPJ (`CnpjService`): a chave salva em Credenciais vale para o painel e os restaurantes.
 */
@Global()
@Module({
  providers: [
    PlatformDb,
    PlatformAuthService,
    PlatformHostGuard,
    PlatformSessionGuard,
    EmissorDaPlataforma,
    CnpjService,
  ],
  exports: [
    PlatformDb,
    PlatformAuthService,
    PlatformHostGuard,
    PlatformSessionGuard,
    EmissorDaPlataforma,
    CnpjService,
  ],
})
export class PlatformDbModule {}
