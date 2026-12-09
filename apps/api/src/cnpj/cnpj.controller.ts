import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Public, RequirePermission, SkipTenant } from '../common/decorators';
import { PlatformHostGuard, PlatformSessionGuard } from '../platform/platform-auth';
import { CnpjService } from './cnpj.service';

/** O CNPJ vem na rota: no máximo 18 caracteres com pontuação; o serviço confere os dígitos. */
const clean = (raw: string) => String(raw).slice(0, 20);

/**
 * Sistema do restaurante: dados da empresa pelo CNPJ (nota fiscal, dados do restaurante, cliente
 * empresa, destinatário da nota). Quem pode mexer em algum desses cadastros pode consultar.
 */
@Controller({ path: 'cnpj', version: '1' })
export class CnpjController {
  constructor(private readonly cnpj: CnpjService) {}

  @Get(':cnpj')
  @RequirePermission('fiscal:manage', 'fiscal:emit', 'customers:manage', 'settings:manage')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  lookup(@Param('cnpj') raw: string, @CurrentUser() user: { visitor?: boolean } | undefined) {
    // Visitante da demonstração conta como o site: a chave paga só até o limite do dia.
    return this.cnpj.lookup(clean(raw), user?.visitor ? 'site' : 'restaurante');
  }
}

/** Super Admin: cadastro de restaurante, contratos, orçamento e criações. */
@Controller({ path: 'platform/cnpj', version: '1' })
@SkipTenant()
@Public()
@UseGuards(PlatformHostGuard, PlatformSessionGuard)
export class PlatformCnpjController {
  constructor(private readonly cnpj: CnpjService) {}

  @Get(':cnpj')
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  lookup(@Param('cnpj') raw: string) {
    return this.cnpj.lookup(clean(raw), 'painel');
  }
}

/**
 * Site público (criar o restaurante): a razão social e o endereço pelo CNPJ. Poucas por minuto
 * por endereço de internet e a chave paga só até `PUBLIC_PAID_PER_DAY` por dia; sai só o que a
 * criação usa (sem telefone, e-mail nem inscrições).
 */
@Controller({ path: 'public/site', version: '1' })
@SkipTenant()
@Public()
export class PublicCnpjController {
  constructor(private readonly cnpj: CnpjService) {}

  @Get('cnpj/:cnpj')
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  async lookup(@Param('cnpj') raw: string) {
    const r = await this.cnpj.lookup(clean(raw), 'site');
    return {
      cnpj: r.cnpj,
      razaoSocial: r.razaoSocial,
      nomeFantasia: r.nomeFantasia,
      situacao: r.situacao,
      ativa: r.ativa,
      regimeTributario: r.regimeTributario,
      endereco: r.endereco,
      cnae: r.cnae,
    };
  }
}
