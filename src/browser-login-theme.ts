(() => {
  let savedTheme;
  try { savedTheme = localStorage.getItem('packstation-theme'); } catch {}
  document.documentElement.dataset.theme = savedTheme === 'light' || savedTheme === 'dark'
    ? savedTheme
    : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
})();
