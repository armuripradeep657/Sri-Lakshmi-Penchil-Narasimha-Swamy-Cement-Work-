import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  LogOut,
  ShieldAlert,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { maskEmail } from '../lib/e2eCrypto';
import { SecurityWarningEvent, subscribeSecurityWarnings } from '../lib/securityGuard';
import { DEFAULT_BUSINESS_LOGO } from '../lib/seedData';
import { LegalFooterLinks } from '../components/LegalModals';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { tr, translateBusinessName } from '../lib/i18n';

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

const GOLD_SPARKLES: Array<{
  left: string;
  top: string;
  size: number;
  dur: string;
  delay: string;
  dx: string;
}> = [
  { left: '10%', top: '76%', size: 4, dur: '5.2s', delay: '0s', dx: '12px' },
  { left: '22%', top: '84%', size: 3, dur: '6.1s', delay: '0.8s', dx: '-10px' },
  { left: '34%', top: '28%', size: 3, dur: '4.8s', delay: '1.3s', dx: '8px' },
  { left: '66%', top: '24%', size: 4, dur: '5.5s', delay: '0.4s', dx: '-12px' },
  { left: '80%', top: '72%', size: 5, dur: '6.4s', delay: '1.1s', dx: '-8px' },
  { left: '90%', top: '58%', size: 3, dur: '5.0s', delay: '1.9s', dx: '-14px' },
  { left: '16%', top: '42%', size: 3, dur: '5.8s', delay: '2.2s', dx: '10px' },
  { left: '74%', top: '88%', size: 4, dur: '5.4s', delay: '0.6s', dx: '9px' },
  { left: '48%', top: '16%', size: 3, dur: '4.6s', delay: '1.5s', dx: '6px' },
  { left: '88%', top: '34%', size: 4, dur: '6.0s', delay: '2.6s', dx: '-9px' },
];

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
    mpinLocked,
    savedMpinProfiles,
    savedPasswordProfiles,
    fullSignOut,
    language,
    toggleLanguage,
  } = useAuth();

  const [signingIn, setSigningIn] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [showIntro, setShowIntro] = useState(true);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [securityWarning, setSecurityWarning] = useState<SecurityWarningEvent | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setShowIntro(false);
    }, 1550);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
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

  // Strict conditional visibility: show Username/Password ONLY if created, show MPIN ONLY if created; otherwise ONLY Google Sign-In
  const hasSavedPassword = savedPasswordProfiles.length > 0;
  const hasSavedMpin = savedMpinProfiles.length > 0;
  const hasAnyLocalCredential = hasSavedPassword || hasSavedMpin;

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
  const [pinFocused, setPinFocused] = useState(false);
  const [pinShakeKey, setPinShakeKey] = useState(0);
  const [verifyingPin, setVerifyingPin] = useState(false);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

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

  const submitPin = async (pinValue: string) => {
    if (!activeMpinProfile || pinValue.length !== 4 || verifyingPin) return;
    if (activeMpinProfile.lockedUntilGoogle) {
      setFormError(
        tr(
          language,
          'MPIN locked. Please sign in with Google or Password.',
          'ఎంపిన్ లాక్ అయింది. దయచేసి గూగుల్ లేదా పాస్‌వర్డ్‌తో లాగిన్ అవ్వండి.'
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
        err instanceof Error ? err.message : tr(language, 'Incorrect 4-digit MPIN.', 'తప్పు 4-అంకెల ఎంపిన్.')
      );
      setPinShakeKey((k) => k + 1);
      setPin('');
    } finally {
      setVerifyingPin(false);
    }
  };

  const handlePinInputChange = (rawValue: string) => {
    const digitsOnly = rawValue.replace(/\D/g, '').slice(0, 4);
    setFormError(null);
    setPin(digitsOnly);
    if (digitsOnly.length === 4) {
      void submitPin(digitsOnly);
    }
  };

  const handleUnifiedLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signingIn || verifyingPin) return;
    setFormError(null);

    // 1) If user entered 4-digit MPIN (and MPIN is set up), unlock with MPIN
    if (hasSavedMpin && pin.length === 4) {
      await submitPin(pin);
      return;
    }

    // 2) If user has username/password and filled password, log in with username/password
    if (hasSavedPassword && usernameOrEmail.trim() && password.length >= 4) {
      setSigningIn(true);
      try {
        await signInWithUsernamePassword(usernameOrEmail, password, true);
        setPassword('');
      } catch (err) {
        setFormError(
          err instanceof Error ? err.message : tr(language, 'Unable to sign in.', 'లాగిన్ కావడం సాధ్యం కాలేదు.')
        );
      } finally {
        setSigningIn(false);
      }
      return;
    }

    // 3) Helpful validation prompt
    if (hasSavedMpin && !hasSavedPassword) {
      setPinShakeKey((k) => k + 1);
      setFormError(tr(language, 'Enter your 4-digit MPIN.', 'మీ 4-అంకెల ఎంపిన్ నమోదు చేయండి.'));
      pinInputRef.current?.focus();
    } else if (hasSavedPassword && !hasSavedMpin) {
      setFormError(tr(language, 'Enter your User ID and Password.', 'మీ యూజర్ ఐడి మరియు పాస్‌వర్డ్ నమోదు చేయండి.'));
    } else {
      setPinShakeKey((k) => k + 1);
      setFormError(
        tr(
          language,
          'Enter your 4-digit MPIN or User ID & Password.',
          'మీ 4-అంకెల ఎంపిన్ లేదా యూజర్ ఐడి & పాస్‌వర్డ్ నమోదు చేయండి.'
        )
      );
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
    <div className="relative h-[100dvh] w-full overflow-hidden flex flex-col items-center justify-center bg-gradient-to-b from-[#FFFDF7] via-[#FAF3E3] to-[#F2E5CB] lg:bg-gradient-to-br lg:from-[#160D06] lg:via-[#26170A] lg:to-[#120A04] text-[#3F2811]">
      {/* Cinematic Golden Emblem Launch Animation (Matches Uploaded Golden Sparkle Splash + Ring Loader) */}
      <AnimatePresence>
        {showIntro && (
          <motion.div
            key="login-golden-intro"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.06 }}
            transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => setShowIntro(false)}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden select-none cursor-pointer bg-[radial-gradient(circle_at_50%_44%,#3B2610_0%,#1D1308_46%,#0B0704_100%)]"
          >
            {/* Warm Temple Lamp Ambient Bokeh Orbs */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <div className="absolute top-[22%] left-[10%] w-24 h-24 rounded-full bg-[#F5C15C]/18 blur-2xl animate-pulse" />
              <div className="absolute bottom-[20%] right-[12%] w-32 h-32 rounded-full bg-[#D99A2E]/16 blur-3xl animate-pulse" />
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[340px] h-[340px] sm:w-[420px] sm:h-[420px] rounded-full bg-[radial-gradient(circle,rgba(248,210,120,0.34)_0%,rgba(212,155,56,0.12)_52%,transparent_75%)] animate-slp-halo" />
              {GOLD_SPARKLES.map((s, idx) => (
                <span
                  key={`intro-dust-${idx}`}
                  className="absolute rounded-full bg-[#FDE68A] shadow-[0_0_12px_rgba(253,230,138,0.95)] animate-slp-gold-dust"
                  style={
                    {
                      left: s.left,
                      top: s.top,
                      width: `${s.size + 1}px`,
                      height: `${s.size + 1}px`,
                      '--dust-dur': s.dur,
                      '--dust-delay': s.delay,
                      '--dust-dx': s.dx,
                    } as React.CSSProperties
                  }
                />
              ))}
            </div>

            {/* Radiant Circular Emblem with Orbiting Sparkle Ring */}
            <motion.div
              initial={{ scale: 0.68, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 210, damping: 18 }}
              className="relative z-10 flex flex-col items-center gap-7 px-6"
            >
              <div className="relative w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center">
                <svg
                  viewBox="0 0 240 240"
                  className="absolute inset-0 w-full h-full animate-slp-orbit"
                  aria-hidden="true"
                >
                  <circle
                    cx="120"
                    cy="120"
                    r="112"
                    fill="none"
                    stroke="#F5C15C"
                    strokeOpacity="0.55"
                    strokeWidth="1.5"
                    strokeDasharray="6 10"
                  />
                  <circle cx="120" cy="8" r="4" fill="#FEF08A" />
                  <circle cx="232" cy="120" r="3" fill="#F5C15C" />
                  <circle cx="120" cy="232" r="3.5" fill="#FDE68A" />
                  <circle cx="8" cy="120" r="2.5" fill="#EAB308" />
                </svg>
                <motion.div
                  aria-hidden="true"
                  animate={{ scale: [0.95, 1.07, 0.95], opacity: [0.65, 1, 0.65] }}
                  transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                  className="absolute inset-3 rounded-full bg-[radial-gradient(circle,rgba(255,244,204,0.75)_0%,rgba(234,179,8,0.35)_55%,transparent_78%)] blur-lg"
                />
                <div className="relative w-48 h-48 sm:w-56 sm:h-56 rounded-full border-2 border-[#F5C15C] shadow-[0_0_52px_rgba(245,193,92,0.7)] overflow-hidden bg-white p-2.5">
                  <img
                    src={DEFAULT_BUSINESS_LOGO}
                    alt={brandName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/70 to-transparent animate-slp-sheen"
                  />
                </div>
              </div>

              {/* Iconic Circular Golden Loading Ring Beneath Emblem */}
              <div className="relative w-11 h-11 flex items-center justify-center">
                <svg
                  viewBox="0 0 48 48"
                  className="w-11 h-11 animate-spin"
                  style={{ animationDuration: '1.1s' }}
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="slpGoldRing" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#FEF08A" />
                      <stop offset="55%" stopColor="#D49B38" />
                      <stop offset="100%" stopColor="#D49B38" stopOpacity="0.08" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="24"
                    cy="24"
                    r="19"
                    fill="none"
                    stroke="url(#slpGoldRing)"
                    strokeWidth="4.2"
                    strokeLinecap="round"
                    strokeDasharray="90 36"
                  />
                </svg>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Ambient Desktop Warm Temple Aura + Floating Golden Stardust */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="hidden lg:block absolute -top-24 left-1/4 w-[440px] h-[440px] rounded-full bg-[#D49B38]/18 blur-3xl animate-slp-halo" />
        <div className="hidden lg:block absolute -bottom-24 right-1/4 w-[460px] h-[460px] rounded-full bg-[#B47A22]/16 blur-3xl" />
        {GOLD_SPARKLES.map((s, idx) => (
          <span
            key={idx}
            className="absolute rounded-full bg-[#EAB308] shadow-[0_0_8px_rgba(234,179,8,0.85)] animate-slp-gold-dust"
            style={
              {
                left: s.left,
                top: s.top,
                width: `${s.size}px`,
                height: `${s.size}px`,
                '--dust-dur': s.dur,
                '--dust-delay': s.delay,
                '--dust-dx': s.dx,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      {/* Main Mobile-Fitted Sanctuary Shell (Fits 100dvh without scroll on phones, centered framed card on desktop) */}
      <motion.main
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full h-full lg:h-auto lg:max-h-[94dvh] max-w-[430px] lg:rounded-[34px] bg-gradient-to-b from-[#FFFDF8] via-[#FBF4E5] to-[#F3E6CC] lg:border lg:border-[#E2C999]/70 lg:shadow-[0_28px_80px_rgba(0,0,0,0.55)] flex flex-col justify-between px-5 pt-safe pb-safe py-3 sm:py-5 overflow-hidden"
      >
        {/* Subtle Inner Radiant Halo at Top Behind Logo */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 left-1/2 -translate-x-1/2 w-72 h-72 rounded-full bg-[radial-gradient(circle,rgba(245,193,92,0.34)_0%,rgba(245,193,92,0.08)_50%,transparent_72%)] animate-slp-halo"
        />

        {/* Compact Top Utility Row (Language + PWA Install) */}
        <div className="relative z-10 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleLanguage}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-full border border-[#DEC9A2] bg-white/80 backdrop-blur-xs text-[#4A2E12] text-[11px] font-bold hover:bg-white transition whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5 text-[#A47528]" />
            <span>{language === 'te' ? 'English' : 'తెలుగు'}</span>
          </button>
          <PWAInstallButton variant="light-header" />
        </div>

        {/* Center Content Block — Vertically Balanced to Fit 100% Without Scroll */}
        <div className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center w-full py-1">
          {/* Animated Sacred Logo Crest with Golden Glow & Orbiting Halo */}
          <div className="relative w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center shrink-0">
            <svg
              viewBox="0 0 120 120"
              className="absolute inset-0 w-full h-full animate-slp-orbit"
              aria-hidden="true"
            >
              <circle
                cx="60"
                cy="60"
                r="56"
                fill="none"
                stroke="#C8933A"
                strokeOpacity="0.45"
                strokeWidth="1.4"
                strokeDasharray="6 7"
              />
              <circle cx="60" cy="4" r="2.8" fill="#D99A2E" />
            </svg>
            <motion.div
              initial={{ scale: 0.72, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 250, damping: 20 }}
              className="relative w-22 h-22 sm:w-26 sm:h-26 rounded-full bg-white p-1.5 shadow-[0_8px_30px_rgba(164,117,40,0.42)] border-2 border-[#E2BA68] overflow-hidden animate-slp-float"
            >
              <img
                src={DEFAULT_BUSINESS_LOGO}
                alt={brandName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/70 to-transparent animate-slp-sheen"
              />
            </motion.div>
          </div>

          {/* Regal WELCOME Heading */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.12, duration: 0.35 }}
            className="mt-2.5 text-center space-y-0.5 shrink-0"
          >
            <h1 className="font-regal font-bold text-2xl sm:text-[27px] tracking-[0.12em] text-[#4A2D11] leading-none">
              {tr(language, 'WELCOME', 'స్వాగతం')}
            </h1>
            <p className="text-xs sm:text-[13px] font-medium text-[#7A5E3D]">
              {tr(language, 'Login to your account', 'మీ ఖాతాలో లాగిన్ అవ్వండి')}
            </p>
          </motion.div>

          {/* Compact Status / Security Alerts (Only when active) */}
          {securityWarning && (
            <div className="mt-2 w-full rounded-2xl bg-[#FCE8E6] border border-[#C23B2B] px-3 py-2 text-[11px] text-[#9B1C1C] flex items-center gap-2 shrink-0">
              <ShieldAlert className="w-4 h-4 shrink-0 text-[#C23B2B]" />
              <span className="line-clamp-2 font-medium">
                {language === 'te' ? securityWarning.messageTe : securityWarning.message}
              </span>
            </div>
          )}

          {!isOnline && (
            <div className="mt-2 w-full rounded-2xl bg-[#FEF3C7] border border-[#E6C37A] px-3 py-1.5 text-[11px] text-[#854D0E] flex items-center justify-center gap-1.5 font-medium shrink-0">
              <CloudOff className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {tr(language, 'Offline Mode · Use MPIN or Password', 'ఆఫ్‌లైన్ మోడ్ · ఎంపిన్ లేదా పాస్‌వర్డ్ ఉపయోగించండి')}
              </span>
            </div>
          )}

          {/* Revoked / Access Denied State */}
          {(deviceRevoked || accessDeniedReason) && (firebaseUser || userAccount) ? (
            <div className="mt-4 w-full space-y-3">
              <div className="rounded-2xl bg-[#FCE8E6] border border-[#F5C6C0] p-3.5 text-xs text-[#9B1C1C] flex items-start gap-2.5">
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
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full border border-[#D8C094] bg-white text-xs font-bold text-[#4A2E12] hover:bg-[#FAF1E0] transition"
              >
                <LogOut className="w-4 h-4" />
                <span>{tr(language, 'Sign Out & Switch Account', 'సైన్ అవుట్ & ఖాతా మార్చు')}</span>
              </button>
            </div>
          ) : (
            <motion.form
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18, duration: 0.36 }}
              onSubmit={handleUnifiedLoginSubmit}
              className="mt-3.5 w-full space-y-2.5 shrink-0"
            >
              {/* Multi-Account Selector Chip Row (ONLY if 2+ saved MPIN/Password profiles exist on this device) */}
              {hasSavedMpin && savedMpinProfiles.length > 1 && (
                <div className="flex items-center justify-center gap-1.5 overflow-x-auto pb-0.5">
                  {savedMpinProfiles.map((prof) => {
                    const active = prof.uid === activeMpinProfile?.uid;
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
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-[#8E611E] text-white border-[#8E611E]'
                            : 'bg-white/80 text-[#5C3D1E] border-[#DFC9A1]'
                        }`}
                      >
                        {prof.displayName}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 1. Username & Password Inputs — SHOWN ONLY IF USER CREATED USERNAME & PASSWORD */}
              {hasSavedPassword && (
                <div className="space-y-2">
                  <div className="relative">
                    <User className="w-4 h-4 text-[#A47528] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoComplete="username"
                      value={usernameOrEmail}
                      onChange={(e) => {
                        setUsernameOrEmail(e.target.value);
                        setFormError(null);
                      }}
                      placeholder={tr(language, 'User ID', 'యూజర్ ఐడి')}
                      className="w-full h-11 pl-11 pr-4 rounded-full border border-[#D8C094] bg-white/95 text-sm font-medium text-[#3B240E] placeholder:text-[#9A8468] shadow-[inset_0_1px_2px_rgba(74,46,18,0.05)] focus:outline-none focus:ring-2 focus:ring-[#B88635]/60 focus:border-[#A47528] transition"
                    />
                  </div>

                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#A47528] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setFormError(null);
                      }}
                      placeholder={tr(language, 'Password', 'పాస్‌వర్డ్')}
                      className="w-full h-11 pl-11 pr-11 rounded-full border border-[#D8C094] bg-white/95 text-sm font-medium text-[#3B240E] placeholder:text-[#9A8468] shadow-[inset_0_1px_2px_rgba(74,46,18,0.05)] focus:outline-none focus:ring-2 focus:ring-[#B88635]/60 focus:border-[#A47528] transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={
                        showPassword
                          ? tr(language, 'Hide password', 'పాస్‌వర్డ్ దాచు')
                          : tr(language, 'Show password', 'పాస్‌వర్డ్ చూపు')
                      }
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#9A8468] hover:text-[#4A2E12]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {/* 2. 4-Digit MPIN Row — SHOWN ONLY IF USER CREATED MPIN */}
              {hasSavedMpin && activeMpinProfile && (
                <div className="pt-0.5 space-y-1.5 text-center">
                  <div className="text-xs font-semibold text-[#5C3D1E]">
                    {verifyingPin
                      ? tr(language, 'Verifying 4-Digit MPIN...', '4-అంకెల ఎంపిన్ తనిఖీ అవుతోంది...')
                      : tr(language, 'Enter 4-Digit MPIN', '4-అంకెల ఎంపిన్ నమోదు చేయండి')}
                  </div>

                  {/* Interactive 4-Box MPIN Strip with Native Numeric Keypad Input Overlay */}
                  <div
                    key={pinShakeKey}
                    onClick={() => pinInputRef.current?.focus()}
                    className={`relative mx-auto max-w-[228px] cursor-text ${
                      displayError ? 'animate-slp-shake' : ''
                    }`}
                  >
                    <input
                      ref={pinInputRef}
                      type="tel"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={4}
                      autoComplete="one-time-code"
                      disabled={verifyingPin || activeMpinProfile.lockedUntilGoogle}
                      value={pin}
                      onFocus={() => setPinFocused(true)}
                      onBlur={() => setPinFocused(false)}
                      onChange={(e) => handlePinInputChange(e.target.value)}
                      aria-label={tr(language, 'Enter 4-Digit MPIN', '4-అంకెల ఎంపిన్ నమోదు చేయండి')}
                      className="absolute inset-0 w-full h-full opacity-0 z-10 cursor-text"
                    />
                    <div className="grid grid-cols-4 gap-2.5">
                      {Array.from({ length: 4 }).map((_, i) => {
                        const filled = i < pin.length;
                        const isCursor = pinFocused && i === pin.length;
                        return (
                          <motion.div
                            key={i}
                            animate={filled ? { scale: [0.86, 1.08, 1] } : { scale: 1 }}
                            transition={{ duration: 0.18 }}
                            className={`h-11 rounded-xl border-[1.5px] flex items-center justify-center font-mono text-xl font-bold transition-all ${
                              filled
                                ? 'border-[#A47528] bg-white text-[#2E1A08] shadow-[0_2px_10px_rgba(164,117,40,0.22)]'
                                : isCursor
                                ? 'border-[#B88635] bg-white ring-2 ring-[#E5B85C]/50'
                                : 'border-[#D8C094] bg-white/90 text-[#9A8468]'
                            }`}
                          >
                            {filled ? '●' : ''}
                          </motion.div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Compact Error Inline Strip */}
              <AnimatePresence>
                {displayError && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="rounded-xl bg-[#FCE8E6] border border-[#F5C6C0] px-3 py-1.5 text-[11px] text-[#B91C1C] flex items-center gap-2"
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

              {emailPasswordDisabled && hasSavedPassword && (
                <p className="text-[11px] text-center text-[#9A4E10]">
                  {tr(language, 'Use Continue with Google below.', 'క్రింద ఉన్న గూగుల్ లాగిన్ ఉపయోగించండి.')}
                </p>
              )}

              {/* 3. Brushed-Gold LOGIN Button — SHOWN ONLY WHEN USER CREATED MPIN OR USERNAME/PASSWORD */}
              {hasAnyLocalCredential && (
                <>
                  <motion.button
                    type="submit"
                    whileTap={{ scale: 0.97 }}
                    disabled={signingIn || verifyingPin}
                    className="relative overflow-hidden w-full h-11 rounded-full bg-gradient-to-r from-[#9B6B22] via-[#BC8C3B] to-[#8C5E1A] hover:brightness-105 text-white font-bold text-sm tracking-[0.14em] uppercase shadow-[0_8px_22px_rgba(155,107,34,0.38)] flex items-center justify-center gap-2 transition disabled:opacity-60"
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent animate-slp-sheen"
                    />
                    {signingIn || verifyingPin ? (
                      <Loader2 className="w-4 h-4 animate-spin relative z-10" />
                    ) : null}
                    <span className="relative z-10">
                      {verifyingPin || signingIn
                        ? tr(language, 'VERIFYING...', 'తనిఖీ అవుతోంది...')
                        : tr(language, 'LOGIN', 'లాగిన్')}
                    </span>
                  </motion.button>

                  {hasSavedPassword && (
                    <div className="text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setResetIdentifier(usernameOrEmail);
                          setResetResult(null);
                          setPasswordResetOpen(true);
                        }}
                        className="text-xs font-semibold text-[#8E611E] hover:underline py-0.5"
                      >
                        {tr(language, 'Forgot Password?', 'పాస్‌వర్డ్ మర్చిపోయారా?')}
                      </button>
                    </div>
                  )}

                  {/* Subtle "or" Hairline Divider */}
                  <div className="flex items-center gap-3 py-0.5">
                    <div className="h-px flex-1 bg-[#E2CFA9]" />
                    <span className="text-[11px] font-medium text-[#8B7355]">
                      {tr(language, 'or', 'లేదా')}
                    </span>
                    <div className="h-px flex-1 bg-[#E2CFA9]" />
                  </div>
                </>
              )}

              {/* 4. Continue with Google — ALWAYS AVAILABLE (AND THE ONLY LOGIN BUTTON FOR FIRST-TIME USERS) */}
              {!hasAnyLocalCredential && (
                <p className="text-center text-xs text-[#6B5337] pb-1.5 leading-relaxed">
                  {tr(
                    language,
                    'Sign in with Google to enter. You can set your 4-digit MPIN right after login.',
                    'ప్రవేశించడానికి గూగుల్‌తో లాగిన్ అవ్వండి. లాగిన్ తర్వాత మీ 4-అంకెల ఎంపిన్ సెట్ చేసుకోవచ్చు.'
                  )}
                </p>
              )}

              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={handleGoogleLogin}
                disabled={signingIn || !isOnline}
                className="w-full h-11 px-4 rounded-full bg-white hover:bg-[#FFFBF2] border border-[#DFC9A1] text-[#3B240E] font-semibold text-sm shadow-[0_4px_14px_rgba(74,46,18,0.08)] inline-flex items-center justify-center gap-2.5 transition disabled:opacity-55"
              >
                {signingIn && !hasAnyLocalCredential ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#A47528]" />
                ) : (
                  <GoogleMark className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {signingIn
                    ? tr(language, 'Connecting to Google...', 'గూగుల్‌తో కనెక్ట్ అవుతోంది...')
                    : tr(language, 'Continue with Google', 'గూగుల్‌తో కొనసాగండి')}
                </span>
              </motion.button>

              {!hasAnyLocalCredential && isOnline && (
                <button
                  type="button"
                  onClick={handleGoogleRedirectLogin}
                  disabled={signingIn}
                  className="w-full text-center py-1 text-[11px] font-semibold text-[#8E611E] hover:underline disabled:opacity-50"
                >
                  {tr(language, 'Popup blocked? Sign in via Redirect', 'పాప్అప్ బ్లాక్ అయితే రీడైరెక్ట్ ద్వారా లాగిన్ అవ్వండి')}
                </button>
              )}

              {mpinLocked && (firebaseUser || userAccount) && (
                <button
                  type="button"
                  onClick={fullSignOut}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-0.5 text-[11px] font-medium text-[#7A5E3D] hover:text-[#B91C1C] transition"
                >
                  <LogOut className="w-3 h-3" />
                  <span className="truncate">
                    {tr(language, 'Switch Account', 'ఖాతా మార్చు')} ({maskEmail(userAccount?.email || firebaseUser?.email)})
                  </span>
                </button>
              )}
            </motion.form>
          )}
        </div>

        {/* Quiet 1-Line Footer (Zero Overflow) */}
        <footer className="relative z-10 text-center text-[10px] text-[#8B7355] pt-1 shrink-0">
          <LegalFooterLinks language={language} className="text-[10px]" />
        </footer>
      </motion.main>

      {/* Compact Modal for Forgot Password (keeps main screen 100% scroll-free) */}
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
              className="w-full max-w-sm rounded-3xl bg-[#FFFDF8] border border-[#DFC9A1] p-5 shadow-2xl space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display font-bold text-base text-[#4A2E12]">
                  {tr(language, 'Reset Password', 'పాస్‌వర్డ్ రీసెట్')}
                </h2>
                <button
                  type="button"
                  onClick={() => setPasswordResetOpen(false)}
                  aria-label={tr(language, 'Close', 'మూసివేయండి')}
                  className="p-1.5 rounded-xl text-[#7A5E3D] hover:bg-[#F3E6CC]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-[#6B5337] leading-relaxed">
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
                className="w-full h-11 px-4 rounded-full border border-[#D8C094] bg-white text-sm text-[#3B240E] focus:outline-none focus:ring-2 focus:ring-[#B88635]"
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
                className="w-full h-11 rounded-full bg-gradient-to-r from-[#9B6B22] via-[#BC8C3B] to-[#8C5E1A] text-white text-xs font-bold tracking-wide disabled:opacity-55"
              >
                {sendingReset
                  ? tr(language, 'Sending Reset Link...', 'రీసెట్ లింక్ పంపుతోంది...')
                  : tr(language, 'Send Reset Email', 'రీసెట్ ఇమెయిల్ పంపండి')}
              </button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
