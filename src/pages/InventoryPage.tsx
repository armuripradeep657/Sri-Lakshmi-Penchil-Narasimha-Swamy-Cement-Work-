import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowUpRight,
  Camera,
  Check,
  History,
  Layers,
  Minus,
  Package,
  PackagePlus,
  Plus,
  Ruler,
  Search,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useBillingData } from '../context/BillingDataContext';
import { useAuth } from '../context/AuthContext';
import { ModalPortal } from '../components/ModalPortal';
import { ProductItemCounter } from '../components/ProductItemCounter';
import { formatTimestamp } from '../lib/firebase';
import { formatCurrency } from '../lib/upiAndExport';
import {
  isLowStockSoundEnabled,
  playLowStockAlertSound,
  setLowStockSoundEnabled,
  subscribeLowStockSoundPref,
} from '../lib/lowStockSound';
import {
  getVariantStock,
  hasVariantStocks,
  parseVariants,
  parseVariantStocks,
} from '../lib/seedData';
import {
  formatAppDate,
  tr,
  translateCategory,
  translateProductName,
  translateStatus,
  translateSystemText,
  translateUnit,
  translateVariantLabel,
} from '../lib/i18n';
import { AnimatedNumber, MotionCard } from '../components/MotionPrimitives';
import { Product } from '../types/billing';

interface SizeStockRow {
  rowKey: string;
  product: Product;
  sizeLabel: string; // '' for standard single-size item
  price: number;
  qty: number;
  isTrackedSize: boolean;
  isStandardItem: boolean;
  threshold: number;
}

export const InventoryPage: React.FC = () => {
  const {
    products,
    categories,
    inventoryTransactions,
    approvalRequests,
    adjustStockAtomic,
    addItemSizeStockAtomic,
    requestStockUpdateApproval,
    reviewApprovalRequest,
  } = useBillingData();
  const { isAdmin, userAccount, language } = useAuth();
  const canEditStock = isAdmin || Boolean(userAccount?.canManageProducts);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'low' | 'out'>('all');
  const [tab, setTab] = useState<'sizes' | 'levels' | 'camera' | 'ledger'>('sizes');

  // Adjust Stock Modal state (existing product, optionally specific size)
  const [adjustingProduct, setAdjustingProduct] = useState<Product | null>(null);
  const [adjustVariantLabel, setAdjustVariantLabel] = useState<string>('');
  const [adjustMode, setAdjustMode] = useState<'add' | 'set'>('add');
  const [adjustType, setAdjustType] = useState<'restock' | 'adjustment' | 'return'>('restock');
  const [quantityInput, setQuantityInput] = useState<number>(10);
  const [noteInput, setNoteInput] = useState('');

  // Owner Separate Add Item + Size + Quantity Stock Modal state
  const [showAddStockModal, setShowAddStockModal] = useState(false);
  const [entryMode, setEntryMode] = useState<'existing' | 'new'>('existing');
  const [selectedExistingId, setSelectedExistingId] = useState<string>('');
  const [newItemName, setNewItemName] = useState('');
  const [newItemCategory, setNewItemCategory] = useState('General');
  const [newItemUnit, setNewItemUnit] = useState('Piece');
  const [sizeInput, setSizeInput] = useState('');
  const [priceInput, setPriceInput] = useState<string>('');
  const [qtyMode, setQtyMode] = useState<'add' | 'set'>('add');
  const [entryQty, setEntryQty] = useState<number>(10);
  const [entryNote, setEntryNote] = useState('');

  const [saving, setSaving] = useState(false);
  const [quickBusyKey, setQuickBusyKey] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isLowStockSoundEnabled());

  useEffect(() => {
    return subscribeLowStockSoundPref(setSoundEnabled);
  }, []);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pendingStockRequests = useMemo(
    () => approvalRequests.filter((r) => r.requestType === 'stock_update' && r.status === 'pending'),
    [approvalRequests]
  );
  const myRecentStockRequests = useMemo(
    () =>
      approvalRequests
        .filter((r) => r.requestType === 'stock_update' && r.requesterUid === userAccount?.uid)
        .slice(0, 12),
    [approvalRequests, userAccount?.uid]
  );

  // Build separate per-(Item Name, Size) rows so owner sees every item + size + quantity cleanly
  const allSizeRows = useMemo<SizeStockRow[]>(() => {
    const rows: SizeStockRow[] = [];
    for (const p of products) {
      const thresh = Math.max(1, Number(p.lowStockThreshold ?? 5));
      const variants = parseVariants(p.variantsSummary);
      const stockRecord = parseVariantStocks(p.variantStocksSummary);
      const stockEntries = Object.entries(stockRecord);
      const stockMap = new Map<string, number>();
      stockEntries.forEach(([lbl, q]) => stockMap.set(lbl.toLowerCase(), q));

      if (variants.length > 0 || stockEntries.length > 0) {
        const seenLower = new Set<string>();
        for (const v of variants) {
          const lower = v.label.toLowerCase();
          seenLower.add(lower);
          const trackedQty = stockMap.has(lower) ? stockMap.get(lower)! : null;
          rows.push({
            rowKey: `${p.id}::${v.label}`,
            product: p,
            sizeLabel: v.label,
            price: v.price,
            qty: trackedQty !== null ? trackedQty : Number(p.stock || 0),
            isTrackedSize: trackedQty !== null,
            isStandardItem: false,
            threshold: thresh,
          });
        }
        // Include any size that exists in variantStocksSummary even if not yet in variantsSummary
        for (const [sLabel, sQty] of stockEntries) {
          if (seenLower.has(sLabel.toLowerCase())) continue;
          rows.push({
            rowKey: `${p.id}::${sLabel}`,
            product: p,
            sizeLabel: sLabel,
            price: Number(p.sellingPrice || 0),
            qty: sQty,
            isTrackedSize: true,
            isStandardItem: false,
            threshold: thresh,
          });
        }
      } else {
        rows.push({
          rowKey: `${p.id}::__standard__`,
          product: p,
          sizeLabel: '',
          price: Number(p.sellingPrice || 0),
          qty: Number(p.stock || 0),
          isTrackedSize: true,
          isStandardItem: true,
          threshold: thresh,
        });
      }
    }
    return rows;
  }, [products]);

  const stats = useMemo(() => {
    let totalUnits = 0;
    let purchaseValuation = 0;
    let retailValuation = 0;
    let lowCount = 0;
    let outCount = 0;
    let trackedSizesCount = 0;
    for (const p of products) {
      const stk = Number(p.stock || 0);
      const thresh = Number(p.lowStockThreshold ?? 10);
      totalUnits += stk;
      purchaseValuation += stk * Number(p.purchasePrice || 0);
      retailValuation += stk * Number(p.sellingPrice || 0);
      if (stk <= 0) outCount++;
      else if (stk <= thresh) lowCount++;
      const vStocksCount = Object.keys(parseVariantStocks(p.variantStocksSummary)).length;
      if (vStocksCount > 0) trackedSizesCount += vStocksCount;
    }
    return {
      totalUnits,
      purchaseValuation,
      retailValuation,
      lowCount,
      outCount,
      trackedSizesCount,
      totalSizeEntries: allSizeRows.length,
    };
  }, [products, allSizeRows.length]);

  const filteredSizeRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allSizeRows
      .filter((row) => {
        if (filterMode === 'low' && !(row.qty > 0 && row.qty <= row.threshold)) return false;
        if (filterMode === 'out' && row.qty > 0) return false;
        if (!q) return true;
        return (
          row.product.name.toLowerCase().includes(q) ||
          (row.product.nameTe || '').toLowerCase().includes(q) ||
          row.product.productCode.toLowerCase().includes(q) ||
          row.product.category.toLowerCase().includes(q) ||
          row.sizeLabel.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Tracked size rows first, then alphabetical by product name and size
        if (a.isTrackedSize !== b.isTrackedSize) return a.isTrackedSize ? -1 : 1;
        const nameCmp = a.product.name.localeCompare(b.product.name);
        if (nameCmp !== 0) return nameCmp;
        return a.sizeLabel.localeCompare(b.sizeLabel);
      });
  }, [allSizeRows, search, filterMode]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        const thresh = Number(p.lowStockThreshold ?? 10);
        if (filterMode === 'low' && !(p.stock > 0 && p.stock <= thresh)) return false;
        if (filterMode === 'out' && p.stock > 0) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.nameTe || '').toLowerCase().includes(q) ||
          p.productCode.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          (p.variantsSummary || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.stock - b.stock);
  }, [products, search, filterMode]);

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return inventoryTransactions;
    return inventoryTransactions.filter(
      (t) =>
        t.productName.toLowerCase().includes(q) ||
        (t.variantLabel || '').toLowerCase().includes(q) ||
        (t.billNumber || '').toLowerCase().includes(q) ||
        (t.note || '').toLowerCase().includes(q)
    );
  }, [inventoryTransactions, search]);

  const selectedExistingProduct = useMemo(
    () => products.find((p) => p.id === selectedExistingId) || null,
    [products, selectedExistingId]
  );

  const selectedExistingVariants = useMemo(
    () => (selectedExistingProduct ? parseVariants(selectedExistingProduct.variantsSummary) : []),
    [selectedExistingProduct]
  );

  const existingPreviewCurrentQty = useMemo(() => {
    if (!selectedExistingProduct) return 0;
    const cleanSz = sizeInput.trim();
    if (cleanSz) {
      const szStock = getVariantStock(selectedExistingProduct, cleanSz);
      return szStock !== null ? szStock : 0;
    }
    return Number(selectedExistingProduct.stock || 0);
  }, [selectedExistingProduct, sizeInput]);

  const isBrandNewSizeOnExisting = useMemo(() => {
    if (!selectedExistingProduct || !sizeInput.trim()) return false;
    const clean = sizeInput.trim().toLowerCase();
    return !selectedExistingVariants.some((v) => v.label.trim().toLowerCase() === clean);
  }, [selectedExistingProduct, sizeInput, selectedExistingVariants]);

  const openAddStockModal = (prefillProduct?: Product, prefillSize?: string) => {
    setError(null);
    if (prefillProduct) {
      setEntryMode('existing');
      setSelectedExistingId(prefillProduct.id);
      setSizeInput(prefillSize || '');
      const foundVar = prefillSize
        ? parseVariants(prefillProduct.variantsSummary).find(
            (v) => v.label.toLowerCase() === prefillSize.toLowerCase()
          )
        : null;
      setPriceInput(String(foundVar ? foundVar.price : prefillProduct.sellingPrice || ''));
      setQtyMode('set');
      const existingSzQty = prefillSize ? getVariantStock(prefillProduct, prefillSize) : null;
      setEntryQty(existingSzQty !== null ? existingSzQty : Number(prefillProduct.stock || 0));
    } else {
      setEntryMode(products.length > 0 ? 'existing' : 'new');
      const firstProd = products[0];
      setSelectedExistingId(firstProd?.id || '');
      setNewItemName('');
      setNewItemCategory(categories[0]?.name || 'General');
      setNewItemUnit('Piece');
      setSizeInput('');
      setPriceInput(firstProd ? String(firstProd.sellingPrice || '') : '');
      setQtyMode('add');
      setEntryQty(10);
    }
    setEntryNote('');
    setShowAddStockModal(true);
  };

  const handleQuickStep = async (row: SizeStockRow, delta: number) => {
    if (!canEditStock || quickBusyKey) return;
    const nextQty = Math.max(0, row.qty + delta);
    if (nextQty === row.qty && delta < 0) return;
    setQuickBusyKey(row.rowKey);
    setError(null);
    try {
      await adjustStockAtomic(
        row.product.id,
        delta,
        delta >= 0 ? 'restock' : 'adjustment',
        `Quick ${delta > 0 ? '+1' : '-1'} stock${row.sizeLabel ? ` (${row.sizeLabel})` : ''}`,
        row.sizeLabel
          ? {
              variantLabel: row.sizeLabel,
              mode: row.isTrackedSize ? 'add' : 'set',
              exactQuantity: nextQty,
            }
          : undefined
      );
      setFeedback(
        tr(
          language,
          `${row.product.name}${row.sizeLabel ? ` (${row.sizeLabel})` : ''}: ${row.qty} → ${nextQty}`,
          `${translateProductName(row.product, 'te')}${row.sizeLabel ? ` (${translateVariantLabel(row.sizeLabel, 'te')})` : ''}: ${row.qty} → ${nextQty}`
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : tr(language, 'Quick update failed.', 'స్టాక్ నవీకరణ విఫలమైంది.'));
    } finally {
      setQuickBusyKey(null);
    }
  };

  const handleAddItemSizeStockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedQty = Math.max(0, Math.round(Number(entryQty)));
    if (Number.isNaN(parsedQty)) {
      setError(tr(language, 'Enter a valid quantity.', 'సరైన పరిమాణం నమోదు చేయండి.'));
      return;
    }
    if (entryMode === 'existing' && !selectedExistingId) {
      setError(tr(language, 'Please select an item.', 'దయచేసి వస్తువును ఎంచుకోండి.'));
      return;
    }
    if (entryMode === 'new' && !newItemName.trim()) {
      setError(tr(language, 'Enter the new item name.', 'కొత్త వస్తువు పేరు నమోదు చేయండి.'));
      return;
    }

    setSaving(true);
    try {
      const res = await addItemSizeStockAtomic({
        existingProductId: entryMode === 'existing' ? selectedExistingId : undefined,
        newItemName: entryMode === 'new' ? newItemName.trim() : undefined,
        newItemCategory: entryMode === 'new' ? newItemCategory : undefined,
        newItemUnit: entryMode === 'new' ? newItemUnit : undefined,
        sizeLabel: sizeInput.trim(),
        sellingPrice: priceInput !== '' ? Number(priceInput) : undefined,
        quantity: parsedQty,
        mode: entryMode === 'new' ? 'set' : qtyMode,
        note: entryNote.trim() || undefined,
      });

      setFeedback(
        tr(
          language,
          `Saved stock: ${res.productName}${res.sizeLabel ? ` · Size ${res.sizeLabel}` : ''} = ${res.newSizeStock} qty (Total item stock: ${res.newTotalStock}).`,
          `స్టాక్ సేవ్ అయింది: ${res.productName}${res.sizeLabel ? ` · సైజ్ ${res.sizeLabel}` : ''} = ${res.newSizeStock} (మొత్తం స్టాక్: ${res.newTotalStock}).`
        )
      );
      setShowAddStockModal(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr(language, 'Could not save item & size stock.', 'వస్తువు మరియు సైజ్ స్టాక్ సేవ్ చేయలేకపోయాము.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingProduct) return;
    if (adjustMode === 'add' && (!quantityInput || Number.isNaN(quantityInput))) {
      setError(tr(language, 'Enter a valid non-zero quantity.', 'సున్నా కాని సరైన సంఖ్యను నమోదు చేయండి.'));
      return;
    }
    if (adjustMode === 'set' && (Number.isNaN(quantityInput) || quantityInput < 0)) {
      setError(tr(language, 'Enter 0 or a positive quantity.', '0 లేదా అంతకంటే ఎక్కువ సంఖ్య నమోదు చేయండి.'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const delta =
        adjustMode === 'set'
          ? quantityInput
          : adjustType === 'restock' || adjustType === 'return'
          ? Math.abs(quantityInput)
          : quantityInput;

      await adjustStockAtomic(
        adjustingProduct.id,
        delta,
        adjustType,
        noteInput.trim() ||
          `${adjustMode === 'set' ? 'Set exact' : adjustType}${adjustVariantLabel ? ` (${adjustVariantLabel})` : ''}`,
        {
          ...(adjustVariantLabel ? { variantLabel: adjustVariantLabel } : {}),
          mode: adjustMode,
          ...(adjustMode === 'set' ? { exactQuantity: Math.max(0, Math.round(quantityInput)) } : {}),
        }
      );

      setFeedback(
        tr(
          language,
          `Updated stock for ${adjustingProduct.name}${adjustVariantLabel ? ` (${adjustVariantLabel})` : ''}.`,
          `${translateProductName(adjustingProduct, 'te')}${adjustVariantLabel ? ` (${translateVariantLabel(adjustVariantLabel, 'te')})` : ''} స్టాక్ నవీకరించబడింది.`
        )
      );
      setAdjustingProduct(null);
      setAdjustVariantLabel('');
      setQuantityInput(10);
      setNoteInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : tr(language, 'Stock adjustment failed.', 'స్టాక్ మార్పు విఫలమైంది.'));
    } finally {
      setSaving(false);
    }
  };

  const adjustingVariants = useMemo(
    () => (adjustingProduct ? parseVariants(adjustingProduct.variantsSummary) : []),
    [adjustingProduct]
  );

  const adjustingCurrentStock = useMemo(() => {
    if (!adjustingProduct) return 0;
    if (adjustVariantLabel) {
      const vStock = getVariantStock(adjustingProduct, adjustVariantLabel);
      return vStock !== null ? vStock : 0;
    }
    return Number(adjustingProduct.stock || 0);
  }, [adjustingProduct, adjustVariantLabel]);

  return (
    <div className="space-y-4">
      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MotionCard
          delay={0}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-4 shadow-sm slp-card-lift"
        >
          <div className="text-xs text-[#6D665E] flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5 text-[#9A4307]" />{' '}
            {tr(language, 'Total Units in Yard', 'యార్డ్‌లో మొత్తం యూనిట్లు')}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#0A2240] dark:text-white mt-1">
            <AnimatedNumber value={stats.totalUnits} />
          </div>
          <div className="text-[11px] text-[#6D665E] mt-0.5">
            {products.length} {tr(language, 'items', 'వస్తువులు')} · {stats.totalSizeEntries}{' '}
            {tr(language, 'size rows', 'సైజ్ ఎంట్రీలు')}
          </div>
        </MotionCard>

        <MotionCard
          delay={0.04}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-4 shadow-sm slp-card-lift"
        >
          <div className="text-xs text-[#6D665E] flex items-center gap-1.5">
            <ArrowUpRight className="w-3.5 h-3.5 text-[#15803D]" />{' '}
            {tr(language, 'Cost Valuation', 'కొనుగోలు విలువ')}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#0A2240] dark:text-white mt-1">
            <AnimatedNumber value={stats.purchaseValuation} format={(n) => formatCurrency(n)} />
          </div>
          <div className="text-[11px] text-[#6D665E] mt-0.5">
            {tr(language, 'Retail:', 'అమ్మకం విలువ:')} {formatCurrency(stats.retailValuation)}
          </div>
        </MotionCard>

        <MotionCard
          delay={0.08}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-4 shadow-sm slp-card-lift"
        >
          <div className="text-xs text-[#6D665E] flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />{' '}
            {tr(language, 'Low Stock Alerts', 'తక్కువ స్టాక్ హెచ్చరికలు')}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
            <AnimatedNumber value={stats.lowCount} />
          </div>
          <div className="text-[11px] text-[#6D665E] mt-0.5">
            {stats.trackedSizesCount} {tr(language, 'sizes tracked separately', 'సైజులు విడిగా ట్రాక్')}
          </div>
        </MotionCard>

        <MotionCard
          delay={0.12}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-4 shadow-sm slp-card-lift"
        >
          <div className="text-xs text-[#6D665E] flex items-center gap-1.5">
            <ArrowDownUp className="w-3.5 h-3.5 text-rose-500" />{' '}
            {tr(language, 'Out of Stock', 'స్టాక్ లేదు')}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#C23B2B] dark:text-rose-400 mt-1">
            <AnimatedNumber value={stats.outCount} />
          </div>
          <div className="text-[11px] text-[#6D665E] mt-0.5">
            {tr(language, 'Zero units remaining', 'సున్నా యూనిట్లు మిగిలాయి')}
          </div>
        </MotionCard>
      </div>

      {feedback && (
        <div className="rounded-xl border border-[#C5E8D1] dark:border-emerald-900/50 bg-[#E7F6EC] dark:bg-emerald-950/30 px-4 py-2.5 text-xs text-[#15803D] dark:text-emerald-300 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <Check className="w-4 h-4 shrink-0" />
            {feedback}
          </span>
          <button onClick={() => setFeedback(null)} className="text-xs underline shrink-0">
            {tr(language, 'Dismiss', 'మూసివేయి')}
          </button>
        </div>
      )}

      {error && !showAddStockModal && !adjustingProduct && (
        <div className="rounded-xl border border-[#F5C6C0] dark:border-rose-900/50 bg-[#FCE8E6] dark:bg-rose-950/30 px-4 py-2.5 text-xs text-[#C23B2B] dark:text-rose-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-xs underline shrink-0">
            {tr(language, 'Dismiss', 'మూసివేయి')}
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setTab('sizes')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
                tab === 'sizes'
                  ? 'bg-[#0A2240] text-white shadow-sm'
                  : 'bg-[#F3EDE5] dark:bg-slate-800 text-[#6D665E] dark:text-slate-300 hover:bg-[#EAE1D5]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              {tr(language, 'Item & Size Stock', 'వస్తువు & సైజ్ స్టాక్')} ({allSizeRows.length})
            </button>

            <button
              onClick={() => setTab('levels')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
                tab === 'levels'
                  ? 'bg-[#0A2240] text-white shadow-sm'
                  : 'bg-[#F3EDE5] dark:bg-slate-800 text-[#6D665E] dark:text-slate-300 hover:bg-[#EAE1D5]'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              {tr(language, 'All Products', 'అన్ని ఉత్పత్తులు')} ({products.length})
            </button>

            <button
              onClick={() => setTab('camera')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
                tab === 'camera'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/50 hover:bg-emerald-100'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              {tr(language, 'Count via Camera', 'కెమెరా లెక్కింపు')}
            </button>

            <button
              onClick={() => setTab('ledger')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
                tab === 'ledger'
                  ? 'bg-[#0A2240] text-white shadow-sm'
                  : 'bg-[#F3EDE5] dark:bg-slate-800 text-[#6D665E] dark:text-slate-300 hover:bg-[#EAE1D5]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              {tr(language, 'Ledger', 'ఖాతా')} ({inventoryTransactions.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  const next = !soundEnabled;
                  setLowStockSoundEnabled(next);
                  setSoundEnabled(next);
                  if (next) {
                    void playLowStockAlertSound({ severity: 'low', force: true });
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition ${
                  soundEnabled
                    ? 'text-[#15803D] dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                    : 'text-[#8A8279] hover:bg-[#F3EDE5] dark:hover:bg-slate-800'
                }`}
                title={tr(
                  language,
                  'Play an audible alert whenever stock drops below minimum threshold',
                  'స్టాక్ కనీస పరిమితి కంటే తగ్గినప్పుడు అలర్ట్ శబ్దం వినిపించు'
                )}
              >
                {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span>
                  {soundEnabled
                    ? tr(language, 'Alert Sound: ON', 'అలర్ట్ శబ్దం: ఆన్')
                    : tr(language, 'Alert Sound: OFF', 'అలర్ట్ శబ్దం: ఆఫ్')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void playLowStockAlertSound({ severity: 'low', force: true })}
                className="px-2.5 py-2 border-l border-[#E5DDD3] dark:border-slate-700 text-[11px] font-semibold text-[#0A2240] dark:text-slate-200 hover:bg-[#EFEAE0] dark:hover:bg-slate-800 transition"
                title={tr(language, 'Test low-stock alert sound', 'తక్కువ స్టాక్ అలర్ట్ శబ్దాన్ని పరీక్షించండి')}
              >
                {tr(language, 'Test', 'టెస్ట్')}
              </button>
            </div>

            {canEditStock && (
              <button
                type="button"
                onClick={() => openAddStockModal()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#9A4307] hover:bg-[#7F3605] text-white text-xs font-bold shadow-sm transition"
              >
                <PackagePlus className="w-4 h-4" />
                {tr(language, '+ Add Item / Size Stock', '+ వస్తువు / సైజ్ స్టాక్ జోడించు')}
              </button>
            )}
          </div>
        </div>

        {tab !== 'camera' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#8A8279] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tr(
                  language,
                  'Search item name, size (e.g. 6FT), SKU, bill #...',
                  'వస్తువు పేరు, సైజ్ (ఉదా: 6FT), కోడ్ ద్వారా వెతకండి...'
                )}
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
              />
            </div>

            {(tab === 'sizes' || tab === 'levels') && (
              <select
                value={filterMode}
                onChange={(e) => setFilterMode(e.target.value as 'all' | 'low' | 'out')}
                className="px-3 py-2 text-xs rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
              >
                <option value="all">{tr(language, 'All Stock Status', 'అన్ని స్టాక్ స్థితులు')}</option>
                <option value="low">{tr(language, 'Low Stock Only', 'తక్కువ స్టాక్ మాత్రమే')}</option>
                <option value="out">{tr(language, 'Out of Stock Only', 'స్టాక్ లేనివి మాత్రమే')}</option>
              </select>
            )}
          </div>
        )}
      </div>

      {/* TAB 1: Separate Item Name + Size + Quantity Stock Table */}
      {tab === 'sizes' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-3 bg-[#FAF8F5] dark:bg-slate-950 border-b border-[#E5DDD3] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-[#6D665E] dark:text-slate-400">
              {tr(
                language,
                'Every item and size quantity is synced live with Billing. Tap + / - or Set Qty to update any size.',
                'ప్రతి వస్తువు మరియు సైజ్ పరిమాణం బిల్లింగ్‌తో నేరుగా సింక్ అవుతుంది. ఏ సైజ్ అయినా + / - లేదా మార్చు బటన్‌తో నవీకరించండి.'
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#FAF8F5] dark:bg-slate-950 text-[#6D665E] border-b border-[#E5DDD3] dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-semibold">{tr(language, 'Item Name', 'వస్తువు పేరు')}</th>
                  <th className="py-3 px-4 font-semibold">{tr(language, 'Size / Variant', 'సైజ్ / రకం')}</th>
                  <th className="py-3 px-4 font-semibold text-right">{tr(language, 'Rate', 'ధర')}</th>
                  <th className="py-3 px-4 font-semibold text-right">{tr(language, 'Available Qty', 'అందుబాటులో ఉన్న సంఖ్య')}</th>
                  <th className="py-3 px-4 font-semibold">{tr(language, 'Status', 'స్థితి')}</th>
                  {canEditStock && (
                    <th className="py-3 px-4 font-semibold text-right">{tr(language, 'Owner Stock Action', 'స్టాక్ మార్పు')}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE2] dark:divide-slate-800">
                {filteredSizeRows.map((row) => {
                  const isOut = row.qty <= 0;
                  const isLow = row.qty > 0 && row.qty <= row.threshold;
                  const isBusy = quickBusyKey === row.rowKey;
                  return (
                    <tr key={row.rowKey} className="hover:bg-[#FAF8F5] dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#0A2240] dark:text-white">
                          {translateProductName(row.product, language)}
                        </div>
                        <div className="text-[10px] text-[#8A8279] font-mono">
                          {row.product.productCode} · {translateCategory(row.product.category, categories, language)}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {row.sizeLabel ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F3EDE5] dark:bg-slate-800 border border-[#DFD7CC] dark:border-slate-700 font-mono font-bold text-[#0A2240] dark:text-slate-100">
                            <Ruler className="w-3 h-3 text-[#9A4307]" />
                            {translateVariantLabel(row.sizeLabel, language)}
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#8A8279] italic">
                            {tr(language, 'Standard', 'సాధారణం')}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[#0A2240] dark:text-slate-200 tabular-nums">
                        ₹{row.price}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex flex-col items-end">
                          <span
                            className={`font-mono font-extrabold text-sm tabular-nums ${
                              isOut
                                ? 'text-[#C23B2B] dark:text-rose-400'
                                : isLow
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-[#15803D] dark:text-emerald-400'
                            }`}
                          >
                            {row.qty}{' '}
                            <span className="text-[10px] font-normal text-[#8A8279]">
                              {translateUnit(row.product.unit || 'Piece', language)}
                            </span>
                          </span>
                          {!row.isTrackedSize && row.sizeLabel && (
                            <span className="text-[9px] text-amber-600 dark:text-amber-400">
                              {tr(language, 'Shared total · Set size qty', 'మొత్తం స్టాక్ · సైజ్ సెట్ చేయండి')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {isOut ? (
                          <span className="inline-flex px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/40 text-[#C23B2B] dark:text-rose-300 font-semibold text-[11px]">
                            {tr(language, 'Out of Stock', 'స్టాక్ లేదు')}
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-semibold text-[11px]">
                            {tr(language, 'Low Stock', 'తక్కువ స్టాక్')}
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-[#15803D] dark:text-emerald-300 font-semibold text-[11px]">
                            {tr(language, 'In Stock', 'అందుబాటులో ఉంది')}
                          </span>
                        )}
                      </td>
                      {canEditStock && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy || row.qty <= 0}
                              onClick={() => handleQuickStep(row, -1)}
                              title={tr(language, 'Reduce 1', '1 తగ్గించు')}
                              className="w-7 h-7 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[#0A2240] dark:text-slate-200 inline-flex items-center justify-center disabled:opacity-40"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleQuickStep(row, 1)}
                              title={tr(language, 'Add 1', '1 జోడించు')}
                              className="w-7 h-7 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-[#0A2240] dark:text-slate-200 inline-flex items-center justify-center disabled:opacity-40"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openAddStockModal(row.product, row.sizeLabel)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0A2240] hover:bg-[#13325B] text-white text-[11px] font-semibold"
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              {tr(language, 'Set Qty', 'మార్చు')}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
                {filteredSizeRows.length === 0 && (
                  <tr>
                    <td colSpan={canEditStock ? 6 : 5} className="py-10 text-center text-[#8A8279]">
                      {tr(language, 'No matching item or size stock found.', 'సరిపోయే వస్తువు లేదా సైజ్ స్టాక్ కనుగొనబడలేదు.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Product-level Summary Table */}
      {tab === 'levels' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#FAF8F5] dark:bg-slate-950 text-[#6D665E] border-b border-[#E5DDD3] dark:border-slate-800">
              <tr>
                <th className="py-3 px-4 font-semibold">{tr(language, 'Code', 'కోడ్')}</th>
                <th className="py-3 px-4 font-semibold">{tr(language, 'Product & Size Breakdown', 'ఉత్పత్తి & సైజ్ వివరాలు')}</th>
                <th className="py-3 px-4 font-semibold">{tr(language, 'Category', 'వర్గం')}</th>
                <th className="py-3 px-4 font-semibold text-right">{tr(language, 'Total Stock', 'మొత్తం స్టాక్')}</th>
                <th className="py-3 px-4 font-semibold text-right">{tr(language, 'Threshold', 'కనీస పరిమితి')}</th>
                <th className="py-3 px-4 font-semibold text-right">{tr(language, 'Cost Value', 'ఖరీదు విలువ')}</th>
                <th className="py-3 px-4 font-semibold">{tr(language, 'Status', 'స్థితి')}</th>
                {canEditStock && <th className="py-3 px-4 font-semibold text-right">{tr(language, 'Action', 'చర్య')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEAE2] dark:divide-slate-800">
              {filteredProducts.map((p) => {
                const thresh = Number(p.lowStockThreshold ?? 10);
                const isOut = p.stock <= 0;
                const isLow = p.stock > 0 && p.stock <= thresh;
                const sizeStocks = Object.entries(parseVariantStocks(p.variantStocksSummary));
                return (
                  <tr key={p.id} className="hover:bg-[#FAF8F5] dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono text-[#6D665E]">{p.productCode}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#0A2240] dark:text-white">
                        {translateProductName(p, language)}
                      </div>
                      {sizeStocks.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {sizeStocks.map(([sLabel, sQty]) => (
                            <span
                              key={sLabel}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                                sQty <= 0
                                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                                  : sQty <= thresh
                                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                                  : 'bg-[#F3EDE5] dark:bg-slate-800 border-[#DFD7CC] dark:border-slate-700 text-[#0A2240] dark:text-slate-200'
                              }`}
                            >
                              {translateVariantLabel(sLabel, language)}: {sQty}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[#6D665E] dark:text-slate-300">
                      {translateCategory(p.category, categories, language)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#0A2240] dark:text-white">
                      {p.stock}{' '}
                      <span className="text-[10px] font-normal text-[#8A8279]">
                        {translateUnit(p.unit || 'Piece', language)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[#6D665E]">{thresh}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(p.stock * p.purchasePrice)}
                    </td>
                    <td className="py-3 px-4">
                      {isOut ? (
                        <span className="text-[#C23B2B] dark:text-rose-400 font-semibold">
                          {tr(language, 'Out of Stock', 'స్టాక్ లేదు')}
                        </span>
                      ) : isLow ? (
                        <span className="text-amber-600 dark:text-amber-400 font-semibold">
                          {tr(language, 'Low Stock', 'తక్కువ స్టాక్')}
                        </span>
                      ) : (
                        <span className="text-[#15803D] dark:text-emerald-400 font-medium">
                          {tr(language, 'Healthy', 'బాగుంది')}
                        </span>
                      )}
                    </td>
                    {canEditStock && (
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => {
                            setAdjustingProduct(p);
                            const vars = parseVariants(p.variantsSummary);
                            setAdjustVariantLabel(vars.length > 0 && hasVariantStocks(p.variantStocksSummary) ? vars[0].label : '');
                            setAdjustMode('add');
                            setAdjustType('restock');
                            setQuantityInput(10);
                            setNoteInput('');
                            setError(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0A2240] text-white text-[11px] font-medium hover:bg-[#13325B]"
                        >
                          <SlidersHorizontal className="w-3 h-3" /> {tr(language, 'Adjust', 'మార్చు')}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {filteredProducts.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[#8A8279]">
                    {tr(language, 'No matching inventory items.', 'సరిపోయే నిల్వ వస్తువులు కనుగొనబడలేదు.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: Via Camera Item Counter directly inside Inventory */}
      {tab === 'camera' && (
        <ProductItemCounter
          mode={isAdmin ? 'admin' : 'staff'}
          language={language}
          products={products}
          pendingStockRequests={pendingStockRequests}
          myRecentStockRequests={myRecentStockRequests}
          onAdminUpdateStock={canEditStock ? adjustStockAtomic : undefined}
          onStaffRequestApproval={!isAdmin ? requestStockUpdateApproval : undefined}
          onAdminReviewRequest={isAdmin ? reviewApprovalRequest : undefined}
        />
      )}

      {/* TAB 4: Adjustment Ledger */}
      {tab === 'ledger' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#FAF8F5] dark:bg-slate-950 text-[#6D665E] border-b border-[#E5DDD3] dark:border-slate-800">
              <tr>
                <th className="py-3 px-4 font-semibold">{tr(language, 'Date & Time', 'తేదీ & సమయం')}</th>
                <th className="py-3 px-4 font-semibold">{tr(language, 'Product / Size', 'ఉత్పత్తి / సైజ్')}</th>
                <th className="py-3 px-4 font-semibold">{tr(language, 'Type', 'రకం')}</th>
                <th className="py-3 px-4 font-semibold text-right">{tr(language, 'Change', 'మార్పు')}</th>
                <th className="py-3 px-4 font-semibold text-right">{tr(language, 'Prev → New', 'పాత → కొత్త')}</th>
                <th className="py-3 px-4 font-semibold">{tr(language, 'Reference / Note', 'వివరాలు / గమనిక')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEAE2] dark:divide-slate-800">
              {filteredTransactions.map((tx) => {
                const matchedProd = products.find((pr) => pr.id === tx.productId);
                return (
                  <tr key={tx.id} className="hover:bg-[#FAF8F5] dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono text-[#6D665E] whitespace-nowrap">
                      {formatAppDate(formatTimestamp(tx.createdAt), language, true)}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#0A2240] dark:text-white">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{translateProductName(matchedProd, language, tx.productName)}</span>
                        {tx.variantLabel && (
                          <span className="px-1.5 py-0.5 rounded bg-[#F3EDE5] dark:bg-slate-800 border border-[#DFD7CC] dark:border-slate-700 font-mono text-[10px] font-bold text-[#9A4307] dark:text-amber-300">
                            {translateVariantLabel(tx.variantLabel, language)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 uppercase font-semibold text-[11px] text-[#6D665E] dark:text-slate-300">
                      {translateStatus(tx.type, language)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-bold ${
                        tx.quantityChange >= 0 ? 'text-[#15803D]' : 'text-[#C23B2B]'
                      }`}
                    >
                      {tx.quantityChange > 0 ? `+${tx.quantityChange}` : tx.quantityChange}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[#6D665E] dark:text-slate-300">
                      {tx.previousStock} → {tx.newStock}
                    </td>
                    <td className="py-3 px-4 text-[#6D665E]">
                      {tx.billNumber ? `${tx.billNumber} · ` : ''}
                      {translateSystemText(tx.note, language)}
                    </td>
                  </tr>
                );
              })}
              {filteredTransactions.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#8A8279]">
                    {tr(language, 'No inventory movement records found.', 'స్టాక్ కదలికల రికార్డులు కనుగొనబడలేదు.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* OWNER MODAL: Add Separate Item Name + Size + Quantity Stock */}
      {showAddStockModal && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/60 p-2 sm:p-4 overflow-y-auto">
            <form
              onSubmit={handleAddItemSizeStockSubmit}
              className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-5 sm:p-6 space-y-4 max-h-[92dvh] overflow-y-auto shadow-2xl"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[#0A2240] dark:text-white flex items-center gap-2">
                    <PackagePlus className="w-5 h-5 text-[#9A4307]" />
                    {tr(language, 'Add Stock by Item Name, Size & Quantity', 'వస్తువు పేరు, సైజ్ & పరిమాణం వారీగా స్టాక్ జోడించు')}
                  </h3>
                  <p className="text-xs text-[#6D665E] mt-0.5">
                    {tr(
                      language,
                      'Quantities added here automatically show on every item & size in Billing.',
                      'ఇక్కడ జోడించిన పరిమాణం బిల్లింగ్‌లో ప్రతి వస్తువు మరియు సైజ్ వద్ద కనిపిస్తుంది.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddStockModal(false)}
                  className="p-1 text-[#8A8279] hover:text-[#0A2240]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {error && (
                <div className="rounded-lg bg-[#FCE8E6] dark:bg-rose-950/30 border border-[#F5C6C0] dark:border-rose-900/50 px-3 py-2 text-xs text-[#C23B2B] dark:text-rose-300">
                  {error}
                </div>
              )}

              {/* Existing Item vs New Item Toggle */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F3EDE5] dark:bg-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setEntryMode('existing')}
                  className={`py-2 rounded-lg font-semibold transition ${
                    entryMode === 'existing'
                      ? 'bg-white dark:bg-slate-900 text-[#0A2240] dark:text-white shadow-sm'
                      : 'text-[#6D665E] dark:text-slate-300'
                  }`}
                >
                  {tr(language, 'Existing Catalog Item', 'ఉన్న వస్తువు ఎంచుకోండి')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('new');
                    setQtyMode('set');
                  }}
                  className={`py-2 rounded-lg font-semibold transition ${
                    entryMode === 'new'
                      ? 'bg-white dark:bg-slate-900 text-[#0A2240] dark:text-white shadow-sm'
                      : 'text-[#6D665E] dark:text-slate-300'
                  }`}
                >
                  {tr(language, '+ New Item Name', '+ కొత్త వస్తువు పేరు')}
                </button>
              </div>

              <div className="space-y-3 text-xs">
                {entryMode === 'existing' ? (
                  <div>
                    <label className="block font-semibold text-[#0A2240] dark:text-slate-200 mb-1">
                      {tr(language, '1. Select Item Name', '1. వస్తువు పేరు ఎంచుకోండి')}
                    </label>
                    <select
                      value={selectedExistingId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setSelectedExistingId(id);
                        setSizeInput('');
                        const prod = products.find((p) => p.id === id);
                        if (prod) setPriceInput(String(prod.sellingPrice || ''));
                      }}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950 font-semibold text-[#0A2240] dark:text-white"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {translateProductName(p, language)} ({p.productCode}) — Total Stock: {p.stock}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-[#0A2240] dark:text-slate-200 mb-1">
                        {tr(language, '1. New Item Name *', '1. కొత్త వస్తువు పేరు *')}
                      </label>
                      <input
                        value={newItemName}
                        onChange={(e) => setNewItemName(e.target.value)}
                        required
                        placeholder={tr(language, 'e.g. Cement Door Frame (Darwaja)', 'ఉదా: సిమెంట్ దర్వాజా')}
                        className="w-full px-3 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                        {tr(language, 'Category', 'వర్గం')}
                      </label>
                      <input
                        value={newItemCategory}
                        onChange={(e) => setNewItemCategory(e.target.value)}
                        list="slp-stock-categories"
                        className="w-full px-3 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
                      />
                      <datalist id="slp-stock-categories">
                        {categories.map((c) => (
                          <option key={c.id} value={c.name} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                        {tr(language, 'Unit', 'యూనిట్')}
                      </label>
                      <input
                        value={newItemUnit}
                        onChange={(e) => setNewItemUnit(e.target.value)}
                        placeholder="Piece / Feet / Bag"
                        className="w-full px-3 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
                      />
                    </div>
                  </div>
                )}

                {/* Size / Dimension */}
                <div>
                  <label className="block font-semibold text-[#0A2240] dark:text-slate-200 mb-1">
                    {tr(language, '2. Size / Dimension', '2. సైజ్ / కొలత')}
                  </label>
                  {entryMode === 'existing' && selectedExistingVariants.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {selectedExistingVariants.map((v) => {
                        const szStock = selectedExistingProduct ? getVariantStock(selectedExistingProduct, v.label) : null;
                        const active = sizeInput.trim().toLowerCase() === v.label.trim().toLowerCase();
                        return (
                          <button
                            key={v.label}
                            type="button"
                            onClick={() => {
                              setSizeInput(v.label);
                              setPriceInput(String(v.price));
                            }}
                            className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] font-semibold transition ${
                              active
                                ? 'bg-[#0A2240] border-[#0A2240] text-white'
                                : 'bg-[#FAF8F5] dark:bg-slate-800 border-[#DFD7CC] dark:border-slate-700 text-[#0A2240] dark:text-slate-200 hover:border-[#0A2240]'
                            }`}
                          >
                            {translateVariantLabel(v.label, language)}
                            <span className={active ? 'text-amber-300 ml-1' : 'text-[#6D665E] ml-1'}>
                              ({szStock !== null ? `Qty ${szStock}` : 'unset'})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <input
                    value={sizeInput}
                    onChange={(e) => setSizeInput(e.target.value)}
                    placeholder={tr(
                      language,
                      'Tap a size above or type new size (e.g. 6FT, 6½FT, 2.5x3 FT) — optional',
                      'పై సైజ్ ఎంచుకోండి లేదా కొత్త సైజ్ టైప్ చేయండి (ఉదా: 6FT, 6½FT)'
                    )}
                    className="w-full px-3 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950 font-mono"
                  />
                </div>

                {/* Price field when creating new item OR adding a brand-new size */}
                {(entryMode === 'new' || isBrandNewSizeOnExisting) && (
                  <div>
                    <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                      {entryMode === 'new'
                        ? tr(language, 'Selling Price (₹)', 'అమ్మకం ధర (₹)')
                        : tr(language, 'Selling Price for this new size (₹)', 'ఈ కొత్త సైజ్ అమ్మకం ధర (₹)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={priceInput}
                      onChange={(e) => setPriceInput(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 font-mono rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
                    />
                  </div>
                )}

                {/* Quantity & Mode */}
                <div className="rounded-xl border border-[#E5DDD3] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-semibold text-[#0A2240] dark:text-slate-200">
                      {tr(language, '3. Stock Quantity', '3. స్టాక్ పరిమాణం')}
                    </label>
                    {entryMode === 'existing' && (
                      <div className="inline-flex rounded-lg border border-[#DFD7CC] dark:border-slate-700 overflow-hidden text-[11px]">
                        <button
                          type="button"
                          onClick={() => setQtyMode('add')}
                          className={`px-2.5 py-1 font-semibold ${
                            qtyMode === 'add'
                              ? 'bg-[#0A2240] text-white'
                              : 'bg-white dark:bg-slate-900 text-[#6D665E]'
                          }`}
                        >
                          {tr(language, 'Add (+Qty)', 'జోడించు (+)')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setQtyMode('set')}
                          className={`px-2.5 py-1 font-semibold ${
                            qtyMode === 'set'
                              ? 'bg-[#0A2240] text-white'
                              : 'bg-white dark:bg-slate-900 text-[#6D665E]'
                          }`}
                        >
                          {tr(language, 'Set Exact', 'ఖచ్చితమైన సంఖ్య')}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEntryQty((q) => Math.max(0, q - 1))}
                      className="w-9 h-9 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      min={0}
                      required
                      value={entryQty}
                      onChange={(e) => setEntryQty(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                      className="flex-1 px-3 py-2 text-center text-base font-mono font-extrabold rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setEntryQty((q) => q + 1)}
                      className="w-9 h-9 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {entryMode === 'existing' && selectedExistingProduct && (
                    <div className="flex items-center justify-between text-[11px] pt-1 border-t border-[#E5DDD3] dark:border-slate-800">
                      <span className="text-[#6D665E]">
                        {sizeInput.trim()
                          ? tr(language, `Size "${sizeInput.trim()}" stock:`, `సైజ్ "${sizeInput.trim()}" స్టాక్:`)
                          : tr(language, 'Item total stock:', 'మొత్తం స్టాక్:')}
                      </span>
                      <span className="font-mono font-bold text-[#15803D] dark:text-emerald-400">
                        {existingPreviewCurrentQty} →{' '}
                        {qtyMode === 'set' ? entryQty : existingPreviewCurrentQty + entryQty}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                    {tr(language, 'Note (Optional)', 'గమనిక (ఐచ్ఛికం)')}
                  </label>
                  <input
                    value={entryNote}
                    onChange={(e) => setEntryNote(e.target.value)}
                    placeholder={tr(language, 'e.g. Morning casting batch / Yard count', 'ఉదా: ఉదయం బ్యాచ్ / యార్డ్ లెక్కింపు')}
                    className="w-full px-3 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddStockModal(false)}
                  className="px-4 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 text-xs font-medium"
                >
                  {tr(language, 'Cancel', 'రద్దు')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#9A4307] hover:bg-[#7F3605] text-white text-xs font-bold disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  {saving
                    ? tr(language, 'Saving...', 'సేవ్ అవుతోంది...')
                    : tr(language, 'Save Item & Size Stock', 'స్టాక్ సేవ్ చేయి')}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* Stock Adjustment Modal */}
      {adjustingProduct && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/60 p-2 sm:p-4 overflow-y-auto">
            <form
              onSubmit={handleAdjustSubmit}
              className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-6 space-y-4 max-h-[92dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-[#0A2240] dark:text-white">
                    {tr(language, 'Adjust Stock', 'స్టాక్ మార్చు')} · {translateProductName(adjustingProduct, language)}
                  </h3>
                  <p className="text-xs text-[#6D665E]">
                    {adjustVariantLabel
                      ? `${tr(language, 'Selected Size Stock:', 'ఎంచుకున్న సైజ్ స్టాక్:')} ${adjustingCurrentStock}`
                      : `${tr(language, 'Total Stock:', 'మొత్తం స్టాక్:')} ${adjustingProduct.stock}`}{' '}
                    {translateUnit(adjustingProduct.unit || 'units', language)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAdjustingProduct(null)}
                  className="p-1 text-[#8A8279] hover:text-[#2D3138]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {error && (
                <div className="rounded-lg bg-[#FCE8E6] dark:bg-rose-950/30 border border-[#F5C6C0] dark:border-rose-900/50 px-3 py-2 text-xs text-[#C23B2B] dark:text-rose-300">
                  {error}
                </div>
              )}

              <div className="space-y-3 text-xs">
                {adjustingVariants.length > 0 && (
                  <div>
                    <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                      {tr(language, 'Size (Optional)', 'సైజ్ (ఐచ్ఛికం)')}
                    </label>
                    <select
                      value={adjustVariantLabel}
                      onChange={(e) => setAdjustVariantLabel(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950 font-semibold"
                    >
                      <option value="">
                        {tr(language, 'All / Whole Product Total', 'మొత్తం వస్తువు')} ({adjustingProduct.stock})
                      </option>
                      {adjustingVariants.map((v) => {
                        const szStk = getVariantStock(adjustingProduct, v.label);
                        return (
                          <option key={v.label} value={v.label}>
                            {translateVariantLabel(v.label, language)} — {szStk !== null ? `Qty ${szStk}` : 'Not set'}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                    {tr(language, 'Update Mode', 'నవీకరణ రకం')}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAdjustMode('add')}
                      className={`py-2 rounded-lg border font-semibold ${
                        adjustMode === 'add'
                          ? 'border-[#0A2240] bg-[#0A2240]/10 text-[#0A2240] dark:text-white'
                          : 'border-[#E5DDD3] dark:border-slate-700'
                      }`}
                    >
                      {tr(language, 'Add / Adjust (+/-)', 'జోడించు / తగ్గించు')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustMode('set')}
                      className={`py-2 rounded-lg border font-semibold ${
                        adjustMode === 'set'
                          ? 'border-[#0A2240] bg-[#0A2240]/10 text-[#0A2240] dark:text-white'
                          : 'border-[#E5DDD3] dark:border-slate-700'
                      }`}
                    >
                      {tr(language, 'Set Exact Quantity', 'ఖచ్చితమైన సంఖ్య')}
                    </button>
                  </div>
                </div>

                {adjustMode === 'add' && (
                  <div>
                    <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                      {tr(language, 'Transaction Type', 'లావాదేవీ రకం')}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['restock', 'return', 'adjustment'] as const).map((t) => (
                        <button
                          type="button"
                          key={t}
                          onClick={() => setAdjustType(t)}
                          className={`py-2 rounded-lg border font-semibold capitalize ${
                            adjustType === t
                              ? 'border-[#0A2240] bg-[#0A2240]/10 text-[#9A4307]'
                              : 'border-[#E5DDD3] dark:border-slate-700'
                          }`}
                        >
                          {translateStatus(t, language)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                    {adjustMode === 'set'
                      ? tr(language, 'Exact Quantity in Stock', 'స్టాక్‌లో ఉన్న ఖచ్చితమైన సంఖ్య')
                      : adjustType === 'adjustment'
                      ? tr(language, 'Quantity Change (use negative for shrinkage/damage)', 'పరిమాణ మార్పు (తగ్గింపుకు మైనస్ వాడండి)')
                      : tr(language, 'Quantity to Add', 'చేర్చవలసిన పరిమాణం')}
                  </label>
                  <input
                    type="number"
                    required
                    value={quantityInput}
                    onChange={(e) => setQuantityInput(Number(e.target.value))}
                    className="w-full px-3 py-2 font-mono rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
                    {tr(language, 'Reason / Batch Note', 'కారణం / బ్యాచ్ గమనిక')}
                  </label>
                  <input
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder={tr(language, 'e.g. Yard casting batch #14 or breakage correction', 'ఉదా: యార్డ్ బ్యాచ్ #14 లేదా విరిగిన సరుకు')}
                    className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustingProduct(null)}
                  className="px-4 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 text-xs font-medium"
                >
                  {tr(language, 'Cancel', 'రద్దు')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A2240] text-white text-xs font-semibold hover:bg-[#13325B] disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />{' '}
                  {saving ? tr(language, 'Updating...', 'నవీకరిస్తోంది...') : tr(language, 'Apply Update', 'స్టాక్ నవీకరించు')}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
