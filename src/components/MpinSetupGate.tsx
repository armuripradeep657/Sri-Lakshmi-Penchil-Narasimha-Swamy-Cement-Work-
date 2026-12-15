import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Delete,
  Globe,
  KeyRound,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { maskEmail } from '../lib/e2eCrypto';
import { resolveBusinessLogoUrl } from '../lib/seedData';
import { tr, translateBusinessName, translatePersonName } from '../lib/i18n';
import { AnimatedLogoEmblem } from './AnimatedLogoBackdrop';
import { TempleBrickIntroAnimation } from './TempleBrickIntroAnimation';

interface MpinSetupGateProps {
  onComplete: () => void;
  onSkip: () => void;
}

export const MpinSetupGate: React.FC<MpinSetupGateProps> = ({ onComplete, onSkip }) => {
  const { userAccount, firebaseUser, setupMyMpin, fullSignOut, language, toggleLanguage } = useAuth();
  const [step, setStep] = useState<'create' | 'confirm' | 'done'>('create');
  const [firstPin, setFirstPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [saving, setSaving] = useState(false);

  const activeValue = step === 'create' ? firstPin : confirmPin;

  const triggerError = (message: string) => {
    setError(message);
    setShakeKey((k) => k + 1);
  };

  const handleConfirmSubmit = async (enteredConfirm: string) => {
    if (enteredConfirm !== firstPin) {
      triggerError(
        tr(
          language,
          'MPIN digits did not match. Please re-enter the same 4 digits.',
          'ఎంపిన్ అంకెలు సరిపోలలేదు. దయచేసి అదే 4 అంకెలను మళ్లీ నమోదు చేయండి.'
        )
      );
      setConfirmPin('');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await setupMyMpin(enteredConfirm);
      setStep('done');
      window.setTimeout(() => {
        onComplete();
      }, 900);
    } catch (err) {
      triggerError(
        err instanceof Error
          ? err.message
          : tr(language, 'Could not save MPIN. Please try again.', 'ఎంపిన్ సేవ్ చేయడం విఫలమైంది. మళ్లీ ప్రయత్నించండి.')
      );
      setConfirmPin('');
    } finally {
      setSaving(false);
    }
  };

  const handleDigit = (digit: string) => {
    if (saving || step === 'done') return;
    setError(null);
    if (step === 'create') {
      if (firstPin.length >= 4) return;
      const next = `${firstPin}${digit}`;
      setFirstPin(next);
      if (next.length === 4) {
        window.setTimeout(() => {
          setStep('confirm');
        }, 160);
      }
    } else {
      if (confirmPin.length >= 4) return;
      const next = `${confirmPin}${digit}`;
      setConfirmPin(next);
      if (next.length === 4) {
        void handleConfirmSubmit(next);
      }
    }
  };

  const handleBackspace = () => {
    if (saving || step === 'done') return;
    setError(null);
    if (step === 'create') {
      setFirstPin((p) => p.slice(0, -1));
    } else {
      setConfirmPin((p) => p.slice(0, -1));
    }
  };

  const handleClear = () => {
    if (saving || step === 'done') return;
    setError(null);
    if (step === 'create') {
      setFirstPin('');
    } else {
      setConfirmPin('');
    }
  };

  useEffect(() => {
    if (step === 'done') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, firstPin, confirmPin, saving]);

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden flex flex-col items-center justify-center bg-[#EFE8D8] dark:bg-[#19120A] text-[#3F2811] dark:text-[#FFF4DC]">
      {/* Living Temple Stone-Brick & Lord Narasimha Swamy Background Animation */}
      <TempleBrickIntroAnimation
        mode="background"
        language={language}
        className="absolute inset-0"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full h-full lg:h-auto lg:max-h-[94dvh] max-w-[430px] lg:rounded-[34px] bg-[#FFFDF8]/72 dark:bg-[#1E150C]/76 backdrop-blur-md lg:border lg:border-[#DFC9A1]/80 dark:lg:border-[#4B361E]/80 lg:shadow-[0_24px_64px_rgba(72,46,16,0.22)] flex flex-col justify-between px-5 pt-safe pb-safe py-3 sm:py-5 overflow-hidden"
      >
        {/* Top Compact Utility Row */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleLanguage}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-full border border-[#DEC9A2] dark:border-[#4B361E] bg-white/80 dark:bg-[#271C0F]/85 text-[#4A2E12] dark:text-[#FFF1D4] text-[11px] font-bold hover:bg-white dark:hover:bg-[#332413] transition whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5 text-[#A47528] dark:text-[#E5B85C]" />
            <span>{language === 'te' ? 'ఇంగ్లీష్' : 'Telugu'}</span>
          </button>
          <button
            type="button"
            onClick={fullSignOut}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-full border border-[#DEC9A2] dark:border-[#4B361E] bg-white/80 dark:bg-[#271C0F]/85 text-[#6B5337] dark:text-[#DFC9A4] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] text-[11px] font-semibold transition whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{tr(language, 'Sign Out', 'సైన్ అవుట్')}</span>
          </button>
        </div>

        {/* Center MPIN Setup Body */}
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center py-1">
          <AnimatePresence mode="wait">
            {step === 'done' ? (
              <motion.div
                key="done"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.28 }}
                className="py-8 flex flex-col items-center text-center space-y-3"
              >
                <motion.div
                  initial={{ scale: 0.5, rotate: -12 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                  className="w-20 h-20 rounded-full bg-gradient-to-br from-[#9B6B22] to-[#C8933A] text-white flex items-center justify-center shadow-lg shadow-[#9B6B22]/35"
                >
                  <CheckCircle2 className="w-10 h-10" />
                </motion.div>
                <h2 className="font-regal text-xl font-bold text-[#4A2E12] dark:text-[#FFF4DC]">
                  {tr(language, 'MPIN Activated', 'ఎంపిన్ సిద్ధమైంది')}
                </h2>
                <p className="text-xs text-[#6B5337] dark:text-[#D5BC96] max-w-xs leading-relaxed">
                  {tr(
                    language,
                    'Next time you open the app, just enter your 4-digit MPIN for instant login.',
                    'తదుపరిసారి యాప్ తెరిచినప్పుడు, తక్షణ లాగిన్ కోసం మీ 4-అంకెల ఎంపిన్ నమోదు చేయండి.'
                  )}
                </p>
              </motion.div>
            ) : (
              <motion.div
                key={step}
                initial={{ opacity: 0, x: step === 'confirm' ? 16 : -16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: step === 'confirm' ? -16 : 16 }}
                transition={{ duration: 0.2 }}
                className="w-full space-y-3"
              >
                <div className="flex flex-col items-center text-center">
                  <AnimatedLogoEmblem
                    src={resolveBusinessLogoUrl(undefined, language)}
                    alt={translateBusinessName(undefined, language)}
                    sizeClass="w-24 h-24"
                  />

                  <div className="mt-1.5 text-[11px] font-semibold text-[#8E611E] dark:text-[#E5B85C] truncate max-w-full">
                    {translatePersonName(userAccount?.displayName || firebaseUser?.displayName, language)} ·{' '}
                    <span className="font-mono text-[#6B5337] dark:text-[#D5BC96]">
                      {maskEmail(userAccount?.email || firebaseUser?.email)}
                    </span>
                  </div>

                  <h1 className="mt-1.5 font-regal text-lg sm:text-xl font-bold text-[#4A2E12] dark:text-[#FFF4DC] tracking-wide">
                    {step === 'create'
                      ? tr(language, 'CREATE 4-DIGIT MPIN', '4-అంకెల ఎంపిన్ సెట్ చేయండి')
                      : tr(language, 'CONFIRM 4-DIGIT MPIN', '4-అంకెల ఎంపిన్ నిర్ధారించండి')}
                  </h1>
                  <p className="text-[11px] text-[#6B5337] dark:text-[#D5BC96] max-w-xs leading-snug">
                    {step === 'create'
                      ? tr(language, 'Unlock your shop billing instantly with 4 digits.', '4 అంకెలతో తక్షణమే బిల్లింగ్ తెరవండి.')
                      : tr(language, 'Re-enter the same 4 digits to confirm.', 'నిర్ధారించడానికి అదే 4 అంకెలను మళ్లీ నమోదు చేయండి.')}
                  </p>
                </div>

                {/* Step Progress */}
                <div className="flex items-center justify-center gap-2">
                  <span className="h-1.5 w-9 rounded-full bg-[#A47528]" />
                  <span
                    className={`h-1.5 w-9 rounded-full transition-colors ${
                      step === 'confirm' ? 'bg-[#A47528]' : 'bg-[#E2CFA9]'
                    }`}
                  />
                </div>

                {/* 4-Digit PIN Cells */}
                <div
                  key={shakeKey}
                  className={`grid grid-cols-4 gap-2.5 max-w-[228px] mx-auto ${
                    shakeKey > 0 && error ? 'animate-slp-shake' : ''
                  }`}
                >
                  {Array.from({ length: 4 }).map((_, idx) => {
                    const filled = idx < activeValue.length;
                    const isCurrent = idx === activeValue.length;
                    return (
                      <motion.div
                        key={idx}
                        animate={filled ? { scale: [0.88, 1.08, 1] } : { scale: 1 }}
                        transition={{ duration: 0.16 }}
                        className={`h-11 rounded-xl border-[1.5px] flex items-center justify-center font-mono text-xl font-bold transition-colors ${
                          filled
                            ? 'border-[#A47528] dark:border-[#F5C15C] bg-white/95 dark:bg-[#2A1E10] text-[#2E1A08] dark:text-[#FFF4DC] shadow-sm'
                            : isCurrent
                            ? 'border-[#B88635] dark:border-[#E5B85C] bg-white/95 dark:bg-[#24190D] ring-2 ring-[#E5B85C]/45'
                            : 'border-[#D8C094] dark:border-[#4B361E] bg-white/80 dark:bg-[#20160B]/85 text-[#9A8468] dark:text-[#8E795E]'
                        }`}
                      >
                        {filled ? '●' : ''}
                      </motion.div>
                    );
                  })}
                </div>

                {error && (
                  <div className="rounded-xl bg-[#FCE8E6] dark:bg-[#3A1614] border border-[#F5C6C0] dark:border-[#7F1D1D] px-3 py-1.5 text-[11px] text-[#B91C1C] dark:text-[#FCA5A5] flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span className="line-clamp-2">{error}</span>
                  </div>
                )}

                {/* Compact Tactile Numeric Keypad (Fits Mobile Without Scroll) */}
                <div className="grid grid-cols-3 gap-2 max-w-[264px] mx-auto pt-0.5">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                    <motion.button
                      key={d}
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      disabled={saving}
                      onClick={() => handleDigit(d)}
                      className="h-11 rounded-xl bg-white/85 dark:bg-[#261B0E]/85 backdrop-blur-sm hover:bg-[#FAF1E0] dark:hover:bg-[#332413] active:bg-[#A47528] active:text-white border border-[#DEC9A2] dark:border-[#4B361E] text-lg font-bold font-mono text-[#3B240E] dark:text-[#FFF4DC] shadow-2xs transition-colors disabled:opacity-45"
                    >
                      {d}
                    </motion.button>
                  ))}
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    disabled={saving}
                    onClick={handleClear}
                    className="h-11 rounded-xl bg-[#F5EAD4]/85 dark:bg-[#20160B]/85 hover:bg-[#ECDCBE] dark:hover:bg-[#2D2011] border border-[#DEC9A2] dark:border-[#4B361E] text-xs font-bold text-[#6B5337] dark:text-[#E5C27A] transition-colors"
                  >
                    {tr(language, 'Clear', 'క్లియర్')}
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    disabled={saving}
                    onClick={() => handleDigit('0')}
                    className="h-11 rounded-xl bg-white/85 dark:bg-[#261B0E]/85 backdrop-blur-sm hover:bg-[#FAF1E0] dark:hover:bg-[#332413] active:bg-[#A47528] active:text-white border border-[#DEC9A2] dark:border-[#4B361E] text-lg font-bold font-mono text-[#3B240E] dark:text-[#FFF4DC] shadow-2xs transition-colors disabled:opacity-45"
                  >
                    0
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    disabled={saving}
                    onClick={handleBackspace}
                    aria-label={tr(language, 'Backspace', 'తొలగించు')}
                    className="h-11 rounded-xl bg-[#F5EAD4]/85 dark:bg-[#20160B]/85 hover:bg-[#ECDCBE] dark:hover:bg-[#2D2011] border border-[#DEC9A2] dark:border-[#4B361E] flex items-center justify-center text-[#3B240E] dark:text-[#E5C27A] transition-colors"
                  >
                    <Delete className="w-4 h-4" />
                  </motion.button>
                </div>

                {/* Footer Actions */}
                <div className="pt-1 flex items-center justify-between gap-2 text-xs">
                  {step === 'confirm' ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setStep('create');
                        setFirstPin('');
                        setConfirmPin('');
                        setError(null);
                      }}
                      className="inline-flex items-center gap-1 font-semibold text-[#8E611E] dark:text-[#E5C27A] hover:underline"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      {tr(language, 'Change PIN', 'పిన్ మార్చు')}
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#7A5E3D] dark:text-[#D5BC96]">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#A47528] dark:text-[#E5B85C]" />
                      {tr(language, 'Encrypted PIN', 'సురక్షిత పిన్')}
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={saving}
                    onClick={onSkip}
                    className="inline-flex items-center gap-1 font-semibold text-[#7A5E3D] dark:text-[#D5BC96] hover:text-[#3B240E] dark:hover:text-[#FFF4DC] transition-colors py-1 px-2"
                  >
                    <KeyRound className="w-3 h-3" />
                    <span>{tr(language, 'Skip for now', 'ఇప్పుడు దాటవేయి')}</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="text-center text-[10px] text-[#8B7355] dark:text-[#B9A486] shrink-0">
          {tr(language, 'Change or disable MPIN anytime in Profile.', 'ప్రొఫైల్‌లో ఎప్పుడైనా ఎంపిన్ మార్చవచ్చు.')}
        </div>
      </motion.div>
    </div>
  );
};
