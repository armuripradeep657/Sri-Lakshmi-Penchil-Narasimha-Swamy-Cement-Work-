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
