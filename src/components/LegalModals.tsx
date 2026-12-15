import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  CheckCircle2,
  FileText,
  HardDrive,
  Info,
  Loader2,
  Phone,
  Scale,
  Shield,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { ModalPortal } from './ModalPortal';
import { tr, translateBusinessName } from '../lib/i18n';
import { requestMobileNotificationPermission } from '../lib/mobileNotifications';
import { resolveBusinessLogoUrl } from '../lib/seedData';

export type LegalDocType = 'about' | 'terms' | 'privacy' | 'permissions' | 'license';

type PermState = 'granted' | 'prompt' | 'denied' | 'unsupported';

const TERMS_ACCEPTED_KEY = 'slp_terms_accepted_v1';

function readTermsAccepted(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(TERMS_ACCEPTED_KEY) === '1';
  } catch {
    return false;
  }
}

function saveTermsAccepted(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TERMS_ACCEPTED_KEY, '1');
    }
  } catch {
    // ignore storage errors
  }
}

interface AppPermissionsPanelProps {
  language: 'en' | 'te';
  compact?: boolean;
  onOpenTerms?: () => void;
}

export const AppPermissionsPanel: React.FC<AppPermissionsPanelProps> = ({
  language,
  compact = false,
  onOpenTerms,
}) => {
  const [cameraState, setCameraState] = useState<PermState>('prompt');
  const [notifState, setNotifState] = useState<PermState>('prompt');
  const [storageState, setStorageState] = useState<PermState>('prompt');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [termsAccepted, setTermsAccepted] = useState<boolean>(() => readTermsAccepted());

  const refreshStatuses = useCallback(async () => {
    // Notifications
    if (typeof window !== 'undefined' && 'Notification' in window) {
      const p = window.Notification.permission;
      setNotifState(p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'prompt');
    } else {
      setNotifState('unsupported');
    }

    // Persistent Offline Storage
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persisted === 'function') {
      try {
        const persisted = await navigator.storage.persisted();
        setStorageState(persisted ? 'granted' : 'prompt');
      } catch {
        setStorageState('prompt');
      }
    } else {
      setStorageState('unsupported');
    }

    // Camera (best-effort query; Safari/iOS may not support permissions.query('camera'))
    if (typeof navigator !== 'undefined' && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      if (navigator.permissions && typeof navigator.permissions.query === 'function') {
        try {
          const res = await navigator.permissions.query({ name: 'camera' as PermissionName });
          setCameraState(res.state === 'granted' ? 'granted' : res.state === 'denied' ? 'denied' : 'prompt');
        } catch {
          setCameraState('prompt');
        }
      } else {
        setCameraState('prompt');
      }
    } else {
      setCameraState('unsupported');
    }
  }, []);

  useEffect(() => {
    void refreshStatuses();
  }, [refreshStatuses]);

  const requestCamera = async () => {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraState('unsupported');
      setStatusMessage(
        tr(
          language,
          'Camera is unavailable on this browser context. Open in Chrome or Safari over HTTPS.',
          'ఈ బ్రౌజర్‌లో కెమెరా అందుబాటులో లేదు. HTTPS లో Chrome లేదా Safari లో తెరవండి.'
        )
      );
      return;
    }
    setBusyKey('camera');
    setStatusMessage(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      stream.getTracks().forEach((t) => t.stop());
      setCameraState('granted');
      setStatusMessage(
        tr(
          language,
          'Camera permission granted for barcode scan, paper bills, and product counter.',
          'బార్‌కోడ్ స్కాన్, పేపర్ బిల్ మరియు ప్రొడక్ట్ కౌంటర్ కోసం కెమెరా అనుమతి లభించింది.'
        )
      );
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraState('denied');
        setStatusMessage(
          tr(
            language,
            'Camera was blocked. Enable Camera in your browser Site Settings (Android Chrome / iPhone Safari Settings).',
            'కెమెరా బ్లాక్ చేయబడింది. మీ బ్రౌజర్ సైట్ సెట్టింగ్స్‌లో కెమెరాను ఆన్ చేయండి.'
          )
        );
      } else {
        setStatusMessage(
          tr(
            language,
            'Could not access camera right now. Ensure no other app is using it.',
            'ప్రస్తుతం కెమెరా అందుబాటులో లేదు. మరే యాప్ వాడటం లేదని నిర్ధారించండి.'
          )
        );
      }
    } finally {
      setBusyKey(null);
    }
  };

  const requestNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifState('unsupported');
      setStatusMessage(
        tr(
          language,
          'Browser notifications are supported when installed to Home Screen on iOS 16.4+ and Android Chrome.',
          'Android Chrome మరియు iOS 16.4+ హోమ్ స్క్రీన్ యాప్‌లో నోటిఫికేషన్లు పనిచేస్తాయి.'
        )
      );
      return;
    }
    setBusyKey('notifications');
    setStatusMessage(null);
    try {
      const res = await requestMobileNotificationPermission(language);
      setNotifState(res === 'granted' ? 'granted' : res === 'denied' ? 'denied' : res === 'unsupported' ? 'unsupported' : 'prompt');
      if (res === 'granted') {
        setStatusMessage(
          tr(
            language,
            'Direct mobile notifications enabled for bills, approvals, and security alerts.',
            'బిల్లులు, ఆమోదాలు మరియు భద్రతా అలర్ట్‌ల కోసం డైరెక్ట్ మొబైల్ నోటిఫికేషన్లు ఆన్ అయ్యాయి.'
          )
        );
      } else if (res === 'denied') {
        setStatusMessage(
          tr(
            language,
            'Notifications blocked. Turn on Notifications in browser Site Settings.',
            'నోటిఫికేషన్లు బ్లాక్ అయ్యాయి. బ్రౌజర్ సైట్ సెట్టింగ్స్‌లో ఆన్ చేయండి.'
          )
        );
      }
    } catch {
      setStatusMessage(
        tr(language, 'Could not request notification permission.', 'నోటిఫికేషన్ అనుమతి కోరడం విఫలమైంది.')
      );
    } finally {
      setBusyKey(null);
    }
  };

  const requestStorage = async () => {
    if (!navigator.storage || typeof navigator.storage.persist !== 'function') {
      setStorageState('unsupported');
      return;
    }
    setBusyKey('storage');
    setStatusMessage(null);
    try {
      const granted = await navigator.storage.persist();
      setStorageState(granted ? 'granted' : 'prompt');
      setStatusMessage(
        granted
          ? tr(
              language,
              'Persistent offline storage enabled — your bills and drafts stay safe even offline.',
              'శాశ్వత ఆఫ్‌లైన్ స్టోరేజ్ ఆన్ అయింది — నెట్ లేకపోయినా మీ బిల్లులు సురక్షితంగా ఉంటాయి.'
            )
          : tr(
              language,
              'Offline storage is active. Installing the app to Home Screen grants permanent offline storage automatically.',
              'ఆఫ్‌లైన్ స్టోరేజ్ పనిచేస్తోంది. యాప్‌ను హోమ్ స్క్రీన్‌కు ఇన్‌స్టాల్ చేస్తే శాశ్వత స్టోరేజ్ లభిస్తుంది.'
            )
      );
    } catch {
      setStorageState('prompt');
    } finally {
      setBusyKey(null);
    }
  };

  const requestAllPermissions = async () => {
    setBusyKey('all');
    setStatusMessage(null);
    try {
      saveTermsAccepted();
      setTermsAccepted(true);
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        try {
          const ok = await navigator.storage.persist();
          if (ok) setStorageState('granted');
        } catch {
          // ignore
        }
      }
      if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'default') {
        try {
          const n = await requestMobileNotificationPermission(language);
          setNotifState(n === 'granted' ? 'granted' : n === 'denied' ? 'denied' : 'prompt');
        } catch {
          // ignore
        }
      }
      if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
          stream.getTracks().forEach((t) => t.stop());
          setCameraState('granted');
        } catch {
          // Keep current state without crashing
        }
      }
      await refreshStatuses();
      setStatusMessage(
        tr(
          language,
          'Permissions updated and Terms accepted. App is ready for online & offline use on Android, iOS, and Web.',
          'అనుమతులు అప్‌డేట్ అయ్యాయి మరియు నిబంధనలు ఆమోదించబడ్డాయి. Android, iOS మరియు వెబ్‌లో ఆన్‌లైన్ & ఆఫ్‌లైన్ వాడకానికి యాప్ సిద్ధంగా ఉంది.'
        )
      );
    } finally {
      setBusyKey(null);
    }
  };

  const renderBadge = (state: PermState) => {
    if (state === 'granted') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
          <CheckCircle2 className="w-3 h-3" />
          {tr(language, 'Allowed', 'అనుమతి ఉంది')}
        </span>
      );
    }
    if (state === 'denied') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-bold">
          {tr(language, 'Blocked', 'బ్లాక్ అయింది')}
        </span>
      );
    }
    if (state === 'unsupported') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[10px] font-semibold">
          {tr(language, 'Auto / Browser', 'బ్రౌజర్ ఆటో')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
        {tr(language, 'Not Enabled', 'ఆన్ చేయలేదు')}
      </span>
    );
  };

  const rows: Array<{
    key: string;
    icon: React.ReactNode;
    title: string;
    desc: string;
    state: PermState;
    onRequest: () => Promise<void>;
  }> = [
    {
      key: 'camera',
      icon: <Camera className="w-4 h-4 text-[#0A2240] dark:text-amber-400" />,
      title: tr(language, 'Camera Access', 'కెమెరా అనుమతి'),
      desc: tr(
        language,
        'Used for barcode scanner, paper bill photo scan, product photos, and AI item counter.',
        'బార్‌కోడ్ స్కాన్, పేపర్ బిల్ ఫోటో స్కాన్, ఉత్పత్తి ఫోటోలు మరియు వస్తువుల లెక్కింపు కోసం.'
      ),
      state: cameraState,
      onRequest: requestCamera,
    },
    {
      key: 'notifications',
      icon: <Bell className="w-4 h-4 text-[#0A2240] dark:text-amber-400" />,
      title: tr(language, 'Notifications', 'నోటిఫికేషన్లు'),
      desc: tr(
        language,
        'Instant alerts for new bills, payments, low stock, and staff approval requests.',
        'కొత్త బిల్లులు, చెల్లింపులు, తక్కువ స్టాక్ మరియు సిబ్బంది ఆమోద అభ్యర్థనల అలర్ట్‌ల కోసం.'
      ),
      state: notifState,
      onRequest: requestNotifications,
    },
    {
      key: 'storage',
      icon: <HardDrive className="w-4 h-4 text-[#0A2240] dark:text-amber-400" />,
      title: tr(language, 'Offline Storage & Auto-Save', 'ఆఫ్‌లైన్ స్టోరేజ్ & ఆటో-సేవ్'),
      desc: tr(
        language,
        'Keeps bills, cart drafts, and sync queue safe without interruption on Android, iOS & Web.',
        'Android, iOS & వెబ్‌లో నెట్ లేకపోయినా బిల్లులు, కార్ట్ డ్రాఫ్ట్‌లు సురక్షితంగా ఉంచుతుంది.'
      ),
      state: storageState,
      onRequest: requestStorage,
    },
  ];

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-[#5E574E] dark:text-slate-300">
          {tr(
            language,
            'Grant permissions once for seamless Android, iOS, and Web billing.',
            'Android, iOS మరియు వెబ్‌లో అంతరాయం లేని బిల్లింగ్ కోసం ఒకసారి అనుమతులు ఇవ్వండి.'
          )}
        </div>
        <button
          type="button"
          onClick={requestAllPermissions}
          disabled={busyKey !== null}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0A2240] hover:bg-[#13325B] dark:bg-amber-600 dark:hover:bg-amber-500 text-white text-xs font-bold transition disabled:opacity-60"
        >
          {busyKey === 'all' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
          {tr(language, 'Allow All Permissions', 'అన్ని అనుమతులు ఇవ్వండి')}
        </button>
      </div>

      <div className="space-y-2">
        {rows.map((r) => (
          <div
            key={r.key}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-[#FAF8F5] dark:bg-slate-800/70 border border-[#E5DDD3] dark:border-slate-700"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                {r.icon}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[#0A2240] dark:text-white">{r.title}</span>
                  {renderBadge(r.state)}
                </div>
                <p className="text-[11px] text-[#6D665E] dark:text-slate-400 mt-0.5 leading-snug">{r.desc}</p>
              </div>
            </div>
            {r.state !== 'granted' && r.state !== 'unsupported' && (
              <button
                type="button"
                onClick={r.onRequest}
                disabled={busyKey !== null}
                className="px-3 py-1.5 rounded-lg border border-[#D4C5AF] dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-[#F3ECE0] dark:hover:bg-slate-800 text-[#0A2240] dark:text-slate-100 text-[11px] font-bold shrink-0 transition disabled:opacity-50"
              >
                {busyKey === r.key
                  ? tr(language, 'Requesting...', 'కోరుతోంది...')
                  : tr(language, 'Allow', 'అనుమతించు')}
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Terms acceptance bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#FDF9F1] dark:bg-slate-800/50 border border-[#EAE0CE] dark:border-slate-700">
        <div className="flex items-center gap-2 text-xs text-[#4A3B28] dark:text-slate-200">
          <CheckCircle2
            className={`w-4 h-4 shrink-0 ${
              termsAccepted ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
            }`}
          />
          <span>
            {termsAccepted
              ? tr(language, 'Terms & Conditions accepted on this device.', 'ఈ పరికరంలో నిబంధనలు ఆమోదించబడ్డాయి.')
              : tr(language, 'Please review and accept Terms & Conditions.', 'దయచేసి నిబంధనలను సమీక్షించి ఆమోదించండి.')}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {onOpenTerms && (
            <button
              type="button"
              onClick={onOpenTerms}
              className="text-[11px] font-semibold text-[#8E611E] dark:text-amber-400 hover:underline"
            >
              {tr(language, 'Read Terms', 'నిబంధనలు చదవండి')}
            </button>
          )}
          {!termsAccepted && (
            <button
              type="button"
              onClick={() => {
                saveTermsAccepted();
                setTermsAccepted(true);
              }}
              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
            >
              {tr(language, 'Accept', 'ఆమోదించు')}
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
          {statusMessage}
        </div>
      )}
    </div>
  );
};

interface LegalModalProps {
  docType: LegalDocType | null;
  language: 'en' | 'te';
  businessName?: string;
  onClose: () => void;
  onSwitchDoc?: (doc: LegalDocType) => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({
  docType,
  language,
  businessName,
  onClose,
  onSwitchDoc,
}) => {
  if (!docType) return null;

  const bizTitle = translateBusinessName(businessName, language);
  const logoSrc = resolveBusinessLogoUrl(undefined, language);
  const year = new Date().getFullYear();

  const headerMeta: Record<LegalDocType, { icon: React.ReactNode; title: string; subtitle: string }> = {
    about: {
      icon: <Info className="w-5 h-5 text-amber-400" />,
      title: tr(language, 'About SLP Cement Billing App', 'యాప్ గురించి'),
      subtitle: tr(language, 'Version 2.5 · Android, iOS & Online Cloud App', 'వెర్షన్ 2.5 · Android, iOS & ఆన్‌లైన్ క్లౌడ్ యాప్'),
    },
    terms: {
      icon: <FileText className="w-5 h-5 text-amber-400" />,
      title: tr(language, 'Terms & Conditions', 'నిబంధనలు & షరతులు'),
      subtitle: tr(language, 'Effective 2026 · Sri Lakshmi Penchil Narasimha Swamy Cement Work', 'అమలు 2026 · శ్రీ లక్ష్మి పెంచిల్ నరసింహ స్వామి సిమెంట్ వర్క్స్'),
    },
    privacy: {
      icon: <Shield className="w-5 h-5 text-amber-400" />,
      title: tr(language, 'Privacy Policy', 'గోప్యతా విధానం'),
      subtitle: tr(language, 'Effective 2026 · SLP Billing Suite', 'అమలు 2026 · ఎస్‌ఎల్‌పి బిల్లింగ్ సూట్'),
    },
    permissions: {
      icon: <ShieldCheck className="w-5 h-5 text-amber-400" />,
      title: tr(language, 'App Permissions & Setup', 'యాప్ అనుమతులు & సెటప్'),
      subtitle: tr(language, 'Camera, Notifications & Offline Storage', 'కెమెరా, నోటిఫికేషన్లు & ఆఫ్‌లైన్ స్టోరేజ్'),
    },
    license: {
      icon: <Scale className="w-5 h-5 text-amber-400" />,
      title: tr(language, 'Software License', 'సాఫ్ట్‌వేర్ లైసెన్స్'),
      subtitle: tr(language, `© ${year} ${bizTitle}`, `© ${year} ${bizTitle}`),
    },
  };

  const currentHeader = headerMeta[docType];

  const tabs: Array<{ id: LegalDocType; label: string }> = [
    { id: 'about', label: tr(language, 'About', 'గురించి') },
    { id: 'terms', label: tr(language, 'Terms', 'నిబంధనలు') },
    { id: 'privacy', label: tr(language, 'Privacy', 'గోప్యత') },
    { id: 'permissions', label: tr(language, 'Permissions', 'అనుమతులు') },
  ];

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
        onClick={onClose}
      >
        <div
          className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-5 py-4 bg-[#0A2240] dark:bg-slate-950 text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {currentHeader.icon}
              <div className="min-w-0">
                <h2 className="font-display font-bold text-base leading-tight truncate">{currentHeader.title}</h2>
                <p className="text-[11px] text-amber-200/90 mt-0.5 truncate">{currentHeader.subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(language, 'Close', 'మూసివేయండి')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-white/80 hover:text-white transition shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Quick Section Switcher */}
          {onSwitchDoc && (
            <div className="px-5 pt-3 pb-2 bg-[#FAF8F5] dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 flex flex-wrap gap-1.5">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSwitchDoc(tab.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                    docType === tab.id
                      ? 'bg-[#0A2240] dark:bg-amber-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-300 border border-stone-200 dark:border-slate-700 hover:bg-stone-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {/* Scrollable Body */}
          <div className="p-5 overflow-y-auto space-y-4 text-xs sm:text-sm text-stone-700 dark:text-slate-300 leading-relaxed">
            {docType === 'about' && (
              <>
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 p-4 rounded-2xl bg-[#FAF6EC] dark:bg-slate-800/60 border border-[#E6D9BE] dark:border-slate-700">
                  <div className="w-20 h-20 rounded-2xl bg-white p-1.5 border-2 border-[#DFB65D] shadow-sm shrink-0 overflow-hidden">
                    <img
                      src={logoSrc}
                      alt={bizTitle}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                  <div className="text-center sm:text-left space-y-1">
                    <h3 className="font-display font-bold text-base text-[#0A2240] dark:text-white">{bizTitle}</h3>
                    <p className="text-xs font-semibold text-[#8E611E] dark:text-amber-400">
                      {tr(language, 'Proprietor: Armuri Prasad', 'యజమాని: ఆర్మురి ప్రసాద్')}
                    </p>
                    <p className="inline-flex items-center gap-1.5 text-xs text-stone-600 dark:text-slate-300">
                      <Phone className="w-3.5 h-3.5 text-emerald-600" />
                      <a href="tel:+919912179771" className="font-mono font-bold hover:underline">
                        +91 99121 79771
                      </a>
                    </p>
                  </div>
                </div>

                <section className="space-y-1.5">
                  <h4 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, 'What This App Does', 'ఈ యాప్ ప్రత్యేకతలు')}
                  </h4>
                  <p>
                    {tr(
                      language,
                      'SLP Cement Billing is an all-in-one point-of-sale, inventory, labour cashbook, and shop accounting application built for Sri Lakshmi Penchil Narasimha Swamy Cement Work. It works seamlessly online and offline on Android phones, iPhones/iPads (iOS), and desktop browsers.',
                      'ఎస్‌ఎల్‌పి సిమెంట్ బిల్లింగ్ అనేది శ్రీ లక్ష్మి పెంచిల్ నరసింహ స్వామి సిమెంట్ వర్క్స్ కోసం ప్రత్యేకంగా రూపొందించిన పూర్తి బిల్లింగ్, స్టాక్, లేబర్ ఖాతా మరియు షాప్ అకౌంటింగ్ యాప్. ఇది Android, iOS మరియు కంప్యూటర్లలో ఆన్‌లైన్ మరియు ఆఫ్‌లైన్‌లో అంతరాయం లేకుండా పనిచేస్తుంది.'
                    )}
                  </p>
                </section>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    tr(language, 'Instant POS Billing, GST, Labour & Auto Charges', 'త్వరిత POS బిల్లింగ్, GST, లేబర్ & ఆటో ఛార్జీలు'),
                    tr(language, 'Offline Billing + Automatic Cloud Sync', 'ఆఫ్‌లైన్ బిల్లింగ్ + ఆటోమేటిక్ క్లౌడ్ సింక్'),
                    tr(language, 'Camera Barcode, Paper Bill & AI Item Counter', 'కెమెరా బార్‌కోడ్, పేపర్ బిల్ & AI వస్తువుల కౌంటర్'),
                    tr(language, 'Thermal Receipts, PDF & WhatsApp Sharing', 'థర్మల్ రసీదులు, PDF & వాట్సాప్ షేరింగ్'),
                    tr(language, 'Owner & Staff Access Control + 4-Digit MPIN', 'యజమాని & సిబ్బంది నియంత్రణ + 4-అంకెల ఎంపిన్'),
                    tr(language, 'Full English & Telugu Bilingual Support', 'పూర్తి ఇంగ్లీష్ & తెలుగు భాషా సపోర్ట్'),
                  ].map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2 p-2.5 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200/80 dark:border-slate-700/80 text-xs"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2 text-[11px] text-stone-500 dark:text-slate-400 pt-1">
                  <Smartphone className="w-4 h-4 text-[#8E611E]" />
                  <span>
                    {tr(
                      language,
                      'Installable Progressive Web App (PWA) for Android Chrome, iPhone Safari, and Desktop.',
                      'Android Chrome, iPhone Safari మరియు డెస్క్‌టాప్‌లో యాప్‌గా ఇన్‌స్టాల్ చేసుకోవచ్చు.'
                    )}
                  </span>
                </div>
              </>
            )}

            {docType === 'terms' && (
              <>
                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '1. Acceptance & Authorized Use', '1. నిబంధనల ఆమోదం & అధికారిక వినియోగం')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      `By accessing or using this application for ${bizTitle}, you agree to these Terms & Conditions. Only authorized Business Owners and approved Staff accounts may create bills, manage inventory, or access store ledgers.`,
                      `${bizTitle} కోసం ఈ యాప్‌ను ఉపయోగించడం ద్వారా మీరు ఈ నిబంధనలు & షరతులకు అంగీకరిస్తున్నారు. అధికారిక యజమానులు మరియు ఆమోదించబడిన సిబ్బంది మాత్రమే బిల్లులు, స్టాక్ మరియు ఖాతాలను నిర్వహించగలరు.`
                    )}
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '2. Billing, Payments & Refunds', '2. బిల్లింగ్, చెల్లింపులు & వాపసులు')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      'Users are responsible for verifying item quantities, rates, discounts, labour/auto charges, and payment status before issuing customer receipts. Refunds, bill cancellations, and deletions are recorded in the permanent audit log and restricted to authorized administrators.',
                      'కస్టమర్ రసీదు ఇచ్చే ముందు వస్తువుల సంఖ్య, ధరలు, రాయితీలు, లేబర్/ఆటో ఛార్జీలు మరియు చెల్లింపు స్థితిని సరిచూసుకోవడం వినియోగదారు బాధ్యత. వాపసులు, బిల్ రద్దులు మరియు తొలగింపులు ఆడిట్ లాగ్‌లో నమోదవుతాయి.'
                    )}
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '3. Account Security & MPIN', '3. ఖాతా భద్రత & ఎంపిన్')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      'Keep your Google account, password, and 4-digit Quick MPIN confidential. Do not share credentials with unauthorized persons. The Business Owner may revoke device or staff access at any time.',
                      'మీ గూగుల్ ఖాతా, పాస్‌వర్డ్ మరియు 4-అంకెల ఎంపిన్‌ను గోప్యంగా ఉంచండి. అనధికార వ్యక్తులతో పంచుకోవద్దు. యజమాని ఎప్పుడైనా పరికరం లేదా సిబ్బంది యాక్సెస్‌ను రద్దు చేయవచ్చు.'
                    )}
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '4. Offline Operation & Cloud Sync', '4. ఆఫ్‌లైన్ వినియోగం & క్లౌడ్ సింక్')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      'Bills and payments saved offline are queued securely on your device and synced automatically once internet connectivity returns. Avoid clearing browser site data while offline items are pending sync.',
                      'ఆఫ్‌లైన్‌లో సేవ్ చేసిన బిల్లులు మరియు చెల్లింపులు మీ పరికరంలో సురక్షితంగా నిల్వ అయి ఇంటర్నెట్ రాగానే క్లౌడ్‌కు సింక్ అవుతాయి. పెండింగ్ సింక్ ఉన్నప్పుడు బ్రౌజర్ డేటాను క్లియర్ చేయవద్దు.'
                    )}
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '5. Device Permissions & Customer Receipts', '5. పరికర అనుమతులు & కస్టమర్ రసీదులు')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      'Optional camera, notification, and storage permissions are used strictly for store operations (scanning products, counting stock, alerting staff/owners, and offline caching). Public receipt links shared via WhatsApp display only the specific invoice summary.',
                      'కెమెరా, నోటిఫికేషన్లు మరియు స్టోరేజ్ అనుమతులు కేవలం షాప్ అవసరాలకు మాత్రమే వాడబడతాయి. వాట్సాప్ ద్వారా పంపే రసీదు లింక్‌లో ఆ బిల్ వివరాలు మాత్రమే కనిపిస్తాయి.'
                    )}
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '6. Data Ownership & Support', '6. డేటా యాజమాన్యం & సహాయం')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      `All business records, customer data, and invoices belong solely to ${bizTitle}. For support or account changes, contact Proprietor Armuri Prasad at +91 99121 79771.`,
                      `అన్ని వ్యాపార రికార్డులు, కస్టమర్ వివరాలు మరియు ఇన్‌వాయిస్‌లు పూర్తిగా ${bizTitle} కు చెందినవి. సహాయం కోసం యజమాని ఆర్మురి ప్రసాద్ (+91 99121 79771) ను సంప్రదించండి.`
                    )}
                  </p>
                </section>
              </>
            )}

            {docType === 'privacy' && (
              <>
                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '1. Data We Collect & Store', '1. మేము సేకరించే & నిల్వ చేసే సమాచారం')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      `This billing application stores only the operational records entered by authorized staff and owners of ${bizTitle}, including product catalog details, customer names and phone numbers, bills, payment records, labour entries, cashbook entries, and device login records.`,
                      `${bizTitle} యొక్క అధికారిక యజమానులు మరియు సిబ్బంది నమోదు చేసే వ్యాపార వివరాలు మాత్రమే (ఉత్పత్తులు, కస్టమర్ పేరు & ఫోన్, బిల్లులు, చెల్లింపులు, లేబర్ ఖాతా, షాప్ ఖాతా) నిల్వ చేయబడతాయి.`
                    )}
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '2. Security & Encryption', '2. భద్రత & ఎన్‌క్రిప్షన్')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      'All cloud data is transmitted over HTTPS/TLS and protected by authenticated Cloud Firestore security rules. Staff MPINs and passwords are stored as salted cryptographic hashes (PBKDF2/SHA-256), never in plain text.',
                      'అన్ని క్లౌడ్ డేటా HTTPS/TLS ద్వారా సురక్షితంగా పంపబడుతుంది మరియు Cloud Firestore భద్రతా నియమాలతో రక్షించబడుతుంది. ఎంపిన్ మరియు పాస్‌వర్డ్‌లు ఎన్‌క్రిప్ట్ చేసి మాత్రమే నిల్వ చేయబడతాయి.'
                    )}
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '3. Camera, Photos & Local Storage', '3. కెమెరా, ఫోటోలు & లోకల్ స్టోరేజ్')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      'Camera access is activated only when you open Barcode Scanner, Paper Bill Scanner, Product Photo capture, or the AI Item Counter. Local storage is used strictly for offline drafts, language/theme settings, and offline billing sync.',
                      'బార్‌కోడ్ స్కానర్, పేపర్ బిల్ స్కానర్, ఉత్పత్తి ఫోటో లేదా ఐటమ్ కౌంటర్ తెరిచినప్పుడు మాత్రమే కెమెరా వాడబడుతుంది. ఆఫ్‌లైన్ డ్రాఫ్ట్‌లు మరియు సింక్ కోసం మాత్రమే లోకల్ స్టోరేజ్ వాడబడుతుంది.'
                    )}
                  </p>
                </section>

                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '4. No Third-Party Data Selling', '4. మూడవ పక్షాలకు డేటా అమ్మకం లేదు')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      'We never sell, rent, or trade business, customer, or transaction data to advertisers or third parties. Business owners can export backups (CSV/JSON) or revoke public invoice links at any time.',
                      'మీ వ్యాపార, కస్టమర్ లేదా లావాదేవీల వివరాలను ఎప్పుడూ మూడవ పక్షాలకు అమ్మడం లేదా పంచుకోవడం జరగదు. యజమానులు ఎప్పుడైనా బ్యాకప్ డౌన్‌లోడ్ చేసుకోవచ్చు.'
                    )}
                  </p>
                </section>
              </>
            )}

            {docType === 'permissions' && (
              <AppPermissionsPanel
                language={language}
                onOpenTerms={onSwitchDoc ? () => onSwitchDoc('terms') : undefined}
              />
            )}

            {docType === 'license' && (
              <>
                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '1. Commercial Store License', '1. వాణిజ్య స్టోర్ లైసెన్స్')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      `SLP Billing is licensed to ${bizTitle} for commercial point-of-sale billing, inventory tracking, customer ledger management, thermal receipt printing, and cloud synchronization across authorized store devices.`,
                      `ఎస్‌ఎల్‌పి బిల్లింగ్ యాప్ ${bizTitle} కోసం వాణిజ్య బిల్లింగ్, స్టాక్ నిర్వహణ, కస్టమర్ ఖాతా, థర్మల్ ప్రింటింగ్ మరియు క్లౌడ్ సింక్ కోసం లైసెన్స్ ఇవ్వబడింది.`
                    )}
                  </p>
                </section>
                <section className="space-y-1.5">
                  <h3 className="font-bold text-stone-900 dark:text-white">
                    {tr(language, '2. Open-Source Components', '2. ఓపెన్-సోర్స్ సాఫ్ట్‌వేర్')}
                  </h3>
                  <p>
                    {tr(
                      language,
                      'This application uses standard open-source libraries (React, Vite, Tailwind CSS, Motion, Lucide, jsPDF, QRCode, ZXing, jsQR) in accordance with their respective MIT / Apache-2.0 licenses.',
                      'ఈ యాప్ MIT / Apache-2.0 లైసెన్స్‌ల ప్రకారం ప్రామాణిక ఓపెన్-సోర్స్ ప్యాకేజీలను ఉపయోగిస్తుంది.'
                    )}
                  </p>
                </section>
              </>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3 bg-stone-50 dark:bg-slate-950 border-t border-stone-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="text-[11px] text-stone-500 dark:text-slate-400 truncate">
              © {year} {bizTitle}
            </span>
            <button
              type="button"
              onClick={() => {
                if (docType === 'terms') saveTermsAccepted();
                onClose();
              }}
              className="px-4 py-1.5 rounded-lg bg-[#0A2240] dark:bg-amber-600 hover:bg-[#13325B] dark:hover:bg-amber-500 text-white text-xs font-bold transition shrink-0"
            >
              {docType === 'terms'
                ? tr(language, 'I Agree & Close', 'అంగీకరిస్తున్నాను')
                : tr(language, 'Close', 'మూసివేయండి')}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};

export const LegalFooterLinks: React.FC<{
  language: 'en' | 'te';
  businessName?: string;
  className?: string;
}> = ({ language, businessName, className = '' }) => {
  const [activeDoc, setActiveDoc] = useState<LegalDocType | null>(null);

  return (
    <>
      <div className={`flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[11px] text-stone-500 dark:text-slate-400 ${className}`}>
        <button
          type="button"
          onClick={() => setActiveDoc('about')}
          className="hover:text-[#0A2240] dark:hover:text-amber-300 underline-offset-2 hover:underline transition"
        >
          {tr(language, 'About App', 'యాప్ గురించి')}
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => setActiveDoc('terms')}
          className="hover:text-[#0A2240] dark:hover:text-amber-300 underline-offset-2 hover:underline transition"
        >
          {tr(language, 'Terms & Conditions', 'నిబంధనలు')}
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => setActiveDoc('privacy')}
          className="hover:text-[#0A2240] dark:hover:text-amber-300 underline-offset-2 hover:underline transition"
        >
          {tr(language, 'Privacy Policy', 'గోప్యత')}
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => setActiveDoc('permissions')}
          className="hover:text-[#0A2240] dark:hover:text-amber-300 underline-offset-2 hover:underline transition"
        >
          {tr(language, 'Permissions', 'అనుమతులు')}
        </button>
      </div>
      <LegalModal
        docType={activeDoc}
        language={language}
        businessName={businessName}
        onClose={() => setActiveDoc(null)}
        onSwitchDoc={(doc) => setActiveDoc(doc)}
      />
    </>
  );
};
