import QRCode from 'qrcode';
import { Bill, BillItem, Business, Language, Product, UpiSetting } from '../types/billing';
import { formatTimestamp } from './firebase';
import { resolveBusinessLogoUrl } from './seedData';
import {
  loadInvoiceCenterLogoDataUrl,
  resolveOwnerDisplay,
  resolveOwnerPhoneDisplay,
} from './brandWatermark';
import { buildUpiUri } from './upiAndExport';
import {
  formatAppDate,
  tr,
  translateBusinessName,
  translateCartProductName,
  translateCustomerName,
  translateFooterMessage,
  translatePaymentMethod,
  translateVariantLabel,
} from './i18n';

// Official ISO/IEC 15417 Code128 bar/space patterns (values 0..106)
const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export function encodeCode128BModules(text: string): number[] {
  const safe = (text || 'SLP-BILL').replace(/[^\x20-\x7E]/g, '').slice(0, 40) || 'SLP-BILL';
  const codes: number[] = [104]; // Start Code B
  let checksum = 104;

  for (let i = 0; i < safe.length; i++) {
    const val = safe.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop pattern

  const modules: number[] = [];
  for (const code of codes) {
    const pat = CODE128_PATTERNS[code];
    for (let j = 0; j < pat.length; j++) {
      modules.push(Number(pat[j]));
    }
  }
  return modules;
}

const BARCODE_DIGITS = '23456789';
const BARCODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const BARCODE_ALPHANUMERIC = `${BARCODE_DIGITS}${BARCODE_LETTERS}`;

function randomCryptoBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytes;
}

function buildSlpSegments(chars12: string[]): string {
  const joined = chars12.join('').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const seg1 = joined.slice(0, 8).padEnd(8, 'X');
  const seg2 = joined.slice(8, 12).padEnd(4, '9');
  return `SLP-${seg1}-${seg2}`;
}

/**
 * Generates a unique verification barcode formatted as SLP-XXXXXXXX-XXXX (e.g. SLP-W2TMKGYE-TDF6).
 * Combines shuffled digits and uppercase letters for clean Code 128 rendering and visual verification.
 */
export function generateUniqueMixedBarcode(): string {
  const bytes = randomCryptoBytes(16);
  const chars: string[] = [];
  // Guarantee at least 4 digits and 8 letters/alphanumerics, then shuffle with Fisher-Yates
  for (let i = 0; i < 4; i++) {
    chars.push(BARCODE_DIGITS[bytes[i] % BARCODE_DIGITS.length]);
  }
  for (let i = 4; i < 12; i++) {
    chars.push(
      i % 3 === 0
        ? BARCODE_ALPHANUMERIC[bytes[i] % BARCODE_ALPHANUMERIC.length]
        : BARCODE_LETTERS[bytes[i] % BARCODE_LETTERS.length]
    );
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = bytes[(i + 3) % bytes.length] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return buildSlpSegments(chars);
}

/**
 * Deterministic verification code formatted as SLP-XXXXXXXX-XXXX for records without stored verificationBarcode.
 */
export function deriveMixedVerificationCode(seed: string): string {
  const input = seed || 'VERIFIED-BILL';
  let h1 = 2166136261;
  let h2 = 3735928559;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ (c + i * 31), 2246822519) >>> 0;
  }
  const out: string[] = [];
  for (let i = 0; i < 12; i++) {
    h1 = (Math.imul(h1, 1664525) + 1013904223) >>> 0;
    h2 = (Math.imul(h2, 214013) + 2531011) >>> 0;
    if (i === 1 || i === 5 || i === 9 || i === 11) {
      out.push(BARCODE_DIGITS[(h1 >>> 16) % BARCODE_DIGITS.length]);
    } else {
      out.push(BARCODE_ALPHANUMERIC[(h2 >>> 16) % BARCODE_ALPHANUMERIC.length]);
    }
  }
  return buildSlpSegments(out);
}

export function normalizeSlpVerificationBarcode(raw?: string, fallbackSeed?: string): string {
  const trimmed = (raw || '').trim().toUpperCase();
  if (/^SLP-[A-Z0-9]{8}-[A-Z0-9]{4}$/.test(trimmed)) {
    return trimmed;
  }
  const stripped = trimmed.replace(/^SLP-?/, '').replace(/[^A-Z0-9]/g, '');
  if (stripped.length === 12) {
    return `SLP-${stripped.slice(0, 8)}-${stripped.slice(8, 12)}`;
  }
  return deriveMixedVerificationCode(trimmed || fallbackSeed || 'VERIFIED-BILL');
}

export function getBillVerificationBarcode(bill: {
  verificationBarcode?: string;
  publicToken?: string;
  id: string;
}): string {
  if (bill.verificationBarcode && bill.verificationBarcode.trim().length >= 6) {
    return normalizeSlpVerificationBarcode(bill.verificationBarcode, bill.publicToken || bill.id);
  }
  return deriveMixedVerificationCode(bill.publicToken || bill.id);
}

export function getPublicInvoiceVerificationBarcode(invoice: {
  verificationBarcode?: string;
  token: string;
}): string {
  if (invoice.verificationBarcode && invoice.verificationBarcode.trim().length >= 6) {
    return normalizeSlpVerificationBarcode(invoice.verificationBarcode, invoice.token);
  }
  return deriveMixedVerificationCode(invoice.token);
}

export function generateCode128Value(_seed?: string): string {
  return generateUniqueMixedBarcode();
}

export function drawCode128OnCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  targetWidth: number,
  barHeight: number
): void {
  const modules = encodeCode128BModules(text);
  const totalUnits = modules.reduce((a, b) => a + b, 0);
  const quietUnits = 10;
  const unitWidth = targetWidth / (totalUnits + quietUnits * 2);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, targetWidth, barHeight + 20);

  let cursor = x + quietUnits * unitWidth;
  ctx.fillStyle = '#000000';
  for (let i = 0; i < modules.length; i++) {
    const w = modules[i] * unitWidth;
    if (i % 2 === 0) {
      ctx.fillRect(Math.round(cursor), y + 2, Math.max(1, Math.round(w)), barHeight);
    }
    cursor += w;
  }

  ctx.fillStyle = '#0F172A';
  ctx.font = '600 12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(text, x + targetWidth / 2, y + barHeight + 16);
  ctx.textAlign = 'left';
}

export function generateCode128SvgDataUrl(text: string): string {
  const modules = encodeCode128BModules(text);
  const totalUnits = modules.reduce((a, b) => a + b, 0);
  const quiet = 10;
  const barHeight = 46;
  const width = totalUnits * 2 + quiet * 4;
  let cursor = quiet * 2;
  const rects: string[] = [];

  for (let i = 0; i < modules.length; i++) {
    const w = modules[i] * 2;
    if (i % 2 === 0) {
      rects.push(`<rect x="${cursor}" y="4" width="${w}" height="${barHeight}" fill="#000000"/>`);
    }
    cursor += w;
  }

  const safeLabel = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 70" width="${width}" height="70" shape-rendering="crispEdges">
    <rect width="${width}" height="70" rx="6" fill="#FFFFFF"/>
    ${rects.join('')}
    <text x="${width / 2}" y="64" font-family="monospace" font-size="11" font-weight="700" fill="#0F172A" text-anchor="middle">${safeLabel}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function downloadCode128Png(text: string, filename?: string): void {
  const safeValue = (text || 'SLP-CODE128').trim() || 'SLP-CODE128';
  const canvas = document.createElement('canvas');
  canvas.width = 460;
  canvas.height = 110;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawCode128OnCanvas(ctx, safeValue, 20, 12, 420, 68);
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = filename || `${safeValue.replace(/[^a-zA-Z0-9_-]/g, '_')}_Code128.png`;
  a.click();
}

async function loadImageSafe(src?: string): Promise<HTMLImageElement | null> {
  if (!src) return null;
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function formatRs(amount: number): string {
  return `Rs. ${Number(amount || 0).toFixed(2)}`;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawCurvedArcText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  radius: number,
  position: 'top' | 'bottom',
  anglePerChar: number
): void {
  const chars = Array.from(text);
  if (chars.length === 0) return;
  const totalSpan = anglePerChar * (chars.length - 1);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (position === 'top') {
      const theta = -Math.PI / 2 - totalSpan / 2 + i * anglePerChar;
      ctx.save();
      ctx.translate(cx + Math.cos(theta) * radius, cy + Math.sin(theta) * radius);
      ctx.rotate(theta + Math.PI / 2);
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    } else {
      const theta = Math.PI / 2 + totalSpan / 2 - i * anglePerChar;
      ctx.save();
      ctx.translate(cx + Math.cos(theta) * radius, cy + Math.sin(theta) * radius);
      ctx.rotate(theta - Math.PI / 2);
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawSlpnscwAmountPaidStamp(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  params: {
    amountText: string;
    methodText: string;
    dateText: string;
    language: Language;
  }
): void {
  const { amountText, methodText, dateText, language } = params;
  const ink = '#15803D';
  const deepInk = '#14532D';

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.19); // Authentic ~-11 degree hand-stamped tilt

  // Subtle translucent ink tint inside the seal
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(21, 128, 61, 0.055)';
  ctx.fill();

  // Outer heavy rubber stamp ring
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(21, 128, 61, 0.92)';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Concentric inner thin ring
  ctx.beginPath();
  ctx.arc(0, 0, radius - 10, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(21, 128, 61, 0.84)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Inner dashed security ring
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.62, 0, Math.PI * 2);
  ctx.setLineDash([4.5, 4.5]);
  ctx.strokeStyle = 'rgba(21, 128, 61, 0.68)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();

  // Curved top company short stamp name: ★ SLPNSCW ★
  ctx.fillStyle = 'rgba(21, 128, 61, 0.96)';
  ctx.font = '900 22px "Plus Jakarta Sans", sans-serif';
  drawCurvedArcText(ctx, '★ SLPNSCW ★', 0, 0, radius - 26, 'top', 0.19);

  // Curved bottom official seal text
  ctx.fillStyle = 'rgba(22, 101, 52, 0.88)';
  ctx.font = '800 13px "Plus Jakarta Sans", sans-serif';
  drawCurvedArcText(ctx, '• OFFICIAL SEAL •', 0, 0, radius - 22, 'bottom', 0.12);

  // Verification checkmark medallion above ribbon
  const chkY = -radius * 0.41;
  ctx.beginPath();
  ctx.arc(0, chkY, 13, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(21, 128, 61, 0.14)';
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-6, chkY + 0.5);
  ctx.lineTo(-1.5, chkY + 5);
  ctx.lineTo(7, chkY - 4.5);
  ctx.stroke();

  // Center horizontal stamp ribbon bar
  const ribW = radius * 2.04;
  const ribH = 52;
  const ribX = -ribW / 2;
  const ribY = -ribH / 2;
  drawRoundedRectPath(ctx, ribX, ribY, ribW, ribH, 9);
  ctx.fillStyle = 'rgba(245, 251, 246, 0.95)';
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4;
  ctx.stroke();

  drawRoundedRectPath(ctx, ribX + 5, ribY + 5, ribW - 10, ribH - 10, 5);
  ctx.strokeStyle = 'rgba(21, 128, 61, 0.72)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Bold AMOUNT PAID ribbon headline
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = deepInk;
  ctx.font =
    language === 'te'
      ? '900 22px "Noto Sans Telugu", "Plus Jakarta Sans", sans-serif'
      : '900 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(tr(language, 'AMOUNT PAID', 'చెల్లించబడింది'), 0, 1);

  // Paid amount + payment method/date below ribbon
  ctx.fillStyle = deepInk;
  ctx.font = '800 18px "Plus Jakarta Sans", monospace';
  ctx.fillText(amountText, 0, 44);

  const subMeta = [methodText, dateText].filter(Boolean).join(' · ').slice(0, 26);
  if (subMeta) {
    ctx.fillStyle = 'rgba(22, 101, 52, 0.88)';
    ctx.font = '700 11.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(subMeta, 0, 64);
  }

  ctx.restore();
}

export async function generateShareableBillImage(params: {
  bill: Bill;
  items: BillItem[];
  business: Business;
  upi?: UpiSetting | null;
  productImagesMap?: Map<string, string>;
  products?: Product[];
  language?: Language;
  footerMessage?: string;
}): Promise<{ blob: Blob; dataUrl: string; file: File }> {
  const { bill, items, business, upi, products = [], language = 'en', footerMessage } = params;

  // Standard A4 portrait aspect ratio (1050 x 1485), expanding only if bill has many items
  const width = 1050;
  const headerH = 264;
  const rowH = 62;
  const displayRows = items.length;
  const extraChargeLines =
    (bill.discountAmount > 0 ? 1 : 0) +
    ((bill.labourCharge || 0) > 0 ? 1 : 0) +
    ((bill.autoCharge || 0) > 0 ? 1 : 0);
  const tableBlockH = 62 + displayRows * rowH;
  const computedH = headerH + 170 + tableBlockH + 490 + extraChargeLines * 36 + 175;
  const totalHeight = Math.max(1485, computedH);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const isDue = bill.pendingBalance > 0 && bill.billStatus === 'active';
  const resolvedLogoSrc = resolveBusinessLogoUrl(business.logoUrl, language);
  const ownerName = resolveOwnerDisplay(business.proprietor, language);
  const ownerPhone = resolveOwnerPhoneDisplay(business.phone);

  // Load company logo (for top-left badge & box-free middle watermark) + UPI QR in parallel
  const qrPromise: Promise<HTMLImageElement | null> =
    isDue && upi?.upiId
      ? (async () => {
          const uri = buildUpiUri({
            upiId: upi.upiId,
            payeeName: upi.accountHolderName || business.name,
            amount: bill.pendingBalance,
            billNumber: bill.billNumber,
          });
          const qrUrl =
            upi.activeMode === 'uploaded' && upi.uploadedQrDataUrl
              ? upi.uploadedQrDataUrl
              : await QRCode.toDataURL(uri, {
                  width: 260,
                  margin: 1,
                  color: { dark: '#0B1F3A', light: '#FFFFFF' },
                });
          return loadImageSafe(qrUrl);
        })()
      : Promise.resolve(null);

  const [logoImg, wmLogoDataUrl, qrImg] = await Promise.all([
    loadImageSafe(resolvedLogoSrc),
    loadInvoiceCenterLogoDataUrl(0.62),
    qrPromise,
  ]);
  const wmLogoImg = wmLogoDataUrl ? await loadImageSafe(wmLogoDataUrl) : null;

  // =========================================================================
  // 1. WARM IVORY-CREAM A4 PAPER BODY GRADIENT
  // =========================================================================
  const bodyGrad = ctx.createLinearGradient(0, headerH, 0, totalHeight);
  bodyGrad.addColorStop(0, '#FCFBF8');
  bodyGrad.addColorStop(0.55, '#FAF5E9');
  bodyGrad.addColorStop(1, '#F5EBDA');
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(0, 0, width, totalHeight);

  // =========================================================================
  // 2. GEOMETRIC HEADER BANNER (Navy + Coral + Teal + Marigold Diagonal Split)
  // =========================================================================
  // Base marigold-orange right side
  ctx.fillStyle = '#EB9B45';
  ctx.fillRect(0, 0, width, headerH);

  // Coral-terracotta upper-center wedge
  ctx.fillStyle = '#DF6448';
  ctx.beginPath();
  ctx.moveTo(575, 0);
  ctx.lineTo(845, 0);
  ctx.lineTo(685, headerH);
  ctx.lineTo(520, headerH);
  ctx.closePath();
  ctx.fill();

  // Deep navy left dominant polygon
  ctx.fillStyle = '#133457';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(612, 0);
  ctx.lineTo(725, 166);
  ctx.lineTo(646, headerH);
  ctx.lineTo(0, headerH);
  ctx.closePath();
  ctx.fill();

  // Teal diagonal accent ribbon hugging the navy edge
  ctx.fillStyle = '#25918C';
  ctx.beginPath();
  ctx.moveTo(718, 154);
  ctx.lineTo(735, 174);
  ctx.lineTo(670, headerH);
  ctx.lineTo(646, headerH);
  ctx.closePath();
  ctx.fill();

  // Thin multi-color bottom accent strip under header
  const stripY = headerH;
  const stripH = 10;
  ctx.fillStyle = '#228B86';
  ctx.fillRect(0, stripY, 646, stripH);
  ctx.fillStyle = '#DF6448';
  ctx.fillRect(646, stripY, 175, stripH);
  ctx.fillStyle = '#EB9B45';
  ctx.fillRect(821, stripY, width - 821, stripH);

  // =========================================================================
  // 3. TOP-LEFT COMPANY LOGO MEDALLION (Replaces Home/Arch Icon as Requested)
  // =========================================================================
  const logoCx = 128;
  const logoCy = 134;
  const logoR = 76;
  ctx.save();
  // Soft warm gold glow ring
  ctx.shadowColor = 'rgba(0,0,0,0.28)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  ctx.beginPath();
  ctx.arc(logoCx, logoCy, logoR + 4, 0, Math.PI * 2);
  ctx.fillStyle = '#E8BE68';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(logoCx, logoCy, logoR, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(logoCx - logoR, logoCy - logoR, logoR * 2, logoR * 2);
  if (logoImg) {
    const pad = 5;
    ctx.drawImage(logoImg, logoCx - logoR + pad, logoCy - logoR + pad, (logoR - pad) * 2, (logoR - pad) * 2);
  }
  ctx.restore();

  // =========================================================================
  // 4. BRAND TITLE + DUAL-TONE PROP / PHONE STRIP
  // =========================================================================
  const titleX = 228;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  if (language === 'te') {
    const bizTe = translateBusinessName(business.name, 'te');
    ctx.font = '800 30px "Noto Sans Telugu", sans-serif';
    ctx.fillText(bizTe.slice(0, 26), titleX, 98);
    if (bizTe.length > 26) {
      ctx.fillText(bizTe.slice(26, 54).trim(), titleX, 138);
    }
  } else {
    ctx.font = '800 33px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('SRI LAKSHMI PENCHILA', titleX, 92);
    ctx.fillText('NARASIMHA SWAMY', titleX, 132);
    ctx.fillText('CEMENT WORK', titleX, 172);
  }

  // Split Teal / White Proprietor & Phone Bar
  const pillX = titleX;
  const pillY = 188;
  const pillH = 34;
  const leftPillW = 206;
  const rightPillW = 168;

  ctx.save();
  drawRoundedRectPath(ctx, pillX, pillY, leftPillW + rightPillW, pillH, 9);
  ctx.clip();
  ctx.fillStyle = '#25918C';
  ctx.fillRect(pillX, pillY, leftPillW, pillH);
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.moveTo(pillX + leftPillW - 10, pillY + pillH);
  ctx.lineTo(pillX + leftPillW + 8, pillY);
  ctx.lineTo(pillX + leftPillW + rightPillW, pillY);
  ctx.lineTo(pillX + leftPillW + rightPillW, pillY + pillH);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 15.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${tr(language, 'Prop:', 'యజమాని:')} ${ownerName}`.slice(0, 24), pillX + 12, pillY + pillH / 2 + 1);

  ctx.fillStyle = '#133457';
  ctx.font = '700 15.5px "Plus Jakarta Sans", monospace';
  ctx.fillText(`${tr(language, 'Ph:', 'ఫోన్:')} ${ownerPhone}`.slice(0, 18), pillX + leftPillW + 10, pillY + pillH / 2 + 1);

  // =========================================================================
  // 5. TOP-RIGHT FLOATING INVOICE CARD WITH GOLDEN RIBBON
  // =========================================================================
  const cardX = 744;
  const cardY = 48;
  const cardW = 248;
  const cardH = 188;

  ctx.save();
  ctx.shadowColor = 'rgba(19, 52, 87, 0.22)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 10;
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  // Top-right dark navy tab corner inside invoice card
  ctx.save();
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 18);
  ctx.clip();
  ctx.fillStyle = '#133457';
  ctx.beginPath();
  ctx.moveTo(cardX + 132, cardY);
  ctx.lineTo(cardX + cardW, cardY);
  ctx.lineTo(cardX + cardW, cardY + 42);
  ctx.lineTo(cardX + 112, cardY + 42);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Angled golden-yellow INVOICE ribbon sticking left of card
  ctx.fillStyle = '#F2C95B';
  ctx.beginPath();
  ctx.moveTo(cardX - 18, cardY + 18);
  ctx.lineTo(cardX + 190, cardY + 18);
  ctx.lineTo(cardX + 170, cardY + 62);
  ctx.lineTo(cardX - 18, cardY + 62);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#133457';
  ctx.font = '800 25px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(tr(language, 'INVOICE', 'ఇన్వాయిస్'), cardX + 16, cardY + 41);

  // Bill # and Date
  ctx.fillStyle = '#1E293B';
  ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${tr(language, 'Bill #:', 'బిల్ #:')} `, cardX + 20, cardY + 90);
  const billPrefixW = ctx.measureText(`${tr(language, 'Bill #:', 'బిల్ #:')} `).width;
  ctx.font = '800 18px "Plus Jakarta Sans", monospace';
  ctx.fillText(bill.billNumber, cardX + 20 + billPrefixW, cardY + 90);

  const dateText = formatAppDate(formatTimestamp(bill.createdAt), language, false);
  ctx.font = '500 16.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText(`${tr(language, 'Date:', 'తేదీ:')} ${dateText}`, cardX + 20, cardY + 116);

  // Due / Paid Status Pill inside top-right card
  const badgeX = cardX + 18;
  const badgeY = cardY + 136;
  const badgeW = cardW - 36;
  const badgeH = 38;
  drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 11);
  ctx.fillStyle = isDue ? '#E0654A' : '#16A34A';
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = '800 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    isDue
      ? `${tr(language, 'DUE:', 'బాకీ:')} ${formatRs(bill.pendingBalance)}`
      : tr(language, 'AMOUNT PAID', 'చెల్లించబడింది'),
    badgeX + badgeW / 2,
    badgeY + badgeH / 2 + 1
  );
  ctx.textAlign = 'left';

  // =========================================================================
  // 6. CUSTOMER CARD (White rounded card with teal-to-coral gradient border)
  // =========================================================================
  const marginX = 62;
  const contentW = width - marginX * 2;
  let y = headerH + 46;
  const custBoxH = bill.customerMobile || bill.customerAddress ? 104 : 88;

  const custBorderGrad = ctx.createLinearGradient(marginX, y, marginX + contentW, y);
  custBorderGrad.addColorStop(0, '#25918C');
  custBorderGrad.addColorStop(0.55, '#4A828F');
  custBorderGrad.addColorStop(1, '#DF6448');

  ctx.save();
  ctx.shadowColor = 'rgba(19, 52, 87, 0.08)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  drawRoundedRectPath(ctx, marginX, y, contentW, custBoxH, 16);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  drawRoundedRectPath(ctx, marginX, y, contentW, custBoxH, 16);
  ctx.strokeStyle = custBorderGrad;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Top-right mini teal + coral accent bars on customer card
  ctx.save();
  drawRoundedRectPath(ctx, marginX, y, contentW, custBoxH, 16);
  ctx.clip();
  ctx.fillStyle = '#25918C';
  ctx.beginPath();
  ctx.moveTo(marginX + contentW - 310, y);
  ctx.lineTo(marginX + contentW - 150, y);
  ctx.lineTo(marginX + contentW - 160, y + 11);
  ctx.lineTo(marginX + contentW - 300, y + 11);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#DF6448';
  ctx.fillRect(marginX + contentW - 150, y, 150, 11);
  ctx.restore();

  // Customer Avatar Icon
  const avX = marginX + 44;
  const avY = y + custBoxH / 2;
  ctx.fillStyle = '#E8B088';
  ctx.beginPath();
  ctx.arc(avX, avY - 12, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#133457';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(avX - 20, avY + 20);
  ctx.quadraticCurveTo(avX - 20, avY + 1, avX, avY + 1);
  ctx.quadraticCurveTo(avX + 20, avY + 1, avX + 20, avY + 20);
  ctx.closePath();
  ctx.fillStyle = '#DF6448';
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#25918C';
  ctx.fillRect(avX - 22, avY, 22, 24);
  ctx.restore();
  ctx.strokeStyle = '#133457';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Customer Details Text
  const custTextX = marginX + 84;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#133457';
  ctx.font = '800 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(tr(language, 'CUSTOMER:', 'కస్టమర్:'), custTextX, y + 29);

  ctx.fillStyle = '#111827';
  ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(translateCustomerName(bill.customerName, language).slice(0, 44), custTextX, y + 58);

  const custMeta = [
    bill.customerMobile ? `${tr(language, 'Mob:', 'మొబైల్:')} ${bill.customerMobile}` : '',
    bill.customerAddress || '',
  ]
    .filter(Boolean)
    .join('  ·  ');
  if (custMeta) {
    ctx.fillStyle = '#475569';
    ctx.font = '500 14.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(custMeta.slice(0, 68), custTextX, y + 84);
  }

  // =========================================================================
  // 7. ITEMS TABLE (Navy-to-Teal Gradient Header + Alternating Ice-Blue Rows)
  // =========================================================================
  y += custBoxH + 34;
  const colSnoW = 92;
  const colQtyW = 104;
  const colRateW = 172;
  const colTotW = 186;
  const colDescW = contentW - colSnoW - colQtyW - colRateW - colTotW;

  const colX1 = marginX + colSnoW;
  const colX2 = colX1 + colDescW;
  const colX3 = colX2 + colQtyW;
  const colX4 = colX3 + colRateW;
  const tableHeaderH = 56;
  const tableTotalH = tableHeaderH + displayRows * rowH;

  ctx.save();
  drawRoundedRectPath(ctx, marginX, y, contentW, tableTotalH, 14);
  ctx.clip();

  // Table header gradient
  const thGrad = ctx.createLinearGradient(marginX, y, marginX + contentW, y);
  thGrad.addColorStop(0, '#133457');
  thGrad.addColorStop(0.55, '#1D6172');
  thGrad.addColorStop(1, '#258784');
  ctx.fillStyle = thGrad;
  ctx.fillRect(marginX, y, contentW, tableHeaderH);

  // Header labels
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 19px "Plus Jakarta Sans", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(tr(language, 'S.No.', 'క్రమ.'), marginX + colSnoW / 2, y + tableHeaderH / 2 + 1);
  ctx.textAlign = 'left';
  ctx.fillText(tr(language, 'Item Description', 'వస్తువు వివరాలు'), colX1 + 18, y + tableHeaderH / 2 + 1);
  ctx.textAlign = 'center';
  ctx.fillText(tr(language, 'Qty', 'పరిమాణం'), colX2 + colQtyW / 2, y + tableHeaderH / 2 + 1);
  ctx.fillText(tr(language, 'Rate', 'ధర'), colX3 + colRateW / 2, y + tableHeaderH / 2 + 1);
  ctx.fillText(tr(language, 'Total Amount', 'మొత్తం'), colX4 + colTotW / 2, y + tableHeaderH / 2 + 1);

  // Header subtle vertical dividers
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1.2;
  for (const cxPos of [colX1, colX2, colX3, colX4]) {
    ctx.beginPath();
    ctx.moveTo(cxPos, y);
    ctx.lineTo(cxPos, y + tableHeaderH);
    ctx.stroke();
  }

  // Table Rows (only actual items in cart — zero extra blank rows)
  let rowTop = y + tableHeaderH;
  for (let i = 0; i < displayRows; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#EDF4F7';
    ctx.fillRect(marginX, rowTop, contentW, rowH);

    // Row horizontal divider
    ctx.strokeStyle = '#C6D7DE';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(marginX, rowTop);
    ctx.lineTo(marginX + contentW, rowTop);
    ctx.stroke();

    // Vertical dividers
    for (const cxPos of [colX1, colX2, colX3, colX4]) {
      ctx.beginPath();
      ctx.moveTo(cxPos, rowTop);
      ctx.lineTo(cxPos, rowTop + rowH);
      ctx.stroke();
    }

    const item = items[i];
    if (item) {
      const itemName = translateCartProductName(item.productName, item.productId, products, language);
      const varLabel = translateVariantLabel(item.variantLabel, language);
      const desc = varLabel ? `${itemName} (${varLabel})` : itemName;
      const midY = rowTop + rowH / 2 + 1;

      ctx.fillStyle = '#0F172A';
      ctx.font = '600 19px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1).padStart(2, '0'), marginX + colSnoW / 2, midY);

      ctx.textAlign = 'left';
      ctx.fillText(desc.slice(0, 34), colX1 + 18, midY);

      ctx.textAlign = 'center';
      ctx.fillText(String(item.quantity), colX2 + colQtyW / 2, midY);
      ctx.fillText(formatRs(item.unitPrice), colX3 + colRateW / 2, midY);
      ctx.font = '700 19px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(formatRs(item.lineTotal), colX4 + colTotW / 2, midY);
    }

    rowTop += rowH;
  }
  ctx.restore();

  // Outer table rounded border
  drawRoundedRectPath(ctx, marginX, y, contentW, tableTotalH, 14);
  ctx.strokeStyle = '#9BB5BE';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // =========================================================================
  // 8. MIDDLE INVOICE BACKGROUND LOGO WATERMARK (Centered Golden Narasimha Arch)
  // =========================================================================
  const lowerStartY = y + tableTotalH + 28;
  const footerH = 112;
  const footerY = totalHeight - footerH;
  const barcodePillH = 92;
  const barcodePillY = footerY - 52;

  if (wmLogoImg) {
    const aspect = wmLogoImg.naturalHeight / Math.max(1, wmLogoImg.naturalWidth);
    const wmW = 470;
    const wmH = Math.round(wmW * aspect);
    const wmX = Math.round(width / 2 - wmW / 2);
    // Vertically centered in the middle of the invoice body between header and footer
    const idealCenterY = Math.round((headerH + barcodePillY) / 2) + 26;
    const wmY = Math.round(
      Math.max(headerH + 40, Math.min(barcodePillY - wmH - 16, idealCenterY - wmH / 2))
    );
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(wmLogoImg, wmX, wmY, wmW, wmH);
    ctx.restore();
  }

  // =========================================================================
  // 9. RIGHT SIDE COLOR-CODED TOTALS STACK
  // =========================================================================
  const totW = 414;
  const totX = marginX + contentW - totW;
  let totY = lowerStartY;

  // Optional clean breakdown lines above Grand Total (Discount, Labour, Auto)
  if (extraChargeLines > 0) {
    ctx.textBaseline = 'middle';
    ctx.font = '600 16px "Plus Jakarta Sans", sans-serif';
    if (bill.discountAmount > 0) {
      ctx.fillStyle = '#15803D';
      ctx.textAlign = 'left';
      ctx.fillText(tr(language, 'Discount:', 'తగ్గింపు:'), totX + 18, totY + 14);
      ctx.textAlign = 'right';
      ctx.fillText(`-${formatRs(bill.discountAmount)}`, totX + totW - 18, totY + 14);
      totY += 32;
    }
    if ((bill.labourCharge || 0) > 0) {
      ctx.fillStyle = '#334155';
      ctx.textAlign = 'left';
      ctx.fillText(tr(language, 'Labour Charges:', 'లేబర్ ఛార్జీలు:'), totX + 18, totY + 14);
      ctx.textAlign = 'right';
      ctx.fillText(`+${formatRs(bill.labourCharge || 0)}`, totX + totW - 18, totY + 14);
      totY += 32;
    }
    if ((bill.autoCharge || 0) > 0) {
      ctx.fillStyle = '#334155';
      ctx.textAlign = 'left';
      ctx.fillText(tr(language, 'Auto Charges:', 'ఆటో ఛార్జీలు:'), totX + 18, totY + 14);
      ctx.textAlign = 'right';
      ctx.fillText(`+${formatRs(bill.autoCharge || 0)}`, totX + totW - 18, totY + 14);
      totY += 32;
    }
    totY += 6;
  }

  const barH = 56;
  const barGap = 16;

  // 9A. Grand Total Bar (Warm Gold)
  const grandGrad = ctx.createLinearGradient(totX, totY, totX + totW, totY);
  grandGrad.addColorStop(0, '#F7D27B');
  grandGrad.addColorStop(1, '#F3B64B');
  drawRoundedRectPath(ctx, totX, totY, totW, barH, 13);
  ctx.fillStyle = grandGrad;
  ctx.fill();
  ctx.strokeStyle = '#D99A34';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#133457';
  ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(tr(language, 'Grand Total:', 'మొత్తం విలువ:'), totX + 20, totY + barH / 2 + 1);
  ctx.textAlign = 'right';
  ctx.fillText(formatRs(bill.grandTotal), totX + totW - 20, totY + barH / 2 + 1);

  // 9B. Paid Amount Bar (Soft Mint Green with Check Icon)
  totY += barH + barGap;
  drawRoundedRectPath(ctx, totX, totY, totW, barH, 13);
  ctx.fillStyle = '#D8F2E5';
  ctx.fill();
  ctx.strokeStyle = '#2A9577';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Green checkmark circle
  const chkCx = totX + 34;
  const chkCy = totY + barH / 2;
  ctx.beginPath();
  ctx.arc(chkCx, chkCy, 13, 0, Math.PI * 2);
  ctx.fillStyle = '#248E72';
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(chkCx - 5.5, chkCy + 0.5);
  ctx.lineTo(chkCx - 1.5, chkCy + 4.5);
  ctx.lineTo(chkCx + 6, chkCy - 4);
  ctx.stroke();

  ctx.fillStyle = '#133457';
  ctx.font = '600 21px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(tr(language, 'Paid Amount:', 'చెల్లించినది:'), totX + 58, totY + barH / 2 + 1);
  ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(formatRs(bill.amountPaid), totX + totW - 20, totY + barH / 2 + 1);

  // 9C. Balance Due Bar (Terracotta-Coral if due, Emerald if settled)
  totY += barH + barGap;
  drawRoundedRectPath(ctx, totX, totY, totW, barH, 13);
  ctx.fillStyle = isDue ? '#E26A4E' : '#16A34A';
  ctx.fill();
  ctx.strokeStyle = isDue ? '#C85237' : '#15803D';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(tr(language, 'Balance Due:', 'బాకీ మొత్తం:'), totX + 20, totY + barH / 2 + 1);
  ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(
    isDue
      ? `${tr(language, 'DUE', 'బాకీ')} ${formatRs(bill.pendingBalance)}`
      : `${tr(language, 'PAID', 'చెల్లించబడింది')} ${formatRs(0)}`,
    totX + totW - 20,
    totY + barH / 2 + 1
  );
  ctx.textAlign = 'left';

  // =========================================================================
  // 10. BOTTOM-LEFT FLOATING UPI QR CARD (IF DUE) OR OFFICIAL SLPNSCW PAID STAMP
  // =========================================================================
  const qrCardX = marginX;
  const qrCardW = 266;
  const qrCardH = 352;
  const qrCardY = Math.min(barcodePillY - qrCardH - 22, Math.max(lowerStartY + 110, barcodePillY - qrCardH - 28));

  if (isDue && qrImg) {
    const qrBorderGrad = ctx.createLinearGradient(qrCardX, qrCardY, qrCardX + qrCardW, qrCardY + qrCardH);
    qrBorderGrad.addColorStop(0, '#27908B');
    qrBorderGrad.addColorStop(0.55, '#DF764A');
    qrBorderGrad.addColorStop(1, '#EC9C48');

    ctx.save();
    ctx.shadowColor = 'rgba(19, 52, 87, 0.14)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;
    drawRoundedRectPath(ctx, qrCardX, qrCardY, qrCardW, qrCardH, 20);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();

    drawRoundedRectPath(ctx, qrCardX, qrCardY, qrCardW, qrCardH, 20);
    ctx.strokeStyle = qrBorderGrad;
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // Mini QR icon + Scan QR to Pay Due header
    ctx.strokeStyle = '#133457';
    ctx.lineWidth = 2;
    ctx.strokeRect(qrCardX + 24, qrCardY + 28, 12, 12);
    ctx.strokeRect(qrCardX + 42, qrCardY + 28, 12, 12);
    ctx.strokeRect(qrCardX + 24, qrCardY + 46, 12, 12);
    ctx.fillStyle = '#133457';
    ctx.fillRect(qrCardX + 43, qrCardY + 47, 10, 10);

    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#133457';
    ctx.font = '600 15.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(tr(language, 'Scan QR to Pay Due:', 'బాకీకి QR స్కాన్ చేయండి:'), qrCardX + 68, qrCardY + 34);
    ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(formatRs(bill.pendingBalance), qrCardX + 68, qrCardY + 60);

    // QR Code framed with 4 decorative L-brackets (teal + coral)
    const qrBoxSize = 182;
    const qrDrawX = qrCardX + (qrCardW - qrBoxSize) / 2;
    const qrDrawY = qrCardY + 96;
    ctx.drawImage(qrImg, qrDrawX, qrDrawY, qrBoxSize, qrBoxSize);

    const brPad = 12;
    const brLen = 34;
    const bx1 = qrDrawX - brPad;
    const by1 = qrDrawY - brPad;
    const bx2 = qrDrawX + qrBoxSize + brPad;
    const by2 = qrDrawY + qrBoxSize + brPad;

    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Top-left teal
    ctx.strokeStyle = '#25918C';
    ctx.beginPath();
    ctx.moveTo(bx1, by1 + brLen);
    ctx.lineTo(bx1, by1);
    ctx.lineTo(bx1 + brLen, by1);
    ctx.stroke();
    // Top-right coral
    ctx.strokeStyle = '#E0654A';
    ctx.beginPath();
    ctx.moveTo(bx2 - brLen, by1);
    ctx.lineTo(bx2, by1);
    ctx.lineTo(bx2, by1 + brLen);
    ctx.stroke();
    // Bottom-left coral
    ctx.strokeStyle = '#E0654A';
    ctx.beginPath();
    ctx.moveTo(bx1, by2 - brLen);
    ctx.lineTo(bx1, by2);
    ctx.lineTo(bx1 + brLen, by2);
    ctx.stroke();
    // Bottom-right teal
    ctx.strokeStyle = '#25918C';
    ctx.beginPath();
    ctx.moveTo(bx2 - brLen, by2);
    ctx.lineTo(bx2, by2);
    ctx.lineTo(bx2, by2 - brLen);
    ctx.stroke();

    // Bottom "Scan & Pay via UPI▸" label
    ctx.textAlign = 'center';
    ctx.fillStyle = '#334155';
    ctx.font = '600 15.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(tr(language, 'Scan & Pay via  UPI ▸', 'UPI ద్వారా స్కాన్ & చెల్లించండి ▸'), qrCardX + qrCardW / 2, qrCardY + qrCardH - 28);
    ctx.textAlign = 'left';
  } else {
    // Official SLPNSCW circular rubber stamp directly stamped in the bottom-left paid area
    const stampCx = qrCardX + qrCardW / 2 + 6;
    const stampCy = qrCardY + qrCardH / 2 + 12;
    drawSlpnscwAmountPaidStamp(ctx, stampCx, stampCy, 118, {
      amountText: formatRs(bill.amountPaid || bill.grandTotal),
      methodText: translatePaymentMethod(bill.paymentMethod, language),
      dateText,
      language,
    });
  }

  // =========================================================================
  // 11. BOTTOM DEEP NAVY FOOTER + MULTI-COLOR TOP ACCENT + OVERLAPPING BARCODE
  // =========================================================================
  ctx.fillStyle = '#133457';
  ctx.fillRect(0, footerY, width, footerH);

  // Top multi-color accent stripe along footer edge
  ctx.fillStyle = '#25918C';
  ctx.fillRect(0, footerY, 225, 9);
  ctx.fillStyle = '#EB9B45';
  ctx.fillRect(225, footerY, 560, 9);
  ctx.fillStyle = '#DF6448';
  ctx.fillRect(785, footerY, width - 785, 9);

  // Centered white overlapping Barcode Pill
  const verificationCode = getBillVerificationBarcode(bill);
  const pillBarW = 396;
  const pillBarX = Math.round((width - pillBarW) / 2);
  ctx.save();
  ctx.shadowColor = 'rgba(19, 52, 87, 0.2)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  drawRoundedRectPath(ctx, pillBarX, barcodePillY, pillBarW, barcodePillH, 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  drawCode128OnCanvas(ctx, verificationCode, pillBarX + 20, barcodePillY + 12, pillBarW - 40, 50);

  // Footer centered text + geometric accents
  const footTextY = footerY + footerH - 36;
  const footMsg = translateFooterMessage(footerMessage, language).replace(/!+$/, '').toUpperCase();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(footMsg.slice(0, 44), width / 2, footTextY);

  // Decorative left geometric triangle + right mini cement brick stack beside footer text
  const textW = Math.min(430, ctx.measureText(footMsg.slice(0, 44)).width);
  const leftDecoX = width / 2 - textW / 2 - 48;
  ctx.fillStyle = '#25918C';
  ctx.beginPath();
  ctx.moveTo(leftDecoX, footTextY + 10);
  ctx.lineTo(leftDecoX + 14, footTextY - 12);
  ctx.lineTo(leftDecoX + 28, footTextY + 10);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#EB9B45';
  ctx.beginPath();
  ctx.moveTo(leftDecoX + 10, footTextY + 10);
  ctx.lineTo(leftDecoX + 24, footTextY - 12);
  ctx.lineTo(leftDecoX + 34, footTextY + 10);
  ctx.closePath();
  ctx.fill();

  const rightDecoX = width / 2 + textW / 2 + 16;
  const bricks = [
    { x: 0, y: 2, c: '#EB9B45' },
    { x: 16, y: 2, c: '#DF6448' },
    { x: 32, y: 2, c: '#25918C' },
    { x: 8, y: -8, c: '#DF6448' },
    { x: 24, y: -8, c: '#EB9B45' },
    { x: 16, y: -18, c: '#25918C' },
  ];
  for (const b of bricks) {
    ctx.fillStyle = b.c;
    ctx.fillRect(rightDecoX + b.x, footTextY + b.y, 14, 8);
  }
  ctx.textAlign = 'left';

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to render bill PNG image.'))), 'image/png');
  });
  const dataUrl = canvas.toDataURL('image/png');
  const file = new File([blob], `${bill.billNumber}_Bill.png`, { type: 'image/png' });
  return { blob, dataUrl, file };
}

