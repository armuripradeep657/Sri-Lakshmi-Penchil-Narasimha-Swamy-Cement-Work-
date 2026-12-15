import React, { useCallback, useRef, useState } from 'react';
import { Eye, EyeOff, Loader2, Maximize2, RotateCcw, Undo2, X } from 'lucide-react';
import { motion } from 'motion/react';
import { tr } from '../lib/i18n';
import { Language } from '../types/billing';

export interface CountBoxDetection {
  id: string;
  /** Normalized 0..1000 coordinates relative to the full photo */
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  label: string;
  manual?: boolean;
}

export interface CountRoiRect {
  /** Normalized 0..1 coordinates relative to the full photo */
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DEFAULT_COUNT_ROI: CountRoiRect = {
  x: 0.08,
  y: 0.06,
  w: 0.84,
  h: 0.88,
};

const BOX_PALETTE = [
  { border: '#22C55E', fill: 'rgba(34, 197, 94, 0.18)' }, // Vibrant Green
  { border: '#FACC15', fill: 'rgba(250, 204, 21, 0.18)' }, // Bright Yellow
  { border: '#EF4444', fill: 'rgba(239, 68, 68, 0.18)' }, // Crisp Red
] as const;

type CornerHandle = 'tl' | 'tr' | 'bl' | 'br';

export interface CountOverlayViewerProps {
  photoSrc: string;
  detections: CountBoxDetection[];
  roi: CountRoiRect;
  roiDirty: boolean;
  counting: boolean;
  fallbackCount?: number;
  language: Language;
  onRoiChange: (next: CountRoiRect) => void;
  onRecount: () => void;
  onClear: () => void;
  onRemoveDetection: (id: string) => void;
  onAddManualDetection: (normX: number, normY: number) => void;
  onUndoEdit?: () => void;
  canUndo?: boolean;
}

export const CountOverlayViewer: React.FC<CountOverlayViewerProps> = ({
  photoSrc,
  detections,
  roi,
  roiDirty,
  counting,
  fallbackCount = 0,
  language,
  onRoiChange,
  onRecount,
  onClear,
  onRemoveDetection,
  onAddManualDetection,
  onUndoEdit,
  canUndo = false,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<CornerHandle | null>(null);
  const [showBoxes, setShowBoxes] = useState(true);
  const [editMode, setEditMode] = useState(true);

  const displayCount = detections.length > 0 ? detections.length : fallbackCount;

  const updateCornerFromClientPoint = useCallback(
    (handle: CornerHandle, clientX: number, clientY: number) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const nx = Math.max(0.01, Math.min(0.99, (clientX - rect.left) / rect.width));
      const ny = Math.max(0.01, Math.min(0.99, (clientY - rect.top) / rect.height));
      const minSize = 0.14;

      let left = roi.x;
      let top = roi.y;
      let right = roi.x + roi.w;
      let bottom = roi.y + roi.h;

      if (handle === 'tl') {
        left = Math.min(nx, right - minSize);
        top = Math.min(ny, bottom - minSize);
      } else if (handle === 'tr') {
        right = Math.max(nx, left + minSize);
        top = Math.min(ny, bottom - minSize);
      } else if (handle === 'bl') {
        left = Math.min(nx, right - minSize);
        bottom = Math.max(ny, top + minSize);
      } else if (handle === 'br') {
        right = Math.max(nx, left + minSize);
        bottom = Math.max(ny, top + minSize);
      }

      onRoiChange({
        x: Math.max(0, left),
        y: Math.max(0, top),
        w: Math.max(minSize, Math.min(1 - left, right - left)),
        h: Math.max(minSize, Math.min(1 - top, bottom - top)),
      });
    },
    [onRoiChange, roi]
  );

  const handleCornerPointerDown = (handle: CornerHandle, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingHandle(handle);
  };

  const handleCornerPointerMove = (handle: CornerHandle, e: React.PointerEvent<HTMLButtonElement>) => {
    if (draggingHandle !== handle) return;
    e.stopPropagation();
    updateCornerFromClientPoint(handle, e.clientX, e.clientY);
  };

  const handleCornerPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!draggingHandle) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDraggingHandle(null);
  };

  const handleStageTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (counting || !editMode || draggingHandle) return;
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    // Only add manual markers inside the active white ROI frame
    if (nx < roi.x || nx > roi.x + roi.w || ny < roi.y || ny > roi.y + roi.h) {
      return;
    }

    onAddManualDetection(nx * 1000, ny * 1000);
  };

  const roiLeftPct = roi.x * 100;
  const roiTopPct = roi.y * 100;
  const roiWidthPct = roi.w * 100;
  const roiHeightPct = roi.h * 100;
  const roiRightPct = 100 - (roiLeftPct + roiWidthPct);
  const roiBottomPct = 100 - (roiTopPct + roiHeightPct);

  return (
    <div className="rounded-2xl overflow-hidden bg-[#0A0E17] border border-slate-800 shadow-lg select-none">
      {/* Top Quick Controls Strip */}
      <div className="px-3 py-2 bg-[#111827] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
        <span className="font-medium text-slate-200">
          {counting
            ? tr(language, 'Scanning & numbering each item...', 'ప్రతి వస్తువును గుర్తించి నంబర్ వేస్తోంది...')
            : tr(
                language,
                'Drag blue corners to frame stack · Tap box to remove · Tap gap to add',
                'నీలి మూలలు లాగి ఫ్రేమ్ సెట్ చేయండి · బాక్స్ నొక్కితే తొలగుతుంది · ఖాళీ చోట నొక్కితే +1'
              )}
        </span>
        <div className="flex items-center gap-1.5">
          {canUndo && onUndoEdit && (
            <button
              type="button"
              onClick={onUndoEdit}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition"
              title={tr(language, 'Undo last edit', 'చివరి మార్పు రద్దు')}
            >
              <Undo2 className="w-3 h-3" />
              {tr(language, 'Undo', 'అన్డు')}
            </button>
          )}
          <button
            type="button"
            onClick={() => onRoiChange(DEFAULT_COUNT_ROI)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition"
            title={tr(language, 'Reset frame', 'ఫ్రేమ్ రీసెట్')}
          >
            <Maximize2 className="w-3 h-3" />
            {tr(language, 'Reset Frame', 'రీసెట్')}
          </button>
          <button
            type="button"
            onClick={() => setShowBoxes((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition"
            title={showBoxes ? tr(language, 'Hide boxes', 'బాక్స్‌లు దాచు') : tr(language, 'Show boxes', 'బాక్స్‌లు చూపు')}
          >
            {showBoxes ? <Eye className="w-3 h-3 text-emerald-400" /> : <EyeOff className="w-3 h-3 text-slate-400" />}
            {showBoxes ? tr(language, 'Boxes', 'బాక్స్‌లు') : tr(language, 'Hidden', 'దాచబడింది')}
          </button>
        </div>
      </div>

      {/* Interactive Photo Stage with White ROI Frame & Color-Coded Numbered Boxes */}
      <div className="relative flex justify-center bg-black">
        <div
          ref={stageRef}
          onClick={handleStageTap}
          className="relative inline-block max-w-full cursor-crosshair touch-none"
        >
          <img
            src={photoSrc}
            alt={tr(language, 'Captured items for counting', 'లెక్కింపు కోసం తీసిన ఫోటో')}
            draggable={false}
            className="block max-h-[540px] w-auto max-w-full object-contain pointer-events-none"
            loading="lazy"
            decoding="async"
          />

          {/* Subtle Dimming Outside White ROI Frame */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 right-0 bg-black/45"
            style={{ height: `${roiTopPct}%` }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 right-0 bg-black/45"
            style={{ height: `${Math.max(0, roiBottomPct)}%` }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bg-black/45"
            style={{
              top: `${roiTopPct}%`,
              height: `${roiHeightPct}%`,
              left: 0,
              width: `${roiLeftPct}%`,
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bg-black/45"
            style={{
              top: `${roiTopPct}%`,
              height: `${roiHeightPct}%`,
              right: 0,
              width: `${Math.max(0, roiRightPct)}%`,
            }}
          />

          {/* Crisp White Count Selection Frame with 4 Blue Corner Handles */}
          <div
            className="pointer-events-none absolute border-[2.5px] border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
            style={{
              left: `${roiLeftPct}%`,
              top: `${roiTopPct}%`,
              width: `${roiWidthPct}%`,
              height: `${roiHeightPct}%`,
            }}
          >
            {/* Animated Laser Sweep While Counting */}
            {counting && (
              <motion.div
                initial={{ top: '0%' }}
                animate={{ top: ['0%', '96%', '0%'] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute inset-x-0 h-1 bg-gradient-to-r from-transparent via-[#38BDF8] to-transparent shadow-[0_0_14px_3px_rgba(56,189,248,0.8)]"
              />
            )}
          </div>

          {/* 4 Draggable Blue Corner Handles (exact CountAI style) */}
          {(
            [
              { key: 'tl' as const, left: roiLeftPct, top: roiTopPct, cursor: 'nwse-resize' },
              { key: 'tr' as const, left: roiLeftPct + roiWidthPct, top: roiTopPct, cursor: 'nesw-resize' },
              { key: 'bl' as const, left: roiLeftPct, top: roiTopPct + roiHeightPct, cursor: 'nesw-resize' },
              {
                key: 'br' as const,
                left: roiLeftPct + roiWidthPct,
                top: roiTopPct + roiHeightPct,
                cursor: 'nwse-resize',
              },
            ] as const
          ).map((corner) => (
            <button
              key={corner.key}
              type="button"
              aria-label={`Resize frame ${corner.key}`}
              onPointerDown={(e) => handleCornerPointerDown(corner.key, e)}
              onPointerMove={(e) => handleCornerPointerMove(corner.key, e)}
              onPointerUp={handleCornerPointerUp}
              onPointerCancel={handleCornerPointerUp}
              style={{
                left: `${corner.left}%`,
                top: `${corner.top}%`,
                cursor: corner.cursor,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-[#3B82F6] border-2 border-white shadow-md z-20 transition-transform touch-none ${
                draggingHandle === corner.key ? 'scale-125 ring-4 ring-blue-400/40' : 'hover:scale-110'
              }`}
            />
          ))}

          {/* Color-Coded Numbered Bounding Boxes (1, 2, 3, ..., N) */}
          {showBoxes &&
            !counting &&
            detections.map((box, index) => {
              const color = BOX_PALETTE[index % BOX_PALETTE.length];
              const leftPct = box.xmin / 10;
              const topPct = box.ymin / 10;
              const widthPct = Math.max(2.2, (box.xmax - box.xmin) / 10);
              const heightPct = Math.max(2.2, (box.ymax - box.ymin) / 10);
              const compactBox = widthPct < 7 || heightPct < 4.5;

              return (
                <motion.button
                  key={box.id}
                  type="button"
                  initial={{ opacity: 0, scale: 0.72 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.22, delay: Math.min(index * 0.014, 0.45) }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (editMode) {
                      onRemoveDetection(box.id);
                    }
                  }}
                  title={
                    editMode
                      ? tr(language, `#${index + 1} (${box.label}) — Tap to remove`, `#${index + 1} (${box.label}) — తొలగించడానికి నొక్కండి`)
                      : `#${index + 1} ${box.label}`
                  }
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${widthPct}%`,
                    height: `${heightPct}%`,
                    borderColor: color.border,
                    backgroundColor: color.fill,
                  }}
                  className="absolute z-10 border-2 rounded-[4px] flex items-center justify-center hover:brightness-125 active:scale-95 transition cursor-pointer group"
                >
                  <span
                    className={`font-extrabold text-white leading-none select-none tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] ${
                      compactBox ? 'text-[10px]' : 'text-xs sm:text-sm'
                    }`}
                    style={{
                      textShadow: '0 1px 3px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.95)',
                    }}
                  >
                    {index + 1}
                  </span>
                </motion.button>
              );
            })}

          {/* ROI Modified Prompt Pill */}
          {roiDirty && !counting && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRecount();
              }}
              className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#3B82F6] hover:bg-[#2563EB] text-white text-xs font-bold shadow-lg border border-white/40 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {tr(language, 'Count Inside Frame', 'ఫ్రేమ్‌లో లెక్కించు')}
            </button>
          )}
        </div>
      </div>

      {/* Signature CountAI Dark Bottom Control Bar (Recount | Giant Count | Clear) */}
      <div className="bg-[#080B12] px-5 py-4 flex items-center justify-between gap-4 border-t border-slate-800/80">
        <button
          type="button"
          disabled={counting}
          onClick={onRecount}
          title={tr(language, 'Recount inside frame', 'ఫ్రేమ్‌లో మళ్లీ లెక్కించు')}
          className="w-11 h-11 rounded-full bg-slate-800/90 hover:bg-slate-700 text-white flex items-center justify-center disabled:opacity-40 transition active:scale-95"
        >
          {counting ? <Loader2 className="w-5 h-5 animate-spin text-sky-400" /> : <RotateCcw className="w-5 h-5" />}
        </button>

        <div className="text-center flex-1">
          {counting ? (
            <div className="flex flex-col items-center justify-center">
              <div className="text-sm font-bold text-sky-300 tracking-wide animate-pulse">
                {tr(language, 'COUNTING...', 'లెక్కిస్తోంది...')}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {tr(language, 'Marking every item with boxes', 'ప్రతి వస్తువుకు బాక్స్ వేస్తోంది')}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center">
              <motion.div
                key={displayCount}
                initial={{ scale: 0.72, opacity: 0.6 }}
                animate={{ scale: [0.72, 1.18, 1], opacity: 1 }}
                transition={{ duration: 0.34, ease: 'easeOut' }}
                className="text-5xl sm:text-6xl font-extrabold font-mono tracking-tight text-white leading-none tabular-nums"
              >
                {displayCount}
              </motion.div>
              <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-400">
                <span>
                  {displayCount === 1
                    ? tr(language, 'Item Counted', 'వస్తువు లెక్కించబడింది')
                    : tr(language, 'Items Counted', 'వస్తువులు లెక్కించబడ్డాయి')}
                </span>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setEditMode((v) => !v)}
                  className={`underline font-semibold ${
                    editMode ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {editMode
                    ? tr(language, 'Tap Edit: ON', 'ట్యాప్ ఎడిట్: ఆన్')
                    : tr(language, 'Tap Edit: OFF', 'ట్యాప్ ఎడిట్: ఆఫ్')}
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onClear}
          title={tr(language, 'Clear photo & retake', 'క్లియర్ చేసి మళ్లీ తీయండి')}
          className="w-11 h-11 rounded-full bg-slate-800/90 hover:bg-rose-900/70 text-white flex items-center justify-center transition active:scale-95"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
