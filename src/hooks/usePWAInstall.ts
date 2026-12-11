import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __slpDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

let globalDeferredPrompt: BeforeInstallPromptEvent | null =
  typeof window !== 'undefined' ? window.__slpDeferredInstallPrompt || null : null;

const promptListeners = new Set<() => void>();

function notifyListeners() {
  promptListeners.forEach((cb) => cb());
}

function syncFromWindowCapture() {
  if (typeof window === 'undefined') return;
  if (window.__slpDeferredInstallPrompt && !globalDeferredPrompt) {
    globalDeferredPrompt = window.__slpDeferredInstallPrompt;
  }
}

if (typeof window !== 'undefined') {
  syncFromWindowCapture();

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    const promptEvt = e as BeforeInstallPromptEvent;
    globalDeferredPrompt = promptEvt;
    window.__slpDeferredInstallPrompt = promptEvt;
    notifyListeners();
  });

  window.addEventListener('slp-install-ready', () => {
    globalDeferredPrompt = window.__slpDeferredInstallPrompt || globalDeferredPrompt;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    globalDeferredPrompt = null;
    window.__slpDeferredInstallPrompt = null;
    notifyListeners();
  });

  window.addEventListener('slp-app-installed', () => {
    globalDeferredPrompt = null;
    window.__slpDeferredInstallPrompt = null;
    notifyListeners();
  });
}

export type DirectInstallResult = 'installed' | 'dismissed' | 'unavailable';

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function usePWAInstall() {
  syncFromWindowCapture();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => globalDeferredPrompt || (typeof window !== 'undefined' ? window.__slpDeferredInstallPrompt || null : null)
  );
  const [isInstalled, setIsInstalled] = useState(() => checkIsStandalone());
  const [isInstalling, setIsInstalling] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isInIframe, setIsInIframe] = useState(false);
  const [installRequestedFromUrl, setInstallRequestedFromUrl] = useState(false);

  useEffect(() => {
    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const minimalQuery = window.matchMedia('(display-mode: minimal-ui)');
    const checkStandalone = () => {
      setIsInstalled(checkIsStandalone());
    };
    checkStandalone();

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isModernIpad = /macintosh/.test(userAgent) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
    setIsIOS(/iphone|ipad|ipod/.test(userAgent) || isModernIpad);
    setIsAndroid(/android/.test(userAgent));
    try {
      setIsInIframe(window.self !== window.top);
    } catch {
      setIsInIframe(true);
    }

    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('install') === '1') {
        setInstallRequestedFromUrl(true);
      }
    } catch {
      // ignore URL parsing errors
    }

    const syncPrompt = () => {
      syncFromWindowCapture();
      setDeferredPrompt(globalDeferredPrompt || window.__slpDeferredInstallPrompt || null);
      checkStandalone();
    };

    const handleAppInstalled = () => {
      globalDeferredPrompt = null;
      window.__slpDeferredInstallPrompt = null;
      setDeferredPrompt(null);
      setIsInstalling(false);
      setIsInstalled(true);
      setJustInstalled(true);
    };

    syncPrompt();
    promptListeners.add(syncPrompt);
    standaloneQuery.addEventListener?.('change', checkStandalone);
    minimalQuery.addEventListener?.('change', checkStandalone);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('slp-app-installed', handleAppInstalled);

    return () => {
      promptListeners.delete(syncPrompt);
      standaloneQuery.removeEventListener?.('change', checkStandalone);
      minimalQuery.removeEventListener?.('change', checkStandalone);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('slp-app-installed', handleAppInstalled);
    };
  }, []);

  const clearInstallQueryParam = useCallback(() => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('install')) {
        url.searchParams.delete('install');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // ignore history errors
    }
    setInstallRequestedFromUrl(false);
  }, []);

  const install = useCallback(async (): Promise<DirectInstallResult> => {
    const promptEvent =
      globalDeferredPrompt ||
      (typeof window !== 'undefined' ? window.__slpDeferredInstallPrompt : null) ||
      deferredPrompt;

    if (!promptEvent) {
      return 'unavailable';
    }

    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      globalDeferredPrompt = null;
      if (typeof window !== 'undefined') {
        window.__slpDeferredInstallPrompt = null;
      }
      setDeferredPrompt(null);
      notifyListeners();

      if (outcome === 'accepted') {
        // Wait for Android Chrome's real `appinstalled` event while WebAPK finishes downloading
        setIsInstalling(true);
        clearInstallQueryParam();
        window.setTimeout(() => {
          setIsInstalling(false);
        }, 12000);
        return 'installed';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  }, [clearInstallQueryParam, deferredPrompt]);

  const standaloneInstallUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?install=1` : '/?install=1';

  return {
    isInstallable: Boolean(
      deferredPrompt ||
        globalDeferredPrompt ||
        (typeof window !== 'undefined' && window.__slpDeferredInstallPrompt)
    ),
    isInstalled,
    isInstalling,
    justInstalled,
    isIOS,
    isAndroid,
    isInIframe,
    installRequestedFromUrl,
    standaloneInstallUrl,
    clearInstallQueryParam,
    install,
  };
}
