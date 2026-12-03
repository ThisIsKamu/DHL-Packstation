(() => {
  const form = document.querySelector<HTMLFormElement>('[data-session-action]');
  if (!form) return;
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const status = form.querySelector<HTMLElement>('.session-progress')!;
  let timer: number | undefined;
  form.addEventListener('submit', event => {
    if (button.hasAttribute('aria-disabled')) {
      event.preventDefault();
      return;
    }
    button.setAttribute('aria-disabled', 'true');
    timer = setTimeout(() => { status.textContent = form.dataset.sessionAction ?? ''; }, 300);
  });
  window.addEventListener('pageshow', () => {
    clearTimeout(timer);
    button.removeAttribute('aria-disabled');
    status.textContent = '';
  });
  const reveal = () => document.querySelector('main')?.classList.add('session-arrive');
  if ('onpagereveal' in window) {
    window.addEventListener('pagereveal', event => {
      if (!('viewTransition' in event) || !event.viewTransition) reveal();
    });
  } else {
    reveal();
  }
})();
