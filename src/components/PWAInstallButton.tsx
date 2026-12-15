import React, { useState } from 'react';
import { CheckCircle2, Download, Loader2, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useAuth } from '../context/AuthContext';
import { resolveBusinessLogoUrl } from '../lib/seedData';
import { tr, translateBusinessName } from '../lib/i18n';
import { ModalPortal } from './ModalPortal';

interface PWAInstallButtonProps {
  variant?: 'header' | 'light-header' | 'drawer' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, standaloneInstallUrl, install } = usePWAInstall();
  const { language } = useAuth();
  const [installing, setInstalling] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  const brandName = translateBusinessName(undefined, language);
  const logoSrc = resolveBusinessLogoUrl(undefined, language);

  const handleDirectInstall = async () => {
    if (installing) return;
    if (isInstallable) {
      setInstalling(true);
      setStatusLabel(null);
      try {
        const result = await install();
        if (result === 'installed') {
          setStatusLabel(tr(language, 'Installed', 'ఇన్‌స్టాల్ అయింది'));
        }
      } finally {
        setInstalling(false);
      }
      return;
    }

    if (isIOS && !isInIframe) {
      setIosGuideOpen(true);
    }
  };

  if (isInstalled) {
    if (variant !== 'card') return null;
    return (
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-700 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-white p-1 border-2 border-[#DFB65D] shadow-sm shrink-0 overflow-hidden">
            <img
              src={logoSrc}
              alt={brandName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
              loading="lazy"
              decoding="async"
            />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#0A2240] dark:text-white flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
              <span>
                {tr(language, 'Mobile App Installed', 'మొబైల్ యాప్ ఇన్‌స్టాల్ చేయబడింది')}
              </span>
            </h3>
            <p className="text-xs text-[#6D665E] dark:text-slate-400">
              {tr(
                language,
                'Running as a standalone mobile app with your business logo.',
                'మీ వ్యాపార లోగోతో స్వతంత్ర మొబైల్ యాప్‌గా నడుస్తోంది.'
              )}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Only show header/drawer buttons when direct install, iframe handoff, or iOS install is actually available
  // (NEVER show a dead button that pops up "press 3 dots" instructions!)
  const canInstallDirectly = isInstallable || isInIframe || isIOS;
  if (!canInstallDirectly && variant !== 'card') {
    return null;
  }

  const buttonLabel =
    statusLabel ||
    (installing
      ? tr(language, 'Installing...', 'ఇన్‌స్టాల్ అవుతోంది...')
      : tr(language, 'Install App', 'యాప్ ఇన్‌స్టాల్'));

  const iosModal = iosGuideOpen ? (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0A2240]/55 backdrop-blur-xs p-4"
        onClick={() => setIosGuideOpen(false)}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr(language, 'Install on iPhone / iPad', 'ఐఫోన్ / ఐప్యాడ్‌లో ఇన్‌స్టాల్')}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-sm bg-[#FFFDF8] dark:bg-[#22180D] border border-[#DFC48D] dark:border-[#49361D] rounded-3xl shadow-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-white p-1 border-2 border-[#DFB65D] shrink-0 overflow-hidden">
                <img
                  src={logoSrc}
                  alt={brandName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <h2 className="text-sm font-bold text-[#3B260F] dark:text-[#FFF4DC] truncate">
                {tr(language, 'Install on iPhone / iPad', 'ఐఫోన్‌లో ఇన్‌స్టాల్ చేయండి')}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setIosGuideOpen(false)}
              aria-label={tr(language, 'Close', 'మూసివేయి')}
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[#7A5E3D] hover:bg-[#F3E6CC]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-start gap-2.5 text-xs text-[#5C4426] dark:text-[#DFC9A4] leading-relaxed">
            <Share className="w-4 h-4 text-[#9A742E] shrink-0 mt-0.5" />
            <p>
              {tr(
                language,
                'Tap the Share icon at the bottom of Safari, then select "Add to Home Screen".',
                'సఫారీ క్రింద ఉన్న షేర్ ఐకాన్ నొక్కి "హోమ్ స్క్రీన్‌కు జోడించు" ఎంచుకోండి.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIosGuideOpen(false)}
            className="w-full h-11 rounded-2xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] text-white text-xs font-bold"
          >
            {tr(language, 'Got It', 'సరే')}
          </button>
        </div>
      </div>
    </ModalPortal>
  ) : null;

  if (variant === 'card') {
    return (
      <>
        <div className="rounded-2xl bg-gradient-to-r from-[#FFFDF8] via-[#FAF3E3] to-[#F4E7CD] dark:from-[#241A0E] dark:to-[#1A1208] border border-[#DFC48D] dark:border-[#49361D] p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-13 h-13 rounded-2xl bg-white p-1 border-2 border-[#DFB65D] shadow-sm shrink-0 overflow-hidden">
              <img
                src={logoSrc}
                alt={brandName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#3B260F] dark:text-[#FFF4DC]">
                {tr(language, 'Install Mobile App', 'మొబైల్ యాప్ ఇన్‌స్టాల్ చేయండి')}
              </h3>
              <p className="text-xs text-[#6E5637] dark:text-[#C8B496]">
                {tr(
                  language,
                  'Direct one-tap install to your phone home screen with your business logo.',
                  'మీ వ్యాపార లోగోతో నేరుగా మీ మొబైల్ హోమ్ స్క్రీన్‌లో ఇన్‌స్టాల్ చేసుకోండి.'
                )}
              </p>
            </div>
          </div>
          <div className="shrink-0">
            {isInstallable ? (
              <button
                type="button"
                onClick={handleDirectInstall}
                disabled={installing}
                className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] hover:brightness-105 text-white px-4 py-2 text-xs font-bold shadow-sm transition disabled:opacity-60"
              >
                {installing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>{buttonLabel}</span>
              </button>
            ) : isInIframe ? (
              <a
                href={standaloneInstallUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] hover:brightness-105 text-white px-4 py-2 text-xs font-bold shadow-sm transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tr(language, 'Install App', 'యాప్ ఇన్‌స్టాల్')}</span>
              </a>
            ) : isIOS ? (
              <button
                type="button"
                onClick={handleDirectInstall}
                className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] hover:brightness-105 text-white px-4 py-2 text-xs font-bold shadow-sm transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{buttonLabel}</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D] dark:text-[#4ADE80]">
                <CheckCircle2 className="w-4 h-4" />
                {tr(language, 'App Ready', 'యాప్ సిద్ధంగా ఉంది')}
              </span>
            )}
          </div>
        </div>
        {iosModal}
      </>
    );
  }

  if (variant === 'drawer') {
    if (isInIframe && !isInstallable) {
      return (
        <a
          href={standaloneInstallUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] text-white text-xs font-bold shadow-sm transition"
        >
          <Download className="w-4 h-4" />
          <span>{buttonLabel}</span>
        </a>
      );
    }

    return (
      <>
        <button
          type="button"
          onClick={handleDirectInstall}
          disabled={installing}
          className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
        >
          {installing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          <span>{buttonLabel}</span>
        </button>
        {iosModal}
      </>
    );
  }

  const headerClasses =
    variant === 'light-header'
      ? 'inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-2xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] text-white text-xs font-bold hover:brightness-105 transition whitespace-nowrap shrink-0 shadow-sm disabled:opacity-60'
      : 'inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] text-white text-xs font-bold hover:brightness-105 transition whitespace-nowrap shrink-0 shadow-sm disabled:opacity-60';

  if (isInIframe && !isInstallable) {
    return (
      <a
        href={standaloneInstallUrl}
        target="_blank"
        rel="noopener noreferrer"
        title={tr(language, 'Install Mobile App', 'మొబైల్ యాప్ ఇన్‌స్టాల్ చేయండి')}
        className={headerClasses}
      >
        <Download className="w-3.5 h-3.5" />
        <span>{buttonLabel}</span>
      </a>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleDirectInstall}
        disabled={installing}
        title={tr(language, 'Install Mobile App', 'మొబైల్ యాప్ ఇన్‌స్టాల్ చేయండి')}
        aria-label={tr(language, 'Install Mobile App', 'మొబైల్ యాప్ ఇన్‌స్టాల్ చేయండి')}
        className={headerClasses}
      >
        {installing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
        <span>{buttonLabel}</span>
      </button>
      {iosModal}
    </>
  );
};
