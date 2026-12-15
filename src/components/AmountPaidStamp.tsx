import React, { useId } from 'react';
import { Language } from '../types/billing';
import { tr } from '../lib/i18n';

interface AmountPaidStampProps {
  amountText: string;
  methodText?: string;
  dateText?: string;
  language?: Language;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Official circular rubber-stamp seal bearing the company short name "SLPNSCW"
 * and bold "AMOUNT PAID" ribbon for settled invoices (A4 preview, print, and customer view).
 */
export const AmountPaidStamp: React.FC<AmountPaidStampProps> = ({
  amountText,
  methodText,
  dateText,
  language = 'en',
  size = 'md',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const topArcId = `slp-stamp-top-${uid}`;
  const bottomArcId = `slp-stamp-bot-${uid}`;

  const dimClass =
    size === 'sm'
      ? 'w-32 h-32'
      : size === 'lg'
      ? 'w-48 h-48'
      : 'w-40 h-40';

  const paidLabel = tr(language, 'AMOUNT PAID', 'చెల్లించబడింది');
  const subMeta = [methodText, dateText].filter(Boolean).join(' · ').slice(0, 26);

  return (
    <div
      className={`inline-flex items-center justify-center select-none ${dimClass} ${className}`}
      role="img"
      aria-label={`SLPNSCW ${paidLabel} ${amountText}`}
    >
      <svg
        viewBox="0 0 240 240"
        className="w-full h-full overflow-visible -rotate-[11deg] drop-shadow-[0_1px_1px_rgba(21,128,61,0.16)]"
      >
        <defs>
          {/* Top circular arc (left to right along upper perimeter) */}
          <path id={topArcId} d="M 38,120 A 82,82 0 1,1 202,120" />
          {/* Bottom circular arc (left to right along lower perimeter, upright text) */}
          <path id={bottomArcId} d="M 28,126 A 92,92 0 0,0 212,126" />
        </defs>

        {/* Subtle translucent emerald ink wash inside stamp */}
        <circle cx="120" cy="120" r="108" fill="#15803D" fillOpacity="0.055" />

        {/* Outer heavy rubber stamp ring */}
        <circle
          cx="120"
          cy="120"
          r="108"
          fill="none"
          stroke="#15803D"
          strokeWidth="5.5"
          strokeOpacity="0.9"
        />

        {/* Secondary crisp concentric inner ring */}
        <circle
          cx="120"
          cy="120"
          r="99"
          fill="none"
          stroke="#15803D"
          strokeWidth="1.8"
          strokeOpacity="0.82"
        />

        {/* Inner decorative dotted security ring */}
        <circle
          cx="120"
          cy="120"
          r="67"
          fill="none"
          stroke="#15803D"
          strokeWidth="1.4"
          strokeDasharray="3.5 3.5"
          strokeOpacity="0.68"
        />

        {/* Top curved company short stamp name: SLPNSCW */}
        <text
          fill="#15803D"
          fillOpacity="0.94"
          fontSize="18.5"
          fontWeight="900"
          letterSpacing="3.4"
          fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
        >
          <textPath href={`#${topArcId}`} startOffset="50%" textAnchor="middle">
            ★ SLPNSCW ★
          </textPath>
        </text>

        {/* Bottom curved official receipt caption */}
        <text
          fill="#166534"
          fillOpacity="0.88"
          fontSize="11.5"
          fontWeight="800"
          letterSpacing="2.2"
          fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
        >
          <textPath href={`#${bottomArcId}`} startOffset="50%" textAnchor="middle">
            • OFFICIAL SEAL •
          </textPath>
        </text>

        {/* Small verification checkmark medallion above center ribbon */}
        <circle cx="120" cy="76" r="11" fill="#15803D" fillOpacity="0.14" stroke="#15803D" strokeWidth="1.8" />
        <path
          d="M 114.5 76.2 L 118.4 80 L 126 72"
          fill="none"
          stroke="#15803D"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Center horizontal stamp ribbon bar */}
        <rect
          x="10"
          y="97"
          width="220"
          height="46"
          rx="7"
          fill="#F5FBF6"
          fillOpacity="0.94"
          stroke="#15803D"
          strokeWidth="3.6"
        />
        <rect
          x="15"
          y="102"
          width="210"
          height="36"
          rx="4"
          fill="none"
          stroke="#15803D"
          strokeWidth="1.2"
          strokeOpacity="0.7"
        />

        {/* Bold AMOUNT PAID stamp text */}
        <text
          x="120"
          y="126.5"
          textAnchor="middle"
          fill="#14532D"
          fontSize={language === 'te' ? '18.5' : '21.5'}
          fontWeight="900"
          letterSpacing={language === 'te' ? '0.4' : '1.8'}
          fontFamily="'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif"
        >
          {paidLabel}
        </text>

        {/* Paid Amount + Payment Method / Date inside lower half */}
        <text
          x="120"
          y="163"
          textAnchor="middle"
          fill="#14532D"
          fontSize="14.5"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {amountText}
        </text>

        {subMeta && (
          <text
            x="120"
            y="179"
            textAnchor="middle"
            fill="#166534"
            fillOpacity="0.88"
            fontSize="9.5"
            fontWeight="700"
            letterSpacing="0.5"
            fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
          >
            {subMeta}
          </text>
        )}
      </svg>
    </div>
  );
};
