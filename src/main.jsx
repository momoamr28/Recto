import { createRoot } from 'react-dom/client';
import '@fontsource-variable/readex-pro/wght.css';
import './styles.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').then(async () => {
    const reg = await navigator.serviceWorker.ready;
    // Files loaded before the worker was in charge, so the first visit already works offline.
    reg.active.postMessage(performance.getEntriesByType('resource').map((r) => new URL(r.name))
      .filter((u) => u.origin === location.origin && u.pathname.startsWith('/assets/')).map((u) => u.pathname));
  }).catch(() => {});
}
