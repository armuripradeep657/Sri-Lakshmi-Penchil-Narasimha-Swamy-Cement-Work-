import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import narasimhaArchEmblem from '../assets/images/narasimha_arch_emblem_1797261468044.jpg';
import { tr } from '../lib/i18n';
import { Language } from '../types/billing';

interface BrickSpec {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  shade: string;
  fromX: number;
  fromY: number;
  rotate: number;
  delay: number;
}

/**
 * Colorful carved stone & cement bricks matching the uploaded intro video's palette:
 * muted turquoise (#5BA3A3), terracotta (#C96E4B), warm ochre (#DCA84B), and slate (#7D898F).
 */
const ARCH_BRICKS: BrickSpec[] = [
  // Base stepped altar bricks (drop from bottom/sides at 0.00s - 0.35s)
  { id: 'b1', x: 76, y: 274, w: 54, h: 24, fill: '#C96E4B', shade: '#9A4C30', fromX: -90, fromY: 44, rotate: -10, delay: 0.02 },
  { id: 'b2', x: 132, y: 274, w: 56, h: 24, fill: '#5BA3A3', shade: '#3C7576', fromX: -40, fromY: 54, rotate: 6, delay: 0.07 },
  { id: 'b3', x: 190, y: 274, w: 60, h: 24, fill: '#7D898F', shade: '#59646A', fromX: 0, fromY: 62, rotate: -4, delay: 0.11 },
  { id: 'b4', x: 252, y: 274, w: 56, h: 24, fill: '#DCA84B', shade: '#AD7D2A', fromX: 44, fromY: 52, rotate: 8, delay: 0.15 },
  { id: 'b5', x: 310, y: 274, w: 54, h: 24, fill: '#5BA3A3', shade: '#3C7576', fromX: 90, fromY: 42, rotate: 11, delay: 0.19 },

  // Second stepped row
  { id: 'b6', x: 96, y: 248, w: 52, h: 24, fill: '#5BA3A3', shade: '#3C7576', fromX: -110, fromY: 16, rotate: -14, delay: 0.22 },
  { id: 'b7', x: 292, y: 248, w: 52, h: 24, fill: '#DCA84B', shade: '#AD7D2A', fromX: 110, fromY: 16, rotate: 14, delay: 0.26 },

  // Left pillar stone stack
  { id: 'l1', x: 64, y: 222, w: 46, h: 24, fill: '#DCA84B', shade: '#AD7D2A', fromX: -120, fromY: -12, rotate: -16, delay: 0.30 },
  { id: 'l2', x: 66, y: 196, w: 44, h: 24, fill: '#7D898F', shade: '#59646A', fromX: -116, fromY: -26, rotate: -12, delay: 0.36 },
  { id: 'l3', x: 70, y: 170, w: 42, h: 24, fill: '#C96E4B', shade: '#9A4C30', fromX: -108, fromY: -40, rotate: -18, delay: 0.42 },
  { id: 'l4', x: 78, y: 144, w: 40, h: 22, fill: '#5BA3A3', shade: '#3C7576', fromX: -96, fromY: -54, rotate: -15, delay: 0.48 },

  // Right pillar stone stack
  { id: 'r1', x: 330, y: 222, w: 46, h: 24, fill: '#C96E4B', shade: '#9A4C30', fromX: 120, fromY: -12, rotate: 16, delay: 0.32 },
  { id: 'r2', x: 330, y: 196, w: 44, h: 24, fill: '#5BA3A3', shade: '#3C7576', fromX: 116, fromY: -26, rotate: 12, delay: 0.38 },
  { id: 'r3', x: 328, y: 170, w: 42, h: 24, fill: '#DCA84B', shade: '#AD7D2A', fromX: 108, fromY: -40, rotate: 18, delay: 0.44 },
  { id: 'r4', x: 322, y: 144, w: 40, h: 22, fill: '#7D898F', shade: '#59646A', fromX: 96, fromY: -54, rotate: 15, delay: 0.50 },

  // Upper arch keystone bricks flying in from top
  { id: 'a1', x: 102, y: 102, w: 44, h: 22, fill: '#DCA84B', shade: '#AD7D2A', fromX: -90, fromY: -95, rotate: -26, delay: 0.56 },
  { id: 'a2', x: 148, y: 66, w: 44, h: 22, fill: '#5BA3A3', shade: '#3C7576', fromX: -48, fromY: -110, rotate: -14, delay: 0.62 },
  { id: 'a3', x: 198, y: 50, w: 46, h: 24, fill: '#C96E4B', shade: '#9A4C30', fromX: 0, fromY: -120, rotate: 0, delay: 0.68 },
  { id: 'a4', x: 248, y: 66, w: 44, h: 22, fill: '#5BA3A3', shade: '#3C7576', fromX: 48, fromY: -110, rotate: 14, delay: 0.64 },
  { id: 'a5', x: 294, y: 102, w: 44, h: 22, fill: '#DCA84B', shade: '#AD7D2A', fromX: 90, fromY: -95, rotate: 26, delay: 0.58 },
];

const GOLDEN_SPARKLES = [
  { left: '19%', top: '34%', size: 6, delay: 1.05 },
  { left: '81%', top: '30%', size: 7, delay: 1.25 },
  { left: '24%', top: '62%', size: 5, delay: 1.45 },
  { left: '78%', top: '60%', size: 6, delay: 1.15 },
  { left: '50%', top: '18%', size: 5, delay: 1.35 },
  { left: '36%', top: '44%', size: 4, delay: 1.55 },
  { left: '66%', top: '42%', size: 5, delay: 1.65 },
];

interface TempleBrickIntroAnimationProps {
  mode: 'splash' | 'background';
  variant?: 'login' | 'app';
  language?: Language;
  onComplete?: () => void;
  onSkip?: () => void;
  className?: string;
}

/**
 * Choreographed Temple Stone-Brick & Lord Narasimha Swamy Brand Animation.
 * Faithfully reproduces the uploaded intro video's sequence:
 *   1) Interlocking multicolored carved stone/cement bricks & temple pillars snap into place
 *   2) Swirling golden energy ribbons summon the Lord Narasimha Swamy arch emblem
 *   3) A luminous golden comet ribbon sweeps across the base revealing the brand wordmark
 *
 * - `mode="splash"` plays the full high-impact startup intro on app launch and calls `onComplete`.
 * - `mode="background"` runs as a continuous, living ambient backdrop behind the Login & MPIN screens.
 */
export const TempleBrickIntroAnimation: React.FC<TempleBrickIntroAnimationProps> = ({
  mode,
  variant = 'login',
  language = 'en',
  onComplete,
  onSkip,
  className = '',
}) => {
  const [cycle, setCycle] = useState(0);
  const [emblemReady, setEmblemReady] = useState(false);

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  // Splash completion timer
  useEffect(() => {
    if (mode !== 'splash' || !onComplete) return;
    const durationMs = prefersReducedMotion ? 750 : 3950;
    const timer = window.setTimeout(() => {
      onComplete();
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [mode, onComplete, prefersReducedMotion]);

  // Background ambient loop: replays the brick build + golden swirl gently every 11s
  useEffect(() => {
    if (mode !== 'background' || prefersReducedMotion) return;
    const interval = window.setInterval(() => {
      setCycle((c) => c + 1);
    }, 11500);
    return () => window.clearInterval(interval);
  }, [mode, prefersReducedMotion]);

  const isSplash = mode === 'splash';
  const isAppOverlay = mode === 'background' && variant === 'app';

  return (
    <div
      className={
        isSplash
          ? `h-[100dvh] w-full relative overflow-hidden flex flex-col items-center justify-center px-5 py-6 select-none bg-[#EFE8D8] dark:bg-[#19120A] text-[#5B2135] dark:text-[#F6DC97] ${className}`
          : `pointer-events-none select-none overflow-hidden ${className}`
      }
      aria-hidden={isSplash ? undefined : true}
    >
      {/* 1. Warm Sunlit Parchment Canvas & Drifting Diagonal Foliage Shadows */}
      {!isAppOverlay && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {/* Parchment Warmth Gradient */}
          <div
            className={
              isSplash
                ? 'absolute inset-0 bg-[radial-gradient(circle_at_52%_42%,#F7F2E6_0%,#EFE8D8_56%,#E4D9C2_100%)] dark:bg-[radial-gradient(circle_at_50%_40%,#2B1E11_0%,#19120A_58%,#0F0A05_100%)]'
                : 'absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,#F8F3E8_0%,#EFE7D6_58%,#E5D9C1_100%)] dark:bg-[radial-gradient(circle_at_50%_38%,#271B0F_0%,#171008_58%,#0E0904_100%)]'
            }
          />

          {/* Soft Diagonal Sunlit Leaf Shadow on Left Edge (Matches Video 00:00-00:09) */}
          <motion.div
            animate={
              prefersReducedMotion
                ? undefined
                : {
                    x: [0, 14, -6, 0],
                    y: [0, 8, -4, 0],
                    opacity: [0.22, 0.34, 0.24, 0.22],
                  }
            }
            transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute -top-12 -left-16 w-[62%] h-[78%] blur-2xl"
            style={{
              background:
                'radial-gradient(ellipse 42% 28% at 22% 26%, rgba(122,98,68,0.34), transparent 72%), radial-gradient(ellipse 34% 20% at 38% 48%, rgba(122,98,68,0.24), transparent 72%), radial-gradient(ellipse 46% 24% at 18% 66%, rgba(122,98,68,0.28), transparent 74%)',
            }}
          />

          {/* Warm Temple Aura Radiance Behind the Arch */}
          <motion.div
            animate={
              prefersReducedMotion
                ? undefined
                : { scale: [0.92, 1.09, 0.96], opacity: [0.42, 0.82, 0.48] }
            }
            transition={{ duration: 4.6, repeat: Infinity, ease: 'easeInOut' }}
            className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
              isSplash
                ? 'top-[42%] w-[340px] h-[340px] sm:w-[460px] sm:h-[460px]'
                : 'top-[44%] w-[420px] h-[420px] sm:w-[560px] sm:h-[560px]'
            }`}
            style={{
              background:
                'radial-gradient(circle, rgba(242,199,98,0.44) 0%, rgba(217,154,54,0.16) 48%, transparent 74%)',
            }}
          />
        </div>
      )}

      {/* Optional Quiet Skip Action on Splash Only */}
      {isSplash && onSkip && (
        <button
          type="button"
          onClick={onSkip}
          className="absolute top-4 right-4 sm:top-6 sm:right-6 z-30 min-h-[44px] px-4 rounded-xl text-xs font-semibold tracking-wide text-[#6E4E2E] dark:text-[#E8C988] bg-[#FFFDF8]/70 dark:bg-[#2A1D10]/70 border border-[#D8C7A8] dark:border-[#4B361E] backdrop-blur-sm hover:bg-white dark:hover:bg-[#382716] active:scale-95 transition"
        >
          {tr(language, 'Skip', 'దాటవేయి')}
        </button>
      )}

      {/* 2. Centerpiece Stage — Brick Arch Assembly + Narasimha Swamy Emblem + Golden Swirls */}
      <div
        key={`stage-${cycle}`}
        className={
          isSplash
            ? 'relative z-10 flex flex-col items-center justify-center w-full max-w-[460px]'
            : isAppOverlay
            ? 'absolute inset-0 flex flex-col items-center justify-center px-3 opacity-[0.17] dark:opacity-[0.16]'
            : 'absolute inset-0 flex flex-col items-center justify-center px-3 opacity-[0.34] dark:opacity-[0.30]'
        }
      >
        <div
          className={
            isSplash
              ? 'relative w-[300px] h-[232px] sm:w-[396px] sm:h-[304px] flex items-center justify-center'
              : isAppOverlay
              ? 'relative w-[320px] h-[246px] sm:w-[440px] sm:h-[338px] flex items-center justify-center'
              : 'relative w-[370px] h-[284px] sm:w-[540px] sm:h-[412px] flex items-center justify-center -mt-10 sm:-mt-6'
          }
        >
          {/* Phase 1: Interlocking Colorful Stone/Cement Bricks + Dropping Pillars SVG */}
          {!prefersReducedMotion && (
            <motion.svg
              viewBox="0 0 440 330"
              className="absolute inset-0 w-full h-full overflow-visible pointer-events-none z-20"
              initial={{ opacity: 1 }}
              animate={{ opacity: [1, 1, 0] }}
              transition={{
                duration: 1.55,
                times: [0, 0.72, 1],
                ease: 'easeOut',
              }}
            >
              {/* Dropping Ornate Pillar Caps (Matches Video 00:00 -> 00:01) */}
              <motion.g
                initial={{ y: -90, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.25, type: 'spring', stiffness: 280, damping: 22 }}
              >
                <rect x="116" y="138" width="24" height="114" rx="4" fill="#4E9696" stroke="#3D2B1F" strokeWidth="2" />
                <rect x="111" y="128" width="34" height="16" rx="4" fill="#DCA84B" stroke="#3D2B1F" strokeWidth="2" />
                <rect x="112" y="242" width="32" height="14" rx="3" fill="#DCA84B" stroke="#3D2B1F" strokeWidth="2" />
              </motion.g>
              <motion.g
                initial={{ y: -90, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.3, type: 'spring', stiffness: 280, damping: 22 }}
              >
                <rect x="300" y="138" width="24" height="114" rx="4" fill="#4E9696" stroke="#3D2B1F" strokeWidth="2" />
                <rect x="295" y="128" width="34" height="16" rx="4" fill="#DCA84B" stroke="#3D2B1F" strokeWidth="2" />
                <rect x="296" y="242" width="32" height="14" rx="3" fill="#DCA84B" stroke="#3D2B1F" strokeWidth="2" />
              </motion.g>

              {/* Carved Arch Rim Drawing Itself In */}
              <motion.path
                d="M 122 142 A 98 96 0 0 1 318 142"
                fill="none"
                stroke="#DCA84B"
                strokeWidth="12"
                strokeLinecap="round"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ delay: 0.42, duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              />
              <motion.path
                d="M 128 142 A 92 90 0 0 1 312 142"
                fill="none"
                stroke="#4E9696"
                strokeWidth="6"
                strokeLinecap="round"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ delay: 0.48, duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
              />

              {/* Individual Beveled Stone & Cement Bricks Flying & Locking In */}
              {ARCH_BRICKS.map((brick) => (
                <motion.g
                  key={brick.id}
                  initial={{
                    x: brick.fromX,
                    y: brick.fromY,
                    rotate: brick.rotate,
                    scale: 0.72,
                    opacity: 0,
                  }}
                  animate={{
                    x: 0,
                    y: 0,
                    rotate: 0,
                    scale: 1,
                    opacity: 1,
                  }}
                  transition={{
                    delay: brick.delay,
                    type: 'spring',
                    stiffness: 340,
                    damping: 24,
                  }}
                >
                  <rect
                    x={brick.x}
                    y={brick.y}
                    width={brick.w}
                    height={brick.h}
                    rx="3.5"
                    fill={brick.fill}
                    stroke="#3B281B"
                    strokeWidth="2"
                  />
                  {/* Tactile 3D stone bottom lip highlight/shadow */}
                  <rect
                    x={brick.x + 2}
                    y={brick.y + brick.h - 5}
                    width={brick.w - 4}
                    height="3.5"
                    rx="1.5"
                    fill={brick.shade}
                    opacity="0.7"
                  />
                  <line
                    x1={brick.x + 4}
                    y1={brick.y + 3.5}
                    x2={brick.x + brick.w - 6}
                    y2={brick.y + 3.5}
                    stroke="#FFF8E8"
                    strokeWidth="1.4"
                    strokeOpacity="0.45"
                  />
                </motion.g>
              ))}
            </motion.svg>
          )}

          {/* Phase 2: High-Res Illustrated Lord Narasimha Swamy Stone-Arch Emblem */}
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 1, scale: 1 }
                : { opacity: 0, scale: 0.88, y: 12 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1, scale: 1 }
                : {
                    opacity: 1,
                    scale: isSplash ? [0.88, 1.03, 1] : [0.92, 1.02, 0.99, 1.01, 1],
                    y: 0,
                  }
            }
            transition={{
              delay: prefersReducedMotion ? 0 : 0.88,
              duration: isSplash ? 0.95 : 1.3,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="relative z-10 w-full h-full flex items-center justify-center"
          >
            {/* Dark Mode Soft Parchment Medallion Backplate so Illustration Glows Cleanly */}
            <div
              aria-hidden="true"
              className="hidden dark:block absolute inset-3 rounded-[44%] bg-[radial-gradient(circle_at_50%_52%,#EFE8D8_0%,#DFD2B6_56%,rgba(239,232,216,0)_78%)] opacity-85 blur-[2px]"
            />
            <img
              src={narasimhaArchEmblem}
              alt={tr(
                language,
                'Sri Lakshmi Penchila Narasimha Swamy Cement Work emblem',
                'శ్రీ లక్ష్మీ పెంచిల నరసింహ స్వామి సిమెంట్ వర్క్ లోగో'
              )}
              loading="eager"
              decoding="async"
              onLoad={() => setEmblemReady(true)}
              className={`relative w-full h-full object-contain mix-blend-multiply dark:mix-blend-normal rounded-3xl transition-opacity duration-300 ${
                emblemReady ? 'opacity-100' : 'opacity-95'
              }`}
              style={{
                WebkitMaskImage:
                  'radial-gradient(ellipse 84% 86% at 50% 50%, #000 72%, transparent 100%)',
                maskImage:
                  'radial-gradient(ellipse 84% 86% at 50% 50%, #000 72%, transparent 100%)',
              }}
            />
          </motion.div>

          {/* Swirling Divine Golden Energy Ribbons Around Lord Narasimha Swamy (Matches Video 00:03) */}
          {!prefersReducedMotion && (
            <svg
              viewBox="0 0 440 330"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full overflow-visible z-30"
            >
              <defs>
                <linearGradient id={`slpGoldRibbon-${mode}`} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#FFF6D1" stopOpacity="0" />
                  <stop offset="45%" stopColor="#FFD86B" stopOpacity="0.95" />
                  <stop offset="75%" stopColor="#FFF9E0" stopOpacity="1" />
                  <stop offset="100%" stopColor="#E6A93B" stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Inner Swirling Golden Halo Ribbon */}
              <motion.path
                d="M 145 215 C 122 145, 168 78, 224 84 C 282 90, 314 152, 290 218 C 266 266, 176 266, 148 214"
                fill="none"
                stroke={`url(#slpGoldRibbon-${mode})`}
                strokeWidth="4.5"
                strokeLinecap="round"
                initial={{ pathLength: 0, pathOffset: 0, opacity: 0 }}
                animate={{
                  pathLength: [0, 0.52, 0.15, 0],
                  pathOffset: [0, 0.45, 0.95, 1],
                  opacity: [0, 0.95, 0.85, 0],
                }}
                transition={{
                  delay: 1.05,
                  duration: 1.75,
                  repeat: isSplash ? 0 : Infinity,
                  repeatDelay: 3.6,
                  ease: 'easeInOut',
                }}
              />

              {/* Counter-Swirling Upper Arch Energy Trail */}
              <motion.path
                d="M 304 202 C 324 126, 272 58, 218 62 C 156 66, 114 134, 140 206"
                fill="none"
                stroke={`url(#slpGoldRibbon-${mode})`}
                strokeWidth="3.2"
                strokeLinecap="round"
                initial={{ pathLength: 0, pathOffset: 0, opacity: 0 }}
                animate={{
                  pathLength: [0, 0.46, 0],
                  pathOffset: [0, 0.55, 1],
                  opacity: [0, 0.9, 0],
                }}
                transition={{
                  delay: 1.25,
                  duration: 1.65,
                  repeat: isSplash ? 0 : Infinity,
                  repeatDelay: 4.1,
                  ease: 'easeInOut',
                }}
              />
            </svg>
          )}

          {/* Shimmering Golden Dust Sparkles */}
          {!prefersReducedMotion &&
            GOLDEN_SPARKLES.map((sp, idx) => (
              <motion.span
                key={idx}
                aria-hidden="true"
                initial={{ opacity: 0, scale: 0.3 }}
                animate={{
                  opacity: [0, 0.95, 0.25, 0.85, 0],
                  scale: [0.4, 1.25, 0.8, 1.1, 0.5],
                  y: [4, -8, -14],
                }}
                transition={{
                  delay: sp.delay,
                  duration: 2.6 + (idx % 3) * 0.45,
                  repeat: Infinity,
                  ease: 'easeInOut',
                }}
                className="pointer-events-none absolute z-30 rounded-full bg-[#FFE28A] shadow-[0_0_10px_rgba(245,193,92,0.95)]"
                style={{
                  left: sp.left,
                  top: sp.top,
                  width: `${sp.size}px`,
                  height: `${sp.size}px`,
                }}
              />
            ))}
        </div>

        {/* Phase 3: Golden Comet Light Sweep + Regal Serif Brand Wordmark Reveal (Video 00:05-00:09) */}
        <div
          className={
            isSplash
              ? 'relative mt-3 sm:mt-4 w-full max-w-[390px] flex flex-col items-center text-center px-2'
              : 'relative mt-1 w-full max-w-[440px] flex flex-col items-center text-center px-4'
          }
        >
          {/* Sweeping Luminous Golden Light Ribbon Across Wordmark */}
          {!prefersReducedMotion && (
            <motion.div
              aria-hidden="true"
              initial={{ x: '-115%', opacity: 0 }}
              animate={{
                x: ['-115%', '115%'],
                opacity: [0, 1, 1, 0],
              }}
              transition={{
                delay: 1.85,
                duration: 1.25,
                repeat: isSplash ? 0 : Infinity,
                repeatDelay: 5.5,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="pointer-events-none absolute -top-2 inset-x-0 h-14 z-20 flex items-center justify-center"
            >
              <div
                className="w-44 h-6 rounded-full blur-md"
                style={{
                  background:
                    'linear-gradient(90deg, transparent 0%, rgba(255,222,125,0.85) 45%, rgba(255,250,230,1) 62%, rgba(236,174,64,0.8) 80%, transparent 100%)',
                }}
              />
            </motion.div>
          )}

          {/* Brand Typography matching the exact video colors & serif styling */}
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 1, clipPath: 'inset(0 0% 0 0)' }
                : { opacity: 0, clipPath: 'inset(0 100% 0 0)', y: 4 }
            }
            animate={{ opacity: 1, clipPath: 'inset(0 0% 0 0)', y: 0 }}
            transition={{
              delay: prefersReducedMotion ? 0 : 1.92,
              duration: 0.95,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="space-y-0.5"
          >
            <h1
              className={`font-regal font-bold tracking-[0.06em] leading-tight text-[#7A1F3D] dark:text-[#F6DC97] ${
                isSplash ? 'text-lg sm:text-[23px]' : 'text-base sm:text-xl'
              }`}
            >
              {language === 'te' ? 'శ్రీ లక్ష్మీ పెంచిల' : 'SRI LAKSHMI PENCHILA'}
            </h1>
            <div
              className={`font-regal font-bold tracking-[0.08em] leading-tight text-[#7A1F3D] dark:text-[#F6DC97] ${
                isSplash ? 'text-xl sm:text-[26px]' : 'text-lg sm:text-2xl'
              }`}
            >
              {language === 'te' ? 'నరసింహ స్వామి' : 'NARASIMHA SWAMY'}
            </div>
            <motion.p
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: prefersReducedMotion ? 0 : 2.38, duration: 0.55 }}
              className={`font-regal font-semibold tracking-[0.26em] uppercase text-[#866852] dark:text-[#D5BC96] pt-1 ${
                isSplash ? 'text-[11px] sm:text-[13px]' : 'text-[10px] sm:text-xs'
              }`}
            >
              {language === 'te' ? 'సిమెంట్ వర్క్' : 'CEMENT WORK'}
            </motion.p>
          </motion.div>

          {/* Subtle Golden Hairline Accent */}
          {isSplash && (
            <motion.div
              aria-hidden="true"
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{ delay: prefersReducedMotion ? 0 : 2.55, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              className="mt-3.5 h-[2px] w-36 rounded-full bg-gradient-to-r from-transparent via-[#C79338] dark:via-[#F5C15C] to-transparent origin-center"
            />
          )}
        </div>
      </div>
    </div>
  );
};
