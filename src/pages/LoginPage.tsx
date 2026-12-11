import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  Delete,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  Loader2,
  Lock,
  LogOut,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sun,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { maskEmail } from '../lib/e2eCrypto';
import {
  consumeSecurityPurgeNotice,
  SecurityWarningEvent,
  subscribeSecurityWarnings,
} from '../lib/securityGuard';
import { resolveBusinessLogoUrl } from '../lib/seedData';
import { AnimatedLogoBackdrop, AnimatedLogoEmblem } from '../components/AnimatedLogoBackdrop';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { LegalFooterLinks } from '../components/LegalModals';
import { tr, translateBusinessName, translatePersonName } from '../lib/i18n';

const GoogleMark: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3.02h3.88c2.27-2.09 3.54-5.17 3.54-8.89z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.88-3.02c-1.08.72-2.46 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.26v3.12A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.27 14.26A7.22 7.22 0 0 1 4.89 12c0-.79.14-1.55.38-2.26V6.62H1.26A12 12 0 0 0 0 12c0 1.94.46 3.77 1.26 5.38l4.01-3.12z"
    />
    <path
      fill="#EA4335"
      d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.26 6.62l4.01 3.12C6.22 6.89 8.87 4.77 12 4.77z"
    />
  </svg>
);

const AMBIENT_ORBS: Array<{ left: string; top: string; size: number; delay: number }> = [
  { left: '15%', top: '21%', size: 6, delay: 0.1 },
  { left: '84%', top: '19%', size: 7, delay: 0.4 },
  { left: '13%', top: '44%', size: 5, delay: 0.8 },
  { left: '87%', top: '42%', size: 5, delay: 0.3 },
];

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export const LoginPage: React.FC = () => {
  const {
    signInWithGoogle,
    signInWithGoogleRedirect,
    signInWithUsernamePassword,
    resetPasswordByUsernameOrEmail,
    signInWithMpin,
    authError,
    unauthorizedDomainHost,
    emailPasswordDisabled,
    accessDeniedReason,
    deviceRevoked,
    firebaseUser,
    userAccount,
    savedMpinProfiles,
    savedPasswordProfiles,
    fullSignOut,
    theme,
    toggleTheme,
    language,
    toggleLanguage,
  } = useAuth();

  const [signingIn, setSigningIn] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [securityWarning, setSecurityWarning] = useState<SecurityWarningEvent | null>(null);
  const [purgeBannerVisible, setPurgeBannerVisible] = useState(false);

  useEffect(() => {
    const notice = consumeSecurityPurgeNotice();
    if (notice) {
      setPurgeBannerVisible(true);
    }
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    const unsubSec = subscribeSecurityWarnings((evt) => {
      setSecurityWarning(evt);
    });
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      unsubSec();
    };
  }, []);

  // Strict conditional visibility: show MPIN / Username-Password ONLY if user created them; otherwise ONLY Google Sign-In
  const hasSavedPassword = savedPasswordProfiles.length > 0;
  const hasSavedMpin = savedMpinProfiles.length > 0;
  const [loginView, setLoginView] = useState<'mpin' | 'password'>(() =>
    hasSavedMpin ? 'mpin' : 'password'
  );

  useEffect(() => {
    if (hasSavedMpin && loginView !== 'password') {
      setLoginView('mpin');
    } else if (!hasSavedMpin) {
      setLoginView('password');
    }
  }, [hasSavedMpin, loginView]);

  // Username & Password state
  const [usernameOrEmail, setUsernameOrEmail] = useState(() => savedPasswordProfiles[0]?.username || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [passwordResetOpen, setPasswordResetOpen] = useState(false);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetResult, setResetResult] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [sendingReset, setSendingReset] = useState(false);

  // MPIN state
  const [selectedMpinUid, setSelectedMpinUid] = useState<string>(() => {
    if (firebaseUser?.uid && savedMpinProfiles.some((p) => p.uid === firebaseUser.uid)) {
      return firebaseUser.uid;
    }
    return savedMpinProfiles[0]?.uid || '';
  });
  const [pin, setPin] = useState('');
  const [pinShakeKey, setPinShakeKey] = useState(0);
  const [verifyingPin, setVerifyingPin] = useState(false);

  useEffect(() => {
    if (!selectedMpinUid && savedMpinProfiles.length > 0) {
      setSelectedMpinUid(savedMpinProfiles[0].uid);
    } else if (firebaseUser?.uid && savedMpinProfiles.some((p) => p.uid === firebaseUser.uid)) {
      setSelectedMpinUid(firebaseUser.uid);
    }
  }, [savedMpinProfiles, firebaseUser?.uid, selectedMpinUid]);

  useEffect(() => {
    if (!usernameOrEmail && savedPasswordProfiles.length > 0) {
      setUsernameOrEmail(savedPasswordProfiles[0].username);
    }
  }, [savedPasswordProfiles, usernameOrEmail]);

  const activeMpinProfile =
    savedMpinProfiles.find((p) => p.uid === selectedMpinUid) || savedMpinProfiles[0] || null;

  const isMpinKeypadActive = Boolean(
    hasSavedMpin &&
      activeMpinProfile &&
      loginView === 'mpin' &&
      !(deviceRevoked || accessDeniedReason)
  );

  const brandName = translateBusinessName(undefined, language);

  const handleGoogleLogin = async () => {
    setSigningIn(true);
    setFormError(null);
    try {
      await signInWithGoogle(true);
    } catch {
      // handled in AuthContext
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleRedirectLogin = async () => {
    setSigningIn(true);
    setFormError(null);
    try {
      await signInWithGoogleRedirect(true);
    } catch {
      setSigningIn(false);
    }
  };

  const submitPin = useCallback(
    async (pinValue: string) => {
      if (!activeMpinProfile || pinValue.length !== 4 || verifyingPin) return;
      if (activeMpinProfile.lockedUntilGoogle) {
        setFormError(
          tr(
            language,
            'MPIN locked. Tap Forgot MPIN? Verify with Google below.',
            'ఎంపిన్ లాక్ అయింది. క్రింద గూగుల్‌తో ధృవీకరించండి.'
          )
        );
        setPin('');
        return;
      }
      setVerifyingPin(true);
      setFormError(null);
      try {
        await signInWithMpin(activeMpinProfile.uid, pinValue);
        setPin('');
      } catch (err) {
        setFormError(
          err instanceof Error
            ? err.message
            : tr(language, 'Incorrect 4-digit MPIN.', 'తప్పు 4-అంకెల ఎంపిన్.')
        );
        setPinShakeKey((k) => k + 1);
        setPin('');
      } finally {
        setVerifyingPin(false);
      }
    },
    [activeMpinProfile, language, signInWithMpin, verifyingPin]
  );

  const handleKeypadDigit = useCallback(
    (digit: string) => {
      if (verifyingPin || activeMpinProfile?.lockedUntilGoogle) return;
      setFormError(null);
      setPin((prev) => {
        if (prev.length >= 4) return prev;
        const next = `${prev}${digit}`;
        if (next.length === 4) {
          window.setTimeout(() => {
            void submitPin(next);
          }, 90);
        }
        return next;
      });
    },
    [activeMpinProfile?.lockedUntilGoogle, submitPin, verifyingPin]
  );

  const handleKeypadClear = useCallback(() => {
    if (verifyingPin) return;
    setFormError(null);
    setPin('');
  }, [verifyingPin]);

  const handleKeypadBackspace = useCallback(() => {
    if (verifyingPin) return;
    setFormError(null);
    setPin((prev) => prev.slice(0, -1));
  }, [verifyingPin]);

  // Desktop & hardware keyboard support when on MPIN keypad view
  useEffect(() => {
    if (!isMpinKeypadActive || passwordResetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleKeypadDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleKeypadBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleKeypadClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isMpinKeypadActive,
    passwordResetOpen,
    handleKeypadDigit,
    handleKeypadBackspace,
    handleKeypadClear,
  ]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signingIn) return;
    setFormError(null);
    if (!usernameOrEmail.trim() || password.length < 4) {
      setFormError(
        tr(language, 'Enter your User ID and Password.', 'మీ యూజర్ ఐడి మరియు పాస్‌వర్డ్ నమోదు చేయండి.')
      );
      return;
    }
    setSigningIn(true);
    try {
      await signInWithUsernamePassword(usernameOrEmail, password, true);
      setPassword('');
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : tr(language, 'Unable to sign in.', 'లాగిన్ కావడం సాధ్యం కాలేదు.')
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = (resetIdentifier || usernameOrEmail).trim();
    if (!target) {
      setResetResult({
        type: 'err',
        text: tr(
          language,
          'Enter your User ID or registered email.',
          'మీ యూజర్ ఐడి లేదా నమోదైన ఇమెయిల్ నమోదు చేయండి.'
        ),
      });
      return;
    }
    setSendingReset(true);
    setResetResult(null);
    try {
      const msg = await resetPasswordByUsernameOrEmail(target);
      setResetResult({ type: 'ok', text: msg });
    } catch (err) {
      setResetResult({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : tr(language, 'Password reset failed.', 'పాస్‌వర్డ్ రీసెట్ విఫలమైంది.'),
      });
    } finally {
      setSendingReset(false);
    }
  };

  const handleCopyDomain = async () => {
    if (!unauthorizedDomainHost || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(unauthorizedDomainHost);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const displayError = formError || authError;

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden flex flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_30%,#FFFDF7_0%,#F6EEDB_52%,#EAE0C7_100%)] dark:bg-[radial-gradient(circle_at_50%_30%,#241A0D_0%,#171007_55%,#0F0A04_100%)] text-[#3B260F] dark:text-[#FFF4DC] select-none">
      {/* Sunburst Rays, Subtle Animated Background Video & Floating Golden Dots */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 slp-sunburst-rays" />
        <AnimatedLogoBackdrop
          src={resolveBusinessLogoUrl(undefined, language)}
          intensity="login"
          className="absolute inset-0"
        />
        <div className="absolute top-[22%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[300px] h-[300px] sm:w-[380px] sm:h-[380px] rounded-full bg-[radial-gradient(circle,rgba(244,205,112,0.36)_0%,rgba(232,188,88,0.1)_55%,transparent_76%)] dark:bg-[radial-gradient(circle,rgba(245,193,92,0.22)_0%,rgba(217,154,46,0.06)_55%,transparent_76%)]" />
        {AMBIENT_ORBS.map((orb, idx) => (
          <motion.span
            key={idx}
            animate={{ opacity: [0.3, 0.85, 0.3], y: [0, -6, 0] }}
            transition={{ duration: 3.4 + idx * 0.4, delay: orb.delay, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute rounded-full bg-[#D9A136]/80 dark:bg-[#F5C15C]/70"
            style={{
              left: orb.left,
              top: orb.top,
              width: `${orb.size}px`,
              height: `${orb.size}px`,
            }}
          />
        ))}
      </div>

      {/* Main Responsive Viewport Shell — Fits 100dvh With Zero Scroll */}
      <motion.main
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full h-full max-w-[440px] flex flex-col justify-between px-5 pt-safe pb-safe py-3 sm:py-5 overflow-hidden"
      >
        {/* Top Utility Bar — Matches Video Top-Right Theme + Language Buttons */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center min-h-[44px]">
            <PWAInstallButton variant="light-header" />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark'
                  ? tr(language, 'Switch to light theme', 'లైట్ థీమ్‌కు మార్చండి')
                  : tr(language, 'Switch to dark theme', 'డార్క్ థీమ్‌కు మార్చండి')
              }
              className="min-h-[44px] min-w-[44px] rounded-2xl border border-[#E4D6BC] dark:border-[#49361D] bg-[#FFFDF8]/88 dark:bg-[#271C0F]/88 backdrop-blur-xs text-[#593F1B] dark:text-[#F5D38E] shadow-[0_2px_8px_rgba(92,61,24,0.06)] flex items-center justify-center hover:bg-white dark:hover:bg-[#332413] active:scale-95 transition"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-2xl border border-[#E4D6BC] dark:border-[#49361D] bg-[#FFFDF8]/88 dark:bg-[#271C0F]/88 backdrop-blur-xs text-[#4A3114] dark:text-[#FFF1D4] text-xs font-bold shadow-[0_2px_8px_rgba(92,61,24,0.06)] hover:bg-white dark:hover:bg-[#332413] active:scale-95 transition whitespace-nowrap"
            >
              <Languages className="w-3.5 h-3.5 text-[#9A742E] dark:text-[#E5B85C]" />
              <span>{language === 'te' ? 'ఇంగ్లీష్' : 'Telugu'}</span>
            </button>
          </div>
        </div>

        {/* Center Content Area */}
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center w-full">
          {/* Top Animated Circular First-Logo Emblem with Counter-Rotating Golden Rings */}
          <AnimatedLogoEmblem
            src={resolveBusinessLogoUrl(undefined, language)}
            alt={brandName}
            sizeClass="w-[114px] h-[114px] sm:w-[128px] sm:h-[128px]"
          />

          {/* Tracked Gold-Brown Company Title */}
          <p className="mt-2.5 text-center font-display font-bold text-[10px] sm:text-[11px] tracking-[0.16em] uppercase text-[#9A742E] dark:text-[#E5B85C] max-w-[320px] leading-snug line-clamp-2 shrink-0">
            {brandName}
          </p>

          {/* Compact Security / Offline Banners (Only when active) */}
          {securityWarning && (
            <div className="mt-2 w-full rounded-2xl bg-[#FCE8E6] border border-[#C23B2B] px-3 py-1.5 text-[11px] text-[#9B1C1C] flex items-center gap-2 shrink-0">
              <ShieldAlert className="w-4 h-4 shrink-0 text-[#C23B2B]" />
              <span className="line-clamp-2 font-medium">
                {language === 'te' ? securityWarning.messageTe : securityWarning.message}
              </span>
            </div>
          )}

          {purgeBannerVisible && !securityWarning && (
            <div className="mt-2 w-full rounded-2xl bg-[#E7F6EC] dark:bg-emerald-950/50 border border-[#15803D]/50 px-3 py-1.5 text-[11px] text-[#14532D] dark:text-emerald-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-4 h-4 shrink-0 text-[#15803D] dark:text-emerald-400" />
                <span className="line-clamp-2 font-medium">
                  {tr(
                    language,
                    'Security Shield cleared all local personal info from this browser. Sign in safely over HTTPS.',
                    'భద్రతా కవచం ఈ బ్రౌజర్‌లోని వ్యక్తిగత సమాచారం మొత్తాన్ని తొలగించింది. HTTPS ద్వారా సురక్షితంగా లాగిన్ అవ్వండి.'
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPurgeBannerVisible(false)}
                className="p-1 rounded-lg hover:bg-black/5 shrink-0"
                aria-label={tr(language, 'Dismiss', 'మూసివేయి')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {!isOnline && (
            <div className="mt-1.5 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[#9A5B13] dark:text-[#F5C15C] shrink-0">
              <CloudOff className="w-3.5 h-3.5 shrink-0" />
              <span>
                {tr(
                  language,
                  'Offline Mode · Unlock with MPIN or Password',
                  'ఆఫ్‌లైన్ మోడ్ · ఎంపిన్ లేదా పాస్‌వర్డ్ వాడండి'
                )}
              </span>
            </div>
          )}

          {/* Revoked / Access Denied State */}
          {(deviceRevoked || accessDeniedReason) && (firebaseUser || userAccount) ? (
            <div className="mt-4 w-full space-y-3">
              <div className="rounded-2xl bg-[#FCE8E6] dark:bg-[#3A1614] border border-[#F5C6C0] dark:border-[#7F1D1D] p-3.5 text-xs text-[#9B1C1C] dark:text-[#FCA5A5] flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-bold">
                    {deviceRevoked
                      ? tr(language, 'Device Access Revoked', 'పరికర అనుమతి రద్దు చేయబడింది')
                      : tr(language, 'Authorization Required', 'అనుమతి అవసరం')}
                  </div>
                  <p className="mt-1 leading-snug">
                    {deviceRevoked
                      ? tr(
                          language,
                          'An administrator revoked this device session. Contact the business owner.',
                          'అడ్మిన్ ఈ పరికరం అనుమతిని రద్దు చేశారు. దయచేసి యజమానిని సంప్రదించండి.'
                        )
                      : accessDeniedReason}
                  </p>
                  <p className="mt-1.5 font-mono text-[10px] opacity-80 truncate">
                    {maskEmail(firebaseUser?.email || userAccount?.email)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={fullSignOut}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl border border-[#DFCCA8] dark:border-[#49361D] bg-[#FFFDF8] dark:bg-[#271C0F] text-xs font-bold text-[#4A2E12] dark:text-[#FFF3D8] hover:bg-white transition"
              >
                <LogOut className="w-4 h-4" />
                <span>{tr(language, 'Sign Out & Switch Account', 'సైన్ అవుట్ & ఖాతా మార్చు')}</span>
              </button>
            </div>
          ) : isMpinKeypadActive && activeMpinProfile ? (
            /* 1. EXACT VIDEO-MATCHED MPIN KEYPAD UNLOCK VIEW (SHOWN WHEN USER HAS CREATED MPIN) */
            <div className="w-full flex flex-col items-center mt-1">
              <h1 className="font-display font-extrabold text-[22px] sm:text-[25px] tracking-[0.06em] text-[#3B260F] dark:text-[#FFF5DF] leading-tight">
                {tr(language, 'ENTER MPIN', 'ఎంపిన్ నమోదు చేయండి')}
              </h1>

              {/* Verified User Name (Clean Unboxed Row with Green Shield Check) */}
              <div className="mt-1 flex items-center justify-center gap-1.5 text-xs font-bold tracking-[0.08em] uppercase text-[#5C4426] dark:text-[#DFC9A4]">
                <ShieldCheck className="w-4 h-4 text-[#16A34A] dark:text-[#4ADE80] shrink-0" />
                <span className="truncate max-w-[240px]">
                  {translatePersonName(activeMpinProfile.displayName, language)}
                </span>
              </div>

              {/* Multi-Account Switcher (ONLY if 2+ saved MPIN accounts exist on this device) */}
              {savedMpinProfiles.length > 1 && (
                <div className="mt-1.5 flex items-center justify-center gap-1.5 max-w-full overflow-x-auto">
                  {savedMpinProfiles.map((prof) => {
                    const active = prof.uid === activeMpinProfile.uid;
                    return (
                      <button
                        key={prof.uid}
                        type="button"
                        onClick={() => {
                          setSelectedMpinUid(prof.uid);
                          const matchedPwd = savedPasswordProfiles.find((p) => p.uid === prof.uid);
                          if (matchedPwd) setUsernameOrEmail(matchedPwd.username);
                          setPin('');
                          setFormError(null);
                        }}
                        className={`px-2.5 py-0.5 rounded-xl text-[11px] font-semibold border transition whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-[#8E611E] text-white border-[#8E611E]'
                            : 'bg-[#FFFDF8]/85 dark:bg-[#271C0F]/85 text-[#5C3D1E] dark:text-[#DFC9A4] border-[#DFC9A1] dark:border-[#49361D]'
                        }`}
                      >
                        {translatePersonName(prof.displayName, language)}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 4 Circular MPIN Indicator Dots */}
              <div
                key={pinShakeKey}
                className={`mt-3.5 flex items-center justify-center gap-4 ${
                  displayError ? 'animate-slp-shake' : ''
                }`}
                aria-label={tr(language, `${pin.length} of 4 digits entered`, `4 అంకెలలో ${pin.length} నమోదు చేయబడ్డాయి`)}
              >
                {Array.from({ length: 4 }).map((_, i) => {
                  const filled = i < pin.length;
                  return (
                    <motion.span
                      key={i}
                      animate={filled ? { scale: [0.85, 1.2, 1] } : { scale: 1 }}
                      transition={{ duration: 0.16 }}
                      className={`w-3.5 h-3.5 rounded-full border-[1.5px] transition-colors duration-150 ${
                        filled
                          ? 'border-[#8E611E] bg-[#8E611E] dark:border-[#F5C15C] dark:bg-[#F5C15C]'
                          : 'border-[#C8B288] dark:border-[#6B5434] bg-transparent'
                      }`}
                    />
                  );
                })}
              </div>

              {/* Helper / Verifying / Error Line */}
              <div className="mt-2 min-h-[20px] flex items-center justify-center text-center px-2">
                {verifyingPin ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8E611E] dark:text-[#F5C15C]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {tr(language, 'Verifying MPIN...', 'ఎంపిన్ తనిఖీ అవుతోంది...')}
                  </span>
                ) : displayError ? (
                  <span className="text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5] line-clamp-1">
                    {displayError}
                  </span>
                ) : (
                  <span className="text-xs font-medium text-[#7D6647] dark:text-[#BDA889]">
                    {tr(language, 'Enter your 4-digit MPIN to continue', 'కొనసాగడానికి మీ 4-అంకెల ఎంపిన్ నమోదు చేయండి')}
                  </span>
                )}
              </div>

              {/* Tactile 3x4 Custom Numeric Keypad (Exact Match to Video) */}
              <div className="mt-3.5 w-full max-w-[340px] grid grid-cols-3 gap-2.5 sm:gap-3">
                {KEYPAD_DIGITS.map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    disabled={verifyingPin || activeMpinProfile.lockedUntilGoogle}
                    onClick={() => handleKeypadDigit(digit)}
                    className="h-[50px] sm:h-[56px] rounded-2xl bg-[#FFFDF8]/92 dark:bg-[#271C0F]/92 border border-[#E7DBC5] dark:border-[#44321B] shadow-[0_2px_8px_rgba(92,61,24,0.06)] hover:bg-white dark:hover:bg-[#322413] active:scale-95 active:bg-[#F6EBD4] dark:active:bg-[#3C2B16] transition-all flex items-center justify-center text-[21px] sm:text-2xl font-semibold tabular-nums text-[#36220D] dark:text-[#FFF3D8] disabled:opacity-50"
                  >
                    {digit}
                  </button>
                ))}

                {/* Bottom Row: Clear | 0 | Backspace */}
                <button
                  type="button"
                  disabled={verifyingPin || pin.length === 0}
                  onClick={handleKeypadClear}
                  className={`h-[50px] sm:h-[56px] rounded-2xl border shadow-[0_2px_8px_rgba(92,61,24,0.04)] active:scale-95 transition-all flex items-center justify-center text-sm font-semibold ${
                    pin.length > 0
                      ? 'bg-[#FFFDF8]/92 dark:bg-[#271C0F]/92 border-[#E7DBC5] dark:border-[#44321B] text-[#5C3F1A] dark:text-[#F4D58D] hover:bg-white'
                      : 'bg-[#FAF3E4]/65 dark:bg-[#1E150B]/65 border-[#EBE1CD] dark:border-[#362714] text-[#B8A78D] dark:text-[#6B5A42]'
                  }`}
                >
                  {tr(language, 'Clear', 'క్లియర్')}
                </button>

                <button
                  type="button"
                  disabled={verifyingPin || activeMpinProfile.lockedUntilGoogle}
                  onClick={() => handleKeypadDigit('0')}
                  className="h-[50px] sm:h-[56px] rounded-2xl bg-[#FFFDF8]/92 dark:bg-[#271C0F]/92 border border-[#E7DBC5] dark:border-[#44321B] shadow-[0_2px_8px_rgba(92,61,24,0.06)] hover:bg-white dark:hover:bg-[#322413] active:scale-95 active:bg-[#F6EBD4] dark:active:bg-[#3C2B16] transition-all flex items-center justify-center text-[21px] sm:text-2xl font-semibold tabular-nums text-[#36220D] dark:text-[#FFF3D8] disabled:opacity-50"
                >
                  0
                </button>

                <button
                  type="button"
                  disabled={verifyingPin || pin.length === 0}
                  onClick={handleKeypadBackspace}
                  aria-label={tr(language, 'Delete digit', 'అంకె తొలగించు')}
                  className={`h-[50px] sm:h-[56px] rounded-2xl border shadow-[0_2px_8px_rgba(92,61,24,0.04)] active:scale-95 transition-all flex items-center justify-center ${
                    pin.length > 0
                      ? 'bg-[#FFFDF8]/92 dark:bg-[#271C0F]/92 border-[#E7DBC5] dark:border-[#44321B] text-[#5C3F1A] dark:text-[#F4D58D] hover:bg-white'
                      : 'bg-[#FAF3E4]/65 dark:bg-[#1E150B]/65 border-[#EBE1CD] dark:border-[#362714] text-[#B8A78D] dark:text-[#6B5A42]'
                  }`}
                >
                  <Delete className="w-5 h-5" />
                </button>
              </div>
            </div>
          ) : (
            /* 2. FIRST-TIME GOOGLE SIGN-IN (OR USERNAME/PASSWORD ONLY IF USER CREATED ONE) */
            <div className="mt-3 w-full max-w-[340px] flex flex-col items-center space-y-3">
              <div className="text-center space-y-0.5">
                <h1 className="font-display font-extrabold text-[22px] sm:text-2xl tracking-[0.06em] text-[#3B260F] dark:text-[#FFF5DF]">
                  {tr(language, 'WELCOME', 'స్వాగతం')}
                </h1>
                <p className="text-xs font-medium text-[#7D6647] dark:text-[#BDA889]">
                  {hasSavedPassword
                    ? tr(language, 'Sign in to your account', 'మీ ఖాతాలో సైన్ ఇన్ చేయండి')
                    : tr(
                        language,
                        'Sign in with Google to get started and set up your 4-digit MPIN',
                        'ప్రారంభించడానికి గూగుల్‌తో లాగిన్ అయి మీ 4-అంకెల ఎంపిన్ సెట్ చేసుకోండి'
                      )}
                </p>
              </div>

              {/* Error Banner */}
              <AnimatePresence>
                {displayError && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="w-full rounded-2xl bg-[#FCE8E6] dark:bg-[#3A1614] border border-[#F5C6C0] dark:border-[#7F1D1D] px-3 py-2 text-[11px] text-[#B91C1C] dark:text-[#FCA5A5] flex items-center gap-2"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span className="leading-snug line-clamp-2 flex-1">{displayError}</span>
                    {unauthorizedDomainHost && (
                      <button
                        type="button"
                        onClick={handleCopyDomain}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#F5C6C0] text-[10px] font-bold text-[#9B1C1C] shrink-0"
                      >
                        {copiedDomain ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedDomain ? tr(language, 'Copied', 'కాపీ') : tr(language, 'Domain', 'డొమైన్')}
                      </button>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Username & Password Form — SHOWN ONLY IF USER CREATED USERNAME & PASSWORD */}
              {hasSavedPassword && (
                <form onSubmit={handlePasswordSubmit} className="w-full space-y-2.5">
                  <div className="relative">
                    <User className="w-4 h-4 text-[#9A742E] dark:text-[#E5B85C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoComplete="username"
                      value={usernameOrEmail}
                      onChange={(e) => {
                        setUsernameOrEmail(e.target.value);
                        setFormError(null);
                      }}
                      placeholder={tr(language, 'User ID', 'యూజర్ ఐడి')}
                      className="w-full h-12 pl-11 pr-4 rounded-2xl border border-[#E2D3B8] dark:border-[#49361D] bg-[#FFFDF8] dark:bg-[#271C0F] text-sm font-medium text-[#3B240E] dark:text-[#FFF4DC] placeholder:text-[#9A8468] focus:outline-none focus:ring-2 focus:ring-[#B88635]/50 transition"
                    />
                  </div>

                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#9A742E] dark:text-[#E5B85C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setFormError(null);
                      }}
                      placeholder={tr(language, 'Password', 'పాస్‌వర్డ్')}
                      className="w-full h-12 pl-11 pr-11 rounded-2xl border border-[#E2D3B8] dark:border-[#49361D] bg-[#FFFDF8] dark:bg-[#271C0F] text-sm font-medium text-[#3B240E] dark:text-[#FFF4DC] placeholder:text-[#9A8468] focus:outline-none focus:ring-2 focus:ring-[#B88635]/50 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={
                        showPassword
                          ? tr(language, 'Hide password', 'పాస్‌వర్డ్ దాచు')
                          : tr(language, 'Show password', 'పాస్‌వర్డ్ చూపు')
                      }
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#9A8468] hover:text-[#4A2E12]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {emailPasswordDisabled && (
                    <p className="text-[11px] text-center text-[#9A4E10] dark:text-[#F5C15C]">
                      {tr(language, 'Use Continue with Google below.', 'క్రింద ఉన్న గూగుల్ లాగిన్ వాడండి.')}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full h-12 rounded-2xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] hover:brightness-105 text-white font-bold text-sm tracking-[0.1em] uppercase shadow-[0_6px_18px_rgba(142,97,30,0.32)] flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
                  >
                    {signingIn && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {signingIn
                        ? tr(language, 'Signing In...', 'లాగిన్ అవుతోంది...')
                        : tr(language, 'LOGIN', 'లాగిన్')}
                    </span>
                  </button>

                  <div className="flex items-center justify-between text-xs px-1">
                    <button
                      type="button"
                      onClick={() => {
                        setResetIdentifier(usernameOrEmail);
                        setResetResult(null);
                        setPasswordResetOpen(true);
                      }}
                      className="font-semibold text-[#8E611E] dark:text-[#E5C27A] hover:underline py-1"
                    >
                      {tr(language, 'Forgot Password?', 'పాస్‌వర్డ్ మర్చిపోయారా?')}
                    </button>
                    {hasSavedMpin && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormError(null);
                          setLoginView('mpin');
                        }}
                        className="font-semibold text-[#5C4426] dark:text-[#FFF1D4] hover:underline py-1"
                      >
                        {tr(language, 'Use 4-Digit MPIN', '4-అంకెల ఎంపిన్ వాడండి')}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3 py-0.5">
                    <div className="h-px flex-1 bg-[#E2CFA9] dark:bg-[#3F2E18]" />
                    <span className="text-[11px] font-medium text-[#8B7355] dark:text-[#9E886B]">
                      {tr(language, 'or', 'లేదా')}
                    </span>
                    <div className="h-px flex-1 bg-[#E2CFA9] dark:bg-[#3F2E18]" />
                  </div>
                </form>
              )}

              {/* Continue with Google — Always Available (ONLY option for first-time users) */}
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={signingIn || !isOnline}
                className="w-full h-12 px-4 rounded-2xl bg-[#FFFDF8] dark:bg-[#271C0F] hover:bg-white dark:hover:bg-[#322413] border border-[#E2D3B8] dark:border-[#49361D] text-[#3B260F] dark:text-[#FFF4DC] font-semibold text-sm shadow-[0_4px_14px_rgba(92,61,24,0.08)] inline-flex items-center justify-center gap-2.5 active:scale-[0.98] transition disabled:opacity-55"
              >
                {signingIn ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#9A742E]" />
                ) : (
                  <GoogleMark className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {signingIn
                    ? tr(language, 'Connecting to Google...', 'గూగుల్‌తో కనెక్ట్ అవుతోంది...')
                    : tr(language, 'Continue with Google', 'గూగుల్‌తో కొనసాగండి')}
                </span>
              </button>

              {!hasSavedPassword && isOnline && (
                <button
                  type="button"
                  onClick={handleGoogleRedirectLogin}
                  disabled={signingIn}
                  className="text-center py-1 text-xs font-semibold text-[#8E611E] dark:text-[#E5C27A] hover:underline disabled:opacity-50"
                >
                  {tr(language, 'Popup blocked? Sign in via Redirect', 'పాప్అప్ బ్లాక్ అయితే రీడైరెక్ట్ ద్వారా లాగిన్ అవ్వండి')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Bottom Recovery Footer — Matches Video "🔑 Forgot MPIN? Verify with Google" */}
        <footer className="relative z-10 flex flex-col items-center justify-center gap-1 pt-2 pb-1 shrink-0">
          {isMpinKeypadActive ? (
            <>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={signingIn || !isOnline}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold text-[#6E4F22] dark:text-[#E5C27A] hover:underline disabled:opacity-50 transition"
              >
                {signingIn ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <KeyRound className="w-3.5 h-3.5 text-[#A47528] dark:text-[#E5B85C]" />
                )}
                <span>
                  {tr(
                    language,
                    'Forgot MPIN? Verify with Google',
                    'ఎంపిన్ మర్చిపోయారా? గూగుల్‌తో ధృవీకరించండి'
                  )}
                </span>
              </button>
              {hasSavedPassword && (
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setLoginView('password');
                  }}
                  className="text-[11px] font-medium text-[#8B7355] dark:text-[#B39E80] hover:underline"
                >
                  {tr(language, 'Sign in with User ID & Password', 'యూజర్ ఐడి & పాస్‌వర్డ్‌తో లాగిన్ అవ్వండి')}
                </button>
              )}
            </>
          ) : (
            <div className="h-1" />
          )}
          <LegalFooterLinks
            language={language}
            className="text-[11px] text-[#7A6242] dark:text-[#C8B496] pt-1"
          />
        </footer>
      </motion.main>

      {/* Compact Modal for Forgot Password */}
      <AnimatePresence>
        {passwordResetOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPasswordResetOpen(false)}
            className="fixed inset-0 z-50 bg-[#160D06]/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handlePasswordReset}
              className="w-full max-w-sm rounded-3xl bg-[#FFFDF8] dark:bg-[#22180D] border border-[#DFC9A1] dark:border-[#49361D] p-5 shadow-2xl space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display font-bold text-base text-[#4A2E12] dark:text-[#FFF4DC]">
                  {tr(language, 'Reset Password', 'పాస్‌వర్డ్ రీసెట్')}
                </h2>
                <button
                  type="button"
                  onClick={() => setPasswordResetOpen(false)}
                  aria-label={tr(language, 'Close', 'మూసివేయండి')}
                  className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#7A5E3D] dark:text-[#D9C4A1] hover:bg-[#F3E6CC] dark:hover:bg-[#342413]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-[#6B5337] dark:text-[#C8B496] leading-relaxed">
                {tr(
                  language,
                  'Send a password reset link to your registered email, or ask the Business Owner to update it.',
                  'మీ నమోదైన ఇమెయిల్‌కు రీసెట్ లింక్ పంపండి లేదా యజమానిని పాస్‌వర్డ్ మార్చమని అడగండి.'
                )}
              </p>
              <input
                type="text"
                value={resetIdentifier}
                onChange={(e) => setResetIdentifier(e.target.value)}
                placeholder={tr(language, 'User ID or Registered Email', 'యూజర్ ఐడి లేదా ఇమెయిల్')}
                className="w-full h-11 px-4 rounded-2xl border border-[#D8C094] dark:border-[#49361D] bg-white dark:bg-[#191108] text-sm text-[#3B240E] dark:text-[#FFF4DC] focus:outline-none focus:ring-2 focus:ring-[#B88635]"
              />
              {resetResult && (
                <div
                  className={`p-2.5 rounded-xl text-xs flex items-start gap-1.5 ${
                    resetResult.type === 'ok'
                      ? 'bg-[#E7F6EC] text-[#15803D] border border-[#C5E8D1]'
                      : 'bg-[#FCE8E6] text-[#B91C1C] border border-[#F5C6C0]'
                  }`}
                >
                  {resetResult.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
                  <span>{resetResult.text}</span>
                </div>
              )}
              <button
                type="submit"
                disabled={sendingReset}
                className="w-full h-11 rounded-2xl bg-gradient-to-r from-[#8E611E] via-[#B48231] to-[#8C5E1A] text-white font-bold text-xs tracking-wider uppercase flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {sendingReset && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {sendingReset
                    ? tr(language, 'Sending...', 'పంపబడుతోంది...')
                    : tr(language, 'Send Reset Link', 'రీసెట్ లింక్ పంపండి')}
                </span>
              </button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
