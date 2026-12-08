import { Global, Module } from '@nestjs/common';
import { PlatformSeasonsController } from './seasons.controller';
import { SeasonsService } from './seasons.service';

/** Épocas do ano (0.368): liberação no Super Admin, lida pelo `/auth/me` e pelo cardápio. */
@Global()
@Module({
  controllers: [PlatformSeasonsController],
  providers: [SeasonsService],
  exports: [SeasonsService],
})
export class SeasonsModule {}
