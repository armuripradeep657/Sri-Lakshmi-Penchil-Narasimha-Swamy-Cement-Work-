import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  Globe,
  HardHat,
  HelpCircle,
  History,
  Laptop,
  Lock,
  LogOut,
  Menu,
  Package,
  Printer,
  QrCode,
  ScanBarcode,
  Settings,
  ShieldAlert,
  ShieldCheck,
  User,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AnimatedLogoBackdrop } from './components/AnimatedLogoBackdrop';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LegalFooterLinks } from './components/LegalModals';
import { LiquidGlassBottomNav } from './components/LiquidGlassBottomNav';
import { MpinSetupGate } from './components/MpinSetupGate';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PWAInstallPopup } from './components/PWAInstallPopup';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BillingDataProvider, CartItemInput, useBillingData } from './context/BillingDataContext';
import { apiFetch } from './lib/apiClient';
import { maskEmail, maskPhone } from './lib/e2eCrypto';
import { formatTimestamp } from './lib/firebase';
import {
  loadDeliveredNotificationIds,
  saveDeliveredNotificationIds,
  sendDirectMobileNotification,
  syncAppBadge,
} from './lib/mobileNotifications';
import { installAudioUnlockListeners, playLowStockAlertSound } from './lib/lowStockSound';
import { SecurityWarningEvent, subscribeSecurityWarnings } from './lib/securityGuard';
import { getCopyrightNotice, parseVariantStocks, resolveBusinessLogoUrl, resolveWatermarkLogoUrl } from './lib/seedData';
import { getDefaultProductImage, resolveProductImage } from './lib/productImages';
import { formatCurrency } from './lib/upiAndExport';
import {
  tr,
  translateBusinessName,
  translatePersonName,
  translateProductName,
  translateProprietor,
  translateSystemText,
  translateVariantLabel,
} from './lib/i18n';
import { NavPageId, Product } from './types/billing';

import { LoginPage } from './pages/LoginPage';
import { PublicInvoicePortal } from './pages/PublicInvoicePortal';
import { NewBillingPage } from './pages/NewBillingPage';
import { BillHistoryPage } from './pages/BillHistoryPage';
import { VerifyScannerPage } from './pages/VerifyScannerPage';
import { ProfilePage } from './pages/ProfilePage';
import { InvoicesPage } from './pages/InvoicesPage';
import { ThermalReceiptsPage } from './pages/ThermalReceiptsPage';
import { ProductsPage } from './pages/ProductsPage';
import { InventoryPage } from './pages/InventoryPage';
import { CustomersPage } from './pages/CustomersPage';
import { LabourAndCashbookPage } from './pages/LabourAndCashbookPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { UpiQrPage } from './pages/UpiQrPage';
import { ReportsPage } from './pages/ReportsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { DeviceManagementPage } from './pages/DeviceManagementPage';
import { UserManagementPage } from './pages/UserManagementPage';
import { BusinessSettingsPage } from './pages/BusinessSettingsPage';
import { HelpSupportPage } from './pages/HelpSupportPage';

interface NavItemConfig {
  id: NavPageId;
  label: string;
  labelTe: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  requiresReportsPerm?: boolean;
}

const STAFF_ALLOWED_PAGES: NavPageId[] = ['new-billing', 'bill-history', 'scanner', 'settings', 'profile'];

const NAV_ITEMS: NavItemConfig[] = [
  { id: 'new-billing', label: 'New Billing', labelTe: 'కొత్త బిల్లింగ్', icon: FilePlus2 },
  { id: 'bill-history', label: 'Bill History', labelTe: 'బిల్లుల చరిత్ర', icon: History },
  { id: 'scanner', label: 'Verify Scanner', labelTe: 'బిల్ స్కానర్', icon: ScanBarcode },
  { id: 'profile', label: 'My Profile & Login', labelTe: 'ప్రొఫైల్ & లాగిన్', icon: User },
  { id: 'invoices', label: 'Invoices', labelTe: 'ఇన్‌వాయిస్‌లు', icon: FileText },
  { id: 'thermal-receipts', label: 'Thermal Receipts', labelTe: 'థర్మల్ రసీదులు', icon: Printer },
  { id: 'products', label: 'Products', labelTe: 'ఉత్పత్తులు', icon: Package },
  { id: 'inventory', label: 'Inventory', labelTe: 'స్టాక్ నిల్వలు', icon: Boxes },
  { id: 'customers', label: 'Customers', labelTe: 'కస్టమర్లు', icon: Users },
  { id: 'labour-cashbook', label: 'Labour Work', labelTe: 'లేబర్ పని', icon: HardHat },
  { id: 'shop-cashbook', label: 'Income & Expenses', labelTe: 'ఆదాయం & ఖర్చులు', icon: Wallet },
  { id: 'payments', label: 'Payments', labelTe: 'చెల్లింపులు', icon: CreditCard },
  { id: 'upi-qr', label: 'UPI QR Management', labelTe: 'UPI QR సెట్టింగ్స్', icon: QrCode, adminOnly: true },
  { id: 'reports', label: 'Reports', labelTe: 'నివేదికలు', icon: BarChart3, requiresReportsPerm: true },
  { id: 'notifications', label: 'Notifications', labelTe: 'నోటిఫికేషన్లు', icon: Bell },
  { id: 'devices', label: 'Device Management', labelTe: 'పరికరాలు', icon: Laptop, adminOnly: true },
  { id: 'users', label: 'User Management', labelTe: 'యూజర్ నిర్వహణ', icon: UserCog, adminOnly: true },
  { id: 'settings', label: 'Settings', labelTe: 'సెట్టింగ్స్', icon: Settings },
  { id: 'help-support', label: 'Help & Support', labelTe: 'సహాయం & మద్దతు', icon: HelpCircle },
];

function extractPublicInvoiceToken(): string | null {
  const params = new URLSearchParams(window.location.search);
  const queryToken = params.get('invoice');
  if (queryToken) return queryToken;
  const match = window.location.pathname.match(/^\/invoice\/([a-zA-Z0-9_-]{16,128})$/);
  return match ? match[1] : null;
}

function extractInitialPage(): NavPageId {
  const pageParam = new URLSearchParams(window.location.search).get('page');
  if (pageParam && NAV_ITEMS.some((item) => item.id === pageParam)) {
    return pageParam as NavPageId;
  }
  return 'new-billing';
}

const AuthenticatedShell: React.FC = () => {
  const {
    activeUid,
    userAccount,
    isAdmin,
    role,
    language,
    toggleLanguage,
    privacyMode,
    togglePrivacyMode,
    logout,
    lockWithMpin,
  } = useAuth();
  const { business, products, notifications, markNotificationRead } = useBillingData();

  const [activePage, setActivePage] = useState<NavPageId>(() => extractInitialPage());
  const [liveSecurityWarning, setLiveSecurityWarning] = useState<SecurityWarningEvent | null>(null);
  const lastServerAlertTsRef = useRef<number>(Date.now());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cart, setCart] = useState<CartItemInput[]>([]);
  const [viewCartNonce, setViewCartNonce] = useState(0);
  const [cartPopToast, setCartPopToast] = useState<{
    id: number;
    title: string;
    subtitle: string;
    thumb: string;
    fallbackThumb: string;
    totalUnits: number;
    grandTotal: number;
  } | null>(null);

  const cartToastTimerRef = useRef<number | null>(null);

  const handleAddToCart = (
    product: Product,
    variantLabel?: string,
    variantPrice?: number,
    options?: { quantity?: number; customUnitPrice?: number; discount?: number; fixedPrice?: number }
  ) => {
    const fixedPrice = Math.max(0, Number(options?.fixedPrice ?? variantPrice ?? product.sellingPrice) || 0);
    const unitPrice =
      options?.customUnitPrice !== undefined
        ? Math.max(0, Math.round(options.customUnitPrice * 100) / 100)
        : fixedPrice;
    const qtyToAdd = options?.quantity && options.quantity > 0 ? Math.round(options.quantity * 100) / 100 : 1;
    const discToAdd = options?.discount && options.discount > 0 ? Math.round(options.discount * 100) / 100 : 0;
    const taxRate = 0;
    const displayProdName = translateProductName(product, language);
    const displayVariant = translateVariantLabel(variantLabel, language);

    setCart((prev) => {
      const idx = prev.findIndex(
        (item) =>
          item.productId === product.id &&
          (item.variantLabel || '') === (variantLabel || '') &&
          Math.abs(item.unitPrice - unitPrice) < 0.005
      );
      let nextCart: CartItemInput[];
      if (idx >= 0) {
        nextCart = [...prev];
        nextCart[idx] = {
          ...nextCart[idx],
          fixedPrice: nextCart[idx].fixedPrice ?? fixedPrice,
          quantity: Math.round((nextCart[idx].quantity + qtyToAdd) * 100) / 100,
          discount: Math.round(((nextCart[idx].discount || 0) + discToAdd) * 100) / 100,
        };
      } else {
        nextCart = [
          ...prev,
          {
            productId: product.id,
            productCode: product.productCode,
            productName: displayProdName,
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
      }

      const nextUnits = nextCart.reduce((s, i) => s + i.quantity, 0);
      const nextGrandTotal = nextCart.reduce(
        (s, i) => s + Math.max(0, i.quantity * i.unitPrice - (i.discount || 0)),
        0
      );

      if (cartToastTimerRef.current) window.clearTimeout(cartToastTimerRef.current);
      setCartPopToast({
        id: Date.now() + Math.random(),
        title: displayVariant ? `${displayProdName} · ${displayVariant}` : displayProdName,
        subtitle:
          unitPrice < fixedPrice
            ? tr(
                language,
                `Added ₹${unitPrice} (Fixed ₹${fixedPrice})`,
                `₹${unitPrice} జోడించబడింది (స్థిర ధర ₹${fixedPrice})`
              )
            : tr(language, `Added ₹${unitPrice}`, `₹${unitPrice} జోడించబడింది`),
        thumb: resolveProductImage(product),
        fallbackThumb: getDefaultProductImage(product.name, product.category),
        totalUnits: nextUnits,
        grandTotal: nextGrandTotal,
      });
      cartToastTimerRef.current = window.setTimeout(() => setCartPopToast(null), 4200);

      return nextCart;
    });
  };

  const handleQuickAddFromProducts = (
    product: Product,
    variantLabel?: string,
    variantPrice?: number,
    openCart = false
  ) => {
    handleAddToCart(product, variantLabel, variantPrice);
    if (openCart) {
      setActivePage('new-billing');
      setViewCartNonce(Date.now());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const visibleNavItems = useMemo(() => {
    if (!isAdmin) {
      return NAV_ITEMS.filter((item) => STAFF_ALLOWED_PAGES.includes(item.id));
    }
    return NAV_ITEMS.filter((item) => {
      if (item.adminOnly && !isAdmin) return false;
      if (item.requiresReportsPerm && !isAdmin && !userAccount?.canViewReports) return false;
      return true;
    });
  }, [isAdmin, userAccount]);

  useEffect(() => {
    if (!isAdmin && !STAFF_ALLOWED_PAGES.includes(activePage)) {
      setActivePage('new-billing');
    }
  }, [isAdmin, activePage]);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  // Keep mobile PWA Home Screen app icon badge synced with unread alerts
  useEffect(() => {
    syncAppBadge(unreadNotifications);
  }, [unreadNotifications]);

  const [ownerLiveAlert, setOwnerLiveAlert] = useState<{
    id: string;
    title: string;
    message: string;
    targetPage: NavPageId;
    isLocalAlert?: boolean;
  } | null>(null);
  const deliveredNotifIdsRef = useRef<Set<string> | null>(null);
  const firstDeviceSeedDoneRef = useRef<boolean>(false);
  const appBootTimestampRef = useRef<number>(Date.now());
  const ownerAlertTimerRef = useRef<number | null>(null);
  const prevProductStockRef = useRef<Map<string, { stock: number; variantStocks: Record<string, number> }> | null>(
    null
  );

  // Unlock Web Audio context on first user gesture so real-time low-stock chimes always play
  useEffect(() => {
    return installAudioUnlockListeners();
  }, []);

  // Monitor live product & size inventory levels and play audible warning when stock drops below threshold
  useEffect(() => {
    if (products.length === 0) return;

    const currentSnapshot = new Map<string, { stock: number; variantStocks: Record<string, number> }>();
    for (const p of products) {
      currentSnapshot.set(p.id, {
        stock: Number(p.stock || 0),
        variantStocks: parseVariantStocks(p.variantStocksSummary),
      });
    }

    // Seed baseline on first load without playing historical alarms
    if (prevProductStockRef.current === null) {
      prevProductStockRef.current = currentSnapshot;
      return;
    }

    const prevMap = prevProductStockRef.current;
    let lowestTriggered: {
      product: Product;
      sizeLabel?: string;
      remaining: number;
      threshold: number;
    } | null = null;

    for (const p of products) {
      const prev = prevMap.get(p.id);
      if (!prev) continue;
      const threshold = Number(p.lowStockThreshold ?? 10);
      const nextStock = Number(p.stock || 0);

      // Check total product stock dropping below/at minimum threshold
      if (nextStock < prev.stock && nextStock <= threshold) {
        if (!lowestTriggered || nextStock < lowestTriggered.remaining) {
          lowestTriggered = { product: p, remaining: nextStock, threshold };
        }
      }

      // Check individual tracked sizes dropping below/at minimum threshold
      const nextVarMap = currentSnapshot.get(p.id)?.variantStocks || {};
      for (const [sizeLbl, nextSzQty] of Object.entries(nextVarMap)) {
        const prevSzQty = prev.variantStocks[sizeLbl];
        if (typeof prevSzQty === 'number' && nextSzQty < prevSzQty && nextSzQty <= threshold) {
          if (!lowestTriggered || nextSzQty < lowestTriggered.remaining) {
            lowestTriggered = {
              product: p,
              sizeLabel: sizeLbl,
              remaining: nextSzQty,
              threshold,
            };
          }
        }
      }
    }

    prevProductStockRef.current = currentSnapshot;

    if (lowestTriggered) {
      const severity: 'low' | 'critical' = lowestTriggered.remaining <= 0 ? 'critical' : 'low';
      void playLowStockAlertSound({ severity });

      const itemName = translateProductName(lowestTriggered.product, language);
      const sizeSuffix = lowestTriggered.sizeLabel
        ? ` (${translateVariantLabel(lowestTriggered.sizeLabel, language)})`
        : '';
      const alertTitle =
        severity === 'critical'
          ? tr(language, `Out of Stock: ${itemName}${sizeSuffix}`, `స్టాక్ అయిపోయింది: ${itemName}${sizeSuffix}`)
          : tr(language, `Low Stock Alert: ${itemName}${sizeSuffix}`, `తక్కువ స్టాక్ హెచ్చరిక: ${itemName}${sizeSuffix}`);
      const alertMessage = tr(
        language,
        `Inventory dropped to ${lowestTriggered.remaining} (min threshold: ${lowestTriggered.threshold}).`,
        `స్టాక్ ${lowestTriggered.remaining}కు పడిపోయింది (కనీస పరిమితి: ${lowestTriggered.threshold}).`
      );

      setOwnerLiveAlert({
        id: `low_stock_live_${lowestTriggered.product.id}_${Date.now()}`,
        title: alertTitle,
        message: alertMessage,
        targetPage: isAdmin ? 'inventory' : 'new-billing',
        isLocalAlert: true,
      });
      if (ownerAlertTimerRef.current) window.clearTimeout(ownerAlertTimerRef.current);
      ownerAlertTimerRef.current = window.setTimeout(() => {
        setOwnerLiveAlert(null);
      }, 7500);
    }
  }, [products, isAdmin, language]);

  useEffect(() => {
    if (notifications.length === 0) return;

    if (deliveredNotifIdsRef.current === null) {
      const persisted = loadDeliveredNotificationIds();
      if (persisted) {
        deliveredNotifIdsRef.current = persisted;
        firstDeviceSeedDoneRef.current = true;
      } else {
        deliveredNotifIdsRef.current = new Set<string>();
      }
    }

    const delivered = deliveredNotifIdsRef.current;
    const now = Date.now();

    // On first-ever run on this device, mark older historical alerts (> 2 min old) as seen
    // so only genuinely recent / real-time incoming alerts trigger mobile notifications.
    if (!firstDeviceSeedDoneRef.current) {
      firstDeviceSeedDoneRef.current = true;
      notifications.forEach((n) => {
        const createdMs = formatTimestamp(n.createdAt).getTime();
        if (n.isRead || (createdMs > 0 && now - createdMs > 120_000)) {
          delivered.add(n.id);
        }
      });
      saveDeliveredNotificationIds(delivered);
    }

    const unseenFresh = notifications.filter((n) => {
      if (n.isRead || delivered.has(n.id)) return false;
      const createdMs = formatTimestamp(n.createdAt).getTime();
      // Ignore stale alerts older than 24h on reconnect, accept pending server timestamps (createdMs <= 0) or recent alerts
      if (createdMs > 0 && now - createdMs > 24 * 60 * 60 * 1000 && createdMs < appBootTimestampRef.current) {
        delivered.add(n.id);
        return false;
      }
      return true;
    });

    if (unseenFresh.length === 0) {
      return;
    }

    unseenFresh.forEach((n) => delivered.add(n.id));
    saveDeliveredNotificationIds(delivered);

    const resolveTargetPage = (type: string): NavPageId => {
      if (type === 'approval_request' || type === 'security_alert' || type === 'approval_decision') {
        return 'notifications';
      }
      if (type === 'low_stock') return isAdmin ? 'inventory' : 'notifications';
      if (type === 'payment') return isAdmin ? 'payments' : 'bill-history';
      if (type === 'device') return isAdmin ? 'devices' : 'notifications';
      return 'bill-history';
    };

    // Deliver direct mobile OS notifications for every fresh real-time alert
    let hasFreshLowStockNotif = false;
    for (const n of unseenFresh.slice(0, 4)) {
      if (n.type === 'low_stock') hasFreshLowStockNotif = true;
      const targetPage = resolveTargetPage(n.type);
      void sendDirectMobileNotification({
        title: translateSystemText(n.title, language),
        body: translateSystemText(n.message, language),
        tag: `slp_notif_${n.id}`,
        page: targetPage,
        urgent: n.type === 'security_alert' || n.type === 'approval_request',
      });
    }
    if (hasFreshLowStockNotif) {
      void playLowStockAlertSound({ severity: 'low' });
    }

    const latestFresh = unseenFresh[0];
    if (latestFresh) {
      setOwnerLiveAlert({
        id: latestFresh.id,
        title: translateSystemText(latestFresh.title, language),
        message: translateSystemText(latestFresh.message, language),
        targetPage: resolveTargetPage(latestFresh.type),
      });
      if (ownerAlertTimerRef.current) window.clearTimeout(ownerAlertTimerRef.current);
      ownerAlertTimerRef.current = window.setTimeout(() => {
        setOwnerLiveAlert(null);
      }, 7500);
    }
  }, [isAdmin, notifications, language]);

  // Listen for notification click navigation from Service Worker or desktop notification
  useEffect(() => {
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; page?: NavPageId } | null;
      if (data?.type === 'SLP_NOTIFICATION_NAVIGATE' && data.page) {
        handleNavigate(data.page);
      }
    };
    const onCustomNav = (event: Event) => {
      const detail = (event as CustomEvent<{ page?: NavPageId }>).detail;
      if (detail?.page) {
        handleNavigate(detail.page);
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }
    window.addEventListener('slp-navigate-page', onCustomNav);
    return () => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
      window.removeEventListener('slp-navigate-page', onCustomNav);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleNavItems]);

  // Real-time client & server Security Warning listener (notifies Owner immediately on mobile + in-app)
  useEffect(() => {
    const unsub = subscribeSecurityWarnings((evt) => {
      setLiveSecurityWarning(evt);
      void sendDirectMobileNotification({
        title: language === 'te' ? evt.titleTe : evt.title,
        body: language === 'te' ? evt.messageTe : evt.message,
        tag: `slp_sec_${evt.kind}`,
        page: 'notifications',
        urgent: true,
        bypassMute: true,
      });
    });
    return () => unsub();
  }, [language]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    const pollServerSecurityAlerts = async () => {
      if (!navigator.onLine || cancelled) return;
      try {
        const res = await apiFetch(`/api/security/alerts?since=${lastServerAlertTsRef.current}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          alerts?: Array<{ id: string; kind: string; severity: 'medium' | 'high' | 'critical'; summary: string; timestamp: number }>;
        };
        const latest = data.alerts?.[0];
        if (latest && latest.timestamp > lastServerAlertTsRef.current) {
          lastServerAlertTsRef.current = latest.timestamp;
          const warningEvt: SecurityWarningEvent = {
            id: latest.id,
            kind: 'suspicious_activity',
            severity: latest.severity,
            title: 'Security Warning: Intrusion Attempt Blocked',
            titleTe: 'భద్రతా హెచ్చరిక: హ్యాకింగ్ ప్రయత్నం నిరోధించబడింది',
            message: latest.summary,
            messageTe: latest.summary,
            timestamp: latest.timestamp,
            blocked: true,
          };
          setLiveSecurityWarning(warningEvt);
          void sendDirectMobileNotification({
            title: language === 'te' ? warningEvt.titleTe : warningEvt.title,
            body: warningEvt.message,
            tag: `slp_srv_sec_${latest.id}`,
            page: 'notifications',
            urgent: true,
            bypassMute: true,
          });
        }
      } catch {
        // ignore transient polling failure offline
      }
    };
    const timer = window.setInterval(() => void pollServerSecurityAlerts(), 45_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isAdmin, language]);

  const handleNavigate = (page: NavPageId) => {
    const allowed = visibleNavItems.some((item) => item.id === page);
    setActivePage(allowed ? page : 'new-billing');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderPage = () => {
    const billingPageEl = (
      <NewBillingPage
        cart={cart}
        setCart={setCart}
        onAddToCart={handleAddToCart}
        viewCartNonce={viewCartNonce}
      />
    );

    if (!isAdmin && !STAFF_ALLOWED_PAGES.includes(activePage)) {
      return billingPageEl;
    }

    switch (activePage) {
      case 'new-billing':
        return billingPageEl;
      case 'bill-history':
        return <BillHistoryPage />;
      case 'scanner':
        return (
          <VerifyScannerPage
            onQuickAddProduct={(productId) => {
              const p = products.find((item) => item.id === productId);
              if (p) {
                handleQuickAddFromProducts(p, undefined, undefined, true);
              }
            }}
          />
        );
      case 'profile':
        return <ProfilePage />;
      case 'invoices':
        return <InvoicesPage />;
      case 'thermal-receipts':
        return <ThermalReceiptsPage />;
      case 'products':
        return <ProductsPage onQuickAddToBill={handleQuickAddFromProducts} />;
      case 'inventory':
        return <InventoryPage />;
      case 'customers':
        return <CustomersPage />;
      case 'labour-cashbook':
        return <LabourAndCashbookPage sectionMode="labour" />;
      case 'shop-cashbook':
      case 'shop-income':
      case 'shop-expenses':
        return <LabourAndCashbookPage sectionMode="cashbook" />;
      case 'payments':
        return <PaymentsPage />;
      case 'upi-qr':
        return isAdmin ? <UpiQrPage /> : billingPageEl;
      case 'reports':
        return isAdmin || userAccount?.canViewReports ? <ReportsPage /> : billingPageEl;
      case 'notifications':
        return <NotificationsPage onNavigate={handleNavigate} />;
      case 'devices':
        return isAdmin ? <DeviceManagementPage /> : billingPageEl;
      case 'users':
        return isAdmin ? <UserManagementPage /> : billingPageEl;
      case 'settings':
        return <BusinessSettingsPage />;
      case 'help-support':
        return <HelpSupportPage onNavigate={handleNavigate} />;
      default:
        return billingPageEl;
    }
  };

  const logoSrc = resolveBusinessLogoUrl(business?.logoUrl, language);
  const watermarkSrc = resolveWatermarkLogoUrl(business?.logoUrl, language);
  const copyrightText = getCopyrightNotice(business?.name, language);
  const brandTitle = translateBusinessName(business?.name, language);
  const proprietorText = translateProprietor(business?.proprietor, language);
  const displayUserName = translatePersonName(userAccount?.displayName, language);

  useEffect(() => {
    document.documentElement.lang = language === 'te' ? 'te' : 'en';
    document.title = brandTitle;
  }, [language, brandTitle]);

  return (
    <div className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 text-[#0B1F3A] dark:text-slate-100 flex overflow-x-hidden">
      {/* Desktop Sidebar (Royal Peacock Indigo-Teal & Sandstone Theme) */}
      <aside
        className={`hidden lg:flex flex-col border-r border-[#E2DBD0] dark:border-slate-800 bg-[#EFEAE0] dark:bg-slate-900 text-[#0B1F3A] dark:text-slate-100 transition-all duration-200 shrink-0 sticky top-0 h-screen ${
          sidebarCollapsed ? 'w-[76px]' : 'w-[252px]'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-[#E2DBD0] dark:border-slate-800">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <img
              src={logoSrc}
              alt={brandTitle}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-contain bg-white p-0.5 border-2 border-[#D49B38] dark:border-amber-500/70 shadow-xs shrink-0"
            />
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="font-display font-bold text-xs leading-snug tracking-tight text-[#0B1F3A] dark:text-white line-clamp-2">
                  {brandTitle}
                </div>
                <div className="text-[10px] font-medium text-[#6D665E] dark:text-slate-400 truncate">
                  {proprietorText
                    ? tr(language, `Prop: ${proprietorText}`, `యజమాని: ${proprietorText}`)
                    : tr(language, 'Cloud POS', 'క్లౌడ్ బిల్లింగ్')}
                </div>
              </div>
            )}
          </div>
          <button
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="p-1 rounded-lg hover:bg-[#E7DFD4] dark:hover:bg-slate-800 text-[#6D665E] dark:text-slate-300"
            title={
              sidebarCollapsed
                ? tr(language, 'Expand sidebar', 'సైడ్‌బార్ విస్తరించండి')
                : tr(language, 'Collapse sidebar', 'సైడ్‌బార్ కుదించండి')
            }
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            const itemLabel = language === 'te' ? item.labelTe : item.label;
            return (
              <motion.button
                key={item.id}
                whileTap={{ scale: 0.97 }}
                onClick={() => handleNavigate(item.id)}
                title={sidebarCollapsed ? itemLabel : undefined}
                className={`relative w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  isActive
                    ? 'text-white'
                    : 'text-[#2D3138] dark:text-slate-300 hover:bg-[#E9E1D6] dark:hover:bg-slate-800 hover:text-[#0A2240] dark:hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="slp-sidebar-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-[#0B1F3A] to-[#0F4C5C] shadow-sm"
                  />
                )}
                <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{itemLabel}</span>}
                </span>
                {!sidebarCollapsed && item.id === 'notifications' && unreadNotifications > 0 && (
                  <span className="relative z-10 px-1.5 py-0.5 rounded-full bg-[#C86D1F] text-white text-[10px] font-bold">
                    {unreadNotifications}
                  </span>
                )}
              </motion.button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E5DDD3] dark:border-slate-800 text-xs space-y-2">
          <div className={`grid gap-1.5 ${sidebarCollapsed || !isAdmin ? 'grid-cols-1' : 'grid-cols-2'}`}>
            {isAdmin && (
              <button
                type="button"
                onClick={() => handleNavigate('scanner')}
                title={tr(language, 'Open Verify Scanner', 'తనిఖీ స్కానర్ తెరవండి')}
                className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-[11px] font-semibold border transition ${
                  activePage === 'scanner'
                    ? 'bg-[#0A2240] border-[#0A2240] text-white'
                    : 'bg-white/80 dark:bg-slate-800 border-[#DFD7CC] dark:border-slate-700 hover:bg-white text-[#0A2240] dark:text-slate-100'
                }`}
              >
                <ScanBarcode className={`w-3.5 h-3.5 shrink-0 ${activePage === 'scanner' ? 'text-white' : 'text-[#9A4307] dark:text-amber-400'}`} />
                {!sidebarCollapsed && <span className="truncate">{tr(language, 'Verify Bill', 'బిల్ తనిఖీ')}</span>}
              </button>
            )}
            <button
              type="button"
              onClick={toggleLanguage}
              title={tr(language, 'Switch to Telugu', 'ఇంగ్లీష్‌కు మార్చండి')}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/80 dark:bg-slate-800 border border-[#DFD7CC] dark:border-slate-700 hover:bg-white text-[#0A2240] dark:text-slate-100 text-[11px] font-semibold transition"
            >
              <Globe className="w-3.5 h-3.5 text-[#9A4307] dark:text-amber-400 shrink-0" />
              {!sidebarCollapsed && <span>{language === 'te' ? 'ఇంగ్లీష్' : 'Telugu'}</span>}
            </button>
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => handleNavigate('profile')}
              className="w-full pt-1 px-1 flex items-center gap-2 text-left rounded-xl hover:bg-[#E9E1D6] dark:hover:bg-slate-800 py-1 transition"
            >
              {userAccount?.photoDataUrl ? (
                <img
                  src={userAccount.photoDataUrl}
                  alt={displayUserName}
                  className="w-8 h-8 rounded-full object-cover border border-[#DFD7CC] shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-[#0A2240] text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {(displayUserName || 'U').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="font-semibold text-[#0A2240] dark:text-white truncate">{displayUserName}</div>
                <div className="text-[11px] text-[#6D665E] dark:text-slate-400 flex items-center gap-1 capitalize">
                  <ShieldCheck className="w-3 h-3 text-[#15803D] shrink-0" />
                  <span>{role === 'admin' ? tr(language, 'Admin', 'అడ్మిన్') : tr(language, 'Staff', 'సిబ్బంది')}</span>
                  {userAccount?.phoneNumber && (
                    <span className="font-mono text-[#0A2240] dark:text-slate-300 truncate">
                      · {privacyMode ? maskPhone(userAccount.phoneNumber) : userAccount.phoneNumber}
                    </span>
                  )}
                </div>
              </div>
            </button>
          )}
          <button
            onClick={logout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-800 border border-[#DFD7CC] dark:border-slate-700 hover:bg-[#FCE8E6] hover:border-[#F5C2BC] hover:text-[#C23B2B] text-[#0A2240] dark:text-slate-200 text-xs font-semibold transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            {!sidebarCollapsed && (
              <span>
                {userAccount?.mpinEnabled
                  ? tr(language, 'Lock / Sign Out', 'లాక్ / సైన్ అవుట్')
                  : tr(language, 'Sign Out', 'సైన్ అవుట్')}
              </span>
            )}
          </button>
          {!sidebarCollapsed && (
            <div className="pt-1 text-center text-[10px] leading-tight text-[#6D665E] dark:text-slate-400 space-y-1">
              <div>{copyrightText}</div>
              <LegalFooterLinks language={language} businessName={business?.name} className="text-[10px]" />
            </div>
          )}
        </div>
      </aside>

      {/* Centered Entire-App Animated First-Logo Background (Non-Blocking, Full-Attention Logo Animation) */}
      <AnimatedLogoBackdrop
        src={watermarkSrc}
        intensity="app"
        className={`fixed inset-0 z-[25] ${
          sidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-[252px]'
        }`}
      />

      {/* Main Content Column */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 pt-16 lg:pt-0 pb-[82px] lg:pb-0">
        {/* Top Bar (Clean Header with Glowing App Emblem & Full Unique Visible App Name) */}
        <header className="min-h-16 pt-safe fixed lg:sticky top-0 inset-x-0 z-30 bg-[#EFEAE0]/95 lg:bg-white/95 dark:bg-slate-900/95 text-[#0B1F3A] dark:text-slate-100 backdrop-blur border-b border-[#E2DBD0] dark:border-slate-800 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 shadow-xs">
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center p-2 rounded-xl bg-white/85 dark:bg-slate-800 border border-[#DFD8CE] dark:border-slate-700 hover:bg-white text-[#0B1F3A] dark:text-slate-100 shrink-0"
            aria-label={tr(language, 'Open navigation menu', 'మెనూ తెరవండి')}
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="flex-1 flex items-center justify-center gap-2.5 min-w-0 py-1.5">
            <img
              src={logoSrc}
              alt={brandTitle}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-contain bg-white p-0.5 border-2 border-[#D49B38] dark:border-amber-400/80 shrink-0 shadow-[0_2px_10px_rgba(180,122,34,0.28)]"
            />
            <h1 className="font-regal font-bold text-[12.5px] sm:text-[15.5px] lg:text-[17px] tracking-[0.04em] leading-snug text-center bg-gradient-to-r from-[#5A340E] via-[#9C6318] to-[#0B1F3A] dark:from-[#FDE68A] dark:via-[#F5C15C] dark:to-white bg-clip-text text-transparent">
              {brandTitle}
            </h1>
          </div>
          {isAdmin ? (
            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={() => handleNavigate('notifications')}
                aria-label={tr(language, 'Open notifications', 'నోటిఫికేషన్లు తెరవండి')}
                className={`relative min-h-[38px] min-w-[38px] flex items-center justify-center p-2 rounded-xl border transition shrink-0 ${
                  activePage === 'notifications'
                    ? 'bg-[#0B1F3A] border-[#0B1F3A] text-white'
                    : 'bg-white/85 dark:bg-slate-800 border-[#DFD8CE] dark:border-slate-700 hover:bg-white text-[#0B1F3A] dark:text-slate-100'
                }`}
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C86D1F] text-white text-[10px] font-bold flex items-center justify-center shadow">
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                )}
              </button>
            </div>
          ) : (
            <div className="w-10 shrink-0 lg:hidden" aria-hidden="true" />
          )}
        </header>

        {/* Page Container */}
        <main className="flex-1 p-3 pb-24 sm:p-4 sm:pb-24 lg:p-6 max-w-[1440px] w-full mx-auto space-y-4">
          {/* Live Hacker / Intrusion Security Warning Banner */}
          {liveSecurityWarning && (
            <div className="rounded-2xl bg-[#FCE8E6] border-2 border-[#C23B2B] px-4 py-3 shadow-sm flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <ShieldAlert className="w-5 h-5 text-[#C23B2B] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-[#9B1C1C]">
                    {language === 'te' ? liveSecurityWarning.titleTe : liveSecurityWarning.title}
                  </div>
                  <p className="text-xs text-[#7F1D1D] mt-0.5 leading-relaxed">
                    {language === 'te' ? liveSecurityWarning.messageTe : liveSecurityWarning.message}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setLiveSecurityWarning(null);
                      handleNavigate('notifications');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#C23B2B] hover:bg-[#9B1C1C] text-white text-[11px] font-bold"
                  >
                    {tr(language, 'Inspect', 'తనిఖీ')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLiveSecurityWarning(null)}
                  className="p-1.5 rounded-lg text-[#9B1C1C] hover:bg-white/60"
                  aria-label={tr(language, 'Dismiss security warning', 'భద్రతా హెచ్చరికను మూసివేయండి')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Compact Staff Identity Bar */}
          {!isAdmin && userAccount && (
            <div className="bg-white/95 dark:bg-slate-900 backdrop-blur border border-[#E5DDD3] dark:border-slate-800 rounded-2xl px-3.5 py-2.5 shadow-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {userAccount.photoDataUrl ? (
                  <img
                    src={userAccount.photoDataUrl}
                    alt={displayUserName}
                    className="w-9 h-9 rounded-full object-cover border border-[#DFD7CC] shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-[#0A2240] text-white font-bold text-xs flex items-center justify-center shrink-0">
                    {(displayUserName || 'S').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-[#0A2240] dark:text-slate-100 truncate">
                    {displayUserName}
                  </div>
                  <div className="text-[11px] text-[#6D665E] dark:text-slate-400 font-mono truncate">
                    {userAccount.phoneNumber
                      ? privacyMode
                        ? maskPhone(userAccount.phoneNumber)
                        : userAccount.phoneNumber
                      : privacyMode
                        ? maskEmail(userAccount.email)
                        : userAccount.email}
                  </div>
                </div>
              </div>
              {userAccount.mpinEnabled && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={lockWithMpin}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0A2240] hover:bg-[#13325B] text-white text-xs font-semibold transition"
                  >
                    <Lock className="w-3 h-3" /> {tr(language, 'Lock', 'లాక్')}
                  </motion.button>
                </div>
              )}
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={activePage}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {renderPage()}
            </motion.div>
          </AnimatePresence>

          <footer className="pt-4 pb-2 text-center text-[11px] font-medium text-[#6D665E] dark:text-slate-400 border-t border-[#E5DDD3] dark:border-slate-800 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            <span>{copyrightText}</span>
            <span aria-hidden="true" className="text-[#B8AEA2]">
              ·
            </span>
            <LegalFooterLinks language={language} businessName={business?.name} />
          </footer>
        </main>
      </div>

      {/* Floating Liquid Glass Mobile Bottom Navigation (Staff: 5 Tabs, Admin: 6 Tabs) */}
      <LiquidGlassBottomNav
        activePage={activePage}
        onNavigate={handleNavigate}
        items={
          isAdmin
            ? [
                { id: 'new-billing', label: tr(language, 'Bill', 'బిల్'), icon: FilePlus2 },
                { id: 'products', label: tr(language, 'Products', 'ఉత్పత్తులు'), icon: Package },
                { id: 'labour-cashbook', label: tr(language, 'Labour', 'లేబర్'), icon: HardHat },
                { id: 'shop-cashbook', label: tr(language, 'Income/Exp', 'ఆదాయం/ఖర్చు'), icon: Wallet },
                { id: 'bill-history', label: tr(language, 'History', 'చరిత్ర'), icon: History },
                { id: 'settings', label: tr(language, 'Settings', 'సెట్టింగ్స్'), icon: Settings },
              ]
            : [
                { id: 'new-billing', label: tr(language, 'New Bill', 'కొత్త బిల్'), icon: FilePlus2 },
                { id: 'bill-history', label: tr(language, 'My Bills', 'నా బిల్లులు'), icon: History },
                { id: 'scanner', label: tr(language, 'Scanner', 'స్కానర్'), icon: ScanBarcode },
                { id: 'settings', label: tr(language, 'Settings', 'సెట్టింగ్స్'), icon: Settings },
                { id: 'profile', label: tr(language, 'Profile', 'ప్రొఫైల్'), icon: User },
              ]
        }
      />

      {/* Mobile Full Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="lg:hidden fixed inset-0 z-50 bg-black/50 flex"
          >
            <motion.div
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="w-72 bg-[#F3EDE5] dark:bg-slate-900 border-r border-[#E5DDD3] dark:border-slate-800 text-[#0A2240] dark:text-slate-100 h-full flex flex-col p-4 overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-4 border-b border-[#E5DDD3] dark:border-slate-800">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={logoSrc}
                    alt={brandTitle}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-full object-contain bg-white p-0.5 border border-[#D49B38] shrink-0"
                  />
                  <span className="font-regal font-bold text-xs leading-snug text-[#0A2240] dark:text-white">
                    {brandTitle}
                  </span>
                </div>
                <button onClick={() => setMobileMenuOpen(false)} className="p-1 text-[#6D665E] hover:text-[#0A2240] dark:text-slate-300">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="py-3 space-y-1 flex-1">
                {visibleNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleNavigate(item.id)}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
                        active
                          ? 'bg-[#0A2240] text-white shadow-xs'
                          : 'text-[#2D3138] dark:text-slate-300 hover:bg-[#E9E1D6] dark:hover:bg-slate-800 hover:text-[#0A2240]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4" />
                        {language === 'te' ? item.labelTe : item.label}
                      </span>
                      {item.id === 'notifications' && unreadNotifications > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#9A4307] text-white text-[10px] font-bold">
                          {unreadNotifications}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-[#E5DDD3] dark:border-slate-800 space-y-2">
                <div className={`grid gap-2 ${isAdmin ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleNavigate('scanner')}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#DFD7CC] hover:bg-[#FAF8F5] text-[#0A2240] text-xs font-semibold"
                    >
                      <ScanBarcode className="w-3.5 h-3.5 text-[#9A4307]" />
                      <span>{tr(language, 'Verify Bill', 'బిల్ తనిఖీ')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={toggleLanguage}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#DFD7CC] hover:bg-[#FAF8F5] text-[#0A2240] text-xs font-semibold"
                  >
                    <Globe className="w-3.5 h-3.5 text-[#9A4307]" />
                    <span>{language === 'te' ? 'ఇంగ్లీష్' : 'Telugu'}</span>
                  </button>
                </div>
                <div className={`grid gap-2 ${userAccount?.mpinEnabled ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <button
                    type="button"
                    onClick={togglePrivacyMode}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                      privacyMode
                        ? 'bg-[#E7F6EC] border-[#C5E8D1] text-[#15803D]'
                        : 'bg-white border-[#DFD7CC] hover:bg-[#FAF8F5] text-[#0A2240]'
                    }`}
                  >
                    {privacyMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{privacyMode ? tr(language, 'Private On', 'గోప్యం ఆన్') : tr(language, 'Hide Info', 'వివరాలు దాచు')}</span>
                  </button>
                  {userAccount?.mpinEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        lockWithMpin();
                      }}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B1F3A] text-white text-xs font-semibold"
                    >
                      <Lock className="w-3.5 h-3.5 text-[#F59E0B]" />
                      <span>{tr(language, 'Quick Lock', 'త్వరిత లాక్')}</span>
                    </button>
                  )}
                </div>
                <PWAInstallButton variant="drawer" />
                <button
                  onClick={logout}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#C23B2B] hover:bg-[#A32E20] text-white text-xs font-semibold"
                >
                  <LogOut className="w-4 h-4" />{' '}
                  {tr(language, `Sign Out (${displayUserName})`, `సైన్ అవుట్ (${displayUserName})`)}
                </button>
                <div className="pt-1 text-center text-[10px] leading-tight text-[#6D665E] dark:text-slate-400 space-y-1">
                  <div>{copyrightText}</div>
                  <LegalFooterLinks language={language} businessName={business?.name} className="text-[10px]" />
                </div>
              </div>
            </motion.div>
            <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom-Docked Global Add-to-Cart Pop Notification (Always Visible on Item Add) */}
      <AnimatePresence>
        {cartPopToast && (
          <motion.div
            key={cartPopToast.id}
            initial={{ opacity: 0, y: 28, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 22, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 460, damping: 28 }}
            className="fixed bottom-[88px] lg:bottom-5 inset-x-3 sm:inset-x-auto sm:right-6 sm:w-[405px] z-40 rounded-2xl bg-gradient-to-r from-[#07162B] via-[#0B2542] to-[#0F4C5C] text-white border border-[#2DD4BF]/50 shadow-2xl shadow-[#07162B]/45 p-3 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative shrink-0">
                <img
                  src={cartPopToast.thumb}
                  alt={cartPopToast.title}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    if (e.currentTarget.src !== cartPopToast.fallbackThumb) {
                      e.currentTarget.src = cartPopToast.fallbackThumb;
                    }
                  }}
                  className="w-11 h-11 rounded-xl object-cover border border-white/25 bg-white"
                />
                <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#16A34A] text-white flex items-center justify-center shadow">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[#5EEAD4]">
                  {tr(language, 'Added to Cart', 'కార్ట్‌లో జోడించబడింది')}
                </div>
                <div className="text-xs font-bold text-white truncate">
                  {cartPopToast.title}
                </div>
                <div className="text-[11px] text-[#FDE68A] font-semibold truncate">
                  {cartPopToast.subtitle} · {cartPopToast.totalUnits} {tr(language, 'items', 'వస్తువులు')} (
                  {formatCurrency(cartPopToast.grandTotal)})
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => {
                  setCartPopToast(null);
                  setActivePage('new-billing');
                  setViewCartNonce(Date.now());
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-[#2DD4BF] via-[#22D3EE] to-[#60A5FA] hover:brightness-105 text-[#07162B] text-xs font-extrabold shadow-md shadow-[#22D3EE]/30 whitespace-nowrap"
              >
                {tr(language, 'View Cart', 'కార్ట్ చూడండి')}
                <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
              </motion.button>
              <button
                type="button"
                onClick={() => setCartPopToast(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
                aria-label={tr(language, 'Dismiss cart notification', 'నోటిఫికేషన్‌ను మూసివేయండి')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Live Real-Time Mobile & In-App Notification Toast */}
      <AnimatePresence>
        {ownerLiveAlert && (
          <motion.div
            key={ownerLiveAlert.id}
            initial={{ opacity: 0, y: -20, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 460, damping: 28 }}
            className="fixed top-[72px] inset-x-3 sm:inset-x-auto sm:right-6 sm:w-[390px] z-40 rounded-2xl bg-white dark:bg-slate-900 border-2 border-[#9A4307] shadow-xl shadow-[#9A4307]/15 p-3.5 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#FDF3DF] text-[#9A4307] flex items-center justify-center shrink-0 border border-[#F0D9B5]">
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[#9A4307]">
                  {tr(language, 'Live Notification', 'లైవ్ నోటిఫికేషన్')}
                </div>
                <div className="text-xs font-bold text-[#0A2240] dark:text-white truncate">
                  {ownerLiveAlert.title}
                </div>
                <div className="text-[11px] text-[#6D665E] dark:text-slate-300 line-clamp-2 mt-0.5">
                  {ownerLiveAlert.message}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const target = ownerLiveAlert.targetPage;
                  const alertId = ownerLiveAlert.id;
                  const isLocal = ownerLiveAlert.isLocalAlert;
                  setOwnerLiveAlert(null);
                  if (!isLocal) void markNotificationRead(alertId);
                  handleNavigate(target);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-[#0A2240] hover:bg-[#13325B] text-white text-[11px] font-bold whitespace-nowrap"
              >
                {tr(language, 'View', 'చూడండి')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const alertId = ownerLiveAlert.id;
                  const isLocal = ownerLiveAlert.isLocalAlert;
                  setOwnerLiveAlert(null);
                  if (!isLocal) void markNotificationRead(alertId);
                }}
                className="p-1.5 rounded-lg text-[#6D665E] hover:text-[#0A2240] dark:hover:text-slate-200"
                aria-label={tr(language, 'Dismiss alert', 'హెచ్చరికను మూసివేయండి')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Offline Connectivity Indicator */}
      <OfflineIndicator />
    </div>
  );
};

const MPIN_SKIP_PREFIX = 'slp_mpin_setup_skipped_';

function isMpinSetupSkipped(uid: string | null): boolean {
  if (!uid) return false;
  try {
    return sessionStorage.getItem(`${MPIN_SKIP_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

function markMpinSetupSkipped(uid: string | null): void {
  if (!uid) return;
  try {
    sessionStorage.setItem(`${MPIN_SKIP_PREFIX}${uid}`, '1');
  } catch {
    // ignore storage restriction
  }
}

const SPLASH_ORBS: Array<{ left: string; top: string; size: number; delay: number }> = [
  { left: '22%', top: '36%', size: 6, delay: 0.1 },
  { left: '78%', top: '33%', size: 8, delay: 0.25 },
  { left: '19%', top: '65%', size: 5, delay: 0.4 },
  { left: '80%', top: '60%', size: 6, delay: 0.2 },
  { left: '49%', top: '26%', size: 5, delay: 0.35 },
  { left: '65%', top: '72%', size: 4, delay: 0.5 },
];

const RootRouter: React.FC = () => {
  const { authReady, activeUid, userAccount, accessDeniedReason, deviceRevoked, mpinLocked, language } = useAuth();
  const fullSplashTitle = translateBusinessName(undefined, language);
  const [launchSplashVisible, setLaunchSplashVisible] = useState(true);
  const [typedCount, setTypedCount] = useState(0);
  const [mpinSetupDismissed, setMpinSetupDismissed] = useState(false);
  const [unlockBurstVisible, setUnlockBurstVisible] = useState(false);
  const wasOnLoginRef = useRef(false);

  // Unique letter-by-letter company name typing animation that completes cleanly before opening Login/App
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setTypedCount(fullSplashTitle.length);
      const quickTimer = window.setTimeout(() => setLaunchSplashVisible(false), 600);
      return () => window.clearTimeout(quickTimer);
    }

    setTypedCount(0);
    let idx = 0;
    let finishTimer: number | undefined;
    const totalChars = fullSplashTitle.length;
    const charStepMs = Math.max(24, Math.min(36, Math.round(1650 / Math.max(1, totalChars))));

    const startDelay = window.setTimeout(() => {
      const interval = window.setInterval(() => {
        idx += 1;
        setTypedCount(idx);
        if (idx >= totalChars) {
          window.clearInterval(interval);
          finishTimer = window.setTimeout(() => {
            setLaunchSplashVisible(false);
          }, 520);
        }
      }, charStepMs);

      // Clean up interval if unmounted mid-typing
      cleanupInterval = () => window.clearInterval(interval);
    }, 220);

    let cleanupInterval: (() => void) | undefined;

    // Hard safety cap so splash never interrupts or stalls opening the app
    const safetyTimer = window.setTimeout(() => {
      setTypedCount(totalChars);
      setLaunchSplashVisible(false);
    }, 3400);

    return () => {
      window.clearTimeout(startDelay);
      if (cleanupInterval) cleanupInterval();
      if (finishTimer) window.clearTimeout(finishTimer);
      window.clearTimeout(safetyTimer);
    };
  }, [fullSplashTitle]);

  useEffect(() => {
    setMpinSetupDismissed(isMpinSetupSkipped(activeUid));
  }, [activeUid]);

  const isOnLoginScreen = Boolean(
    !authReady || launchSplashVisible ? false : mpinLocked || !activeUid || !userAccount || accessDeniedReason || deviceRevoked
  );

  useEffect(() => {
    if (isOnLoginScreen) {
      wasOnLoginRef.current = true;
      return;
    }
    if (wasOnLoginRef.current && activeUid && userAccount && !mpinLocked && !accessDeniedReason && !deviceRevoked) {
      wasOnLoginRef.current = false;
      setUnlockBurstVisible(true);
      const timer = window.setTimeout(() => setUnlockBurstVisible(false), 160);
      return () => window.clearTimeout(timer);
    }
  }, [isOnLoginScreen, activeUid, userAccount, mpinLocked, accessDeniedReason, deviceRevoked]);

  if (!authReady || launchSplashVisible) {
    const typedText = fullSplashTitle.slice(0, typedCount);
    const typingComplete = typedCount >= fullSplashTitle.length;
    const splashLogo = resolveBusinessLogoUrl(undefined, language);

    return (
      <div className="h-[100dvh] w-full bg-[radial-gradient(circle_at_50%_42%,#FFFDF7_0%,#F6EEDB_48%,#EAE0C7_100%)] dark:bg-[radial-gradient(circle_at_50%_42%,#241A0D_0%,#171007_55%,#0F0A04_100%)] text-[#6C4E1E] dark:text-[#F4D58D] flex flex-col items-center justify-center p-6 relative overflow-hidden select-none">
        {/* Warm Sunlit Radiating Rays & Floating Gold Particles */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute inset-0 slp-sunburst-rays-center" />
          <motion.div
            animate={{ scale: [0.94, 1.08, 0.94], opacity: [0.5, 0.9, 0.5] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute top-[42%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[320px] h-[320px] sm:w-[400px] sm:h-[400px] rounded-full bg-[radial-gradient(circle,rgba(244,205,112,0.46)_0%,rgba(232,188,88,0.16)_52%,transparent_75%)]"
          />
          {SPLASH_ORBS.map((orb, idx) => (
            <motion.span
              key={idx}
              initial={{ opacity: 0, scale: 0.4 }}
              animate={{ opacity: [0.3, 0.92, 0.3], y: [0, -10, 0], scale: [0.88, 1.18, 0.88] }}
              transition={{ duration: 2.6 + idx * 0.25, delay: orb.delay, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute rounded-full bg-[#D9A136] dark:bg-[#F5C15C] shadow-[0_0_8px_rgba(217,161,54,0.65)]"
              style={{
                left: orb.left,
                top: orb.top,
                width: `${orb.size}px`,
                height: `${orb.size}px`,
              }}
            />
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 flex flex-col items-center text-center max-w-md w-full px-3"
        >
          {/* Unique Animated First Logo Medallion with Dual Counter-Rotating Golden Rings */}
          <div className="relative w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center">
            {/* Outer Dashed Orbital Golden Ring */}
            <motion.div
              aria-hidden="true"
              animate={{ rotate: 360 }}
              transition={{ duration: 16, repeat: Infinity, ease: 'linear' }}
              className="absolute inset-0 rounded-full border border-dashed border-[#C7963A]/55 dark:border-[#F5C15C]/40"
            />
            {/* Inner Counter-Rotating Halo Arc */}
            <motion.div
              aria-hidden="true"
              animate={{ rotate: -360 }}
              transition={{ duration: 11, repeat: Infinity, ease: 'linear' }}
              className="absolute inset-3 rounded-full border-[1.5px] border-transparent border-t-[#B88228] border-r-[#DFB65D]/60 dark:border-t-[#F5C15C] dark:border-r-[#F5C15C]/40"
            />
            {/* Soft Warm Golden Radial Aura */}
            <div
              aria-hidden="true"
              className="absolute inset-5 rounded-full bg-[radial-gradient(circle,rgba(255,248,220,0.95)_0%,rgba(235,192,98,0.45)_60%,transparent_80%)] dark:bg-[radial-gradient(circle,rgba(245,193,92,0.34)_0%,rgba(217,154,46,0.12)_65%,transparent_85%)] blur-md"
            />
            {/* Official First Logo Medallion */}
            <motion.div
              initial={{ scale: 0.72, opacity: 0, rotate: -6 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 210, damping: 18 }}
              className="relative w-44 h-44 sm:w-52 sm:h-52 rounded-full bg-white border-[3px] border-[#DFB65D] shadow-[0_14px_44px_rgba(176,129,42,0.42)] overflow-hidden p-1"
            >
              <img
                src={splashLogo}
                alt={fullSplashTitle}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain rounded-full"
              />
            </motion.div>
          </div>

          {/* Full Company Name Typing Animation */}
          <div className="mt-6 min-h-[56px] sm:min-h-[60px] flex flex-col items-center justify-center w-full">
            <h1 className="font-display font-extrabold text-sm sm:text-base tracking-[0.14em] uppercase text-[#0A2240] dark:text-[#F6DC97] leading-relaxed max-w-[340px] sm:max-w-[420px]">
              <span>{typedText}</span>
              <span
                aria-hidden="true"
                className={`inline-block align-middle ml-0.5 w-[2.5px] h-[1.15em] rounded-full bg-[#B88228] dark:bg-[#F5C15C] ${
                  typingComplete ? 'opacity-0 transition-opacity duration-300' : 'animate-pulse'
                }`}
              />
            </h1>
            {/* Golden Sweep Accent Line Once Full Name Finishes Typing */}
            <motion.div
              aria-hidden="true"
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{ scaleX: typingComplete ? 1 : 0.25, opacity: typingComplete ? 1 : 0.35 }}
              transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
              className="mt-2.5 h-[2px] w-36 rounded-full bg-gradient-to-r from-transparent via-[#C7963A] dark:via-[#F5C15C] to-transparent origin-center"
            />
          </div>
        </motion.div>
      </div>
    );
  }

  if (mpinLocked || !activeUid || !userAccount || accessDeniedReason || deviceRevoked) {
    return (
      <>
        <LoginPage />
        <PWAInstallPopup />
      </>
    );
  }

  // First-time Google/Password sign-in -> Prompt to create 4-Digit Fast MPIN immediately
  if (!userAccount.mpinEnabled && !mpinSetupDismissed) {
    return (
      <>
        <MpinSetupGate
          onComplete={() => {
            setMpinSetupDismissed(true);
          }}
          onSkip={() => {
            markMpinSetupSkipped(activeUid);
            setMpinSetupDismissed(true);
          }}
        />
        <PWAInstallPopup />
      </>
    );
  }

  return (
    <BillingDataProvider>
      <AuthenticatedShell />
      <PWAInstallPopup />
      {/* Smooth Warm Ivory Dissolve Into App (Matches Video 00:08 → 00:09) */}
      <AnimatePresence>
        {unlockBurstVisible && (
          <motion.div
            key="golden-unlock-dissolve"
            aria-hidden="true"
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none fixed inset-0 z-[80] bg-[#FAF4E5]/85 dark:bg-[#171007]/85"
          />
        )}
      </AnimatePresence>
    </BillingDataProvider>
  );
};

export default function App() {
  const publicToken = useMemo(() => extractPublicInvoiceToken(), []);

  if (publicToken) {
    return (
      <ErrorBoundary>
        <PublicInvoicePortal token={publicToken} />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <AuthProvider>
        <RootRouter />
      </AuthProvider>
    </ErrorBoundary>
  );
}
