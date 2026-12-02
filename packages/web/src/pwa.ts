/**
 * Registers the service worker of the production build (FR-17); the
 * development server has none. A failure leaves the app working online.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').catch((error: unknown) => {
    console.warn('The service worker was not registered:', error);
  });
}
