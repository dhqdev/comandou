import { Module } from '@nestjs/common';
import { CnpjController, PlatformCnpjController, PublicCnpjController } from './cnpj.controller';

/** Rotas da consulta de CNPJ; o `CnpjService` mora no `PlatformDbModule` (global). */
@Module({ controllers: [CnpjController, PlatformCnpjController, PublicCnpjController] })
export class CnpjModule {}
