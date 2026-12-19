import type { Settings } from '../domain/types';

let mq: MediaQueryList | null = null;

export function applyTheme(theme: Settings['theme']) {
  try {
    localStorage.setItem('theme', theme);
  } catch {
    /* modo privado */
  }
  const set = () => {
    const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    document.querySelector('meta[name="theme-color"]:not([media])')?.setAttribute('content', dark ? '#161616' : '#f7f7f5');
  };
  set();
  mq?.removeEventListener('change', set);
  if (theme === 'system') {
    mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', set);
  }
}
