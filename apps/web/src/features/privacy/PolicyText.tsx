import { PRIVACY_POLICY_UPDATED, type PolicySection } from '@comandou/shared';
import './privacy.css';

const updated = () =>
  new Date(`${PRIVACY_POLICY_UPDATED}T12:00:00`).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

/**
 * Texto de uma política de privacidade (cardápio e site): seções com título, parágrafos e
 * lista, e a data da última mudança no fim. O conteúdo vem pronto de `@comandou/shared`
 * (`storePrivacyPolicy`, `COMANDOU_PRIVACY_POLICY`).
 */
export function PolicyText({ sections }: { sections: readonly PolicySection[] }) {
  return (
    <div className="pv-text cm-selectable">
      {sections.map((s) => (
        <section key={s.title} className="pv-sec">
          <h2>{s.title}</h2>
          {s.paragraphs?.map((p) => (
            <p key={p}>{p}</p>
          ))}
          {s.items && (
            <ul>
              {s.items.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
      <p className="pv-updated">Última atualização: {updated()}.</p>
    </div>
  );
}
