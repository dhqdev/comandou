import { planModuleLabel, type PlanModule } from '@comandou/shared';
import { Link } from 'react-router';
import { Card, EmptyState } from '../design-system';

/**
 * Link direto para uma tela que o papel da pessoa não usa ou (com `module`) que está fora da
 * assinatura do restaurante.
 */
export function NoAccess({ module }: { module?: PlanModule }) {
  return (
    <Card>
      <EmptyState
        mascot="sleep"
        title={
          module
            ? `${planModuleLabel(module)} não está na sua assinatura`
            : 'Esta tela não faz parte do seu acesso'
        }
        description={
          module
            ? 'Fale com o suporte do Comandou para liberar. Nada do que já foi cadastrado se perde.'
            : 'Peça ao administrador do restaurante se precisar dela. Suas telas estão no menu.'
        }
        action={
          <Link className="cm-btn cm-btn--primary" to="/">
            Ir para o início
          </Link>
        }
      />
    </Card>
  );
}
