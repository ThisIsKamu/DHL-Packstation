const english = document.documentElement.lang === 'en';
  const t = (de: string, en: string) => english ? en : de;
  const themeKey = 'packstation-theme';
  let theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch {}
  document.documentElement.dataset.theme = theme;
