import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { isSeasonKey, type SeasonKey } from '@comandou/shared';
import { Public, SkipTenant } from '../common/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PlatformHostGuard, PlatformSessionGuard } from '../platform/platform-auth';
import type { Actor } from '../platform/platform.service';
import { SeasonsService } from './seasons.service';

const actor = (req: Request): Actor => ({ admin: req.platformAdmin!, ip: req.ip });

const OnBody = z.object({ on: z.boolean() }).strict();
const TenantBody = z.object({ enabled: z.boolean().nullable() }).strict();

function seasonOf(key: string): SeasonKey {
  if (!isSeasonKey(key)) throw new BadRequestException('Época desconhecida');
  return key;
}

/** Super Admin › Épocas do ano: libera cada época para todos ou por restaurante. */
@Controller({ path: 'platform/seasons', version: '1' })
@SkipTenant()
@Public()
@UseGuards(PlatformHostGuard, PlatformSessionGuard)
export class PlatformSeasonsController {
  constructor(private readonly seasons: SeasonsService) {}

  @Get()
  overview() {
    return this.seasons.overview();
  }

  /** Padrão da época (restaurante sem escolha própria segue este). */
  @Put(':key')
  setDefault(
    @Param('key') key: string,
    @Body(new ZodPipe(OnBody)) b: z.infer<typeof OnBody>,
    @Req() req: Request,
  ) {
    return this.seasons.setDefault(seasonOf(key), b.on, actor(req));
  }

  /** Mesma escolha para todos os restaurantes (apaga as escolhas próprias da época). */
  @Put(':key/all')
  setAll(
    @Param('key') key: string,
    @Body(new ZodPipe(OnBody)) b: z.infer<typeof OnBody>,
    @Req() req: Request,
  ) {
    return this.seasons.setAll(seasonOf(key), b.on, actor(req));
  }

  /** Escolha de um restaurante; `enabled: null` volta a seguir o padrão. */
  @Put(':key/tenants/:tenantId')
  setTenant(
    @Param('key') key: string,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Body(new ZodPipe(TenantBody)) b: z.infer<typeof TenantBody>,
    @Req() req: Request,
  ) {
    return this.seasons.setTenant(seasonOf(key), tenantId, b.enabled, actor(req));
  }
}
