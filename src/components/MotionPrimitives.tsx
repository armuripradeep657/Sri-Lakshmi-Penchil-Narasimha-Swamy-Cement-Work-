import React, { useEffect, useRef, useState } from 'react';
import { animate, motion, useReducedMotion } from 'motion/react';

interface AnimatedNumberProps {
  value: number;
  format?: (val: number) => string;
  className?: string;
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  format = (n) => Math.round(n).toLocaleString('en-IN'),
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? value : 0;
  const prevRef = useRef(safeTarget);
  const [displayValue, setDisplayValue] = useState(safeTarget);

  useEffect(() => {
    if (prefersReducedMotion) {
      prevRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    const from = prevRef.current;
    if (Math.abs(from - safeTarget) < 0.005) {
      setDisplayValue(safeTarget);
      return;
    }

    const controls = animate(from, safeTarget, {
      duration: 0.48,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setDisplayValue(latest),
      onComplete: () => {
        prevRef.current = safeTarget;
        setDisplayValue(safeTarget);
      },
    });

    return () => {
      prevRef.current = safeTarget;
      controls.stop();
    };
  }, [safeTarget, prefersReducedMotion]);

  return <span className={`tabular-nums ${className}`}>{format(displayValue)}</span>;
};

interface MotionCardProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  hoverLift?: boolean;
  glowTone?: 'gold' | 'emerald' | 'none';
}

export const MotionCard: React.FC<MotionCardProps> = ({
  children,
  className = '',
  delay = 0,
  hoverLift = true,
  glowTone = 'gold',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const activeGlow = hoverLift && glowTone !== 'none' ? glowTone : 'none';
  const glowClass =
    activeGlow === 'emerald'
      ? 'slp-glow-emerald'
      : activeGlow === 'gold'
      ? 'slp-glow-gold'
      : '';

  return (
    <motion.div
      data-motion-card="true"
      initial={prefersReducedMotion ? false : { opacity: 0, y: 14, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.34, delay, ease: [0.22, 1, 0.36, 1] }}
      whileHover={
        hoverLift && !prefersReducedMotion
          ? {
              y: -3,
              scale: 1.008,
              transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
            }
          : undefined
      }
      className={`relative overflow-hidden group ${
        hoverLift ? 'transition-[box-shadow,border-color,background-color] duration-250' : ''
      } ${glowClass} ${className}`}
    >
      {activeGlow !== 'none' && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 transition-opacity duration-300 ${
            activeGlow === 'emerald'
              ? 'bg-[radial-gradient(circle_at_top_right,rgba(16,185,129,0.16),rgba(52,211,153,0.05)_48%,transparent_76%)] dark:bg-[radial-gradient(circle_at_top_right,rgba(52,211,153,0.18),rgba(16,185,129,0.06)_50%,transparent_78%)]'
              : 'bg-[radial-gradient(circle_at_top_right,rgba(223,182,93,0.2),rgba(212,160,56,0.06)_48%,transparent_76%)] dark:bg-[radial-gradient(circle_at_top_right,rgba(245,193,92,0.18),rgba(212,160,56,0.06)_50%,transparent_78%)]'
          }`}
        />
      )}
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
};
