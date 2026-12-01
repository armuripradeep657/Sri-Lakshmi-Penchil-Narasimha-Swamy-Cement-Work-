import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  Camera,
  CheckCircle2,
  Clock,
  FlipHorizontal,
  Image as ImageIcon,
  Layers,
  Loader2,
  PackageCheck,
  RefreshCw,
  ScanLine,
  Send,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { formatTimestamp } from '../lib/firebase';
import { formatAppDate, tr, translateProductName } from '../lib/i18n';
import { ApprovalRequest, Language, Product } from '../types/billing';

export interface CountedItemGroup {
  label: string;
  count: number;
  matchedProductId: string;
  confidence: 'high' | 'medium' | 'low';
  notes: string;
}

export interface ItemCountResult {
  totalCount: number;
  confidence: 'high' | 'medium' | 'low';
  summary: string;
  items: CountedItemGroup[];
}

export interface ProductItemCounterProps {
  mode: 'admin' | 'staff' | 'customer';
  language: Language;
  products?: Product[];
  publicInvoiceToken?: string;
  pendingStockRequests?: ApprovalRequest[];
  myRecentStockRequests?: ApprovalRequest[];
  onAdminUpdateStock?: (
    productId: string,
    quantityChange: number,
    type: 'restock' | 'adjustment' | 'return',
    note: string
  ) => Promise<void>;
  onStaffRequestApproval?: (params: {
    productId: string;
    countedItems: number;
    mode: 'set' | 'add';
    countSummary?: string;
    reason?: string;
  }) => Promise<string>;
  onAdminReviewRequest?: (params: {
    requestId: string;
    decision: 'approved' | 'rejected';
  }) => Promise<void>;
}

async function compressPhotoForCount(source: File | string): Promise<string> {
  const dataUrl =
    typeof source === 'string'
      ? source
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed to read image file.'));
          reader.readAsDataURL(source);
        });

  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1400;
      let width = img.width || 1000;
      let height = img.height || 1000;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('Could not decode selected photo.'));
    img.src = dataUrl;
  });
}

export const ProductItemCounter: React.FC<ProductItemCounterProps> = ({
  mode,
  language,
  products = [],
  publicInvoiceToken,
  pendingStockRequests = [],
  myRecentStockRequests = [],
  onAdminUpdateStock,
  onStaffRequestApproval,
  onAdminReviewRequest,
}) => {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [counting, setCounting] = useState(false);
  const [countError, setCountError] = useState<string | null>(null);
  const [result, setResult] = useState<ItemCountResult | null>(null);

  // Stock update / Staff request state
  const [showStockAction, setShowStockAction] = useState(mode === 'admin');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [stockMode, setStockMode] = useState<'set' | 'add'>('set');
  const [editableCount, setEditableCount] = useState<string>('0');
  const [stockNote, setStockNote] = useState<string>('');
  const [submittingStock, setSubmittingStock] = useState(false);
  const [stockFeedback, setStockFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraFallbackInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  useEffect(() => {
    if (!cameraOpen) {
      stopCamera();
      return;
    }
    let cancelled = false;
    setCameraError(null);
    setCameraReady(false);

    const startStream = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          tr(
            language,
            'Live camera is not supported on this browser. Tap "Upload Photo" or "Take Photo" below.',
            'ఈ బ్రౌజర్‌లో లైవ్ కెమెరా అందుబాటులో లేదు. కింది "ఫోటో అప్‌లోడ్" లేదా "ఫోటో తీయండి" నొక్కండి.'
          )
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraReady(true);
        }
      } catch {
        if (!cancelled) {
          setCameraError(
            tr(
              language,
              'Camera permission denied or unavailable. Use "Upload Photo" to count items from a photo.',
              'కెమెరా అనుమతి నిరాకరించబడింది లేదా అందుబాటులో లేదు. ఫోటో ద్వారా లెక్కించడానికి "ఫోటో అప్‌లోడ్" ఉపయోగించండి.'
            )
          );
        }
      }
    };

    void startStream();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [cameraOpen, facingMode, language, stopCamera]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId]
  );

  const runItemCount = useCallback(
    async (imageDataUrl: string) => {
      setPhotoPreview(imageDataUrl);
      setCounting(true);
      setCountError(null);
      setStockFeedback(null);
      setResult(null);

      try {
        const catalogPayload =
          mode === 'customer'
            ? undefined
            : products.slice(0, 250).map((p) => ({
                id: p.id,
                productCode: p.productCode,
                name: p.name,
                nameTe: p.nameTe,
                category: p.category,
              }));

        const bodyPayload = {
          imageDataUrl,
          catalog: catalogPayload,
          language,
          mode,
          ...(mode === 'customer' && publicInvoiceToken ? { publicInvoiceToken } : {}),
        };

        const res =
          mode === 'customer'
            ? await fetch('/api/ai/count-items', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bodyPayload),
              })
            : await apiFetch('/api/ai/count-items', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bodyPayload),
              });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            data?.error ||
              tr(
                language,
                'Could not count items from this photo. Please try a clearer photo.',
                'ఈ ఫోటో నుండి వస్తువులను లెక్కించడం సాధ్యం కాలేదు. స్పష్టమైన ఫోటోతో మళ్లీ ప్రయత్నించండి.'
              )
          );
        }

        const parsed: ItemCountResult = {
          totalCount: Number(data.totalCount || 0),
          confidence:
            data.confidence === 'high' || data.confidence === 'low' ? data.confidence : 'medium',
          summary: String(data.summary || ''),
          items: Array.isArray(data.items) ? data.items : [],
        };
        setResult(parsed);
        setEditableCount(String(parsed.totalCount));

        // Auto-select matched product if found (for Admin / Staff)
        if (mode !== 'customer') {
          const matchedItem = parsed.items.find((it) => it.matchedProductId);
          if (matchedItem?.matchedProductId) {
            setSelectedProductId(matchedItem.matchedProductId);
            if (parsed.items.length > 1) {
              setEditableCount(String(matchedItem.count));
            }
          } else if (!selectedProductId && products.length > 0) {
            setSelectedProductId(products[0].id);
          }
          if (mode === 'admin') {
            setShowStockAction(true);
          } else {
            // Staff sees count first by default ("otherwise show only count"), can expand approval form anytime
            setShowStockAction(false);
          }
        }
      } catch (err) {
        setCountError(
          err instanceof Error
            ? err.message
            : tr(language, 'Item counting failed. Please try again.', 'లెక్కింపు విఫలమైంది. మళ్లీ ప్రయత్నించండి.')
        );
      } finally {
        setCounting(false);
      }
    },
    [language, mode, products, publicInvoiceToken, selectedProductId]
  );

  const handleCaptureFrame = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    const maxDim = 1400;
    let w = video.videoWidth;
    let h = video.videoHeight;
    if (w > maxDim || h > maxDim) {
      if (w >= h) {
        h = Math.round((h * maxDim) / w);
        w = maxDim;
      } else {
        w = Math.round((w * maxDim) / h);
        h = maxDim;
      }
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    setCameraOpen(false);
    await runItemCount(dataUrl);
  };

  const handlePhotoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraOpen(false);
    try {
      const compressed = await compressPhotoForCount(file);
      await runItemCount(compressed);
    } catch (err) {
      setCountError(
        err instanceof Error
          ? err.message
          : tr(language, 'Could not read selected photo.', 'ఎంచుకున్న ఫోటోను చదవడం సాధ్యం కాలేదు.')
      );
    }
  };

  const handleSelectBreakdownItem = (group: CountedItemGroup) => {
    setEditableCount(String(group.count));
    if (group.matchedProductId) {
      setSelectedProductId(group.matchedProductId);
    }
    if (mode !== 'customer') {
      setShowStockAction(true);
    }
  };

  const countedNumeric = Math.max(0, Math.round(Number(editableCount) || 0));
  const currentStockNum = Number(selectedProduct?.stock || 0);
  const previewNewStock =
    stockMode === 'add' ? currentStockNum + countedNumeric : countedNumeric;

  const handleApplyOrRequestStock = async () => {
    if (!selectedProduct) {
      setStockFeedback({
        type: 'err',
        text: tr(language, 'Select a product first.', 'ముందుగా ఉత్పత్తిని ఎంచుకోండి.'),
      });
      return;
    }

    setSubmittingStock(true);
    setStockFeedback(null);
    try {
      if (mode === 'admin' && onAdminUpdateStock) {
        const delta = stockMode === 'add' ? countedNumeric : countedNumeric - currentStockNum;
        const noteText =
          stockNote.trim() ||
          `AI Scan/Photo Count: ${countedNumeric} item(s) (${stockMode === 'add' ? 'Added' : 'Set exact'})`;
        await onAdminUpdateStock(
          selectedProduct.id,
          delta,
          stockMode === 'add' ? 'restock' : 'adjustment',
          noteText
        );
        setStockFeedback({
          type: 'ok',
          text: tr(
            language,
            `Stock updated for ${translateProductName(selectedProduct, language)}: ${currentStockNum} → ${previewNewStock}`,
            `${translateProductName(selectedProduct, language)} స్టాక్ నవీకరించబడింది: ${currentStockNum} → ${previewNewStock}`
          ),
        });
        setStockNote('');
      } else if (mode === 'staff' && onStaffRequestApproval) {
        await onStaffRequestApproval({
          productId: selectedProduct.id,
          countedItems: countedNumeric,
          mode: stockMode,
          countSummary: result?.summary || '',
          reason: stockNote.trim(),
        });
        setStockFeedback({
          type: 'ok',
          text: tr(
            language,
            `Approval request sent to Owner for ${translateProductName(selectedProduct, language)} (${currentStockNum} → ${previewNewStock}). Stock will update once Owner approves.`,
            `${translateProductName(selectedProduct, language)} స్టాక్ (${currentStockNum} → ${previewNewStock}) కోసం యజమానికి ఆమోద అభ్యర్థన పంపబడింది. యజమాని ఆమోదించిన వెంటనే స్టాక్ నవీకరించబడుతుంది.`
          ),
        });
        setStockNote('');
      }
    } catch (err) {
      setStockFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : tr(language, 'Action failed. Please try again.', 'చర్య విఫలమైంది. మళ్లీ ప్రయత్నించండి.'),
      });
    } finally {
      setSubmittingStock(false);
    }
  };

  const handleReviewPending = async (req: ApprovalRequest, decision: 'approved' | 'rejected') => {
    if (!onAdminReviewRequest) return;
    setReviewBusyId(req.id);
    setStockFeedback(null);
    try {
      await onAdminReviewRequest({ requestId: req.id, decision });
      setStockFeedback({
        type: 'ok',
        text:
          decision === 'approved'
            ? tr(
                language,
                `Approved & updated stock for ${req.productName} (${req.currentStock ?? 0} → ${req.proposedStock ?? req.countedItems ?? 0}).`,
                `${req.productName} స్టాక్ ఆమోదించబడి నవీకరించబడింది (${req.currentStock ?? 0} → ${req.proposedStock ?? req.countedItems ?? 0}).`
              )
            : tr(
                language,
                `Rejected stock update request from ${req.requesterName}.`,
                `${req.requesterName} స్టాక్ అభ్యర్థన తిరస్కరించబడింది.`
              ),
      });
    } catch (err) {
      setStockFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : tr(language, 'Failed to process request.', 'అభ్యర్థన ప్రాసెస్ చేయడం విఫలమైంది.'),
      });
    } finally {
      setReviewBusyId(null);
    }
  };

  const confidenceBadge = (conf: 'high' | 'medium' | 'low') => {
    if (conf === 'high') {
      return {
        cls: 'bg-[#E7F6EC] text-[#15803D] border-[#C5E8D1] dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900',
        label: tr(language, 'High Accuracy', 'అధిక ఖచ్చితత్వం'),
      };
    }
    if (conf === 'low') {
      return {
        cls: 'bg-[#FCE8E6] text-[#C23B2B] border-[#F5C6C0] dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900',
        label: tr(language, 'Recheck Photo', 'మళ్లీ తనిఖీ చేయండి'),
      };
    }
    return {
      cls: 'bg-[#FDF3DF] text-[#9A4307] border-[#F0D9B5] dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900',
      label: tr(language, 'Good Estimate', 'మంచి అంచనా'),
    };
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-4 sm:p-6 space-y-4 shadow-xs">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFEAE2] dark:border-slate-800 pb-3.5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0A2240] text-white flex items-center justify-center shrink-0">
            <ScanLine className="w-5 h-5 text-[#F4B459]" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#0A2240] dark:text-white flex flex-wrap items-center gap-2">
              <span>
                {mode === 'customer'
                  ? tr(language, 'Product Photo & Camera Item Counter', 'ఉత్పత్తుల ఫోటో & కెమెరా లెక్కింపు')
                  : tr(language, 'Smart Product & Stock Item Counter', 'స్మార్ట్ ఉత్పత్తి & స్టాక్ లెక్కింపు స్కానర్')}
              </span>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide bg-[#FDF3DF] text-[#9A4307] border border-[#F0D9B5]">
                {mode === 'admin'
                  ? tr(language, 'Owner · Direct Stock Update', 'యజమాని · నేరుగా స్టాక్ మార్పు')
                  : mode === 'staff'
                  ? tr(language, 'Staff · Count + Owner Approval', 'సిబ్బంది · లెక్కింపు + యజమాని ఆమోదం')
                  : tr(language, 'Count Only', 'లెక్కింపు మాత్రమే')}
              </span>
            </h3>
            <p className="text-xs text-[#6D665E] dark:text-slate-400 mt-0.5 leading-relaxed">
              {mode === 'admin'
                ? tr(
                    language,
                    'Scan products with your camera or upload a photo to count how many items are in that place and update stock in one tap.',
                    'ఆ ప్రదేశంలో ఎన్ని వస్తువులు ఉన్నాయో కెమెరాతో స్కాన్ చేసి లేదా ఫోటో అప్‌లోడ్ చేసి లెక్కించండి మరియు ఒక్క క్లిక్‌లో స్టాక్ నవీకరించండి.'
                  )
                : mode === 'staff'
                ? tr(
                    language,
                    'Scan or upload a photo to count items in that place. View count anytime, or ask Owner approval to update stock.',
                    'ఆ ప్రదేశంలో ఎన్ని వస్తువులు ఉన్నాయో స్కాన్ చేసి లేదా ఫోటో అప్‌లోడ్ చేసి లెక్కించండి. లెక్కింపు మాత్రమే చూడవచ్చు లేదా స్టాక్ మార్పుకు యజమాని ఆమోదం కోరవచ్చు.'
                  )
                : tr(
                    language,
                    'Scan with your camera or upload a photo of your delivered/stacked products to instantly count how many items are there.',
                    'మీ వస్తువుల ఫోటో తీయండి లేదా అప్‌లోడ్ చేయండి — అక్కడ మొత్తం ఎన్ని వస్తువులు ఉన్నాయో వెంటనే లెక్కించి చూపిస్తుంది.'
                  )}
            </p>
          </div>
        </div>
      </div>

      {/* Action Buttons: Live Camera Scan + Upload Photo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            setCountError(null);
            setCameraOpen((prev) => !prev);
          }}
          disabled={counting}
          className="min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0A2240] hover:bg-[#13325B] text-white text-xs sm:text-sm font-bold shadow-xs disabled:opacity-50 transition"
        >
          <Camera className="w-4 h-4 text-[#F4B459]" />
          <span>
            {cameraOpen
              ? tr(language, 'Close Camera', 'కెమెరా మూసివేయి')
              : tr(language, 'Scan Products with Camera', 'కెమెరాతో వస్తువులు స్కాన్ చేయి')}
          </span>
        </button>

        <button
          type="button"
          onClick={() => galleryInputRef.current?.click()}
          disabled={counting}
          className="min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#DFD7CC] dark:border-slate-700 bg-[#F6F1EA] dark:bg-slate-800 hover:bg-[#EFE8DF] dark:hover:bg-slate-700 text-[#0A2240] dark:text-white text-xs sm:text-sm font-bold disabled:opacity-50 transition"
        >
          <Upload className="w-4 h-4 text-[#9A4307]" />
          <span>{tr(language, 'Upload Photo to Count', 'ఫోటో అప్‌లోడ్ చేసి లెక్కించు')}</span>
        </button>

        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handlePhotoFileSelected}
          className="hidden"
        />
        <input
          ref={cameraFallbackInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePhotoFileSelected}
          className="hidden"
        />
      </div>

      {/* Live Camera Viewfinder */}
      {cameraOpen && (
        <div className="rounded-2xl overflow-hidden border border-[#0A2240]/20 bg-slate-950 relative">
          {cameraError ? (
            <div className="p-5 text-center space-y-3 text-white">
              <p className="text-xs text-rose-300">{cameraError}</p>
              <button
                type="button"
                onClick={() => cameraFallbackInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#C86D1F] text-white text-xs font-bold"
              >
                <Camera className="w-4 h-4" />
                {tr(language, 'Open Phone Camera App', 'ఫోన్ కెమెరా యాప్ తెరవండి')}
              </button>
            </div>
          ) : (
            <div className="relative">
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full max-h-[340px] object-cover bg-black"
              />
              {/* Scanning frame corners */}
              <div className="pointer-events-none absolute inset-4 border-2 border-dashed border-amber-300/60 rounded-xl" />
              <div className="absolute top-3 right-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                  className="p-2 rounded-xl bg-black/60 text-white hover:bg-black/80"
                  title={tr(language, 'Switch Camera', 'కెమెరా మార్చు')}
                >
                  <FlipHorizontal className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCameraOpen(false)}
                  className="p-2 rounded-xl bg-black/60 text-white hover:bg-black/80"
                  title={tr(language, 'Close Camera', 'మూసివేయి')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 bg-slate-900/95 flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-300">
                  {cameraReady
                    ? tr(language, 'Point at the stack/place & tap Capture', 'వస్తువుల వైపు కెమెరా చూపి క్యాప్చర్ నొక్కండి')
                    : tr(language, 'Starting camera...', 'కెమెరా ప్రారంభమవుతోంది...')}
                </span>
                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={() => void handleCaptureFrame()}
                  className="px-4 py-2 rounded-xl bg-[#C86D1F] hover:bg-[#B25E18] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Camera className="w-4 h-4" />
                  {tr(language, 'Capture & Count', 'ఫోటో తీసి లెక్కించు')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Photo Preview & Loading State */}
      {photoPreview && (
        <div className="rounded-xl border border-[#E5DDD3] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950 p-3 flex flex-col sm:flex-row items-start sm:items-center gap-3.5">
          <img
            src={photoPreview}
            alt={tr(language, 'Scanned area photo', 'స్కాన్ చేసిన ఫోటో')}
            className="w-full sm:w-28 h-40 sm:h-24 rounded-lg object-cover border border-[#E5DDD3] dark:border-slate-700 shrink-0"
          />
          <div className="flex-1 min-w-0 space-y-1.5 w-full">
            {counting ? (
              <div className="flex items-center gap-2.5 text-xs font-semibold text-[#0A2240] dark:text-white">
                <Loader2 className="w-4 h-4 animate-spin text-[#C86D1F] shrink-0" />
                <span>
                  {tr(
                    language,
                    'Analyzing photo & counting every visible item in that place...',
                    'ఫోటోను పరిశీలించి అక్కడ ఉన్న ప్రతి వస్తువును లెక్కిస్తోంది...'
                  )}
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#2D3138] dark:text-slate-300 inline-flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#9A4307]" />
                  {tr(language, 'Captured Photo Analyzed', 'ఫోటో విశ్లేషణ పూర్తయింది')}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void runItemCount(photoPreview)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DFD7CC] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-[#0A2240] dark:text-slate-200 hover:bg-[#F3EDE5]"
                  >
                    <RefreshCw className="w-3 h-3" />
                    {tr(language, 'Recount', 'మళ్లీ లెక్కించు')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoPreview(null);
                      setResult(null);
                      setCountError(null);
                      setStockFeedback(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#6D665E] hover:text-[#C23B2B]"
                  >
                    <X className="w-3 h-3" />
                    {tr(language, 'Clear', 'క్లియర్')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Error Message */}
      {countError && (
        <div className="rounded-xl border border-[#F5C6C0] dark:border-rose-900/60 bg-[#FCE8E6] dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-[#C23B2B] dark:text-rose-300">
          {countError}
        </div>
      )}

      {/* Count Result Card */}
      {result && (
        <div className="rounded-2xl border border-[#C5E8D1] dark:border-emerald-900/60 bg-[#F4FBF6] dark:bg-emerald-950/20 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-2xl bg-[#0A2240] text-white flex flex-col items-center justify-center shrink-0 shadow-xs">
                <span className="text-xl font-extrabold font-mono leading-none">{result.totalCount}</span>
                <span className="text-[9px] uppercase tracking-wider text-[#F4B459] font-bold mt-0.5">
                  {tr(language, 'Items', 'వస్తువులు')}
                </span>
              </div>
              <div>
                <div className="text-sm sm:text-base font-extrabold text-[#0A2240] dark:text-white">
                  {tr(
                    language,
                    `${result.totalCount} Item${result.totalCount === 1 ? '' : 's'} Found in This Place`,
                    `ఈ ప్రదేశంలో ${result.totalCount} వస్తువులు ఉన్నాయి`
                  )}
                </div>
                {result.summary && (
                  <p className="text-xs text-[#2D3138] dark:text-slate-300 mt-0.5 leading-relaxed">
                    {result.summary}
                  </p>
                )}
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                confidenceBadge(result.confidence).cls
              }`}
            >
              {confidenceBadge(result.confidence).label}
            </span>
          </div>

          {/* Itemized Breakdown */}
          {result.items.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#6D665E] dark:text-slate-400 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#9A4307]" />
                {tr(language, 'Detected Item Breakdown', 'గుర్తించిన వస్తువుల వివరాలు')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {result.items.map((item, idx) => {
                  const matchedProd = item.matchedProductId
                    ? products.find((p) => p.id === item.matchedProductId)
                    : null;
                  return (
                    <div
                      key={`${item.label}_${idx}`}
                      className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-3 flex items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0A2240] dark:text-white truncate">
                          {matchedProd ? translateProductName(matchedProd, language) : item.label}
                        </div>
                        {item.notes && (
                          <div className="text-[11px] text-[#6D665E] dark:text-slate-400 line-clamp-2">
                            {item.notes}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-2.5 py-1 rounded-lg bg-[#0A2240] text-white font-mono text-xs font-bold">
                          {item.count}
                        </span>
                        {mode !== 'customer' && (
                          <button
                            type="button"
                            onClick={() => handleSelectBreakdownItem(item)}
                            className="px-2 py-1 rounded-lg border border-[#DFD7CC] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-800 hover:bg-[#EFE8DF] text-[10px] font-bold text-[#9A4307]"
                          >
                            {tr(language, 'Use', 'వాడు')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Customer Mode Notice (Count Only) */}
          {mode === 'customer' && (
            <div className="rounded-xl bg-white/90 border border-[#E5DDD3] px-3.5 py-2.5 text-[11px] text-[#6D665E] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
              <span>
                {tr(
                  language,
                  'Visual count completed. You can scan another area or upload another photo anytime.',
                  'వస్తువుల లెక్కింపు పూర్తయింది. మీరు ఎప్పుడైనా మరొక ఫోటో తీసి లేదా అప్‌లోడ్ చేసి లెక్కించవచ్చు.'
                )}
              </span>
            </div>
          )}

          {/* Staff Mode: Show Count Only by default + Optional Button to Ask Owner Approval */}
          {mode === 'staff' && !showStockAction && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-[#C5E8D1]/70 dark:border-emerald-900/40">
              <span className="text-[11px] text-[#2D3138] dark:text-slate-300">
                {tr(
                  language,
                  'Showing count only. Want to update shop stock with this count?',
                  'ప్రస్తుతం లెక్కింపు మాత్రమే చూపిస్తోంది. ఈ లెక్కింపుతో స్టాక్ అప్‌డేట్ చేయాలా?'
                )}
              </span>
              <button
                type="button"
                onClick={() => setShowStockAction(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C86D1F] hover:bg-[#B25E18] text-white text-xs font-bold shadow-xs transition"
              >
                <Send className="w-3.5 h-3.5" />
                {tr(language, 'Ask Owner Approval to Update Stock', 'స్టాక్ మార్పుకు యజమాని ఆమోదం కోరు')}
              </button>
            </div>
          )}

          {/* Admin Direct Stock Update OR Staff Approval Request Form */}
          {mode !== 'customer' && showStockAction && products.length > 0 && (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#0A2240] dark:text-white flex items-center gap-1.5">
                  {mode === 'admin' ? (
                    <PackageCheck className="w-4 h-4 text-[#15803D]" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-[#C86D1F]" />
                  )}
                  <span>
                    {mode === 'admin'
                      ? tr(language, 'Quick Stock Update from Count', 'లెక్కింపు నుండి తక్షణ స్టాక్ నవీకరణ')
                      : tr(language, 'Request Owner Approval to Update Stock', 'స్టాక్ నవీకరణకు యజమాని ఆమోదం కోరండి')}
                  </span>
                </div>
                {mode === 'staff' && (
                  <button
                    type="button"
                    onClick={() => setShowStockAction(false)}
                    className="text-[11px] font-semibold text-[#6D665E] hover:text-[#0A2240] underline"
                  >
                    {tr(language, 'Show Count Only', 'లెక్కింపు మాత్రమే చూపించు')}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-[#6D665E] dark:text-slate-400 mb-1">
                    {tr(language, 'Select Product', 'ఉత్పత్తిని ఎంచుకోండి')}
                  </label>
                  <select
                    value={selectedProductId}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950 text-[#0A2240] dark:text-white"
                  >
                    <option value="">{tr(language, '-- Choose Product --', '-- ఉత్పత్తిని ఎంచుకోండి --')}</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {translateProductName(p, language)} ({tr(language, 'Stock', 'స్టాక్')}: {p.stock})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#6D665E] dark:text-slate-400 mb-1">
                    {tr(language, 'Counted Qty', 'లెక్కించిన సంఖ్య')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    value={editableCount}
                    onChange={(e) => setEditableCount(e.target.value)}
                    className="w-full px-3 py-2 font-mono font-bold rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950 text-[#0A2240] dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setStockMode('set')}
                  className={`py-2 px-3 rounded-lg border text-xs font-bold transition ${
                    stockMode === 'set'
                      ? 'bg-[#0A2240] text-white border-[#0A2240]'
                      : 'bg-[#FAF8F5] dark:bg-slate-950 text-[#2D3138] dark:text-slate-300 border-[#E5DDD3] dark:border-slate-700'
                  }`}
                >
                  {tr(language, `Set Total Stock = ${countedNumeric}`, `మొత్తం స్టాక్ = ${countedNumeric} సెట్ చేయి`)}
                </button>
                <button
                  type="button"
                  onClick={() => setStockMode('add')}
                  className={`py-2 px-3 rounded-lg border text-xs font-bold transition ${
                    stockMode === 'add'
                      ? 'bg-[#0A2240] text-white border-[#0A2240]'
                      : 'bg-[#FAF8F5] dark:bg-slate-950 text-[#2D3138] dark:text-slate-300 border-[#E5DDD3] dark:border-slate-700'
                  }`}
                >
                  {tr(language, `Add +${countedNumeric} to Stock`, `స్టాక్‌కు +${countedNumeric} కలుపు`)}
                </button>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <input
                  type="text"
                  value={stockNote}
                  onChange={(e) => setStockNote(e.target.value)}
                  placeholder={tr(
                    language,
                    'Optional note (e.g. Yard North Rack, Gate Stack)',
                    'ఐచ్ఛిక గమనిక (ఉదా: యార్డ్ ఉత్తర వైపు స్టాక్)'
                  )}
                  className="flex-1 px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950 text-xs"
                />
                {selectedProduct && (
                  <div className="px-3 py-2 rounded-lg bg-[#FDF3DF] dark:bg-amber-950/40 border border-[#F0D9B5] dark:border-amber-900/50 text-xs font-mono font-bold text-[#9A4307] dark:text-amber-300 shrink-0">
                    {tr(language, 'Stock:', 'స్టాక్:')} {currentStockNum} → {previewNewStock}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={submittingStock || !selectedProduct}
                onClick={() => void handleApplyOrRequestStock()}
                className={`w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-white text-xs sm:text-sm font-bold disabled:opacity-50 transition ${
                  mode === 'admin'
                    ? 'bg-[#15803D] hover:bg-[#166534]'
                    : 'bg-[#C86D1F] hover:bg-[#B25E18]'
                }`}
              >
                {submittingStock ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : mode === 'admin' ? (
                  <Boxes className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {submittingStock
                    ? tr(language, 'Processing...', 'ప్రాసెస్ అవుతోంది...')
                    : mode === 'admin'
                    ? tr(language, 'Update Stock Now', 'స్టాక్ ఇప్పుడే నవీకరించు')
                    : tr(language, 'Send Approval Request to Owner', 'యజమానికి ఆమోద అభ్యర్థన పంపు')}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Stock Action Feedback */}
      {stockFeedback && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold border flex items-center justify-between gap-2 ${
            stockFeedback.type === 'ok'
              ? 'bg-[#E7F6EC] dark:bg-emerald-950/40 border-[#C5E8D1] dark:border-emerald-900 text-[#15803D] dark:text-emerald-300'
              : 'bg-[#FCE8E6] dark:bg-rose-950/40 border-[#F5C6C0] dark:border-rose-900 text-[#C23B2B] dark:text-rose-300'
          }`}
        >
          <span>{stockFeedback.text}</span>
          <button
            type="button"
            onClick={() => setStockFeedback(null)}
            className="text-[11px] font-bold underline shrink-0"
          >
            {tr(language, 'Close', 'మూసివేయి')}
          </button>
        </div>
      )}

      {/* Admin View: Pending Staff Stock Update Requests */}
      {mode === 'admin' && pendingStockRequests.length > 0 && (
        <div className="rounded-xl border border-[#F0D9B5] dark:border-amber-900/60 bg-[#FDF3DF]/50 dark:bg-amber-950/20 overflow-hidden">
          <div className="px-3.5 py-2.5 bg-[#FDF3DF] dark:bg-amber-950/40 border-b border-[#F0D9B5] dark:border-amber-900/60 flex items-center gap-2 text-xs font-bold text-[#9A4307] dark:text-amber-300">
            <Clock className="w-4 h-4 shrink-0" />
            <span>
              {tr(
                language,
                `Pending Staff Stock Count Approvals (${pendingStockRequests.length})`,
                `పెండింగ్‌లో ఉన్న సిబ్బంది స్టాక్ లెక్కింపు ఆమోదాలు (${pendingStockRequests.length})`
              )}
            </span>
          </div>
          <div className="divide-y divide-[#EFEAE2] dark:divide-slate-800">
            {pendingStockRequests.map((req) => {
              const busy = reviewBusyId === req.id;
              return (
                <div
                  key={req.id}
                  className="p-3.5 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="text-xs space-y-0.5 min-w-0">
                    <div className="font-bold text-[#0A2240] dark:text-white">
                      {req.productName} ·{' '}
                      <span className="font-mono text-[#15803D]">
                        {req.currentStock ?? 0} → {req.proposedStock ?? req.countedItems ?? 0}
                      </span>
                    </div>
                    <div className="text-[#6D665E] dark:text-slate-400">
                      {tr(language, 'Counted by', 'లెక్కించిన వారు')}: <strong>{req.requesterName}</strong> ·{' '}
                      {tr(language, 'Counted:', 'లెక్కింపు:')} <strong>{req.countedItems ?? 0}</strong> (
                      {req.stockUpdateMode === 'add'
                        ? tr(language, 'Add to stock', 'స్టాక్‌కు కలుపు')
                        : tr(language, 'Set exact stock', 'ఖచ్చితమైన స్టాక్')})
                    </div>
                    {req.reason && (
                      <div className="text-[11px] text-[#6D665E] dark:text-slate-400">
                        {tr(language, 'Note:', 'గమనిక:')} {req.reason}
                      </div>
                    )}
                    <div className="text-[10px] text-[#8A8279]">
                      {formatAppDate(formatTimestamp(req.createdAt), language, true)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReviewPending(req, 'approved')}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-bold disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {busy ? '...' : tr(language, 'Approve & Update', 'ఆమోదించి నవీకరించు')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReviewPending(req, 'rejected')}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-800 text-[#C23B2B] text-xs font-bold disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      {tr(language, 'Reject', 'తిరస్కరించు')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Staff View: Recent Stock Update Approval Requests */}
      {mode === 'staff' && myRecentStockRequests.length > 0 && (
        <div className="rounded-xl border border-[#E5DDD3] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950 p-3.5 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wide text-[#6D665E] dark:text-slate-400">
            {tr(language, 'My Stock Approval Requests', 'నా స్టాక్ ఆమోద అభ్యర్థనలు')}
          </div>
          <div className="space-y-1.5">
            {myRecentStockRequests.slice(0, 5).map((req) => (
              <div
                key={req.id}
                className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900 rounded-lg border border-[#EFEAE2] dark:border-slate-800 px-3 py-2"
              >
                <div className="min-w-0">
                  <span className="font-bold text-[#0A2240] dark:text-white">{req.productName}</span>{' '}
                  <span className="font-mono text-[#6D665E]">
                    ({req.currentStock ?? 0} → {req.proposedStock ?? req.countedItems ?? 0})
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                    req.status === 'approved'
                      ? 'bg-[#E7F6EC] text-[#15803D]'
                      : req.status === 'rejected'
                      ? 'bg-[#FCE8E6] text-[#C23B2B]'
                      : 'bg-[#FDF3DF] text-[#9A4307]'
                  }`}
                >
                  {req.status === 'approved'
                    ? tr(language, 'Approved', 'ఆమోదించబడింది')
                    : req.status === 'rejected'
                    ? tr(language, 'Rejected', 'తిరస్కరించబడింది')
                    : tr(language, 'Pending Owner', 'యజమాని ఆమోదం కోసం')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
