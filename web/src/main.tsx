import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { I18nProvider } from './i18n';

const STALE_CHUNK_RELOAD_KEY = 'gh-stale-chunk-reload-at';

window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY) || '0');
  if (Date.now() - last > 15_000) {
    event.preventDefault();
    sessionStorage.setItem(STALE_CHUNK_RELOAD_KEY, String(Date.now()));
    window.location.reload();
  }
});

if ('serviceWorker' in navigator && (window.isSecureContext || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!, {
  onCaughtError: (error, errorInfo) => {
    console.error('[NekoHub caught]', error, errorInfo.componentStack);
  },
  onUncaughtError: (error, errorInfo) => {
    console.error('[NekoHub uncaught]', error, errorInfo.componentStack);
  },
}).render(
  <StrictMode>
    <I18nProvider>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </I18nProvider>
  </StrictMode>
);
