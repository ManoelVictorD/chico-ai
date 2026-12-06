import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/nunito';
import './design-tokens.css';
import './index.css';
import App from './App';

// Registra o service worker do PWA (cache do app shell + instalação).
// registerType: 'autoUpdate' — atualizações do app chegam sozinhas.
import { registerSW } from 'virtual:pwa-register';

registerSW({ immediate: true });

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
