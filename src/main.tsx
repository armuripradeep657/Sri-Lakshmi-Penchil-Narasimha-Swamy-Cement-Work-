import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './hooks/usePWAInstall';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  try {
    registerSW({
      immediate: true,
      onNeedRefresh() {
        // Do not force-reload active billing sessions; new assets apply on next app open.
      },
      onOfflineReady() {
        // Offline app shell cached silently in background.
      },
    });
  } catch {
    // Ignore service worker registration errors in restricted iframe/webview contexts.
  }
}

createRoot(document.getElementById('root')!).render(<App />);
