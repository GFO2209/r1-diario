import { registerSW } from 'virtual:pwa-register';

/** Registra o service worker (cache offline). Avisa quando há versão nova. */
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const update = registerSW({
    immediate: true,
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent('app:update-available', { detail: () => update(true) }));
    },
    onOfflineReady() {
      window.dispatchEvent(new Event('app:offline-ready'));
    },
  });
}
