/** Tipos do Super Admin › Emissor fiscal (respostas de /platform/fiscal-emitter). */

export type EmitterProvider = 'focus' | 'comandou';
export type EmitterKind = 'nfce' | 'nfe';

export interface EmitterConfig {
  enabled: boolean;
  defaultProvider: EmitterProvider;
  series: number;
  respTec: { cnpj: string; contact: string; email: string; phone: string };
  respTecComplete: boolean;
  /** Só o estado, o id e quando: o código nunca volta. */
  csrt: { uf: string; id: string; updatedAt: string }[];
  respTecRequired: string[];
  csrtRequired: string[];
  keyConfigured: boolean;
  simulated: boolean;
  updatedAt: string | null;
}

export interface EmitterKindState {
  provider: EmitterProvider;
  inFlight: number;
  pendingContingency: number;
  focusSeries: number;
  ownSeries: number;
  ownNext: number;
  blockers: string[];
  warnings: string[];
  preview: string;
}

export interface EmitterTenantState {
  tenantId: string;
  name: string;
  configured: boolean;
  fiscalEnabled: boolean;
  environment: 'homologacao' | 'producao';
  uf: string | null;
  cnpj: string | null;
  own: {
    certificate: boolean;
    certificateValidUntil: string | null;
    certificateSubject: string | null;
    cscHomolog: boolean;
    cscProd: boolean;
    ibgeCode: string | null;
    pausedUntil: string | null;
    missing: string[];
  };
  platformEnabled: boolean;
  kinds: Record<EmitterKind, EmitterKindState>;
  changed?: boolean;
  undo?: { kind: EmitterKind; provider: EmitterProvider } | null;
}
