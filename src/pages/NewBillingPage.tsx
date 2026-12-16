import React, { useEffect, useMemo, useRef, useState } from 'react';
import { animate, AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Minus,
  Plus,
  Search,
  Trash2,
  UserPlus,
  AlertCircle,
  Loader2,
  HardHat,
  Truck,
  MessageCircle,
  Camera,
  RotateCcw,
  SlidersHorizontal,
  ShoppingBag,
  PackagePlus,
  X,
} from 'lucide-react';
import { useBillingData, CartItemInput } from '../context/BillingDataContext';
import { useAuth } from '../context/AuthContext';
import { getVariantStock, hasVariantStocks, parseVariants } from '../lib/seedData';
import { formatCurrency } from '../lib/upiAndExport';
import { generateSafeId } from '../lib/firebase';
import {
  buildWhatsAppDirectUrl,
  buildWhatsAppReceiptText,
  formatReadableWhatsAppPhone,
  formatWhatsAppPhone,
  openExternalLinkSafely,
} from '../lib/whatsapp';
import { getDefaultProductImage, resolveProductImage } from '../lib/productImages';
import {
  tr,
  translateCartProductName,
  translateProductName,
  translateUnit,
  translateVariantLabel,
} from '../lib/i18n';
import { Bill, BillItem, PaymentMethod, Product } from '../types/billing';
import { PostBillActionsModal } from '../components/InvoiceViews';
import { PaperListCameraModal } from '../components/PaperListCameraModal';
import { ModalPortal } from '../components/ModalPortal';
import { AnimatedNumber } from '../components/MotionPrimitives';
import { CashTenderCalculator } from '../components/CashTenderCalculator';

export interface QuickAddBillPayload {
  product: Product;
  variantLabel?: string;
  variantPrice?: number;
  nonce: number;
  openCart?: boolean;
}

interface AddToCartOptions {
  quantity?: number;
  customUnitPrice?: number;
  discount?: number;
  fixedPrice?: number;
}

const CART_DRAFT_STORAGE_PREFIX = 'slp_billing_cart_draft_v1_';
const CART_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
const CART_AUTOSAVE_INTERVAL_MS = 5000;
const CART_AUTOSAVE_DEBOUNCE_MS = 600;
const VALID_PAYMENT_METHODS = new Set<PaymentMethod>(['Cash', 'UPI', 'Bank Transfer', 'Other', 'Unpaid']);

interface PersistedBillingDraft {
  version: 1;
  savedAt: number;
  cart: CartItemInput[];
  selectedCustomerId: string;
  customerName: string;
  customerMobile: string;
  customerAddress: string;
  overallDiscount: number;
  labourApplicable: boolean;
  labourMode: 'per_piece' | 'fixed';
  labourRatePerPiece: string;
  labourFixedAmount: string;
  autoApplicable: boolean;
  autoChargeInput: string;
  paymentMethod: PaymentMethod;
  amountPaidInput: string;
  paymentReference: string;
  notes: string;
}

function sanitizeCartItemForStorage(item: CartItemInput): CartItemInput {
  const safeImageUrl =
    typeof item.imageUrl === 'string' && !item.imageUrl.startsWith('data:') && item.imageUrl.length <= 512
      ? item.imageUrl
      : '';
  return {
    productId: String(item.productId || '').slice(0, 128),
    productCode: String(item.productCode || '').slice(0, 64),
    productName: String(item.productName || '').slice(0, 180),
    ...(item.variantLabel ? { variantLabel: String(item.variantLabel).slice(0, 80) } : {}),
    ...(item.barcode ? { barcode: String(item.barcode).slice(0, 80) } : {}),
    imageUrl: safeImageUrl,
    quantity: Math.max(0.01, Math.round((Number(item.quantity) || 1) * 100) / 100),
    ...(typeof item.fixedPrice === 'number' && Number.isFinite(item.fixedPrice) && item.fixedPrice >= 0
      ? { fixedPrice: Math.round(item.fixedPrice * 100) / 100 }
      : {}),
    unitPrice: Math.max(0, Math.round((Number(item.unitPrice) || 0) * 100) / 100),
    discount: Math.max(0, Math.round((Number(item.discount) || 0) * 100) / 100),
    taxRate: 0,
  };
}

function readBillingDraft(storageKey: string): PersistedBillingDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedBillingDraft> | null;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) {
      window.localStorage.removeItem(storageKey);
      return null;
    }
    const savedAt = typeof parsed.savedAt === 'number' ? parsed.savedAt : 0;
    if (!savedAt || Date.now() - savedAt > CART_DRAFT_MAX_AGE_MS) {
      window.localStorage.removeItem(storageKey);
      return null;
    }
    if (!Array.isArray(parsed.cart) || parsed.cart.length === 0) {
      window.localStorage.removeItem(storageKey);
      return null;
    }

    const validCart: CartItemInput[] = [];
    for (const rawItem of parsed.cart.slice(0, 200)) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const pid = typeof rawItem.productId === 'string' ? rawItem.productId.trim() : '';
      const pname = typeof rawItem.productName === 'string' ? rawItem.productName.trim() : '';
      const qty = Number(rawItem.quantity);
      const price = Number(rawItem.unitPrice);
      if (!pid || !pname || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
        continue;
      }
      validCart.push(sanitizeCartItemForStorage(rawItem as CartItemInput));
    }

    if (validCart.length === 0) {
      window.localStorage.removeItem(storageKey);
      return null;
    }

    const paymentMethod =
      typeof parsed.paymentMethod === 'string' && VALID_PAYMENT_METHODS.has(parsed.paymentMethod as PaymentMethod)
        ? (parsed.paymentMethod as PaymentMethod)
        : 'Cash';

    return {
      version: 1,
      savedAt,
      cart: validCart,
      selectedCustomerId: typeof parsed.selectedCustomerId === 'string' ? parsed.selectedCustomerId.slice(0, 128) : '',
      customerName: typeof parsed.customerName === 'string' ? parsed.customerName.slice(0, 120) : '',
      customerMobile: typeof parsed.customerMobile === 'string' ? parsed.customerMobile.slice(0, 24) : '',
      customerAddress: typeof parsed.customerAddress === 'string' ? parsed.customerAddress.slice(0, 240) : '',
      overallDiscount:
        typeof parsed.overallDiscount === 'number' && Number.isFinite(parsed.overallDiscount)
          ? Math.max(0, parsed.overallDiscount)
          : 0,
      labourApplicable: parsed.labourApplicable === true,
      labourMode: parsed.labourMode === 'fixed' ? 'fixed' : 'per_piece',
      labourRatePerPiece: typeof parsed.labourRatePerPiece === 'string' ? parsed.labourRatePerPiece.slice(0, 20) : '',
      labourFixedAmount: typeof parsed.labourFixedAmount === 'string' ? parsed.labourFixedAmount.slice(0, 20) : '',
      autoApplicable: parsed.autoApplicable === true,
      autoChargeInput: typeof parsed.autoChargeInput === 'string' ? parsed.autoChargeInput.slice(0, 20) : '',
      paymentMethod,
      amountPaidInput: typeof parsed.amountPaidInput === 'string' ? parsed.amountPaidInput.slice(0, 20) : '',
      paymentReference: typeof parsed.paymentReference === 'string' ? parsed.paymentReference.slice(0, 120) : '',
      notes: typeof parsed.notes === 'string' ? parsed.notes.slice(0, 400) : '',
    };
  } catch {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignore storage errors
    }
    return null;
  }
}

function writeBillingDraft(storageKey: string, draft: PersistedBillingDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(draft));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function clearBillingDraft(storageKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // Ignore storage restrictions
  }
}

function buildCartItemKeys(items: CartItemInput[]): string[] {
  const counts = new Map<string, number>();
  return items.map((item) => {
    const base = `${item.productId}::${item.variantLabel || 'BASE'}`;
    const occ = counts.get(base) ?? 0;
    counts.set(base, occ + 1);
    return `${base}::${occ}`;
  });
}

interface BouncingGrandTotalProps {
  value: number;
  bounceNonce: number;
  origin?: 'left' | 'right';
  className?: string;
  highlightClassName?: string;
}

const BouncingGrandTotal: React.FC<BouncingGrandTotalProps> = ({
  value,
  bounceNonce,
  origin = 'right',
  className = '',
  highlightClassName = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const lastBounceRef = useRef(bounceNonce);
  const [highlighted, setHighlighted] = useState(false);

  useEffect(() => {
    if (bounceNonce === 0 || bounceNonce === lastBounceRef.current) {
      lastBounceRef.current = bounceNonce;
      return;
    }
    lastBounceRef.current = bounceNonce;

    if (prefersReducedMotion) return;

    const el = containerRef.current;
    let controls: { stop: () => void } | undefined;
    if (el) {
      controls = animate(
        el,
        {
          scale: [1, 1.24, 0.92, 1.1, 0.98, 1],
          y: [0, -5, 1.5, -2, 0.5, 0],
        },
        {
          duration: 0.48,
          times: [0, 0.26, 0.5, 0.72, 0.88, 1],
          ease: 'easeOut',
        }
      );
    }

    let timer: number | undefined;
    if (highlightClassName) {
      setHighlighted(true);
      timer = window.setTimeout(() => setHighlighted(false), 380);
    }

    return () => {
      controls?.stop();
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [bounceNonce, prefersReducedMotion, highlightClassName]);

  return (
    <span
      ref={containerRef}
      className={`inline-block will-change-transform transition-colors duration-300 ${
        origin === 'left' ? 'origin-left' : 'origin-right'
      } ${highlighted ? highlightClassName : ''} ${className}`.trim()}
    >
      <AnimatedNumber value={value} format={(n) => formatCurrency(n)} />
    </span>
  );
};

interface NewBillingPageProps {
  quickAdd?: QuickAddBillPayload | null;
  onQuickAddConsumed?: () => void;
  cart?: CartItemInput[];
  setCart?: React.Dispatch<React.SetStateAction<CartItemInput[]>>;
  onAddToCart?: (
    product: Product,
    variantLabel?: string,
    variantPrice?: number,
    options?: AddToCartOptions
  ) => void;
  viewCartNonce?: number;
}

export const NewBillingPage: React.FC<NewBillingPageProps> = ({
  quickAdd,
  onQuickAddConsumed,
  cart: externalCart,
  setCart: externalSetCart,
  onAddToCart,
  viewCartNonce,
}) => {
  const { business, products, customers, createBillAtomic, saveCustomer, billItems, logMessageDispatch, loadingData } =
    useBillingData();
  const { language, userAccount, activeUid, isAdmin } = useAuth();

  const [search, setSearch] = useState('');
  const [mobilePane, setMobilePane] = useState<'products' | 'cart'>('products');

  const [localCart, setLocalCart] = useState<CartItemInput[]>([]);
  const cart = externalCart ?? localCart;
  const setCart = externalSetCart ?? setLocalCart;
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerName, setCustomerName] = useState(() =>
    language === 'te' ? 'సాధారణ కస్టమర్' : 'Walk-in Customer'
  );
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');

  useEffect(() => {
    setCustomerName((prev) => {
      if (language === 'te' && prev === 'Walk-in Customer') return 'సాధారణ కస్టమర్';
      if (language === 'en' && prev === 'సాధారణ కస్టమర్') return 'Walk-in Customer';
      return prev;
    });
  }, [language]);

  const [overallDiscount, setOverallDiscount] = useState(0);
  const [labourApplicable, setLabourApplicable] = useState(false);
  const [labourMode, setLabourMode] = useState<'per_piece' | 'fixed'>('per_piece');
  const [labourRatePerPiece, setLabourRatePerPiece] = useState<string>('');
  const [labourFixedAmount, setLabourFixedAmount] = useState<string>('');
  const [autoApplicable, setAutoApplicable] = useState(false);
  const [autoChargeInput, setAutoChargeInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [amountPaidInput, setAmountPaidInput] = useState<string>('');
  const [cashTenderedInput, setCashTenderedInput] = useState<string>('');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');

  const [idempotencyKey, setIdempotencyKey] = useState(() => generateSafeId('idem'));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBill, setSavedBill] = useState<Bill | null>(null);
  const [savedJustNow, setSavedJustNow] = useState(false);
  const [quickCustModal, setQuickCustModal] = useState(false);
  const [customProdModal, setCustomProdModal] = useState(false);
  const [paperCamOpen, setPaperCamOpen] = useState(false);
  const [paperNotice, setPaperNotice] = useState<string | null>(null);

  const [pressedChip, setPressedChip] = useState<{ key: string; productId: string; nonce: number } | null>(null);
  const [variantModalState, setVariantModalState] = useState<{
    product: Product;
    openAdjustDirectly?: boolean;
  } | null>(null);
  const [billHighlight, setBillHighlight] = useState(false);
  const cartPanelRef = useRef<HTMLDivElement | null>(null);
  const cartListRef = useRef<HTMLDivElement | null>(null);
  const chipTimerRef = useRef<number | null>(null);
  const paperNoticeTimerRef = useRef<number | null>(null);
  const billHighlightTimerRef = useRef<number | null>(null);
  const newlyAddedTimerRef = useRef<number | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const draftStorageKey = `${CART_DRAFT_STORAGE_PREFIX}${activeUid || 'default'}`;
  const draftHydratedKeyRef = useRef<string | null>(null);
  const lastSavedSignatureRef = useRef<string>('');
  const [restoredDraftCount, setRestoredDraftCount] = useState<number | null>(null);

  const cartItemKeys = useMemo(() => buildCartItemKeys(cart), [cart]);

  const prevCartKeysRef = useRef<Set<string>>(new Set(cartItemKeys));
  const prevCartStatsRef = useRef<{ length: number; units: number }>({
    length: cart.length,
    units: cart.reduce((sum, i) => sum + i.quantity, 0),
  });
  const [newlyAddedKeys, setNewlyAddedKeys] = useState<Set<string>>(() => new Set());
  const [badgeBounceNonce, setBadgeBounceNonce] = useState(0);
  const [totalBounceNonce, setTotalBounceNonce] = useState(0);

  const currentDraftSnapshot = useMemo<PersistedBillingDraft>(
    () => ({
      version: 1,
      savedAt: Date.now(),
      cart: cart.map(sanitizeCartItemForStorage),
      selectedCustomerId,
      customerName,
      customerMobile,
      customerAddress,
      overallDiscount,
      labourApplicable,
      labourMode,
      labourRatePerPiece,
      labourFixedAmount,
      autoApplicable,
      autoChargeInput,
      paymentMethod,
      amountPaidInput,
      paymentReference,
      notes,
    }),
    [
      cart,
      selectedCustomerId,
      customerName,
      customerMobile,
      customerAddress,
      overallDiscount,
      labourApplicable,
      labourMode,
      labourRatePerPiece,
      labourFixedAmount,
      autoApplicable,
      autoChargeInput,
      paymentMethod,
      amountPaidInput,
      paymentReference,
      notes,
    ]
  );

  const latestDraftRef = useRef<PersistedBillingDraft>(currentDraftSnapshot);
  latestDraftRef.current = currentDraftSnapshot;

  const persistLatestDraft = useRef<(force?: boolean) => void>(() => {});
  persistLatestDraft.current = (force = false) => {
    if (draftHydratedKeyRef.current !== draftStorageKey) return;
    const snap = latestDraftRef.current;
    if (snap.cart.length === 0) {
      if (lastSavedSignatureRef.current !== '') {
        clearBillingDraft(draftStorageKey);
        lastSavedSignatureRef.current = '';
      }
      return;
    }
    const signature = JSON.stringify({ ...snap, savedAt: 0 });
    if (!force && signature === lastSavedSignatureRef.current) return;
    writeBillingDraft(draftStorageKey, { ...snap, savedAt: Date.now() });
    lastSavedSignatureRef.current = signature;
  };

  // Restore saved cart draft from localStorage on initial load / browser refresh
  useEffect(() => {
    if (draftHydratedKeyRef.current === draftStorageKey) return;
    const saved = readBillingDraft(draftStorageKey);
    draftHydratedKeyRef.current = draftStorageKey;

    if (!saved) {
      lastSavedSignatureRef.current = '';
      return;
    }

    lastSavedSignatureRef.current = JSON.stringify({ ...saved, savedAt: 0 });

    if (cart.length === 0) {
      prevCartKeysRef.current = new Set(buildCartItemKeys(saved.cart));
      prevCartStatsRef.current = {
        length: saved.cart.length,
        units: saved.cart.reduce((sum, i) => sum + i.quantity, 0),
      };
      setCart(saved.cart);
      setRestoredDraftCount(saved.cart.length);
    }

    if (saved.selectedCustomerId) setSelectedCustomerId(saved.selectedCustomerId);
    if (saved.customerName) setCustomerName(saved.customerName);
    if (saved.customerMobile) setCustomerMobile(saved.customerMobile);
    if (saved.customerAddress) setCustomerAddress(saved.customerAddress);
    if (saved.overallDiscount > 0) setOverallDiscount(saved.overallDiscount);
    if (saved.labourApplicable) setLabourApplicable(true);
    setLabourMode(saved.labourMode);
    if (saved.labourRatePerPiece) setLabourRatePerPiece(saved.labourRatePerPiece);
    if (saved.labourFixedAmount) setLabourFixedAmount(saved.labourFixedAmount);
    if (saved.autoApplicable) setAutoApplicable(true);
    if (saved.autoChargeInput) setAutoChargeInput(saved.autoChargeInput);
    setPaymentMethod(saved.paymentMethod);
    if (saved.amountPaidInput) setAmountPaidInput(saved.amountPaidInput);
    if (saved.paymentReference) setPaymentReference(saved.paymentReference);
    if (saved.notes) setNotes(saved.notes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftStorageKey]);

  // Debounced auto-save after any cart or billing form change (clears immediately when cart becomes empty)
  useEffect(() => {
    if (draftHydratedKeyRef.current !== draftStorageKey) return;
    if (cart.length === 0) {
      clearBillingDraft(draftStorageKey);
      lastSavedSignatureRef.current = '';
      setRestoredDraftCount(null);
      return;
    }
    const timer = window.setTimeout(() => {
      persistLatestDraft.current(false);
    }, CART_AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [currentDraftSnapshot, cart.length, draftStorageKey]);

  // Periodic auto-save interval + synchronous flush on page refresh, tab hide, or unmount
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      persistLatestDraft.current(false);
    }, CART_AUTOSAVE_INTERVAL_MS);

    const handleFlush = () => {
      persistLatestDraft.current(false);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        persistLatestDraft.current(false);
      }
    };

    window.addEventListener('beforeunload', handleFlush);
    window.addEventListener('pagehide', handleFlush);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('beforeunload', handleFlush);
      window.removeEventListener('pagehide', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      persistLatestDraft.current(false);
    };
  }, [draftStorageKey]);

  const handleClearSavedDraft = () => {
    setCart([]);
    setSelectedCustomerId('');
    setCustomerName(language === 'te' ? 'సాధారణ కస్టమర్' : 'Walk-in Customer');
    setCustomerMobile('');
    setCustomerAddress('');
    setOverallDiscount(0);
    setLabourApplicable(false);
    setLabourMode('per_piece');
    setLabourRatePerPiece('');
    setLabourFixedAmount('');
    setAutoApplicable(false);
    setAutoChargeInput('');
    setPaymentMethod('Cash');
    setAmountPaidInput('');
    setCashTenderedInput('');
    setPaymentReference('');
    setNotes('');
    setRestoredDraftCount(null);
    clearBillingDraft(draftStorageKey);
    lastSavedSignatureRef.current = '';
  };

  useEffect(() => {
    const prevKeys = prevCartKeysRef.current;
    const added = cartItemKeys.filter((k) => !prevKeys.has(k));
    prevCartKeysRef.current = new Set(cartItemKeys);

    if (added.length > 0) {
      setNewlyAddedKeys(new Set(added));
      if (newlyAddedTimerRef.current) window.clearTimeout(newlyAddedTimerRef.current);
      newlyAddedTimerRef.current = window.setTimeout(() => {
        setNewlyAddedKeys(new Set());
      }, 650);

      // Keep the newest popped-in line item visible during rapid entry
      window.requestAnimationFrame(() => {
        const listEl = cartListRef.current;
        if (listEl) {
          listEl.scrollTo({
            top: listEl.scrollHeight,
            behavior: prefersReducedMotion ? 'auto' : 'smooth',
          });
        }
      });
    }
  }, [cartItemKeys, prefersReducedMotion]);

  useEffect(() => {
    return () => {
      if (newlyAddedTimerRef.current) window.clearTimeout(newlyAddedTimerRef.current);
    };
  }, []);

  const handleOpenBillView = () => {
    setMobilePane('cart');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (billHighlightTimerRef.current) window.clearTimeout(billHighlightTimerRef.current);
    setBillHighlight(true);
    billHighlightTimerRef.current = window.setTimeout(() => setBillHighlight(false), 1100);
    window.setTimeout(() => {
      cartPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.nameTe && p.nameTe.toLowerCase().includes(q)) ||
        p.productCode.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    });
  }, [products, search]);

  const addToCart = (
    product: Product,
    variantLabel?: string,
    variantPrice?: number,
    options?: AddToCartOptions
  ) => {
    const fixedPrice = Math.max(0, Number(options?.fixedPrice ?? variantPrice ?? product.sellingPrice) || 0);
    const unitPrice =
      options?.customUnitPrice !== undefined
        ? Math.max(0, Math.round(options.customUnitPrice * 100) / 100)
        : fixedPrice;
    const qtyToAdd = options?.quantity && options.quantity > 0 ? Math.round(options.quantity * 100) / 100 : 1;
    const discToAdd = options?.discount && options.discount > 0 ? Math.round(options.discount * 100) / 100 : 0;
    const taxRate = 0;
    const chipKey = `${product.id}::${variantLabel || 'BASE'}`;
    const nonce = Date.now() + Math.random();

    if (chipTimerRef.current) window.clearTimeout(chipTimerRef.current);
    setPressedChip({ key: chipKey, productId: product.id, nonce });
    chipTimerRef.current = window.setTimeout(() => setPressedChip(null), 700);

    if (onAddToCart) {
      onAddToCart(product, variantLabel, variantPrice, {
        quantity: qtyToAdd,
        customUnitPrice: unitPrice,
        discount: discToAdd,
        fixedPrice,
      });
      return;
    }

    setCart((prev) => {
      const idx = prev.findIndex(
        (item) =>
          item.productId === product.id &&
          (item.variantLabel || '') === (variantLabel || '') &&
          Math.abs(item.unitPrice - unitPrice) < 0.005
      );
      if (idx >= 0) {
        const nextCart = [...prev];
        nextCart[idx] = {
          ...nextCart[idx],
          fixedPrice: nextCart[idx].fixedPrice ?? fixedPrice,
          quantity: Math.round((nextCart[idx].quantity + qtyToAdd) * 100) / 100,
          discount: Math.round(((nextCart[idx].discount || 0) + discToAdd) * 100) / 100,
        };
        return nextCart;
      }
      return [
        ...prev,
        {
          productId: product.id,
          productCode: product.productCode,
          productName: translateProductName(product, language),
          variantLabel,
          barcode: product.barcode,
          imageUrl: product.imageUrl || '',
          quantity: qtyToAdd,
          fixedPrice,
          unitPrice,
          discount: discToAdd,
          taxRate,
        },
      ];
    });
  };

  const handleBulkAddFromPaper = (incomingItems: CartItemInput[]) => {
    if (incomingItems.length === 0) return;

    setCart((prev) => {
      const nextCart = [...prev];
      incomingItems.forEach((incoming) => {
        const idx = nextCart.findIndex(
          (c) =>
            c.productId === incoming.productId &&
            (c.variantLabel || '') === (incoming.variantLabel || '')
        );
        if (idx >= 0) {
          nextCart[idx] = {
            ...nextCart[idx],
            quantity: Math.round((nextCart[idx].quantity + incoming.quantity) * 100) / 100,
            unitPrice: incoming.unitPrice > 0 ? incoming.unitPrice : nextCart[idx].unitPrice,
          };
        } else {
          nextCart.push(incoming);
        }
      });
      return nextCart;
    });

    setMobilePane('cart');
    window.setTimeout(() => {
      cartPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 80);

    if (paperNoticeTimerRef.current) window.clearTimeout(paperNoticeTimerRef.current);
    setPaperNotice(
      tr(
        language,
        `${incomingItems.length} item(s) from paper photo saved to cart.`,
        `కాగితం ఫోటో నుండి ${incomingItems.length} వస్తువులు కార్ట్‌లో సేవ్ చేయబడ్డాయి.`
      )
    );
    paperNoticeTimerRef.current = window.setTimeout(() => setPaperNotice(null), 4500);
  };

  useEffect(() => {
    if (!viewCartNonce) return;
    setMobilePane('cart');
    window.setTimeout(() => {
      cartPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 80);
  }, [viewCartNonce]);

  useEffect(() => {
    if (!quickAdd) return;
    addToCart(quickAdd.product, quickAdd.variantLabel, quickAdd.variantPrice);
    if (quickAdd.openCart) {
      setMobilePane('cart');
    }
    onQuickAddConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickAdd?.nonce]);

  const updateCartItem = (index: number, patch: Partial<CartItemInput>) => {
    setCart((prev) => prev.map((it, idx) => (idx === index ? { ...it, ...patch } : it)));
  };

  const removeCartItem = (index: number) => {
    setCart((prev) => prev.filter((_, idx) => idx !== index));
  };

  const totalUnitsInCart = useMemo(() => cart.reduce((sum, i) => sum + i.quantity, 0), [cart]);

  useEffect(() => {
    const prev = prevCartStatsRef.current;
    const isAdded = cart.length > prev.length || totalUnitsInCart > prev.units;
    const cartUpdated = cart.length !== prev.length || totalUnitsInCart !== prev.units;
    prevCartStatsRef.current = { length: cart.length, units: totalUnitsInCart };
    if (isAdded) {
      setBadgeBounceNonce((n) => n + 1);
    }
    if (cartUpdated) {
      setTotalBounceNonce((n) => n + 1);
    }
  }, [cart.length, totalUnitsInCart]);

  const resolveCartItemFixedPrice = (item: CartItemInput, prod?: Product): number => {
    if (typeof item.fixedPrice === 'number' && Number.isFinite(item.fixedPrice) && item.fixedPrice >= 0) {
      return item.fixedPrice;
    }
    if (prod) {
      const parsedVars = parseVariants(prod.variantsSummary);
      if (item.variantLabel) {
        const mv = parsedVars.find((v) => v.label === item.variantLabel);
        if (mv) return mv.price;
      }
      return prod.sellingPrice;
    }
    return item.unitPrice;
  };

  const totals = useMemo(() => {
    let subtotal = 0;
    let itemDiscounts = 0;

    cart.forEach((it) => {
      const gross = it.quantity * it.unitPrice;
      const disc = Math.min(gross, Math.max(0, it.discount || 0));
      subtotal += gross;
      itemDiscounts += disc;
    });

    const extraDisc = Math.min(Math.max(0, overallDiscount), Math.max(0, subtotal - itemDiscounts));
    const totalDiscount = itemDiscounts + extraDisc;
    const taxableAmount = Math.max(0, subtotal - totalDiscount);
    const totalTax = 0;

    const ratePerPieceNum =
      labourApplicable && labourMode === 'per_piece'
        ? Math.max(0, Math.round((Number(labourRatePerPiece) || 0) * 100) / 100)
        : 0;
    const labourCharge = !labourApplicable
      ? 0
      : labourMode === 'per_piece'
      ? Math.round(totalUnitsInCart * ratePerPieceNum * 100) / 100
      : Math.max(0, Math.round((Number(labourFixedAmount) || 0) * 100) / 100);
    const autoCharge = autoApplicable
      ? Math.max(0, Math.round((Number(autoChargeInput) || 0) * 100) / 100)
      : 0;

    const grandTotal = Math.round((taxableAmount + labourCharge + autoCharge) * 100) / 100;

    const paidNum =
      amountPaidInput === ''
        ? paymentMethod === 'Unpaid'
          ? 0
          : grandTotal
        : Math.min(grandTotal, Math.max(0, Number(amountPaidInput) || 0));

    const pendingBalance = Math.max(0, Math.round((grandTotal - paidNum) * 100) / 100);

    return {
      subtotal: Math.round(subtotal * 100) / 100,
      totalDiscount: Math.round(totalDiscount * 100) / 100,
      taxableAmount: Math.round(taxableAmount * 100) / 100,
      totalTax,
      labourRatePerPiece: ratePerPieceNum,
      labourCharge,
      autoCharge,
      grandTotal,
      paidNum,
      pendingBalance,
    };
  }, [
    cart,
    totalUnitsInCart,
    overallDiscount,
    labourApplicable,
    labourMode,
    labourRatePerPiece,
    labourFixedAmount,
    autoApplicable,
    autoChargeInput,
    amountPaidInput,
    paymentMethod,
  ]);

  const handleSelectCustomer = (custId: string) => {
    setSelectedCustomerId(custId);
    if (!custId) {
      setCustomerName(language === 'te' ? 'సాధారణ కస్టమర్' : 'Walk-in Customer');
      setCustomerMobile('');
      setCustomerAddress('');
      return;
    }
    const found = customers.find((c) => c.id === custId);
    if (found) {
      setCustomerName(found.name);
      setCustomerMobile(found.mobile || '');
      setCustomerAddress(found.address || '');
    }
  };

  const handleSaveBill = async () => {
    setError(null);
    if (cart.length === 0) {
      setError(tr(language, 'Add at least one product to the bill.', 'బిల్‌లో కనీసం ఒక ఉత్పత్తిని జోడించండి.'));
      return;
    }
    if (!customerName.trim()) {
      setError(tr(language, 'Customer name is required.', 'కస్టమర్ పేరు తప్పనిసరి.'));
      return;
    }

    setSaving(true);
    try {
      const normalizedCustName =
        customerName.trim() === 'సాధారణ కస్టమర్' ? 'Walk-in Customer' : customerName.trim();
      const created = await createBillAtomic({
        idempotencyKey,
        customerId: selectedCustomerId || undefined,
        customerName: normalizedCustName,
        customerMobile: customerMobile.trim(),
        customerAddress: customerAddress.trim(),
        items: cart,
        overallDiscount,
        gstType: 'NONE',
        labourCharge: totals.labourCharge,
        labourRatePerPiece: totals.labourRatePerPiece,
        autoCharge: totals.autoCharge,
        amountPaid: totals.paidNum,
        paymentMethod: totals.paidNum === 0 ? 'Unpaid' : paymentMethod,
        paymentReference,
        notes,
      });
      setSavedJustNow(true);
      setSavedBill(created);
      clearBillingDraft(draftStorageKey);
      lastSavedSignatureRef.current = '';
      setRestoredDraftCount(null);
      setCart([]);
      setOverallDiscount(0);
      setLabourApplicable(false);
      setLabourRatePerPiece('');
      setLabourFixedAmount('');
      setAutoApplicable(false);
      setAutoChargeInput('');
      setAmountPaidInput('');
      setCashTenderedInput('');
      setPaymentReference('');
      setNotes('');
      setIdempotencyKey(generateSafeId('idem'));
      setMobilePane('products');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr(language, 'Failed to save bill to cloud.', 'క్లౌడ్‌లో బిల్ సేవ్ చేయడం విఫలమైంది.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleShareCartWhatsApp = () => {
    setError(null);
    if (cart.length === 0) {
      setError(tr(language, 'Add at least one product to share on WhatsApp.', 'వాట్సాప్‌లో షేర్ చేయడానికి కనీసం ఒక ఉత్పత్తిని జోడించండి.'));
      return;
    }

    const prefix = business?.billPrefix || 'SLP';
    const nextNum = String(business?.nextBillNumber || 1).padStart(4, '0');
    const draftBillNumber = `${prefix}-${nextNum}`;
    const normalizedCustName =
      customerName.trim() === 'సాధారణ కస్టమర్' || !customerName.trim()
        ? 'Walk-in Customer'
        : customerName.trim();
    const resolvedMethod: PaymentMethod = totals.paidNum === 0 ? 'Unpaid' : paymentMethod;
    const resolvedStatus =
      totals.pendingBalance === 0 ? 'paid' : totals.paidNum > 0 ? 'partial' : 'pending';
    const uid = activeUid || business?.ownerUid || 'draft';

    const draftItems: BillItem[] = cart.map((it, idx) => {
      const gross = it.quantity * it.unitPrice;
      const disc = Math.min(gross, Math.max(0, it.discount || 0));
      const lineTotal = Math.round((gross - disc) * 100) / 100;
      return {
        id: `draft_item_${idx}`,
        billId: 'draft_bill',
        businessId: business?.id || 'default',
        ownerUid: business?.ownerUid || uid,
        authorizedUids: business?.authorizedUids || [uid],
        productId: it.productId,
        productCode: it.productCode,
        productName: it.productName,
        variantLabel: it.variantLabel,
        barcode: it.barcode,
        imageUrl: it.imageUrl,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        discount: disc,
        taxRate: 0,
        taxAmount: 0,
        lineTotal,
      };
    });

    const draftBill: Bill = {
      id: 'draft_bill',
      businessId: business?.id || 'default',
      ownerUid: business?.ownerUid || uid,
      authorizedUids: business?.authorizedUids || [uid],
      billNumber: draftBillNumber,
      customerId: selectedCustomerId || undefined,
      customerName: normalizedCustName,
      customerMobile: customerMobile.trim(),
      customerAddress: customerAddress.trim(),
      itemCount: cart.length,
      subtotal: totals.subtotal,
      discountAmount: totals.totalDiscount,
      taxableAmount: totals.taxableAmount,
      gstType: 'NONE',
      totalTax: 0,
      labourCharge: totals.labourCharge,
      labourRatePerPiece: totals.labourRatePerPiece,
      autoCharge: totals.autoCharge,
      grandTotal: totals.grandTotal,
      amountPaid: totals.paidNum,
      pendingBalance: totals.pendingBalance,
      paymentMethod: resolvedMethod,
      paymentStatus: resolvedStatus,
      billStatus: 'active',
      publicToken: '',
      publicLinkRevoked: false,
      createdByUid: uid,
      createdByName: userAccount?.displayName || 'Cashier',
      notes: notes.trim(),
      createdAt: new Date(),
    };

    const receiptText = buildWhatsAppReceiptText({
      bill: draftBill,
      items: draftItems,
      business,
      products,
      publicUrl: window.location.origin,
      language,
    });

    const waUrl = buildWhatsAppDirectUrl(customerMobile, receiptText);
    openExternalLinkSafely(waUrl);

    if (customerMobile.trim()) {
      logMessageDispatch({
        channel: 'whatsapp',
        recipientMobile: customerMobile.trim(),
        billId: 'draft_cart',
        billNumber: draftBillNumber,
        messageBody: receiptText,
        status: 'opened_share_screen',
      }).catch(() => {});
    }
  };

  const activeModalBill = savedBill;
  const activeModalItems: BillItem[] = useMemo(() => {
    if (!activeModalBill) return [];
    return billItems.filter((bi) => bi.billId === activeModalBill.id);
  }, [activeModalBill, billItems]);

  return (
    <div className="space-y-4 animate-slp-in pb-28 lg:pb-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Visual Photo-First Product Catalog */}
        <div
          className={`lg:col-span-7 space-y-3.5 ${
            mobilePane === 'cart' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* Top Search & Action Controls Card */}
          <div className="bg-white dark:bg-slate-900 border border-[#E2DBD0] dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-sm shadow-[#07162B]/5">
            <div className="relative">
              <Search className="w-4 h-4 text-[#0F4C5C] dark:text-cyan-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isAdmin
                    ? tr(
                        language,
                        'Search product by name or code...',
                        'ఉత్పత్తి పేరు లేదా కోడ్‌తో వెతకండి...'
                      )
                    : tr(
                        language,
                        'Search product by name...',
                        'ఉత్పత్తి పేరుతో వెతకండి...'
                      )
                }
                className="w-full min-h-[44px] pl-10 pr-9 py-2.5 text-sm rounded-xl border border-[#DFD8CE] dark:border-slate-700 bg-[#F8F7F4] dark:bg-slate-950 text-[#0B1F3A] dark:text-slate-100 placeholder:text-[#64748B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label={tr(language, 'Clear search', 'శోధన క్లియర్ చేయండి')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#64748B] hover:text-[#0B1F3A]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => setCustomProdModal(true)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#07162B] via-[#0B2840] to-[#0F4C5C] hover:opacity-95 text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm shadow-[#07162B]/20 whitespace-nowrap shrink-0"
              >
                <PackagePlus className="w-4 h-4 text-[#5EEAD4]" />
                <span>{tr(language, 'Custom Product', 'కస్టమ్ ఉత్పత్తి')}</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => setPaperCamOpen(true)}
                title={tr(
                  language,
                  'Photo paper item list to add all to cart',
                  'కాగితంపై వ్రాసిన వస్తువుల జాబితాను ఫోటో తీసి కార్ట్‌లో సేవ్ చేయండి'
                )}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#EFEAE0] hover:bg-[#E5DDD3] dark:bg-slate-800 dark:hover:bg-slate-700 text-[#0B1F3A] dark:text-slate-100 border border-[#DFD8CE] dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Camera className="w-4 h-4 text-[#C86D1F]" />
                <span>{tr(language, 'Paper Photo', 'కాగితం ఫోటో')}</span>
              </motion.button>
            </div>

            {paperNotice && (
              <div className="px-3 py-2 rounded-xl bg-[#E7F6EC] dark:bg-emerald-950/50 border border-[#C5E8D1] dark:border-emerald-900 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                <span>{paperNotice}</span>
              </div>
            )}

          </div>

          {/* 2-Column Visual Photo-First Product Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-2 xl:grid-cols-3 gap-3 lg:max-h-[600px] lg:overflow-y-auto pr-0.5">
            {loadingData && products.length === 0 ? (
              Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={`prod-skel-${idx}`}
                  className="rounded-2xl overflow-hidden border border-[#E2DBD0] dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
                >
                  <div className="aspect-[4/3] w-full bg-[#EFEAE0] dark:bg-slate-800" />
                  <div className="p-3 space-y-2">
                    <div className="h-3.5 w-3/4 rounded bg-[#EFEAE0] dark:bg-slate-800" />
                    <div className="h-3 w-1/2 rounded bg-[#F5F1EA] dark:bg-slate-800" />
                    <div className="h-4 w-2/5 rounded bg-[#EFEAE0] dark:bg-slate-800 pt-1" />
                  </div>
                </div>
              ))
            ) : filteredProducts.length === 0 ? (
              <div className="col-span-2 xl:col-span-3 py-10 px-4 text-center rounded-2xl border border-dashed border-[#DFD8CE] dark:border-slate-800 bg-white/80 dark:bg-slate-900/50 space-y-2.5">
                <p className="text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                  {products.length === 0
                    ? tr(
                        language,
                        'No billing items available yet. Ask the owner to add products or use Custom Product.',
                        'బిల్లింగ్ వస్తువులు ఇంకా లేవు. యజమానిని ఉత్పత్తులు జోడించమని అడగండి లేదా కస్టమ్ ఉత్పత్తి ఉపయోగించండి.'
                      )
                    : tr(
                        language,
                        'No items match your current search.',
                        'మీ శోధనకు సరిపోలే వస్తువులు లేవు.'
                      )}
                </p>
                {search.trim() !== '' && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="inline-flex items-center min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0B1F3A] text-white text-xs font-semibold hover:bg-[#0F4C5C] transition"
                  >
                    {tr(language, 'Show All Items', 'అన్ని వస్తువులు చూపించు')}
                  </button>
                )}
              </div>
            ) : (
              filteredProducts.map((product) => {
                const variants = parseVariants(product.variantsSummary);
                const thumbSrc = resolveProductImage(product);
                const isCardPressed = pressedChip?.productId === product.id;
                const displayName = translateProductName(product, language);
                const displayUnit = translateUnit(product.unit, language);
                const isLowStock = product.stock <= (product.lowStockThreshold ?? 10);
                const inCartTotalQty = cart
                  .filter((c) => c.productId === product.id)
                  .reduce((sum, c) => sum + c.quantity, 0);
                const cardPrice =
                  variants.length > 0
                    ? Math.min(...variants.map((v) => v.price))
                    : product.sellingPrice;

                const handleCardTap = () => {
                  if (variants.length > 0) {
                    setVariantModalState({ product, openAdjustDirectly: false });
                  } else {
                    addToCart(product);
                  }
                };

                return (
                  <motion.div
                    key={product.id}
                    whileTap={{ scale: 0.97 }}
                    animate={isCardPressed ? { scale: [1, 1.025, 1] } : { scale: 1 }}
                    transition={{ duration: 0.22 }}
                    onClick={handleCardTap}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleCardTap();
                      }
                    }}
                    className={`group cursor-pointer rounded-2xl overflow-hidden border transition-all flex flex-col bg-white dark:bg-slate-900 select-none ${
                      isCardPressed
                        ? 'border-[#0E7490] ring-2 ring-[#22D3EE]/50 shadow-md shadow-[#0F4C5C]/15'
                        : inCartTotalQty > 0
                        ? 'border-[#0F4C5C]/65 shadow-sm shadow-[#0F4C5C]/10'
                        : 'border-[#E2DBD0] dark:border-slate-800 hover:border-[#0F4C5C]/50 shadow-sm shadow-[#07162B]/5'
                    }`}
                  >
                    {/* Full-Bleed Product Photo + Top-Right Stock Overlay */}
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#EFEAE0] dark:bg-slate-800">
                      <img
                  loading="lazy"
                  decoding="async"
                        src={thumbSrc}
                        alt={displayName}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const fallback = getDefaultProductImage(product.name, product.category);
                          if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
                        }}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />

                      {/* Subtle top scrim for crisp badge legibility */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/30 to-transparent"
                      />

                      {/* Top-Right Stock Tag (matches uploaded reference layout) */}
                      <span
                        className={`absolute top-2 right-2 px-2 py-0.5 rounded-lg text-[11px] font-bold backdrop-blur-sm shadow-sm tabular-nums ${
                          isLowStock
                            ? 'bg-[#9B1C1C]/90 text-white'
                            : 'bg-[#07162B]/80 text-white'
                        }`}
                      >
                        {product.stock} {displayUnit}
                      </span>

                      {/* Top-Left In-Bill Count Indicator */}
                      {inCartTotalQty > 0 && (
                        <motion.span
                          key={`card-qty-badge-${product.id}-${inCartTotalQty}`}
                          initial={prefersReducedMotion ? false : { scale: 0.55 }}
                          animate={
                            prefersReducedMotion
                              ? { scale: 1 }
                              : { scale: [0.55, 1.38, 0.86, 1.14, 1] }
                          }
                          transition={{ duration: 0.46, times: [0, 0.35, 0.62, 0.82, 1], ease: 'easeOut' }}
                          className="absolute top-2 left-2 px-2 py-0.5 rounded-lg bg-gradient-to-r from-[#FBBF24] to-[#F59E0B] text-[#07162B] font-mono text-[11px] font-extrabold shadow-md tabular-nums"
                        >
                          ×{inCartTotalQty}
                        </motion.span>
                      )}

                      {/* Instant "+1 Added" Pop Overlay */}
                      <AnimatePresence>
                        {isCardPressed && (
                          <motion.span
                            key={pressedChip?.nonce}
                            initial={{ opacity: 0, y: 8, scale: 0.75 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -12, scale: 0.9 }}
                            transition={{ duration: 0.35 }}
                            className="pointer-events-none absolute bottom-2 left-2 px-2.5 py-1 rounded-lg bg-[#0F4C5C] text-[#5EEAD4] text-[11px] font-bold shadow-lg"
                          >
                            {tr(language, '+1 Added', '+1 జోడించబడింది')}
                          </motion.span>
                        )}
                      </AnimatePresence>

                      {/* Bottom-Right Quick Fixed Price / Reduce Adjust Trigger */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setVariantModalState({ product, openAdjustDirectly: true });
                        }}
                        title={tr(language, 'Fixed Price & Reduce', 'స్థిర ధర & తగ్గింపు')}
                        aria-label={tr(language, `Adjust price for ${displayName}`, `${displayName} ధర మార్చండి`)}
                        className="absolute bottom-2 right-2 w-8 h-8 rounded-xl bg-white/92 hover:bg-white text-[#0B1F3A] border border-[#E2DBD0] shadow-md flex items-center justify-center transition active:scale-90"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 text-[#0F4C5C]" />
                      </button>
                    </div>

                    {/* Clean Card Info Body */}
                    <div className="p-2.5 sm:p-3 flex-1 flex flex-col justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <h3 className="text-sm font-bold text-[#0B1F3A] dark:text-white leading-snug truncate">
                          {displayName}
                        </h3>
                        {variants.length > 0 && hasVariantStocks(product.variantStocksSummary) && (
                          <div className="flex flex-wrap gap-1">
                            {variants.slice(0, 3).map((v) => {
                              const szQty = getVariantStock(product, v.label);
                              if (szQty === null) return null;
                              return (
                                <span
                                  key={v.label}
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold tabular-nums border ${
                                    szQty <= 0
                                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                                      : szQty <= (product.lowStockThreshold ?? 5)
                                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                                      : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {translateVariantLabel(v.label, language)}: {szQty}
                                </span>
                              );
                            })}
                            {variants.length > 3 && (
                              <span className="px-1 py-0.5 text-[9px] font-mono text-[#64748B]">
                                +{variants.length - 3}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-baseline justify-between gap-1.5 pt-0.5">
                        <span className="font-mono text-base font-extrabold text-[#0B1F3A] dark:text-white tabular-nums">
                          ₹{cardPrice}
                        </span>
                        <span className="text-[11px] font-mono text-[#64748B] dark:text-slate-400 truncate">
                          {variants.length > 0
                            ? tr(language, `${variants.length} sizes`, `${variants.length} సైజులు`)
                            : isAdmin
                            ? product.productCode
                            : displayUnit}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                );
              })
            )}
          </div>

          {/* Desktop Floating View Bill Notification Bar (when items in cart) */}
          <AnimatePresence>
            {cart.length > 0 && (
              <motion.div
                key="desktop-view-bill-bar"
                initial={{ opacity: 0, y: 16, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                className="hidden lg:block sticky bottom-3 z-20"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={handleOpenBillView}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenBillView();
                    }
                  }}
                  className="w-full cursor-pointer rounded-[22px] bg-gradient-to-r from-[#07162B] via-[#0B2542] to-[#0F4C5C] text-white p-2.5 pl-3.5 shadow-2xl shadow-[#07162B]/35 border border-[#2DD4BF]/35 flex items-center justify-between gap-3 hover:brightness-105 transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative w-12 h-12 rounded-2xl bg-[#0E4A5C]/90 border border-[#2DD4BF]/40 flex items-center justify-center shrink-0">
                      <motion.div
                        key={`desktop-bag-${badgeBounceNonce}`}
                        initial={
                          prefersReducedMotion || badgeBounceNonce === 0
                            ? false
                            : { scale: 0.85, rotate: -10 }
                        }
                        animate={{ scale: 1, rotate: 0 }}
                        transition={{ type: 'spring', stiffness: 520, damping: 12 }}
                      >
                        <ShoppingBag className="w-5 h-5 text-[#5EEAD4]" />
                      </motion.div>
                      {!prefersReducedMotion && badgeBounceNonce > 0 && (
                        <motion.span
                          key={`desktop-badge-ring-${badgeBounceNonce}`}
                          initial={{ scale: 0.85, opacity: 0.85 }}
                          animate={{ scale: 1.95, opacity: 0 }}
                          transition={{ duration: 0.45, ease: 'easeOut' }}
                          className="pointer-events-none absolute -top-1.5 -right-1.5 min-w-[22px] h-[22px] rounded-full border-2 border-[#FBBF24]"
                          aria-hidden="true"
                        />
                      )}
                      <motion.span
                        key={`desktop-badge-${badgeBounceNonce}`}
                        initial={
                          prefersReducedMotion || badgeBounceNonce === 0
                            ? false
                            : { scale: 0.55, y: 4 }
                        }
                        animate={
                          prefersReducedMotion || badgeBounceNonce === 0
                            ? { scale: 1, y: 0 }
                            : { scale: [0.55, 1.48, 0.84, 1.2, 0.95, 1], y: [4, -5, 1, -2, 0, 0] }
                        }
                        transition={{ duration: 0.56, times: [0, 0.3, 0.54, 0.74, 0.88, 1], ease: 'easeOut' }}
                        className="absolute -top-1.5 -right-1.5 min-w-[22px] h-[22px] px-1 rounded-full bg-gradient-to-br from-[#FBBF24] to-[#D97706] text-[#07162B] font-mono text-[11px] font-extrabold flex items-center justify-center shadow"
                      >
                        {cart.length}
                      </motion.span>
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#7DD3FC] truncate">
                        {cart.length} {tr(language, 'items in bill', 'వస్తువులు బిల్‌లో')} · {totalUnitsInCart}{' '}
                        {tr(language, 'pcs', 'పీసులు')}
                      </div>
                      <div className="text-xl font-extrabold font-mono tabular-nums text-white leading-tight">
                        <BouncingGrandTotal
                          value={totals.grandTotal}
                          bounceNonce={totalBounceNonce}
                          origin="left"
                          highlightClassName="text-[#FDE68A]"
                        />
                      </div>
                    </div>
                  </div>
                  <span className="min-h-[44px] px-5 rounded-2xl bg-gradient-to-r from-[#2DD4BF] via-[#22D3EE] to-[#60A5FA] text-[#07162B] font-extrabold text-sm inline-flex items-center gap-1.5 shadow-lg shadow-[#22D3EE]/30 whitespace-nowrap shrink-0">
                    <span>{tr(language, 'View Cart', 'కార్ట్ చూడండి')}</span>
                    <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Right: Customer, Cart & Payment */}
        <div
          ref={cartPanelRef}
          className={`lg:col-span-5 bg-white dark:bg-slate-900 border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm shadow-[#07162B]/6 transition-all ${
            billHighlight
              ? 'border-[#0E7490] ring-2 ring-[#22D3EE]/50'
              : 'border-[#E2DBD0] dark:border-slate-800'
          } ${mobilePane === 'products' ? 'hidden lg:block' : 'block'}`}
        >
          {/* Back to Product Selection (Mobile) */}
          <div className="lg:hidden flex items-center justify-between pb-3 border-b border-[#E2DBD0]">
            <button
              type="button"
              onClick={() => setMobilePane('products')}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#EFEAE0] text-[#0B1F3A] text-xs font-bold hover:bg-[#E5DDD3] transition"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#C86D1F]" />
              {tr(language, 'Select Products', 'ఉత్పత్తులు ఎంచుకోండి')}
            </button>
            <span className="text-xs font-mono font-bold text-[#0F4C5C]">
              {totalUnitsInCart} {tr(language, 'pcs', 'పీసులు')} ·{' '}
              <BouncingGrandTotal
                value={totals.grandTotal}
                bounceNonce={totalBounceNonce}
                origin="right"
                highlightClassName="text-[#15803D]"
              />
            </span>
          </div>

          {/* Restored Draft Notice (only shown when a previous in-progress order was recovered) */}
          <AnimatePresence>
            {restoredDraftCount !== null && cart.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FFF8EE] dark:bg-amber-950/40 border border-[#E8C89B] dark:border-amber-800/70 text-[11px] text-[#7A3B08] dark:text-amber-200"
              >
                <span className="font-medium leading-snug">
                  {tr(
                    language,
                    `Recovered ${restoredDraftCount} item(s) from your unfinished order.`,
                    `మీ అసంపూర్తి ఆర్డర్ నుండి ${restoredDraftCount} వస్తువు(లు) తిరిగి పొందబడ్డాయి.`
                  )}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleClearSavedDraft}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#DFC29B] dark:border-amber-800 text-[#B45309] dark:text-amber-300 font-semibold hover:bg-[#FEF3E2] transition"
                  >
                    {tr(language, 'Clear', 'తొలగించు')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestoredDraftCount(null)}
                    aria-label={tr(language, 'Dismiss notice', 'సూచనను మూసివేయండి')}
                    className="p-1 rounded-lg text-[#9A5B13] hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Customer Selection */}
          <div className="space-y-2.5 pb-4 border-b border-[#E5DDD3] dark:border-slate-800">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[#2D3138] dark:text-slate-200">
                {tr(language, 'Customer', 'కస్టమర్')}
              </label>
              <button
                type="button"
                onClick={() => setQuickCustModal(true)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#9A4307] dark:text-sky-400 hover:underline"
              >
                <UserPlus className="w-3.5 h-3.5" /> {tr(language, 'Save New Customer', 'కొత్త కస్టమర్‌ను సేవ్ చేయండి')}
              </button>
            </div>
            <select
              value={selectedCustomerId}
              onChange={(e) => handleSelectCustomer(e.target.value)}
              className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950 text-[#0A2240] dark:text-slate-100"
            >
              <option value="">{tr(language, 'Walk-in / Custom Customer', 'సాధారణ / కొత్త కస్టమర్')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.mobile ? `(${c.mobile})` : ''}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={tr(language, 'Customer Name *', 'కస్టమర్ పేరు *')}
                className="px-3 py-2 text-xs rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-950 text-[#0A2240] dark:text-slate-100"
              />
              <input
                type="tel"
                value={customerMobile}
                onChange={(e) => setCustomerMobile(e.target.value)}
                placeholder={tr(language, 'WhatsApp / Mobile', 'వాట్సాప్ / మొబైల్')}
                className="px-3 py-2 text-xs rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-950 text-[#0A2240] dark:text-slate-100"
              />
            </div>
            {customerMobile.trim().length > 0 && (
              <div className="flex items-center gap-1.5 text-[11px] font-medium">
                <MessageCircle
                  className={`w-3.5 h-3.5 shrink-0 ${
                    formatWhatsAppPhone(customerMobile) ? 'text-[#16A34A]' : 'text-amber-600'
                  }`}
                />
                {formatWhatsAppPhone(customerMobile) ? (
                  <span className="text-[#15803D] dark:text-emerald-400">
                    {tr(
                      language,
                      `1-Click WhatsApp ready for ${formatReadableWhatsAppPhone(customerMobile)} (works even if unsaved)`,
                      `${formatReadableWhatsAppPhone(customerMobile)} కు 1-క్లిక్ వాట్సాప్ సిద్ధం (కాంటాక్ట్ సేవ్ లేకపోయినా వెళ్తుంది)`
                    )}
                  </span>
                ) : (
                  <span className="text-[#9A4307] dark:text-amber-400">
                    {tr(
                      language,
                      'Enter 10-digit mobile number for 1-click WhatsApp receipt send',
                      '1-క్లిక్ వాట్సాప్ రసీదు పంపడానికి 10 అంకెల మొబైల్ నంబర్ నమోదు చేయండి'
                    )}
                  </span>
                )}
              </div>
            )}
            <input
              type="text"
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              placeholder={tr(language, 'Delivery Address / Site (Optional)', 'డెలివరీ చిరునామా / సైట్ (ఐచ్ఛికం)')}
              className="w-full px-3 py-2 text-xs rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-950 text-[#0A2240] dark:text-slate-100"
            />
          </div>

          {/* Cart Items Header with Bouncing Item Count Badge */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2">
              <div className="relative inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#0A2240]/8 dark:bg-slate-800 text-[#0A2240] dark:text-[#5EEAD4]">
                <ShoppingBag className="w-3.5 h-3.5" />
                {cart.length > 0 && !prefersReducedMotion && badgeBounceNonce > 0 && (
                  <motion.span
                    key={`panel-badge-ring-${badgeBounceNonce}`}
                    initial={{ scale: 0.8, opacity: 0.85 }}
                    animate={{ scale: 2, opacity: 0 }}
                    transition={{ duration: 0.45, ease: 'easeOut' }}
                    className="pointer-events-none absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] rounded-full border-2 border-[#F59E0B]"
                    aria-hidden="true"
                  />
                )}
                {cart.length > 0 && (
                  <motion.span
                    key={`panel-badge-${badgeBounceNonce}`}
                    initial={
                      prefersReducedMotion || badgeBounceNonce === 0
                        ? false
                        : { scale: 0.55, y: 3 }
                    }
                    animate={
                      prefersReducedMotion || badgeBounceNonce === 0
                        ? { scale: 1, y: 0 }
                        : { scale: [0.55, 1.48, 0.84, 1.2, 0.95, 1], y: [3, -4, 1, -2, 0, 0] }
                    }
                    transition={{ duration: 0.56, times: [0, 0.3, 0.54, 0.74, 0.88, 1], ease: 'easeOut' }}
                    className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-br from-[#FBBF24] to-[#D97706] text-[#07162B] font-mono text-[10px] font-extrabold flex items-center justify-center shadow-sm tabular-nums"
                  >
                    {cart.length}
                  </motion.span>
                )}
              </div>
              <span className="text-xs font-bold text-[#0A2240] dark:text-white">
                {tr(language, 'Bill Cart', 'బిల్ కార్ట్')}
              </span>
            </div>
            <span className="text-[11px] font-mono font-semibold text-[#6D665E] dark:text-slate-400 tabular-nums">
              {cart.length} {tr(language, 'items', 'వస్తువులు')} · {totalUnitsInCart} {tr(language, 'pcs', 'పీసులు')}
            </span>
          </div>

          {/* Cart Items with Images */}
          <div ref={cartListRef} className="space-y-2.5 max-h-72 overflow-y-auto overflow-x-hidden pr-0.5">
            <AnimatePresence mode="popLayout" initial={false}>
              {cart.length === 0 ? (
                <motion.div
                  key="empty-cart"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  className="py-8 text-center text-xs text-[#8A8279] border border-dashed border-[#E5DDD3] dark:border-slate-800 rounded-xl"
                >
                  {tr(
                    language,
                    'Select products or size variants to build a bill.',
                    'బిల్ తయారు చేయడానికి ఉత్పత్తులు లేదా సైజులను ఎంచుకోండి.'
                  )}
                </motion.div>
              ) : (
                cart.map((item, idx) => {
                  const itemKey = cartItemKeys[idx];
                  const isNewlyAdded = newlyAddedKeys.has(itemKey);
                  const matchedProd = products.find((p) => p.id === item.productId);
                  const imgSrc = item.imageUrl || resolveProductImage(matchedProd, item.productName);
                  const cartItemTitle = translateCartProductName(
                    item.productName,
                    item.productId,
                    products,
                    language
                  );
                  const cartVariantText = translateVariantLabel(item.variantLabel, language);
                  const fixedPrice = resolveCartItemFixedPrice(item, matchedProd);
                  const reducePerPc = Math.max(0, Math.round((fixedPrice - item.unitPrice) * 100) / 100);
                  const lineNet = Math.max(0, item.quantity * item.unitPrice - (item.discount || 0));
                  const isPriceModified = Math.abs(item.unitPrice - fixedPrice) >= 0.01 || (item.discount || 0) > 0;
                  return (
                    <motion.div
                      key={itemKey}
                      layout="position"
                      initial={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, scale: 0.92, y: -8 }
                      }
                      animate={
                        prefersReducedMotion
                          ? { opacity: 1 }
                          : { opacity: 1, scale: 1, y: 0 }
                      }
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, scale: 0.94, x: 18 }
                      }
                      transition={
                        prefersReducedMotion
                          ? { duration: 0.12 }
                          : {
                              type: 'spring',
                              stiffness: 460,
                              damping: 28,
                              mass: 0.75,
                              opacity: { duration: 0.16, ease: 'easeOut' },
                            }
                      }
                      className={`p-3 rounded-xl border space-y-2 transition-colors duration-300 ${
                        isNewlyAdded
                          ? 'border-[#C86D1F]/70 dark:border-amber-400/70 bg-[#FFF8EE] dark:bg-amber-950/25 shadow-sm shadow-[#C86D1F]/15'
                          : 'border-[#E5DDD3] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                  loading="lazy"
                  decoding="async"
                            src={imgSrc}
                            alt={cartItemTitle}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              const fallback = getDefaultProductImage(item.productName);
                              if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
                            }}
                            className="w-10 h-10 rounded-lg object-cover border border-[#E5DDD3] dark:border-slate-700 bg-white shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#0A2240] dark:text-white truncate">
                              {cartItemTitle} {cartVariantText ? `(${cartVariantText})` : ''}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                              <span className="px-1.5 py-0.5 rounded bg-[#E5DDD3]/60 dark:bg-slate-800 text-[#0A2240] dark:text-slate-200 font-semibold">
                                {tr(language, 'Fixed', 'స్థిర ధర')}: ₹{fixedPrice.toFixed(2)}
                              </span>
                              {matchedProd && (() => {
                                const szStock = item.variantLabel
                                  ? getVariantStock(matchedProd, item.variantLabel)
                                  : null;
                                const availQty = szStock !== null ? szStock : Number(matchedProd.stock || 0);
                                const exceeds = item.quantity > availQty;
                                return (
                                  <span
                                    className={`px-1.5 py-0.5 rounded font-semibold ${
                                      availQty <= 0 || exceeds
                                        ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                        : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                    }`}
                                  >
                                    {tr(language, 'Qty Avail', 'స్టాక్')}: {availQty}
                                  </span>
                                );
                              })()}
                              {reducePerPc > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-[#E7F6EC] dark:bg-emerald-950/60 text-[#15803D] dark:text-emerald-300 font-semibold">
                                  -₹{reducePerPc.toFixed(2)}/{tr(language, 'pc', 'పీస్')}
                                </span>
                              )}
                              {isPriceModified && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateCartItem(idx, {
                                      fixedPrice,
                                      unitPrice: fixedPrice,
                                      discount: 0,
                                    })
                                  }
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-[#DFD7CC] dark:border-slate-700 text-[#9A4307] dark:text-sky-400 hover:underline font-sans font-semibold"
                                >
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  {tr(language, 'Reset', 'రీసెట్')}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeCartItem(idx)}
                          className="text-[#8A8279] hover:text-[#C23B2B] p-1"
                          aria-label={tr(language, 'Remove item', 'తొలగించండి')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* 1st Fixed Price, 2nd Reduce & Direct Bill Rate Controls */}
                      <div className="grid grid-cols-3 gap-2 text-[11px]">
                        <div>
                          <label className="block text-[10px] font-medium text-[#6D665E] dark:text-slate-400 mb-0.5">
                            {tr(language, 'Fixed Price (₹)', 'స్థిర ధర (₹)')}
                          </label>
                          <div className="w-full px-2 py-1 font-mono text-xs font-semibold rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#F3EDE5]/70 dark:bg-slate-900/70 text-[#0A2240] dark:text-slate-200 tabular-nums">
                            ₹{fixedPrice.toFixed(2)}
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10px] font-medium text-[#6D665E] dark:text-slate-400 mb-0.5">
                            {tr(language, 'Reduce (₹/pc)', 'తగ్గింపు (₹/పీస్)')}
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={reducePerPc === 0 ? '' : reducePerPc}
                            placeholder="0"
                            aria-label={tr(language, `Reduce per piece for ${cartItemTitle}`, `${cartItemTitle} ధర తగ్గింపు`)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const red = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
                              const nextRate = Math.max(0, Math.round((fixedPrice - red) * 100) / 100);
                              updateCartItem(idx, {
                                fixedPrice,
                                unitPrice: nextRate,
                                discount: 0,
                              });
                            }}
                            className="w-full px-2 py-1 font-mono text-xs font-semibold rounded-lg border border-[#DFD7CC] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#15803D] dark:text-emerald-400 focus:outline-none focus:ring-1 focus:ring-[#0A2240]"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-medium text-[#6D665E] dark:text-slate-400 mb-0.5">
                            {tr(language, 'Bill Rate (₹)', 'బిల్ ధర (₹)')}
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            aria-label={tr(language, `Price for ${cartItemTitle}`, `${cartItemTitle} ధర`)}
                            value={item.unitPrice}
                            onChange={(e) =>
                              updateCartItem(idx, {
                                fixedPrice,
                                unitPrice: Math.max(0, Number(e.target.value) || 0),
                                discount: 0,
                              })
                            }
                            className="w-full px-2 py-1 font-mono text-xs font-semibold rounded-lg border border-[#DFD7CC] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0A2240] dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-[#0A2240]"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => updateCartItem(idx, { quantity: Math.max(1, item.quantity - 1) })}
                            className="p-1.5 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            value={item.quantity}
                            onChange={(e) =>
                              updateCartItem(idx, { quantity: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="w-12 text-center font-mono text-xs py-1 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => updateCartItem(idx, { quantity: item.quantity + 1 })}
                            className="p-1.5 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>

                        <motion.span
                          key={`${itemKey}-${item.quantity}-${lineNet.toFixed(2)}`}
                          initial={prefersReducedMotion ? false : { scale: 1.12 }}
                          animate={{ scale: 1 }}
                          transition={{ type: 'spring', stiffness: 520, damping: 26 }}
                          className="font-mono font-bold tabular-nums text-xs text-[#0A2240] dark:text-white text-right origin-right"
                        >
                          ₹{lineNet.toFixed(2)}
                        </motion.span>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </AnimatePresence>
          </div>

          {/* Discount, Charges & Payment Controls */}
          <div className="space-y-3 pt-3 border-t border-[#E5DDD3] dark:border-slate-800 text-xs">
            <div>
              <label className="block text-[#6D665E] mb-1">
                {tr(language, 'Direct Bill Discount (₹)', 'నేరుగా బిల్ డిస్కౌంట్ (₹)')}
              </label>
              <input
                type="number"
                min={0}
                value={overallDiscount}
                onChange={(e) => setOverallDiscount(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 font-mono rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            {/* Optional Labour Charges (per-piece or total) & Auto Charges */}
            <div className="p-3 rounded-xl border border-[#E5DDD3] dark:border-slate-800 bg-[#F6F1EA] dark:bg-slate-950/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#0A2240] dark:text-slate-200">
                  {tr(language, 'Additional Charges (If Applicable)', 'అదనపు ఛార్జీలు (వర్తిస్తే)')}
                </span>
                {cart.length > 0 && (
                  <span className="text-[11px] font-mono font-semibold text-[#9A4307] dark:text-sky-400">
                    {tr(language, `Cart: ${totalUnitsInCart} pcs`, `కార్ట్: ${totalUnitsInCart} పీసులు`)}
                  </span>
                )}
              </div>

              {/* Labour Charge Toggle + Per-Piece / Fixed Controls */}
              <div className="space-y-2">
                <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                  <span className="inline-flex items-center gap-2 font-semibold text-[#2D3138] dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={labourApplicable}
                      onChange={(e) => setLabourApplicable(e.target.checked)}
                      className="w-4 h-4 rounded border-[#DFD7CC] text-[#9A4307] focus:ring-[#0A2240]"
                    />
                    <HardHat className="w-3.5 h-3.5 text-[#9A4307]" />
                    <span>{tr(language, 'Labour Charges', 'లేబర్ ఛార్జీలు')}</span>
                  </span>
                  {labourApplicable && (
                    <span className="font-mono font-bold text-[#0A2240] dark:text-white">
                      +{formatCurrency(totals.labourCharge)}
                    </span>
                  )}
                </label>

                {labourApplicable && (
                  <div className="pl-6 space-y-2">
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() => setLabourMode('per_piece')}
                        className={`py-1 px-2 rounded-md text-[11px] font-semibold transition ${
                          labourMode === 'per_piece'
                            ? 'bg-[#0A2240] text-white shadow-sm'
                            : 'text-[#6D665E] dark:text-slate-300'
                        }`}
                      >
                        {tr(language, `Per Piece (×${totalUnitsInCart})`, `పీస్‌కు (×${totalUnitsInCart})`)}
                      </button>
                      <button
                        type="button"
                        onClick={() => setLabourMode('fixed')}
                        className={`py-1 px-2 rounded-md text-[11px] font-semibold transition ${
                          labourMode === 'fixed'
                            ? 'bg-[#0A2240] text-white shadow-sm'
                            : 'text-[#6D665E] dark:text-slate-300'
                        }`}
                      >
                        {tr(language, 'Total Amount', 'మొత్తం విలువ')}
                      </button>
                    </div>

                    {labourMode === 'per_piece' ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={labourRatePerPiece}
                          onChange={(e) => setLabourRatePerPiece(e.target.value)}
                          placeholder={tr(language, 'Rate per piece (₹)', 'ఒక్కో పీస్ ధర (₹)')}
                          className="w-32 px-2.5 py-1.5 font-mono rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <span className="text-[11px] font-mono text-[#6D665E] dark:text-slate-400">
                          {totalUnitsInCart} {tr(language, 'pcs', 'పీసులు')} × ₹
                          {(Number(labourRatePerPiece) || 0).toFixed(2)} ={' '}
                          <strong className="text-[#0A2240] dark:text-white">
                            {formatCurrency(totals.labourCharge)}
                          </strong>
                        </span>
                      </div>
                    ) : (
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={labourFixedAmount}
                        onChange={(e) => setLabourFixedAmount(e.target.value)}
                        placeholder={tr(language, 'Total labour charges (₹)', 'మొత్తం లేబర్ ఛార్జీ (₹)')}
                        className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Auto / Transport Charges Toggle + Amount */}
              <div className="space-y-2 pt-1.5 border-t border-[#E5DDD3] dark:border-slate-800">
                <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                  <span className="inline-flex items-center gap-2 font-semibold text-[#2D3138] dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={autoApplicable}
                      onChange={(e) => setAutoApplicable(e.target.checked)}
                      className="w-4 h-4 rounded border-[#DFD7CC] text-[#9A4307] focus:ring-[#0A2240]"
                    />
                    <Truck className="w-3.5 h-3.5 text-[#9A4307]" />
                    <span>{tr(language, 'Auto Charges', 'ఆటో ఛార్జీలు')}</span>
                  </span>
                  {autoApplicable && (
                    <span className="font-mono font-bold text-[#0A2240] dark:text-white">
                      +{formatCurrency(totals.autoCharge)}
                    </span>
                  )}
                </label>

                {autoApplicable && (
                  <div className="pl-6">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={autoChargeInput}
                      onChange={(e) => setAutoChargeInput(e.target.value)}
                      placeholder={tr(language, 'Auto / transport charge (₹)', 'ఆటో / రవాణా ఛార్జీ (₹)')}
                      className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[#6D665E] mb-1">
                  {tr(language, 'Payment Method', 'చెల్లింపు విధానం')}
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => {
                    const next = e.target.value as PaymentMethod;
                    setPaymentMethod(next);
                    if (next !== 'Cash') setCashTenderedInput('');
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="Cash">{tr(language, 'Cash', 'నగదు')}</option>
                  <option value="UPI">{tr(language, 'UPI (PhonePe / GPay)', 'యూపీఐ (ఫోన్‌పే / జీపే)')}</option>
                  <option value="Bank Transfer">{tr(language, 'Bank Transfer', 'బ్యాంక్ బదిలీ')}</option>
                  <option value="Other">{tr(language, 'Other', 'ఇతర')}</option>
                  <option value="Unpaid">{tr(language, 'Credit / Due Later', 'అప్పు / తర్వాత చెల్లింపు')}</option>
                </select>
              </div>
              <div>
                <label className="block text-[#6D665E] mb-1">
                  {tr(language, 'Amount Paid (₹)', 'చెల్లించిన మొత్తం (₹)')}
                </label>
                <input
                  type="number"
                  min={0}
                  placeholder={totals.grandTotal.toFixed(2)}
                  value={paymentMethod === 'Unpaid' ? '0' : amountPaidInput}
                  disabled={paymentMethod === 'Unpaid'}
                  onChange={(e) => setAmountPaidInput(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {paymentMethod === 'Cash' && totals.grandTotal > 0 && (
              <CashTenderCalculator
                payableAmount={totals.paidNum}
                language={language}
                tenderedInput={cashTenderedInput}
                onTenderedChange={setCashTenderedInput}
                onApplyPartialPaid={(amt) => setAmountPaidInput(String(amt))}
              />
            )}

            {paymentMethod !== 'Cash' && paymentMethod !== 'Unpaid' && (
              <input
                type="text"
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder={tr(
                  language,
                  'UPI / PhonePe / Bank Transaction Reference',
                  'యూపీఐ / ఫోన్‌పే / బ్యాంక్ లావాదేవీ నంబర్'
                )}
                className="w-full px-3 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            )}

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={tr(
                language,
                'Bill remarks or delivery note (Optional)',
                'బిల్ గమనికలు లేదా డెలివరీ నోట్ (ఐచ్ఛికం)'
              )}
              className="w-full px-3 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          {/* Totals Box */}
          <div className="p-4 rounded-xl bg-[#FAF8F5] dark:bg-slate-950 border border-[#E5DDD3] dark:border-slate-800 space-y-1.5 text-xs font-mono">
            <div className="flex justify-between text-[#6D665E] dark:text-slate-400">
              <span className="font-sans">{tr(language, 'Subtotal', 'ఉప మొత్తం')}</span>
              <span className="tabular-nums">{formatCurrency(totals.subtotal)}</span>
            </div>
            {totals.totalDiscount > 0 && (
              <div className="flex justify-between text-[#15803D] dark:text-emerald-400">
                <span className="font-sans">{tr(language, 'Discount', 'డిస్కౌంట్')}</span>
                <span className="tabular-nums">-{formatCurrency(totals.totalDiscount)}</span>
              </div>
            )}
            {totals.labourCharge > 0 && (
              <div className="flex justify-between text-[#2D3138] dark:text-slate-300">
                <span className="font-sans">
                  {totals.labourRatePerPiece > 0
                    ? tr(
                        language,
                        `Labour (${totalUnitsInCart} pcs × ₹${totals.labourRatePerPiece.toFixed(2)})`,
                        `లేబర్ ఛార్జీలు (${totalUnitsInCart} పీసులు × ₹${totals.labourRatePerPiece.toFixed(2)})`
                      )
                    : tr(language, 'Labour Charges', 'లేబర్ ఛార్జీలు')}
                </span>
                <span className="tabular-nums">+{formatCurrency(totals.labourCharge)}</span>
              </div>
            )}
            {totals.autoCharge > 0 && (
              <div className="flex justify-between text-[#2D3138] dark:text-slate-300">
                <span className="font-sans">{tr(language, 'Auto Charges', 'ఆటో ఛార్జీలు')}</span>
                <span className="tabular-nums">+{formatCurrency(totals.autoCharge)}</span>
              </div>
            )}
            <div className="flex justify-between items-baseline text-base font-bold text-[#0A2240] dark:text-white pt-2 border-t border-[#E5DDD3] dark:border-slate-800">
              <span className="font-sans">{tr(language, 'Grand Total', 'మొత్తం బిల్')}</span>
              <BouncingGrandTotal
                value={totals.grandTotal}
                bounceNonce={totalBounceNonce}
                origin="right"
                highlightClassName="text-[#0F766E] dark:text-[#5EEAD4]"
              />
            </div>
            <div className="flex justify-between text-[#15803D] dark:text-emerald-400">
              <span className="font-sans">{tr(language, 'Paying Now', 'ఇప్పుడు చెల్లిస్తున్నది')}</span>
              <AnimatedNumber value={totals.paidNum} format={(n) => formatCurrency(n)} />
            </div>
            <div
              className={`flex justify-between font-semibold ${
                totals.pendingBalance > 0
                  ? 'text-[#9A4307] dark:text-amber-400'
                  : 'text-[#15803D] dark:text-emerald-400'
              }`}
            >
              <span className="font-sans">
                {totals.pendingBalance > 0
                  ? tr(language, 'Due Balance (Shows QR)', 'బాకీ మొత్తం (QR చూపిస్తుంది)')
                  : tr(language, 'Status', 'స్థితి')}
              </span>
              <span className="tabular-nums">
                {totals.pendingBalance > 0
                  ? formatCurrency(totals.pendingBalance)
                  : tr(language, 'AMOUNT PAID', 'చెల్లింపు పూర్తయింది')}
              </span>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-[#FCE8E6] dark:bg-rose-950/50 border border-[#F5C6C0] dark:border-rose-800 text-xs text-[#C23B2B] dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleSaveBill}
              disabled={saving || cart.length === 0}
              className="w-full py-3.5 px-4 rounded-xl bg-[#0A2240] hover:bg-[#13325B] text-white text-sm font-semibold flex items-center justify-center gap-2 transition active:scale-[0.99] disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              {saving
                ? tr(language, 'Confirming with Cloud Server...', 'క్లౌడ్ సర్వర్‌లో సేవ్ అవుతోంది...')
                : tr(language, 'Save & Generate Bill', 'సేవ్ చేసి బిల్ తయారు చేయండి')}
            </button>

            <button
              type="button"
              onClick={handleShareCartWhatsApp}
              disabled={saving || cart.length === 0}
              className="w-full py-3.5 px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.99] disabled:opacity-50"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>{tr(language, 'Share via WhatsApp', 'వాట్సాప్‌లో షేర్ చేయండి')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Vibrant Floating Bottom "View Bill" Cart Notification Bar (Mobile) */}
      <AnimatePresence>
        {mobilePane === 'products' && cart.length > 0 && (
          <motion.div
            key="mobile-view-bill-bar"
            initial={{ y: 36, opacity: 0, scale: 0.95 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 36, opacity: 0, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            className="lg:hidden fixed bottom-[86px] inset-x-3 z-30"
          >
            <button
              type="button"
              onClick={handleOpenBillView}
              className="w-full rounded-[22px] bg-gradient-to-r from-[#07162B] via-[#0B2542] to-[#0F4C5C] text-white p-2.5 pl-3.5 shadow-2xl shadow-[#07162B]/45 border border-[#2DD4BF]/40 flex items-center justify-between gap-3 active:scale-[0.98] transition"
            >
              <div className="flex items-center gap-3 min-w-0 text-left">
                <div className="relative w-11 h-11 rounded-2xl bg-[#0E4A5C]/90 border border-[#2DD4BF]/40 flex items-center justify-center shrink-0">
                  <motion.div
                    key={`mobile-bag-${badgeBounceNonce}`}
                    initial={
                      prefersReducedMotion || badgeBounceNonce === 0
                        ? false
                        : { scale: 0.85, rotate: -10 }
                    }
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: 'spring', stiffness: 520, damping: 12 }}
                  >
                    <ShoppingBag className="w-5 h-5 text-[#5EEAD4]" />
                  </motion.div>
                  {!prefersReducedMotion && badgeBounceNonce > 0 && (
                    <motion.span
                      key={`mobile-badge-ring-${badgeBounceNonce}`}
                      initial={{ scale: 0.85, opacity: 0.85 }}
                      animate={{ scale: 1.95, opacity: 0 }}
                      transition={{ duration: 0.45, ease: 'easeOut' }}
                      className="pointer-events-none absolute -top-1.5 -right-1.5 min-w-[22px] h-[22px] rounded-full border-2 border-[#FBBF24]"
                      aria-hidden="true"
                    />
                  )}
                  <motion.span
                    key={`mobile-badge-${badgeBounceNonce}`}
                    initial={
                      prefersReducedMotion || badgeBounceNonce === 0
                        ? false
                        : { scale: 0.55, y: 4 }
                    }
                    animate={
                      prefersReducedMotion || badgeBounceNonce === 0
                        ? { scale: 1, y: 0 }
                        : { scale: [0.55, 1.48, 0.84, 1.2, 0.95, 1], y: [4, -5, 1, -2, 0, 0] }
                    }
                    transition={{ duration: 0.56, times: [0, 0.3, 0.54, 0.74, 0.88, 1], ease: 'easeOut' }}
                    className="absolute -top-1.5 -right-1.5 min-w-[22px] h-[22px] px-1 rounded-full bg-gradient-to-br from-[#FBBF24] to-[#D97706] text-[#07162B] font-mono text-[11px] font-extrabold flex items-center justify-center shadow-md"
                  >
                    {cart.length}
                  </motion.span>
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#7DD3FC] truncate">
                    {cart.length} {tr(language, 'items in bill', 'వస్తువులు బిల్‌లో')} · {totalUnitsInCart}{' '}
                    {tr(language, 'pcs', 'పీసులు')}
                  </div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-white leading-tight">
                    <BouncingGrandTotal
                      value={totals.grandTotal}
                      bounceNonce={totalBounceNonce}
                      origin="left"
                      highlightClassName="text-[#FDE68A]"
                    />
                  </div>
                </div>
              </div>
              <span className="min-h-[44px] px-4 rounded-2xl bg-gradient-to-r from-[#2DD4BF] via-[#22D3EE] to-[#60A5FA] text-[#07162B] font-extrabold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-lg shadow-[#22D3EE]/30 whitespace-nowrap shrink-0">
                <span>{tr(language, 'View Cart', 'కార్ట్ చూడండి')}</span>
                <ArrowRight className="w-4 h-4 stroke-[2.5]" />
              </span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Select Size / Variant & Quick Fixed-Price Reduce Modal */}
      {variantModalState && (
        <ProductVariantSelectModal
          product={variantModalState.product}
          openAdjustDirectly={Boolean(variantModalState.openAdjustDirectly)}
          cart={cart}
          language={language}
          onClose={() => setVariantModalState(null)}
          onQuickAddVariant={(variantLabel, variantPrice) => {
            addToCart(variantModalState.product, variantLabel, variantPrice);
            setVariantModalState(null);
          }}
          onDirectAdd={(variantLabel, fixedPrice, unitPrice, quantity) => {
            addToCart(variantModalState.product, variantLabel, fixedPrice, {
              fixedPrice,
              customUnitPrice: unitPrice,
              quantity,
              discount: 0,
            });
            setVariantModalState(null);
          }}
        />
      )}

      {/* Custom Product Quick-Add Modal */}
      {customProdModal && (
        <CustomProductModal
          language={language}
          onClose={() => setCustomProdModal(false)}
          onAdd={(item) => {
            setCart((prev) => [...prev, item]);
            setCustomProdModal(false);
          }}
        />
      )}

      {quickCustModal && (
        <QuickCustomerModal
          language={language}
          initialName={
            customerName === 'Walk-in Customer' || customerName === 'సాధారణ కస్టమర్' ? '' : customerName
          }
          initialMobile={customerMobile}
          initialAddress={customerAddress}
          onClose={() => setQuickCustModal(false)}
          onSave={async (data) => {
            const newId = await saveCustomer(data);
            setSelectedCustomerId(newId);
            setCustomerName(data.name);
            setCustomerMobile(data.mobile || '');
            setCustomerAddress(data.address || '');
            setQuickCustModal(false);
          }}
        />
      )}

      <PostBillActionsModal
        bill={activeModalBill}
        items={activeModalItems}
        justSaved={savedJustNow}
        onClose={() => {
          setSavedBill(null);
          setSavedJustNow(false);
        }}
      />

      <PaperListCameraModal
        open={paperCamOpen}
        onClose={() => setPaperCamOpen(false)}
        products={products}
        taxEnabled={false}
        language={language}
        onSaveAllToCart={handleBulkAddFromPaper}
      />
    </div>
  );
};

const QuickCustomerModal: React.FC<{
  language: 'en' | 'te';
  initialName: string;
  initialMobile: string;
  initialAddress: string;
  onClose: () => void;
  onSave: (data: { name: string; mobile?: string; address?: string }) => Promise<void>;
}> = ({ language, initialName, initialMobile, initialAddress, onClose, onSave }) => {
  const [name, setName] = useState(initialName);
  const [mobile, setMobile] = useState(initialMobile);
  const [address, setAddress] = useState(initialAddress);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onSave({ name: name.trim(), mobile: mobile.trim(), address: address.trim() });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalPortal>
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/50 p-2 sm:p-4 overflow-y-auto">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-6 space-y-4 max-h-[92dvh] overflow-y-auto"
      >
        <h3 className="text-base font-semibold text-[#0A2240] dark:text-white">
          {tr(language, 'Register Customer', 'కొత్త కస్టమర్ నమోదు')}
        </h3>
        <input
          required
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={tr(language, 'Customer Full Name *', 'కస్టమర్ పూర్తి పేరు *')}
          className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-950"
        />
        <input
          type="tel"
          value={mobile}
          onChange={(e) => setMobile(e.target.value)}
          placeholder={tr(language, 'Mobile Number (Optional)', 'మొబైల్ నంబర్ (ఐచ్ఛికం)')}
          className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-950"
        />
        <input
          type="text"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder={tr(language, 'Address (Optional)', 'చిరునామా (ఐచ్ఛికం)')}
          className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-950"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E5DDD3] dark:border-slate-700"
          >
            {tr(language, 'Cancel', 'రద్దు')}
          </button>
          <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0A2240] text-white">
            {busy ? tr(language, 'Saving...', 'సేవ్ అవుతోంది...') : tr(language, 'Save Customer', 'కస్టమర్‌ను సేవ్ చేయండి')}
          </button>
        </div>
      </form>
    </div>
    </ModalPortal>
  );
};

const ProductVariantSelectModal: React.FC<{
  product: Product;
  openAdjustDirectly: boolean;
  cart: CartItemInput[];
  language: 'en' | 'te';
  onClose: () => void;
  onQuickAddVariant: (variantLabel: string | undefined, variantPrice: number) => void;
  onDirectAdd: (
    variantLabel: string | undefined,
    fixedPrice: number,
    unitPrice: number,
    quantity: number
  ) => void;
}> = ({ product, openAdjustDirectly, cart, language, onClose, onQuickAddVariant, onDirectAdd }) => {
  const variants = useMemo(() => parseVariants(product.variantsSummary), [product.variantsSummary]);
  const [showAdjust, setShowAdjust] = useState(openAdjustDirectly || variants.length === 0);
  const displayName = translateProductName(product, language);

  return (
    <ModalPortal>
      <div
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#07162B]/55 backdrop-blur-xs p-4 overflow-y-auto"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-[#E2DBD0] dark:border-slate-800 p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display font-bold text-lg text-[#0B1F3A] dark:text-white leading-tight">
                {variants.length > 0 && !showAdjust
                  ? tr(language, 'Select Size / Variant', 'సైజు / రకం ఎంచుకోండి')
                  : tr(language, 'Fixed Price & Reduce', 'స్థిర ధర & తగ్గింపు')}
              </h3>
              <p className="mt-1 text-sm font-medium text-[#526071] dark:text-slate-400 truncate">
                {displayName}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(language, 'Close', 'మూసివేయండి')}
              className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[#526071] hover:bg-[#EFEAE0] hover:text-[#0B1F3A] transition shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {variants.length > 0 && !showAdjust && (
            <div className="space-y-2.5">
              {variants.map((v) => {
                const inCartQty =
                  cart.find((c) => c.productId === product.id && (c.variantLabel || '') === v.label)
                    ?.quantity || 0;
                const variantText = translateVariantLabel(v.label, language);
                const sizeQty = getVariantStock(product, v.label);
                const effectiveQty = sizeQty !== null ? sizeQty : Number(product.stock || 0);
                const threshold = Number(product.lowStockThreshold ?? 5);
                const isSizeOut = effectiveQty <= 0;
                const isSizeLow = effectiveQty > 0 && effectiveQty <= threshold;
                return (
                  <motion.button
                    key={v.label}
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => onQuickAddVariant(v.label, v.price)}
                    className={`w-full min-h-[56px] px-4 py-3 rounded-2xl border-2 flex items-center justify-between gap-3 text-left transition ${
                      inCartQty > 0
                        ? 'border-[#0F4C5C] bg-[#F0F9FA] dark:bg-cyan-950/30'
                        : 'border-[#E2DBD0] dark:border-slate-700 bg-white dark:bg-slate-950 hover:border-[#0F4C5C] hover:bg-[#F8F7F4]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-base text-[#0B1F3A] dark:text-white truncate">
                          {variantText}
                        </span>
                        {inCartQty > 0 && (
                          <span className="text-xs font-mono font-bold text-[#C86D1F]">
                            ×{inCartQty}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold tabular-nums ${
                            isSizeOut
                              ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                              : isSizeLow
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                              : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {sizeQty !== null
                            ? tr(language, `Qty: ${sizeQty}`, `స్టాక్: ${sizeQty}`)
                            : tr(language, `Stock: ${effectiveQty}`, `స్టాక్: ${effectiveQty}`)}
                        </span>
                        {isSizeOut && (
                          <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                            {tr(language, 'Out of stock', 'స్టాక్ లేదు')}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="font-mono text-base font-extrabold text-[#0E7490] dark:text-cyan-300 tabular-nums shrink-0">
                      ₹{v.price}
                    </span>
                  </motion.button>
                );
              })}

              <button
                type="button"
                onClick={() => setShowAdjust(true)}
                className="w-full min-h-[42px] mt-1 px-3 py-2 rounded-xl border border-[#DFD8CE] dark:border-slate-700 bg-[#F8F7F4] dark:bg-slate-800 hover:bg-[#EFEAE0] text-[#0B1F3A] dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#C86D1F]" />
                <span>{tr(language, 'Reduce Price / Custom Qty', 'ధర తగ్గింపు / పరిమాణం మార్చు')}</span>
              </button>
            </div>
          )}

          {showAdjust && (
            <div className="space-y-3">
              <ProductQuickAdjustBar
                product={product}
                variants={variants}
                language={language}
                onDirectAdd={onDirectAdd}
              />
              {variants.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAdjust(false)}
                  className="w-full min-h-[38px] text-xs font-semibold text-[#0F4C5C] hover:underline"
                >
                  {tr(language, '← Back to Size / Variant List', '← సైజు జాబితాకు తిరిగి వెళ్ళండి')}
                </button>
              )}
            </div>
          )}
        </motion.div>
      </div>
    </ModalPortal>
  );
};

const CustomProductModal: React.FC<{
  language: 'en' | 'te';
  onClose: () => void;
  onAdd: (item: CartItemInput) => void;
}> = ({ language, onClose, onAdd }) => {
  const [name, setName] = useState('');
  const [fixedPrice, setFixedPrice] = useState('');
  const [reducePerPc, setReducePerPc] = useState('');
  const [qty, setQty] = useState('1');

  const fixedNum = Math.max(0, Number(fixedPrice) || 0);
  const reduceNum = Math.max(0, Number(reducePerPc) || 0);
  const billPrice = Math.max(0, Math.round((fixedNum - reduceNum) * 100) / 100);
  const qtyNum = Math.max(1, Number(qty) || 1);
  const total = Math.round(billPrice * qtyNum * 100) / 100;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || fixedNum <= 0) return;
    onAdd({
      productId: `custom_${Date.now()}`,
      productCode: 'CUSTOM',
      productName: name.trim(),
      quantity: qtyNum,
      fixedPrice: fixedNum,
      unitPrice: billPrice,
      discount: 0,
      taxRate: 0,
    });
  };

  return (
    <ModalPortal>
      <div
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#07162B]/55 backdrop-blur-xs p-4 overflow-y-auto"
      >
        <motion.form
          initial={{ opacity: 0, scale: 0.94, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          onClick={(e) => e.stopPropagation()}
          onSubmit={submit}
          className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-[#E2DBD0] dark:border-slate-800 p-5 sm:p-6 shadow-2xl space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display font-bold text-lg text-[#0B1F3A] dark:text-white">
              {tr(language, 'Add Custom Product', 'కస్టమ్ ఉత్పత్తిని చేర్చండి')}
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(language, 'Close', 'మూసివేయండి')}
              className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[#526071] hover:bg-[#EFEAE0]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-[#0B1F3A] dark:text-slate-200 mb-1">
                {tr(language, 'Item Name *', 'వస్తువు పేరు *')}
              </label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tr(language, 'e.g. Custom Cement Ring', 'ఉదా. కస్టమ్ సిమెంట్ రింగ్')}
                className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-[#DFD8CE] dark:border-slate-700 bg-[#F8F7F4] dark:bg-slate-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-[#0B1F3A] dark:text-slate-200 mb-1">
                  {tr(language, 'Fixed Price (₹) *', 'స్థిర ధర (₹) *')}
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  step="0.01"
                  value={fixedPrice}
                  onChange={(e) => setFixedPrice(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-mono font-bold rounded-xl border border-[#DFD8CE] dark:border-slate-700 bg-[#F8F7F4] dark:bg-slate-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#0B1F3A] dark:text-slate-200 mb-1">
                  {tr(language, 'Reduce (₹/pc)', 'తగ్గింపు (₹/పీస్)')}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={reducePerPc}
                  onChange={(e) => setReducePerPc(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-mono font-bold rounded-xl border border-[#DFD8CE] dark:border-slate-700 bg-[#F8F7F4] dark:bg-slate-950 text-[#15803D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-[#0B1F3A] dark:text-slate-200 mb-1">
                  {tr(language, 'Bill Price (₹)', 'బిల్ ధర (₹)')}
                </label>
                <div className="w-full min-h-[44px] px-3 py-2.5 text-sm font-mono font-bold rounded-xl border border-[#E2DBD0] bg-[#EFEAE0]/70 text-[#0B1F3A] tabular-nums">
                  ₹{billPrice.toFixed(2)}
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#0B1F3A] dark:text-slate-200 mb-1">
                  {tr(language, 'Quantity', 'పరిమాణం')}
                </label>
                <input
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-mono font-bold rounded-xl border border-[#DFD8CE] dark:border-slate-700 bg-[#F8F7F4] dark:bg-slate-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 text-xs font-semibold rounded-xl border border-[#DFD8CE] text-[#526071] hover:bg-[#F8F7F4]"
            >
              {tr(language, 'Cancel', 'రద్దు')}
            </button>
            <button
              type="submit"
              disabled={!name.trim() || fixedNum <= 0}
              className="min-h-[44px] px-5 py-2 text-xs font-bold rounded-xl bg-gradient-to-r from-[#0B1F3A] to-[#0F4C5C] text-white shadow-sm disabled:opacity-50"
            >
              {tr(language, 'Add to Bill', 'బిల్‌లో చేర్చండి')} · ₹{total.toFixed(2)}
            </button>
          </div>
        </motion.form>
      </div>
    </ModalPortal>
  );
};

const ProductQuickAdjustBar: React.FC<{
  product: Product;
  variants: { label: string; price: number }[];
  language: 'en' | 'te';
  onDirectAdd: (
    variantLabel: string | undefined,
    fixedPrice: number,
    unitPrice: number,
    quantity: number
  ) => void;
}> = ({ product, variants, language, onDirectAdd }) => {
  const [selectedVar, setSelectedVar] = useState<string>(variants[0]?.label || '');
  const fixedPrice = useMemo(() => {
    if (variants.length > 0) {
      const found = variants.find((v) => v.label === selectedVar);
      return found ? found.price : variants[0].price;
    }
    return product.sellingPrice;
  }, [variants, selectedVar, product.sellingPrice]);

  const [qty, setQty] = useState<number>(1);
  const [unitPrice, setUnitPrice] = useState<number>(fixedPrice);

  useEffect(() => {
    setUnitPrice(fixedPrice);
  }, [fixedPrice]);

  const reducePerPc = Math.max(0, Math.round((fixedPrice - unitPrice) * 100) / 100);
  const lineTotal = Math.max(0, Math.round(qty * unitPrice * 100) / 100);

  return (
    <div className="p-3 rounded-2xl border border-[#DFD8CE] dark:border-slate-700 bg-[#F8F7F4] dark:bg-slate-950 space-y-2.5 text-xs">
      {variants.length > 0 && (
        <select
          value={selectedVar}
          onChange={(e) => setSelectedVar(e.target.value)}
          className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#DFD8CE] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0B1F3A] dark:text-slate-100 font-semibold"
        >
          {variants.map((v) => {
            const szQty = getVariantStock(product, v.label);
            const qtyText =
              szQty !== null
                ? ` · ${tr(language, 'Qty', 'స్టాక్')}: ${szQty}`
                : ` · ${tr(language, 'Stock', 'స్టాక్')}: ${product.stock}`;
            return (
              <option key={v.label} value={v.label}>
                {translateVariantLabel(v.label, language)} — {tr(language, 'Fixed', 'స్థిర')} ₹{v.price}
                {qtyText}
              </option>
            );
          })}
        </select>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[11px] font-medium text-[#526071] dark:text-slate-400 mb-1">
            {tr(language, 'Fixed Price (₹)', 'స్థిర ధర (₹)')}
          </label>
          <div className="w-full min-h-[42px] px-3 py-2 font-mono font-bold rounded-xl border border-[#E2DBD0] dark:border-slate-700 bg-[#EFEAE0]/70 dark:bg-slate-900 text-[#0B1F3A] dark:text-white tabular-nums flex items-center">
            ₹{fixedPrice.toFixed(2)}
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-[#526071] dark:text-slate-400 mb-1">
            {tr(language, 'Reduce (₹/pc)', 'తగ్గింపు (₹/పీస్)')}
          </label>
          <input
            type="number"
            min={0}
            step="0.01"
            value={reducePerPc === 0 ? '' : reducePerPc}
            placeholder="0"
            onChange={(e) => {
              const r = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0);
              setUnitPrice(Math.max(0, Math.round((fixedPrice - r) * 100) / 100));
            }}
            className="w-full min-h-[42px] px-3 py-2 font-mono font-bold rounded-xl border border-[#DFD8CE] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#15803D] dark:text-emerald-400 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-[#526071] dark:text-slate-400 mb-1">
            {tr(language, 'Bill Price (₹)', 'బిల్ ధర (₹)')}
          </label>
          <input
            type="number"
            min={0}
            step="0.01"
            value={unitPrice}
            onChange={(e) => setUnitPrice(Math.max(0, Number(e.target.value) || 0))}
            className="w-full min-h-[42px] px-3 py-2 font-mono font-bold rounded-xl border border-[#DFD8CE] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0B1F3A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
          />
        </div>

        <div>
          <label className="flex items-center justify-between text-[11px] font-medium text-[#526071] dark:text-slate-400 mb-1">
            <span>{tr(language, 'Qty', 'పరిమాణం')}</span>
            {(() => {
              const szQty = selectedVar ? getVariantStock(product, selectedVar) : null;
              const avail = szQty !== null ? szQty : Number(product.stock || 0);
              return (
                <span
                  className={`font-mono font-bold text-[10px] ${
                    avail <= 0 ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {tr(language, 'Avail', 'స్టాక్')}: {avail}
                </span>
              );
            })()}
          </label>
          <input
            type="number"
            min={1}
            value={qty}
            onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
            className="w-full min-h-[42px] px-3 py-2 font-mono font-bold rounded-xl border border-[#DFD8CE] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0B1F3A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() =>
          onDirectAdd(variants.length > 0 ? selectedVar : undefined, fixedPrice, unitPrice, qty)
        }
        className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#0B1F3A] to-[#0F4C5C] hover:opacity-95 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm"
      >
        <span>{tr(language, 'Add to Bill', 'బిల్‌లో చేర్చండి')}</span>
        <span className="font-mono text-[#5EEAD4]">₹{lineTotal.toFixed(2)}</span>
      </button>
    </div>
  );
};
