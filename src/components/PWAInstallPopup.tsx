import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Download, Loader2, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useAuth } from '../context/AuthContext';
import { resolveBusinessLogoUrl } from '../lib/seedData';
import { tr, translateBusinessName } from '../lib/i18n';

const DISMISS_SESSION_KEY = 'slp_pwa_popup_dismissed_v1';

function wasDismissedThisSession(): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(DISMISS_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function markDismissedThisSession(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(DISMISS_SESSION_KEY, '1');
    }
  } catch {
    // ignore storage errors
  }
}

export const PWAInstallPopup: React.FC = () => {
  const {
    isInstallable,
    isInstalled,
    isInstalling,
    justInstalled,
    isIOS,
    isInIframe,
    installRequestedFromUrl,
    standaloneInstallUrl,
    clearInstallQueryParam,
    install,
  } = usePWAInstall();
  const { language } = useAuth();

  const [dismissed, setDismissed] = useState<boolean>(() => wasDismissedThisSession());
  const [prompting, setPrompting] = useState(false);
  const [showInstalledToast, setShowInstalledToast] = useState(false);
  const [iosTipOpen, setIosTipOpen] = useState(false);

  // If user arrived specifically via /?install=1, always surface the popup when ready
  useEffect(() => {
    if (installRequestedFromUrl && isInstallable) {
      setDismissed(false);
    }
  }, [installRequestedFromUrl, isInstallable]);

  useEffect(() => {
    if (!justInstalled) return;
    setShowInstalledToast(true);
    setDismissed(true);
    const timer = window.setTimeout(() => {
      setShowInstalledToast(false);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [justInstalled]);

  const handleDismiss = () => {
    setDismissed(true);
    setIosTipOpen(false);
    markDismissedThisSession();
    clearInstallQueryParam();
  };

  const handleDirectInstall = async () => {
    if (prompting || isInstalling) return;
    if (isInstallable) {
      setPrompting(true);
      try {
        await install();
      } finally {
        setPrompting(false);
      }
      return;
    }

    if (isIOS && !isInIframe) {
      setIosTipOpen((v) => !v);
    }
  };

  // Show popup when native direct install is ready, downloading/installing, in preview iframe, or iOS Safari
  const canShowPopup =
    !isInstalled && !dismissed && (isInstallable || isInstalling || isInIframe || isIOS);

  const brandName = translateBusinessName(undefined, language);
  const busy = prompting || isInstalling;

  return (
    <>
      <AnimatePresence>
        {canShowPopup && (
          <motion.aside
            key="slp-install-popup"
            role="region"
            aria-label={tr(language, 'Install Mobile App', 'మొబైల్ యాప్ ఇన్‌స్టాల్')}
            initial={{ opacity: 0, y: -24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="fixed top-3 inset-x-3 sm:left-auto sm:right-4 sm:w-[378px] z-[65] pt-safe"
          >
            <div className="rounded-2xl bg-[#FFFDF8]/96 dark:bg-[#22180D]/96 backdrop-blur-md border border-[#DFC48D] dark:border-[#5C4321] shadow-[0_14px_38px_rgba(74,46,18,0.22)] p-3">
              <div className="flex items-center gap-3">
                {/* User's Business Logo as Official App Cover */}
                <div className="relative w-13 h-13 rounded-2xl bg-white p-1 border-2 border-[#DFB65D] shadow-[0_4px_14px_rgba(176,129,42,0.28)] shrink-0 overflow-hidden">
                  <img
                    src={resolveBusinessLogoUrl(undefined, language)}
                    alt={brandName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                    loading="lazy"
                    decoding="async"
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-extrabold text-[#3B260F] dark:text-[#FFF4DC] leading-tight truncate">
                    {isInstalling
                      ? tr(language, 'Adding to your mobile...', 'మీ మొబైల్‌లో ఇన్‌స్టాల్ అవుతోంది...')
                      : tr(language, 'Install SLP Cement App', 'ఎస్‌ఎల్‌పి సిమెంట్ యాప్ ఇన్‌స్టాల్ చేయండి')}
                  </div>
                  <p className="mt-0.5 text-[11px] font-medium text-[#7D6647] dark:text-[#C8B496] line-clamp-1">
                    {isInstalling
                      ? tr(language, 'Downloading app icon to home screen', 'హోమ్ స్క్రీన్‌కు యాప్ డౌన్‌లోడ్ అవుతోంది')
                      : brandName}
                  </p>
                </div>

                {/* Direct 1-Tap Install Action */}
                <div className="flex items-center gap-1 shrink-0">
                  {isInstallable || isInstalling ? (
                    <button
                      type="button"
                      onClick={handleDirectInstall}
                      disabled={busy}
                      className="min-h-[40px] px-3.5 rounded-xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] hover:brightness-105 text-white text-xs font-bold shadow-[0_4px_12px_rgba(142,97,30,0.34)] inline-flex items-center gap-1.5 active:scale-95 transition whitespace-nowrap disabled:opacity-75"
                    >
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {busy
                          ? tr(language, 'Installing...', 'ఇన్‌స్టాల్...')
                          : tr(language, 'Install', 'ఇన్‌స్టాల్')}
                      </span>
                    </button>
                  ) : isInIframe ? (
                    <a
                      href={standaloneInstallUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3.5 rounded-xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] hover:brightness-105 text-white text-xs font-bold shadow-[0_4px_12px_rgba(142,97,30,0.34)] inline-flex items-center gap-1.5 active:scale-95 transition whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{tr(language, 'Install', 'ఇన్‌స్టాల్')}</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={handleDirectInstall}
                      className="min-h-[40px] px-3.5 rounded-xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] hover:brightness-105 text-white text-xs font-bold shadow-[0_4px_12px_rgba(142,97,30,0.34)] inline-flex items-center gap-1.5 active:scale-95 transition whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{tr(language, 'Install', 'ఇన్‌స్టాల్')}</span>
                    </button>
                  )}

                  {!isInstalling && (
                    <button
                      type="button"
                      onClick={handleDismiss}
                      aria-label={tr(language, 'Dismiss install notification', 'నోటిఫికేషన్ మూసివేయి')}
                      className="min-w-[36px] min-h-[36px] rounded-xl text-[#8B7355] dark:text-[#BDA889] hover:bg-[#F3E6CC] dark:hover:bg-[#342413] flex items-center justify-center transition"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Compact iOS Safari-only note (only shown if iPhone/iPad user taps Install) */}
              {iosTipOpen && isIOS && !isInstallable && (
                <div className="mt-2.5 pt-2.5 border-t border-[#EAE0C8] dark:border-[#3D2C16] flex items-center gap-2 text-[11px] text-[#5C4426] dark:text-[#DFC9A4]">
                  <Share className="w-4 h-4 text-[#9A742E] shrink-0" />
                  <span>
                    {tr(
                      language,
                      'On iPhone Safari, tap Share below then choose "Add to Home Screen".',
                      'ఐఫోన్ సఫారీలో కింద షేర్ నొక్కి "హోమ్ స్క్రీన్‌కు జోడించు" ఎంచుకోండి.'
                    )}
                  </span>
                </div>
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Brief Installed Confirmation Toast (Fires only after browser appinstalled completes) */}
      <AnimatePresence>
        {showInstalledToast && (
          <motion.div
            key="slp-installed-toast"
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.96 }}
            className="fixed top-4 inset-x-4 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-[70] rounded-2xl bg-[#15803D] text-white px-4 py-2.5 shadow-xl flex items-center justify-center gap-2 text-xs font-bold text-center"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {tr(
                language,
                'SLP Cement added to your mobile! Check your Home Screen or App Drawer.',
                'ఎస్‌ఎల్‌పి సిమెంట్ మీ మొబైల్‌లో ఇన్‌స్టాల్ అయింది! హోమ్ స్క్రీన్ లేదా యాప్ డ్రాయర్‌లో చూడండి.'
              )}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
