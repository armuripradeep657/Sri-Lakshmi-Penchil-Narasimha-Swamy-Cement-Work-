import React, { useEffect, useRef, useState } from 'react';
import { Check, Sparkles, Wallet } from 'lucide-react';
import { ModalPortal } from './ModalPortal';
import { useAuth } from '../context/AuthContext';
import { tr, translateCustomerName, translatePaymentMethod } from '../lib/i18n';
import {
  PaymentCelebrationPayload,
  playPaymentSuccessChime,
  subscribePaymentCelebration,
} from '../lib/paymentSuccessSound';

const DISPLAY_DURATION_MS = 3800;

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  vr: number;
  color: string;
  shape: 'rect' | 'circle' | 'diamond';
  alpha: number;
  decay: number;
}

const CONFETTI_COLORS = [
  '#34D399', // emerald
  '#10B981', // green
  '#FBBF24', // gold
  '#F59E0B', // amber
  '#FDE68A', // light gold
  '#FFFFFF', // crisp white
  '#38BDF8', // sky accent
];

export const PaymentSuccessOverlay: React.FC = () => {
  const { language } = useAuth();
  const [payload, setPayload] = useState<PaymentCelebrationPayload | null>(null);
  const [closing, setClosing] = useState(false);
  const [displayAmount, setDisplayAmount] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const closeAnimTimerRef = useRef<number | null>(null);

  const dismiss = () => {
    if (dismissTimerRef.current) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    setClosing(true);
    if (closeAnimTimerRef.current) {
      window.clearTimeout(closeAnimTimerRef.current);
    }
    closeAnimTimerRef.current = window.setTimeout(() => {
      setPayload(null);
      setClosing(false);
    }, 240);
  };

  useEffect(() => {
    return subscribePaymentCelebration((next) => {
      if (dismissTimerRef.current) window.clearTimeout(dismissTimerRef.current);
      if (closeAnimTimerRef.current) window.clearTimeout(closeAnimTimerRef.current);
      setClosing(false);
      setDisplayAmount(0);
      setPayload(next);
      playPaymentSuccessChime(next.isFullPaid);

      dismissTimerRef.current = window.setTimeout(() => {
        dismiss();
      }, DISPLAY_DURATION_MS);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) window.clearTimeout(dismissTimerRef.current);
      if (closeAnimTimerRef.current) window.clearTimeout(closeAnimTimerRef.current);
    };
  }, []);

  // Escape key to dismiss
  useEffect(() => {
    if (!payload) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [payload]);

  // Smooth count-up animation for the paid amount
  useEffect(() => {
    if (!payload) return;
    const target = payload.amount;
    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplayAmount(target);
      return;
    }

    let rafId = 0;
    const duration = 680;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // easeOutExpo for snappy celebratory arrival
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      setDisplayAmount(target * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplayAmount(target);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [payload]);

  // Celebratory 60fps canvas confetti & golden sparkle burst
  useEffect(() => {
    if (!payload) return;
    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight * 0.42;
    const count = payload.isFullPaid ? 85 : 55;
    const shapes: ConfettiParticle['shape'][] = ['rect', 'circle', 'diamond'];
    const particles: ConfettiParticle[] = [];

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = 3.5 + Math.random() * 9.5;
      particles.push({
        x: cx + (Math.random() - 0.5) * 24,
        y: cy + (Math.random() - 0.5) * 24,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (2.4 + Math.random() * 3.5),
        size: 5 + Math.random() * 7,
        rotation: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.24,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        shape: shapes[i % shapes.length],
        alpha: 1,
        decay: 0.0085 + Math.random() * 0.0065,
      });
    }

    let rafId = 0;
    const draw = () => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      let alive = 0;

      for (const p of particles) {
        if (p.alpha <= 0.01) continue;
        alive++;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.22; // gentle gravity
        p.vx *= 0.985;
        p.rotation += p.vr;
        p.alpha = Math.max(0, p.alpha - p.decay);

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;

        if (p.shape === 'rect') {
          ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
        } else if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.4, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(0, -p.size * 0.55);
          ctx.lineTo(p.size * 0.45, 0);
          ctx.lineTo(0, p.size * 0.55);
          ctx.lineTo(-p.size * 0.45, 0);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      if (alive > 0) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [payload]);

  if (!payload) return null;

  const formattedAmount = displayAmount.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tr(language, 'Payment Received Confirmation', 'చెల్లింపు నిర్ధారణ')}
        onClick={dismiss}
        className={`fixed inset-0 z-[130] flex items-center justify-center p-4 select-none cursor-pointer transition-opacity duration-200 ${
          closing ? 'opacity-0' : 'opacity-100'
        }`}
        style={{
          background:
            'radial-gradient(circle at 50% 40%, rgba(16, 128, 72, 0.94) 0%, rgba(10, 34, 64, 0.97) 64%, rgba(6, 18, 36, 0.99) 100%)',
        }}
      >
        {/* Confetti Canvas */}
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0"
        />

        {/* Ambient Golden Glow Orb */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed top-[42%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[360px] h-[360px] sm:w-[460px] sm:h-[460px] rounded-full opacity-35 blur-3xl"
          style={{
            background:
              'radial-gradient(circle, rgba(251,191,36,0.55) 0%, rgba(16,185,129,0.4) 48%, rgba(10,34,64,0) 75%)',
          }}
        />

        {/* Celebration Center Stage */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 w-full max-w-md flex flex-col items-center text-center text-white px-4"
        >
          {/* Expanding Shockwave Rings + Glossy Check Medallion */}
          <div className="relative flex items-center justify-center mb-6">
            <span
              aria-hidden="true"
              className="slp-pay-ring absolute w-28 h-28 rounded-full border-2 border-emerald-300/70"
            />
            <span
              aria-hidden="true"
              className="slp-pay-ring slp-pay-ring-delay absolute w-28 h-28 rounded-full border-2 border-amber-300/65"
            />

            <div className="slp-pay-pop relative w-28 h-28 rounded-full bg-gradient-to-br from-emerald-400 via-emerald-500 to-teal-700 p-[3px] shadow-[0_0_50px_rgba(16,185,129,0.55)]">
              <div className="w-full h-full rounded-full bg-gradient-to-b from-emerald-500 to-emerald-700 flex items-center justify-center border-2 border-amber-300/80 relative overflow-hidden">
                <div className="slp-pay-shimmer pointer-events-none absolute inset-0" />
                <svg
                  viewBox="0 0 52 52"
                  className="w-14 h-14 text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.3)]"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M14 27.5L22.5 36L38.5 18"
                    stroke="currentColor"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="slp-pay-check"
                  />
                </svg>
              </div>
            </div>
          </div>

          {/* Status Label */}
          <div className="slp-pay-rise inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/12 border border-amber-300/40 text-amber-200 text-xs font-semibold tracking-wider uppercase mb-3">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            {payload.isFullPaid
              ? tr(language, 'Paid in Full', 'పూర్తిగా చెల్లించబడింది')
              : tr(language, 'Payment Received', 'చెల్లింపు అందింది')}
            {payload.offline ? ` · ${tr(language, 'Offline', 'ఆఫ్‌లైన్')}` : ''}
          </div>

          {/* Big Celebratory Paid Amount */}
          <div className="slp-pay-rise slp-pay-rise-1 font-display font-extrabold text-5xl sm:text-6xl tracking-tight tabular-nums text-white drop-shadow-[0_4px_20px_rgba(0,0,0,0.32)]">
            ₹{formattedAmount}
          </div>

          <p className="slp-pay-rise slp-pay-rise-2 mt-2 text-sm sm:text-base font-medium text-emerald-100/95">
            {payload.isFullPaid
              ? tr(language, 'Bill balance completely settled!', 'బిల్ బాకీ పూర్తిగా క్లియర్ అయింది!')
              : tr(
                  language,
                  `Remaining balance: ₹${payload.pendingBalance.toFixed(2)}`,
                  `మిగిలిన బాకీ: ₹${payload.pendingBalance.toFixed(2)}`
                )}
          </p>

          {/* Compact Receipt Strip */}
          <div className="slp-pay-rise slp-pay-rise-3 mt-6 w-full rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 px-4 py-3.5 text-left space-y-2 shadow-xl">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-emerald-100/75">{tr(language, 'Customer', 'కస్టమర్')}</span>
              <span className="font-semibold text-white truncate">
                {translateCustomerName(payload.customerName, language)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-emerald-100/75">{tr(language, 'Bill Number', 'బిల్ నంబర్')}</span>
              <span className="font-mono font-bold text-amber-200">{payload.billNumber}</span>
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-emerald-100/75">{tr(language, 'Payment Method', 'చెల్లింపు విధానం')}</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-200">
                <Wallet className="w-3.5 h-3.5" />
                {translatePaymentMethod(payload.method, language)}
              </span>
            </div>
          </div>

          {/* Done Button + Auto-Dismiss Bar */}
          <button
            type="button"
            onClick={dismiss}
            className="slp-pay-rise slp-pay-rise-3 mt-6 inline-flex items-center justify-center gap-2 px-7 py-2.5 rounded-xl bg-white text-[#0A2240] font-display font-bold text-sm shadow-lg hover:bg-emerald-50 active:scale-95 transition"
          >
            <Check className="w-4 h-4 text-emerald-600 stroke-[3]" />
            {tr(language, 'Done', 'పూర్తయింది')}
          </button>

          {/* Auto-close progress bar */}
          <div className="mt-4 w-44 h-1 rounded-full bg-white/15 overflow-hidden">
            <div
              className="slp-pay-progress h-full bg-gradient-to-r from-emerald-300 via-amber-300 to-emerald-200"
              style={{ animationDuration: `${DISPLAY_DURATION_MS}ms` }}
            />
          </div>
          <span className="mt-1.5 text-[11px] text-white/55">
            {tr(language, 'Tap anywhere to continue', 'కొనసాగించడానికి ఎక్కడైనా ట్యాప్ చేయండి')}
          </span>
        </div>
      </div>
    </ModalPortal>
  );
};
