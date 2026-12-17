import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './hooks/usePWAInstall';
import {
  enforceHttpsTransport,
  inspectCurrentUrlForTampering,
  installRuntimeTamperMonitor,
} from './lib/securityGuard';
import App from './App.tsx';
import './index.css';

// 1. Enforce HTTPS on public domains and inspect incoming URL/link for hacking/tampering before mount
enforceHttpsTransport();
inspectCurrentUrlForTampering();
installRuntimeTamperMonitor();

if ('serviceWorker' in navigator) {
  try {
    const updateSW = registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        const checkUpdate = () => {
          if (navigator.onLine) {
            void registration.update().catch(() => {});
          }
        };
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkUpdate();
        });
        window.addEventListener('online', checkUpdate);
      },
      onNeedRefresh() {
        // Apply updated app shell cleanly so mobile PWAs pick up critical fixes
        void updateSW(true);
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
