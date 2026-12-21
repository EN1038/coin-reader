import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import './styles/app.css';
import App from './App';
import { startPwa } from './lib/pwa';

startPwa();

// After a deploy, stale tabs may request hashed chunks that 404 — reload once.
window.addEventListener('vite:preloadError', (e) => {
  e.preventDefault();
  const key = 'chunk-reload';
  try {
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      location.reload();
    }
  } catch {
    location.reload();
  }
});
try {
  sessionStorage.removeItem('chunk-reload');
} catch {
  /* ignore */
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <Analytics />
  </StrictMode>,
);
