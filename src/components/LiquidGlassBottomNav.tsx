import React, { useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { NavPageId } from '../types/billing';

export interface LiquidGlassNavItem {
  id: NavPageId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface LiquidGlassBottomNavProps {
  items: LiquidGlassNavItem[];
  activePage: NavPageId;
  onNavigate: (page: NavPageId) => void;
}

export const LiquidGlassBottomNav: React.FC<LiquidGlassBottomNavProps> = ({
  items,
  activePage,
  onNavigate,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const dockRef = useRef<HTMLElement | null>(null);
  const [tapRipple, setTapRipple] = useState<{ id: NavPageId; nonce: number } | null>(null);

  const activeIdx = Math.max(
    0,
    items.findIndex((i) => i.id === activePage)
  );
  const defaultSpotPct = items.length > 0 ? ((activeIdx + 0.5) / items.length) * 100 : 25;
  const [spotPct, setSpotPct] = useState<number | null>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = dockRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100));
    setSpotPct(pct);
  };

  const handleTabClick = (item: LiquidGlassNavItem, index: number) => {
    setTapRipple({ id: item.id, nonce: Date.now() });
    setSpotPct(((index + 0.5) / Math.max(1, items.length)) * 100);
    onNavigate(item.id);
  };

  const gridColsClass = items.length === 6 ? 'grid-cols-6' : 'grid-cols-5';

  return (
    <div
      className="lg:hidden fixed inset-x-2.5 sm:inset-x-4 z-30 pointer-events-none flex justify-center no-print"
      style={{ bottom: 'max(10px, env(safe-area-inset-bottom, 10px))' }}
    >
      <nav
        ref={dockRef}
        aria-label="Primary Mobile Navigation"
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setSpotPct(null)}
        style={
          {
            '--lg-spot-x': `${(spotPct ?? defaultSpotPct).toFixed(1)}%`,
          } as React.CSSProperties
        }
        className={`pointer-events-auto relative w-full max-w-[468px] rounded-full slp-liquid-glass-dock p-1.5 grid ${gridColsClass} items-center overflow-hidden`}
      >
        {/* Subtle Curved Top Specular Refraction Rim */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/95 dark:via-[#FFE8C8]/75 to-transparent opacity-90"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-[1px] h-5 rounded-full bg-gradient-to-b from-white/45 dark:from-white/14 to-transparent"
        />

        {items.map((item, idx) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          const showRipple = tapRipple?.id === item.id;

          return (
            <motion.button
              key={item.id}
              type="button"
              whileTap={prefersReducedMotion ? undefined : { scale: 0.91 }}
              onClick={() => handleTabClick(item, idx)}
              aria-current={active ? 'page' : undefined}
              className={`relative z-10 flex flex-col items-center justify-center gap-0.5 min-h-[54px] py-1.5 px-0.5 rounded-full text-[10px] tracking-tight font-semibold transition-colors select-none ${
                active
                  ? 'text-white dark:text-[#FFF9F0]'
                  : 'text-[#0B1F3A]/80 hover:text-[#0B1F3A] dark:text-slate-200/75 dark:hover:text-white'
              }`}
            >
              {/* Raised Morphing Liquid Glass Active Lens */}
              {active && (
                <motion.span
                  layoutId="slp-liquid-glass-lens"
                  transition={
                    prefersReducedMotion
                      ? { duration: 0.01 }
                      : { type: 'spring', stiffness: 360, damping: 27, mass: 0.9 }
                  }
                  className="pointer-events-none absolute inset-0.5 rounded-full slp-liquid-glass-lens"
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2.5 top-[1px] h-[1px] bg-gradient-to-r from-transparent via-white/85 dark:via-[#FFE8C8]/90 to-transparent rounded-full"
                  />
                </motion.span>
              )}

              {/* Luminous Circular Glass Tap Ripple (warm copper-gold glass ring) */}
              <AnimatePresence>
                {showRipple && !prefersReducedMotion && (
                  <motion.span
                    key={tapRipple.nonce}
                    initial={{ scale: 0.5, opacity: 0.9 }}
                    animate={{ scale: 1.45, opacity: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.45, ease: 'easeOut' }}
                    aria-hidden="true"
                    className="pointer-events-none absolute w-11 h-11 rounded-full border border-[#C86D1F]/70 dark:border-[#E59A3B]/80 bg-[radial-gradient(circle,rgba(229,154,59,0.28)_0%,transparent_72%)]"
                  />
                )}
              </AnimatePresence>

              <motion.span
                animate={active && !prefersReducedMotion ? { scale: 1.12, y: -0.5 } : { scale: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 440, damping: 24 }}
                className={`relative z-10 inline-flex ${
                  active ? 'text-[#F6C278] dark:text-[#F6C278] drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]' : ''
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
              </motion.span>
              <span
                className={`relative z-10 leading-none whitespace-nowrap ${
                  active ? 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]' : ''
                }`}
              >
                {item.label}
              </span>
            </motion.button>
          );
        })}
      </nav>
    </div>
  );
};
