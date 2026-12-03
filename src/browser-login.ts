(() => {
  const root = document.documentElement;
  const t = (de: string, en: string) => root.lang === 'en' ? en : de;
  const toggle = document.querySelector<HTMLButtonElement>('.theme-toggle')!;
  const updateLabel = () => {
    toggle.textContent = root.dataset.theme === 'dark' ? t('Hellmodus', 'Light mode') : t('Dunkelmodus', 'Dark mode');
  };
  updateLabel();
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = theme;
    updateLabel();
    try { localStorage.setItem('packstation-theme', theme); } catch {}
  });
  const countdown = document.querySelector<HTMLElement>('[data-login-lock]');
  if (countdown) {
    const button = document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const expiresAt = Date.now() + Number(countdown.dataset.loginLock) * 1000;
    const updateCountdown = () => {
      const remaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      button.disabled = remaining > 0;
      if (remaining === 0) {
        countdown.parentElement!.textContent = t('Du kannst dich wieder anmelden.', 'You can sign in again.');
        return;
      }
      const minutes = Math.floor(remaining / 60);
      countdown.textContent = `${String(minutes).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
      setTimeout(updateCountdown, 1000);
    };
    updateCountdown();
  }
})();
