/**
 * Barra de formatação do WhatsApp (FormatBar.tsx) no app inteiro: só baixa e entra na página
 * quando a pessoa chega ao primeiro campo de mensagem (`data-format="wa"`). Quem abre o cardápio
 * ou a cozinha não carrega nada dela.
 */
export function installFormatBar() {
  if (typeof document === 'undefined') return;
  const onFocus = (e: Event) => {
    if (!(e.target instanceof HTMLTextAreaElement) || e.target.dataset.format !== 'wa') return;
    document.removeEventListener('focusin', onFocus);
    import('./FormatBar').then(
      (m) => m.mountFormatBar(),
      // Não veio (rede caiu): tenta de novo no próximo campo.
      () => document.addEventListener('focusin', onFocus),
    );
  };
  document.addEventListener('focusin', onFocus);
}
