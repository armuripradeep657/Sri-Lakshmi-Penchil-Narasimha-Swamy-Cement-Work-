import narasimhaArchEmblem from '../assets/images/narasimha_arch_emblem_1797261468044.jpg';
import { Language } from '../types/billing';
import { ENGLISH_PROPRIETOR_DEFAULT, tr, translateProprietor } from './i18n';

export const VIDEO_EMBLEM_IMAGE_URL = narasimhaArchEmblem;
export const DEFAULT_OWNER_PHONE = '9912179771';

export interface CompositeWatermarkOptions {
  proprietor?: string | null;
  phone?: string | null;
  language?: Language;
  alpha?: number;
  monochrome?: boolean;
}

const transparentEmblemCache = new Map<string, Promise<HTMLCanvasElement | null>>();
const compositeDataUrlCache = new Map<string, Promise<string | null>>();

/**
 * Flood-fills from the four outer corners of the parchment emblem illustration
 * so ONLY the outer warm parchment backdrop becomes transparent while keeping
 * every bright interior highlight (like Lord Narasimha Swamy's white conch shell)
 * completely intact.
 */
function loadTransparentEmblemCanvas(src: string): Promise<HTMLCanvasElement | null> {
  const existing = transparentEmblemCache.get(src);
  if (existing) return existing;

  const task = (async (): Promise<HTMLCanvasElement | null> => {
    try {
      const img = new Image();
      if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Emblem image failed to load'));
        img.src = src;
      });

      const w = 560;
      const h = Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * w) || 420;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, w, h);

      try {
        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;

        // Sample average corner parchment color (top-left)
        const bgR = data[0];
        const bgG = data[1];
        const bgB = data[2];

        const visited = new Uint8Array(w * h);
        const queue = new Int32Array(w * h);
        let head = 0;
        let tail = 0;

        const isParchmentBg = (idx: number): boolean => {
          const p = idx * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const dr = Math.abs(r - bgR);
          const dg = Math.abs(g - bgG);
          const db = Math.abs(b - bgB);
          // Matches flat warm cream parchment + soft anti-aliased edge margin
          return dr < 38 && dg < 38 && db < 42 && r > 185 && g > 175 && b > 150;
        };

        const enqueue = (x: number, y: number) => {
          if (x < 0 || y < 0 || x >= w || y >= h) return;
          const idx = y * w + x;
          if (visited[idx]) return;
          if (!isParchmentBg(idx)) return;
          visited[idx] = 1;
          queue[tail++] = idx;
        };

        // Seed along all four outer edges
        for (let x = 0; x < w; x++) {
          enqueue(x, 0);
          enqueue(x, h - 1);
        }
        for (let y = 0; y < h; y++) {
          enqueue(0, y);
          enqueue(w - 1, y);
        }

        while (head < tail) {
          const idx = queue[head++];
          const p = idx * 4;
          data[p + 3] = 0;
          const x = idx % w;
          const y = (idx - x) / w;
          if (x > 0) enqueue(x - 1, y);
          if (x + 1 < w) enqueue(x + 1, y);
          if (y > 0) enqueue(x, y - 1);
          if (y + 1 < h) enqueue(x, y + 1);
        }

        // 1-pixel soft alpha feather along the boundary for crisp print edges
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const idx = y * w + x;
            if (visited[idx]) continue;
            const touchesBg =
              visited[idx - 1] ||
              visited[idx + 1] ||
              visited[idx - w] ||
              visited[idx + w];
            if (touchesBg) {
              const p = idx * 4;
              const dr = Math.abs(data[p] - bgR);
              const dg = Math.abs(data[p + 1] - bgG);
              const db = Math.abs(data[p + 2] - bgB);
              if (dr < 58 && dg < 58 && db < 62) {
                data[p + 3] = Math.round(data[p + 3] * 0.45);
              }
            }
          }
        }

        ctx.putImageData(imgData, 0, 0);
      } catch {
        // Ignore pixel read restrictions if any
      }

      return canvas;
    } catch {
      return null;
    }
  })();

  transparentEmblemCache.set(src, task);
  return task;
}

export function resolveOwnerDisplay(proprietor?: string | null, language: Language = 'en'): string {
  const cleaned = (proprietor || '').trim();
  const base = cleaned || ENGLISH_PROPRIETOR_DEFAULT;
  return translateProprietor(base, language) || ENGLISH_PROPRIETOR_DEFAULT;
}

export function resolveOwnerPhoneDisplay(phone?: string | null): string {
  const cleaned = (phone || '').trim();
  return cleaned || DEFAULT_OWNER_PHONE;
}

/**
 * Generates a transparent, print-ready PNG data URL containing the best emblem image
 * from the Narasimha Swamy stone-arch video, the brand wordmark, and small owner name
 * + phone number neatly centered underneath — ready for the middle background of
 * A4 Invoices, Thermal Slips (58mm/80mm), PDFs, and WhatsApp Bill Images.
 */
export function buildCompositeWatermarkDataUrl(
  options: CompositeWatermarkOptions = {}
): Promise<string | null> {
  const language: Language = options.language || 'en';
  const alpha = typeof options.alpha === 'number' ? Math.max(0.04, Math.min(1, options.alpha)) : 0.16;
  const monochrome = Boolean(options.monochrome);
  const ownerName = resolveOwnerDisplay(options.proprietor, language);
  const ownerPhone = resolveOwnerPhoneDisplay(options.phone);

  const cacheKey = `${language}|${ownerName}|${ownerPhone}|${alpha.toFixed(3)}|${monochrome ? 1 : 0}`;
  const cached = compositeDataUrlCache.get(cacheKey);
  if (cached) return cached;

  const task = (async (): Promise<string | null> => {
    try {
      const emblemCanvas = await loadTransparentEmblemCanvas(VIDEO_EMBLEM_IMAGE_URL);
      if (!emblemCanvas) return null;

      const width = 640;
      const height = 650;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (monochrome) {
        ctx.filter = 'grayscale(100%) contrast(118%)';
      }

      // Draw the transparent stone-brick Narasimha Swamy emblem centered in upper 72%
      const drawW = 540;
      const drawH = Math.round((emblemCanvas.height / Math.max(1, emblemCanvas.width)) * drawW);
      const drawX = Math.round((width - drawW) / 2);
      const drawY = 12;
      ctx.drawImage(emblemCanvas, drawX, drawY, drawW, drawH);

      const cx = width / 2;
      let y = drawY + drawH + 26;

      // Brand title matching video serif palette
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = monochrome ? '#1E293B' : '#7A1F3D';
      ctx.font =
        language === 'te'
          ? '700 26px "Noto Sans Telugu", Georgia, serif'
          : '700 25px "Cinzel", Georgia, serif';
      ctx.fillText(
        language === 'te' ? 'శ్రీ లక్ష్మీ పెంచిల' : 'SRI LAKSHMI PENCHILA',
        cx,
        y
      );
      y += 32;

      ctx.font =
        language === 'te'
          ? '700 28px "Noto Sans Telugu", Georgia, serif'
          : '700 28px "Cinzel", Georgia, serif';
      ctx.fillText(
        language === 'te' ? 'నరసింహ స్వామి' : 'NARASIMHA SWAMY',
        cx,
        y
      );
      y += 28;

      ctx.fillStyle = monochrome ? '#334155' : '#7A5C44';
      ctx.font =
        language === 'te'
          ? '700 18px "Noto Sans Telugu", sans-serif'
          : '700 17px "Cinzel", Georgia, serif';
      ctx.fillText(language === 'te' ? 'సిమెంట్ వర్క్' : 'C E M E N T   W O R K', cx, y);
      y += 22;

      // Subtle ornamental divider rule
      ctx.strokeStyle = monochrome ? '#475569' : '#B88635';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 125, y);
      ctx.lineTo(cx + 125, y);
      ctx.stroke();
      y += 22;

      // Small Owner Name & Phone Number below the emblem
      ctx.fillStyle = monochrome ? '#0F172A' : '#3B260F';
      ctx.font =
        language === 'te'
          ? '700 17px "Noto Sans Telugu", sans-serif'
          : '700 17px "Plus Jakarta Sans", system-ui, sans-serif';
      const propLabel = `${tr(language, 'Prop:', 'యజమాని:')} ${ownerName}`;
      ctx.fillText(propLabel, cx, y);
      y += 24;

      ctx.fillStyle = monochrome ? '#1E293B' : '#5C3F1E';
      ctx.font = '700 16px "Plus Jakarta Sans", ui-monospace, monospace';
      const phoneLabel = `${tr(language, 'Ph:', 'ఫోన్:')} ${ownerPhone}`;
      ctx.fillText(phoneLabel, cx, y);

      ctx.restore();
      return canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  })();

  compositeDataUrlCache.set(cacheKey, task);
  return task;
}

const companyLogoWmCache = new Map<string, Promise<string | null>>();

/**
 * Flood-fills pure-white / near-white outer margins of the user's company logo
 * to full transparency so it renders as a crisp, box-free watermark in the middle
 * of A4 invoices, PDFs, and WhatsApp shareable bill images.
 */
export function loadTransparentCompanyLogoDataUrl(
  src: string,
  alpha = 1
): Promise<string | null> {
  const clampedAlpha = Math.max(0.05, Math.min(1, alpha));
  const key = `${src}|${clampedAlpha.toFixed(3)}`;
  const existing = companyLogoWmCache.get(key);
  if (existing) return existing;

  const task = (async (): Promise<string | null> => {
    try {
      const img = new Image();
      if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Company logo load failed'));
        img.src = src;
      });

      const size = 520;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.clearRect(0, 0, size, size);
      // Fit image preserving aspect ratio inside square
      const ratio = Math.min(size / Math.max(1, img.naturalWidth), size / Math.max(1, img.naturalHeight));
      const dw = Math.round(img.naturalWidth * ratio);
      const dh = Math.round(img.naturalHeight * ratio);
      const dx = Math.round((size - dw) / 2);
      const dy = Math.round((size - dh) / 2);
      ctx.drawImage(img, dx, dy, dw, dh);

      try {
        const imgData = ctx.getImageData(0, 0, size, size);
        const data = imgData.data;
        const visited = new Uint8Array(size * size);
        const queue = new Int32Array(size * size);
        let head = 0;
        let tail = 0;

        const isNearWhite = (idx: number): boolean => {
          const p = idx * 4;
          if (data[p + 3] === 0) return true;
          return data[p] > 234 && data[p + 1] > 234 && data[p + 2] > 232;
        };

        const enqueue = (x: number, y: number) => {
          if (x < 0 || y < 0 || x >= size || y >= size) return;
          const idx = y * size + x;
          if (visited[idx] || !isNearWhite(idx)) return;
          visited[idx] = 1;
          queue[tail++] = idx;
        };

        for (let x = 0; x < size; x++) {
          enqueue(x, 0);
          enqueue(x, size - 1);
        }
        for (let y = 0; y < size; y++) {
          enqueue(0, y);
          enqueue(size - 1, y);
        }

        while (head < tail) {
          const idx = queue[head++];
          data[idx * 4 + 3] = 0;
          const x = idx % size;
          const y = (idx - x) / size;
          if (x > 0) enqueue(x - 1, y);
          if (x + 1 < size) enqueue(x + 1, y);
          if (y > 0) enqueue(x, y - 1);
          if (y + 1 < size) enqueue(x, y + 1);
        }

        if (clampedAlpha < 0.999) {
          for (let i = 3; i < data.length; i += 4) {
            if (data[i] > 0) {
              data[i] = Math.round(data[i] * clampedAlpha);
            }
          }
        }

        ctx.putImageData(imgData, 0, 0);
      } catch {
        // Fallback if cross-origin pixel read is blocked
        if (clampedAlpha < 0.999) {
          const fb = document.createElement('canvas');
          fb.width = size;
          fb.height = size;
          const fctx = fb.getContext('2d');
          if (fctx) {
            fctx.globalAlpha = clampedAlpha;
            fctx.drawImage(canvas, 0, 0);
            return fb.toDataURL('image/png');
          }
        }
      }

      return canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  })();

  companyLogoWmCache.set(key, task);
  return task;
}

export const INVOICE_CENTER_LOGO_URL =
  '/assets/aistudio/Screenshot_2026-12-15-08-57-46-13_92460851df6f172a4592fca41cc2d2e6_b555321a.jpg';

const invoiceCenterLogoCache = new Map<string, Promise<string | null>>();

/**
 * Loads the golden line-art Narasimha temple arch logo for the center background
 * of A4 invoices (PDF, Print, WhatsApp PNG, and previews).
 * Trims the screenshot left edge strip, converts the warm cream backdrop into clean
 * alpha transparency, and auto-centers the artwork bounding box so it sits perfectly
 * centered with zero rectangular box.
 */
export function loadInvoiceCenterLogoDataUrl(alpha = 0.55): Promise<string | null> {
  const clampedAlpha = Math.max(0.08, Math.min(1, alpha));
  const key = `center|${clampedAlpha.toFixed(3)}`;
  const existing = invoiceCenterLogoCache.get(key);
  if (existing) return existing;

  const task = (async (): Promise<string | null> => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Invoice center logo failed to load'));
        img.src = INVOICE_CENTER_LOGO_URL;
      });

      const natW = Math.max(1, img.naturalWidth);
      const natH = Math.max(1, img.naturalHeight);
      // Trim the leftmost 5.5% to strip the thin orange screenshot border artifact
      const cropX = Math.round(natW * 0.055);
      const cropW = natW - cropX;
      const cropH = natH;

      const workCanvas = document.createElement('canvas');
      workCanvas.width = cropW;
      workCanvas.height = cropH;
      const wCtx = workCanvas.getContext('2d');
      if (!wCtx) return null;
      wCtx.drawImage(img, cropX, 0, cropW, cropH, 0, 0, cropW, cropH);

      let minX = cropW;
      let minY = cropH;
      let maxX = 0;
      let maxY = 0;

      try {
        const imgData = wCtx.getImageData(0, 0, cropW, cropH);
        const d = imgData.data;

        // Sample clean cream background color from top-right margin
        const sampleX = Math.max(0, cropW - 12);
        const sampleIdx = (10 * cropW + sampleX) * 4;
        const bgR = d[sampleIdx] || 252;
        const bgG = d[sampleIdx + 1] || 247;
        const bgB = d[sampleIdx + 2] || 236;

        for (let y = 0; y < cropH; y++) {
          for (let x = 0; x < cropW; x++) {
            const p = (y * cropW + x) * 4;
            const r = d[p];
            const g = d[p + 1];
            const b = d[p + 2];

            // Color distance from warm cream paper background
            const dr = Math.max(0, bgR - r);
            const dg = Math.max(0, bgG - g);
            const db = Math.max(0, bgB - b);
            const strength = Math.max(dr, dg, db);

            if (strength <= 10) {
              d[p + 3] = 0;
            } else {
              // Smooth anti-aliased alpha extraction for crisp line art on any paper tint
              const norm = Math.min(1, (strength - 10) / 48);
              const outAlpha = Math.round(norm * 255 * clampedAlpha);
              d[p + 3] = outAlpha;

              // Gently enrich line pigment so delicate gold strokes stay crisp when semi-transparent
              d[p] = Math.max(0, Math.round(r - dr * 0.22));
              d[p + 1] = Math.max(0, Math.round(g - dg * 0.28));
              d[p + 2] = Math.max(0, Math.round(b - db * 0.34));

              if (norm > 0.25) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
          }
        }

        wCtx.putImageData(imgData, 0, 0);
      } catch {
        return INVOICE_CENTER_LOGO_URL;
      }

      if (maxX <= minX || maxY <= minY) {
        return workCanvas.toDataURL('image/png');
      }

      // Add a small symmetrical padding around the trimmed artwork bounding box
      const pad = 12;
      const trimX = Math.max(0, minX - pad);
      const trimY = Math.max(0, minY - pad);
      const trimW = Math.min(cropW - trimX, maxX - minX + 1 + pad * 2);
      const trimH = Math.min(cropH - trimY, maxY - minY + 1 + pad * 2);

      const outCanvas = document.createElement('canvas');
      outCanvas.width = trimW;
      outCanvas.height = trimH;
      const outCtx = outCanvas.getContext('2d');
      if (!outCtx) return workCanvas.toDataURL('image/png');
      outCtx.drawImage(workCanvas, trimX, trimY, trimW, trimH, 0, 0, trimW, trimH);

      return outCanvas.toDataURL('image/png');
    } catch {
      return null;
    }
  })();

  invoiceCenterLogoCache.set(key, task);
  return task;
}


