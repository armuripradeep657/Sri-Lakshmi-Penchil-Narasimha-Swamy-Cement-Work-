import React from 'react';
import { FIRST_BUSINESS_LOGO } from '../lib/seedData';

interface AnimatedLogoBackdropProps {
  src?: string;
  className?: string;
  intensity?: 'app' | 'login' | 'invoice';
}

/**
 * Full-attention animated first-logo background watermark:
 * Uses the official circular business logo with counter-rotating golden orbital rings,
 * pulsing radiant aura, gentle breathing/floating motion, and periodic light sheen.
 * Pointer-events-none and GPU-composited so it never interrupts scrolling or input.
 */
export const AnimatedLogoBackdrop: React.FC<AnimatedLogoBackdropProps> = ({
  src = FIRST_BUSINESS_LOGO,
  className = '',
  intensity = 'app',
}) => {
  const opacityClass =
    intensity === 'login'
      ? 'opacity-[0.22] dark:opacity-[0.24]'
      : intensity === 'invoice'
      ? 'opacity-[0.14]'
      : 'opacity-[0.17] dark:opacity-[0.22]';

  const sizeClass =
    intensity === 'login'
      ? 'w-[340px] h-[340px] sm:w-[460px] sm:h-[460px]'
      : intensity === 'invoice'
      ? 'w-[290px] h-[290px] sm:w-[390px] sm:h-[390px]'
      : 'w-[320px] h-[320px] sm:w-[440px] sm:h-[440px]';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none flex items-center justify-center overflow-hidden ${className}`}
    >
      <div className={`relative ${sizeClass} flex items-center justify-center ${opacityClass}`}>
        {/* Pulsing Warm Royal Gold Aura */}
        <div
          className="absolute -inset-6 rounded-full animate-slp-halo"
          style={{
            background:
              'radial-gradient(circle, rgba(223,182,93,0.42) 0%, rgba(199,150,58,0.18) 44%, rgba(10,34,64,0.06) 64%, transparent 76%)',
          }}
        />

        {/* Outer Rotating Golden Compass Ring with Cardinal Accents */}
        <div className="absolute inset-0 rounded-full border-[1.5px] border-dashed border-[#B88635]/70 dark:border-[#F5C15C]/60 animate-slp-orbit">
          <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-[#C7963A] dark:bg-[#F5C15C] shadow-[0_0_8px_rgba(217,161,54,0.85)]" />
          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-[#0A2240]/80 dark:bg-[#F5C15C]/80" />
        </div>

        {/* Middle Counter-Rotating Dual-Arc Ring */}
        <div className="absolute inset-4 sm:inset-5 rounded-full border-2 border-transparent border-t-[#C7963A]/80 border-b-[#0A2240]/55 dark:border-t-[#F5C15C]/80 dark:border-b-[#E6C068]/50 animate-slp-orbit-reverse" />

        {/* Inner Expanding Pulse Ring */}
        <div className="absolute inset-8 sm:inset-10 rounded-full border border-[#DFB65D]/60 dark:border-[#F5C15C]/45 animate-slp-halo" />

        {/* Gently Floating & Breathing First Logo Medallion */}
        <div className="relative w-[72%] h-[72%] rounded-full overflow-hidden animate-slp-float">
          <div className="relative w-full h-full rounded-full overflow-hidden animate-slp-breathe border-2 border-[#DFB65D]/75 dark:border-[#F5C15C]/60 bg-white/90 dark:bg-[#1B130A]/85 shadow-[0_0_40px_rgba(199,150,58,0.3)]">
            <img
              src={src}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain rounded-full p-1.5 mix-blend-multiply dark:mix-blend-normal"
              loading="lazy"
              decoding="async"
            />
            {/* Periodic Golden Light Sheen Gliding Over Logo */}
            <div
              className="absolute inset-y-0 -left-1/2 w-1/2 animate-slp-sheen"
              style={{
                background:
                  'linear-gradient(105deg, transparent 0%, rgba(255,248,220,0.75) 50%, transparent 100%)',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

interface AnimatedLogoEmblemProps {
  src?: string;
  alt: string;
  sizeClass?: string;
}

/**
 * Animated circular emblem using the official first logo for Login & MPIN headers,
 * featuring counter-rotating golden rings, gentle breathe, and sweeping sheen.
 */
export const AnimatedLogoEmblem: React.FC<AnimatedLogoEmblemProps> = ({
  src = FIRST_BUSINESS_LOGO,
  alt,
  sizeClass = 'w-[114px] h-[114px] sm:w-[128px] sm:h-[128px]',
}) => {
  return (
    <div className={`relative ${sizeClass} flex items-center justify-center shrink-0`}>
      <div
        aria-hidden="true"
        className="absolute inset-0 rounded-full border border-dashed border-[#C7963A]/65 dark:border-[#F5C15C]/50 animate-slp-orbit"
      />
      <div
        aria-hidden="true"
        className="absolute inset-1.5 rounded-full border-[1.5px] border-transparent border-t-[#B88228] border-r-[#DFB65D]/60 dark:border-t-[#F5C15C] dark:border-r-[#F5C15C]/45 animate-slp-orbit-reverse"
      />
      <div
        aria-hidden="true"
        className="absolute inset-2 rounded-full bg-[radial-gradient(circle,rgba(255,248,220,0.92)_0%,rgba(235,192,98,0.45)_65%,transparent_84%)] dark:bg-[radial-gradient(circle,rgba(245,193,92,0.34)_0%,rgba(217,154,46,0.12)_65%,transparent_85%)] blur-sm animate-slp-halo"
      />
      <div className="relative w-[84%] h-[84%] rounded-full bg-white border-2 border-[#DFB65D] shadow-[0_8px_28px_rgba(176,129,42,0.38)] overflow-hidden p-1 animate-slp-breathe">
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain rounded-full"
          loading="lazy"
          decoding="async"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 animate-slp-sheen"
          style={{
            background:
              'linear-gradient(105deg, transparent 0%, rgba(255,255,255,0.65) 50%, transparent 100%)',
          }}
        />
      </div>
    </div>
  );
};
