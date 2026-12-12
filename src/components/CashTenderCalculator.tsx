import React from 'react';
import { Banknote, CheckCircle2, RotateCcw } from 'lucide-react';
import { Language } from '../types/billing';
import { formatCurrency } from '../lib/upiAndExport';
import { tr } from '../lib/i18n';

const CASH_DENOMINATIONS = [50, 100, 200, 500, 2000] as const;

interface CashTenderCalculatorProps {
  payableAmount: number;
  language: Language;
  tenderedInput: string;
  onTenderedChange: (value: string) => void;
  onApplyPartialPaid?: (amount: number) => void;
  compact?: boolean;
}

export const CashTenderCalculator: React.FC<CashTenderCalculatorProps> = ({
  payableAmount,
  language,
  tenderedInput,
  onTenderedChange,
  onApplyPartialPaid,
  compact = false,
}) => {
  const safePayable = Math.max(0, Math.round((Number(payableAmount) || 0) * 100) / 100);
  const tenderedNum = Math.max(0, Math.round((Number(tenderedInput) || 0) * 100) / 100);
  const hasInput = tenderedInput.trim() !== '' && tenderedNum > 0;
  const diff = Math.round((tenderedNum - safePayable) * 100) / 100;
  const isSufficient = hasInput && diff >= 0;
  const changeToReturn = isSufficient ? diff : 0;
  const shortAmount = hasInput && diff < 0 ? Math.abs(diff) : 0;

  const handleAddDenomination = (note: number) => {
    const next = Math.round((tenderedNum + note) * 100) / 100;
    onTenderedChange(String(next));
  };

  const handleExact = () => {
    if (safePayable <= 0) return;
    const formatted = Number.isInteger(safePayable) ? String(safePayable) : safePayable.toFixed(2);
    onTenderedChange(formatted);
  };

  const handleClear = () => {
    onTenderedChange('');
  };

  return (
    <div
      className={`rounded-xl border border-[#DFD7CC] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950/70 ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0A2240] dark:text-slate-100">
          <Banknote className="w-4 h-4 text-[#15803D] dark:text-emerald-400 shrink-0" />
          <span>{tr(language, 'Quick Cash Tender & Change', 'త్వరిత నగదు & చిల్లర లెక్కింపు')}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {safePayable > 0 && (
            <button
              type="button"
              onClick={handleExact}
              className="px-2 py-1 rounded-lg border border-[#C5E8D1] dark:border-emerald-800 bg-[#E7F6EC] dark:bg-emerald-950/50 text-[#15803D] dark:text-emerald-300 text-[11px] font-semibold hover:bg-[#D5F0DF] dark:hover:bg-emerald-900/50 transition active:scale-95"
            >
              {tr(language, 'Exact', 'సరిగ్గా')}
            </button>
          )}
          {hasInput && (
            <button
              type="button"
              onClick={handleClear}
              title={tr(language, 'Clear cash tendered', 'నగదు క్లియర్ చేయండి')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#6D665E] dark:text-slate-300 text-[11px] font-medium hover:bg-[#F3EDE5] dark:hover:bg-slate-800 transition active:scale-95"
            >
              <RotateCcw className="w-3 h-3" />
              {tr(language, 'Clear', 'క్లియర్')}
            </button>
          )}
        </div>
      </div>

      {/* Denomination Quick-Tap Buttons */}
      <div className="grid grid-cols-5 gap-1.5">
        {CASH_DENOMINATIONS.map((note) => (
          <button
            key={note}
            type="button"
            onClick={() => handleAddDenomination(note)}
            className="py-2 px-1 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#0A2240] dark:hover:border-amber-400/60 hover:bg-[#F3EDE5] dark:hover:bg-slate-800 text-[#0A2240] dark:text-slate-100 font-mono text-xs font-bold tabular-nums shadow-2xs transition active:scale-95"
          >
            +₹{note}
          </button>
        ))}
      </div>

      {/* Cash Received Input + Live Change Output */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-stretch">
        <div>
          <label className="block text-[11px] font-medium text-[#6D665E] dark:text-slate-400 mb-1">
            {tr(language, 'Cash Given by Customer (₹)', 'కస్టమర్ ఇచ్చిన నగదు (₹)')}
          </label>
          <input
            type="number"
            min={0}
            step="any"
            inputMode="decimal"
            value={tenderedInput}
            onChange={(e) => onTenderedChange(e.target.value)}
            placeholder={safePayable > 0 ? safePayable.toFixed(2) : '0.00'}
            className="w-full px-3 py-2 font-mono text-sm font-bold tabular-nums rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0A2240] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0A2240] dark:focus:ring-amber-400/60"
          />
        </div>

        <div
          className={`rounded-xl border px-3 py-2 flex flex-col justify-center ${
            isSufficient
              ? 'border-[#C5E8D1] dark:border-emerald-800 bg-[#E7F6EC] dark:bg-emerald-950/40'
              : shortAmount > 0
              ? 'border-[#F0D9B5] dark:border-amber-800 bg-[#FDF3DF] dark:bg-amber-950/40'
              : 'border-[#E5DDD3] dark:border-slate-800 bg-white dark:bg-slate-900'
          }`}
        >
          {isSufficient ? (
            <>
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#15803D] dark:text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{tr(language, 'Return Change', 'తిరిగి ఇవ్వాల్సిన చిల్లర')}</span>
              </div>
              <div className="font-mono text-base font-extrabold tabular-nums text-[#15803D] dark:text-emerald-300 leading-tight mt-0.5">
                {formatCurrency(changeToReturn)}
              </div>
            </>
          ) : shortAmount > 0 ? (
            <>
              <div className="text-[11px] font-semibold text-[#9A4307] dark:text-amber-300">
                {tr(language, 'Short by', 'తక్కువ మొత్తం')}
              </div>
              <div className="flex items-center justify-between gap-2 mt-0.5">
                <span className="font-mono text-base font-extrabold tabular-nums text-[#9A4307] dark:text-amber-300 leading-tight">
                  {formatCurrency(shortAmount)}
                </span>
                {onApplyPartialPaid && (
                  <button
                    type="button"
                    onClick={() => onApplyPartialPaid(tenderedNum)}
                    className="px-2 py-0.5 rounded-md bg-[#9A4307] hover:bg-[#7D3504] text-white text-[10px] font-semibold transition active:scale-95 shrink-0"
                  >
                    {tr(language, 'Use as Paid', 'చెల్లింపుగా వేయి')}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="text-[11px] font-medium text-[#6D665E] dark:text-slate-400">
                {tr(language, 'Change to Return', 'తిరిగి ఇవ్వాల్సిన చిల్లర')}
              </div>
              <div className="font-mono text-sm font-bold tabular-nums text-[#8A8279] dark:text-slate-500 mt-0.5">
                {formatCurrency(0)}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
