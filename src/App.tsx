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
import { ErrorBoundary } from './components/ErrorBoundary';
import { LegalFooterLinks } from './components/LegalModals';
import { MpinSetupGate } from './components/MpinSetupGate';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BillingDataProvider, CartItemInput, useBillingData } from './context/BillingDataContext';
import { apiFetch } from './lib/apiClient';
import { maskEmail, maskPhone } from './lib/e2eCrypto';
import { SecurityWarningEvent, subscribeSecurityWarnings } from './lib/securityGuard';
import { DEFAULT_BUSINESS_LOGO, getCopyrightNotice, resolveBusinessLogoUrl, resolveWatermarkLogoUrl } from './lib/seedData';
import { getDefaultProductImage, resolveProductImage } from './lib/productImages';
import { formatCurrency } from './lib/upiAndExport';
import {
  tr,
  translateBusinessName,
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

const STAFF_ALLOWED_PAGES: NavPageId[] = ['new-billing', 'bill-history', 'scanner', 'profile'];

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
  { id: 'settings', label: 'Business Settings', labelTe: 'బిజినెస్ సెట్టింగ్స్', icon: Settings, adminOnly: true },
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
  const { business, products, notifications } = useBillingData();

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

      if (activePage !== 'new-billing') {
        if (cartToastTimerRef.current) window.clearTimeout(cartToastTimerRef.current);
        setCartPopToast({
          id: Date.now() + Math.random(),
          title: displayVariant ? `${displayProdName} · ${displayVariant}` : displayProdName,
          subtitle:
            unitPrice < fixedPrice
              ? tr(language, `Added ₹${unitPrice} (Fixed ₹${fixedPrice})`, `₹${unitPrice} జోడించబడింది (స్థిర ధర ₹${fixedPrice})`)
              : tr(language, `Added ₹${unitPrice}`, `₹${unitPrice} జోడించబడింది`),
          thumb: resolveProductImage(product),
          fallbackThumb: getDefaultProductImage(product.name, product.category),
          totalUnits: nextUnits,
          grandTotal: nextGrandTotal,
        });
        cartToastTimerRef.current = window.setTimeout(() => setCartPopToast(null), 4500);
      }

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

  const [ownerLiveAlert, setOwnerLiveAlert] = useState<{
    id: string;
    title: string;
    message: string;
    targetPage: NavPageId;
  } | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifBootstrappedRef = useRef<boolean>(false);
  const ownerAlertTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isAdmin) {
      seenNotifIdsRef.current.clear();
      notifBootstrappedRef.current = false;
      setOwnerLiveAlert(null);
      return;
    }

    if (!notifBootstrappedRef.current) {
      notifications.forEach((n) => seenNotifIdsRef.current.add(n.id));
      const t = window.setTimeout(() => {
        notifBootstrappedRef.current = true;
      }, 1400);
      return () => window.clearTimeout(t);
    }

    const freshAlert = notifications.find((n) => {
      if (seenNotifIdsRef.current.has(n.id) || n.isRead) return false;
      if (n.type === 'security_alert') return true;
      if (n.type === 'bill') {
        const myName = (userAccount?.displayName || '').trim().toLowerCase();
        const creator = (n.creatorName || '').trim().toLowerCase();
        return Boolean(creator) && creator !== myName;
      }
      return n.type === 'approval_request';
    });

    notifications.forEach((n) => seenNotifIdsRef.current.add(n.id));

    if (freshAlert) {
      setOwnerLiveAlert({
        id: freshAlert.id,
        title: translateSystemText(freshAlert.title, language),
        message: translateSystemText(freshAlert.message, language),
        targetPage:
          freshAlert.type === 'approval_request' || freshAlert.type === 'security_alert'
            ? 'notifications'
            : 'bill-history',
      });
      if (ownerAlertTimerRef.current) window.clearTimeout(ownerAlertTimerRef.current);
      ownerAlertTimerRef.current = window.setTimeout(() => {
        setOwnerLiveAlert(null);
      }, 7500);
    }
  }, [isAdmin, notifications, userAccount?.displayName, language]);

  // Real-time client & server Security Warning listener (notifies Owner immediately on hack/intrusion attempts)
  useEffect(() => {
    const unsub = subscribeSecurityWarnings((evt) => {
      setLiveSecurityWarning(evt);
    });
    return () => unsub();
  }, []);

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
          setLiveSecurityWarning({
            id: latest.id,
            kind: 'suspicious_activity',
            severity: latest.severity,
            title: 'Security Warning: Intrusion Attempt Blocked',
            titleTe: 'భద్రతా హెచ్చరిక: హ్యాకింగ్ ప్రయత్నం నిరోధించబడింది',
            message: latest.summary,
            messageTe: latest.summary,
            timestamp: latest.timestamp,
            blocked: true,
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
  }, [isAdmin]);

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
        return isAdmin ? <BusinessSettingsPage /> : billingPageEl;
      case 'help-support':
        return <HelpSupportPage onNavigate={handleNavigate} />;
      default:
        return billingPageEl;
    }
  };

  const logoSrc = resolveBusinessLogoUrl(business?.logoUrl);
  const watermarkSrc = resolveWatermarkLogoUrl(business?.logoUrl);
  const copyrightText = getCopyrightNotice(business?.name, language);
  const brandTitle = translateBusinessName(business?.name, language);
  const proprietorText = translateProprietor(business?.proprietor, language);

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
              {!sidebarCollapsed && <span>{language === 'te' ? 'ఇంగ్లీష్' : 'తెలుగు'}</span>}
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
                  alt={userAccount.displayName}
                  className="w-8 h-8 rounded-full object-cover border border-[#DFD7CC] shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-[#0A2240] text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {(userAccount?.displayName || 'U').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="font-semibold text-[#0A2240] dark:text-white truncate">{userAccount?.displayName}</div>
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

      {/* Centered Middle App Logo Watermark Across Admin & Staff Portals (Box-Free Transparent Logo Only) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-[25] flex items-center justify-center ${
          sidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-[252px]'
        }`}
      >
        <img
          src={watermarkSrc}
          alt=""
          referrerPolicy="no-referrer"
          className="w-72 h-72 sm:w-96 sm:h-96 bg-transparent object-contain opacity-[0.11] dark:opacity-[0.07] mix-blend-multiply dark:mix-blend-normal select-none animate-slp-breathe"
        />
      </div>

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
        <main className="flex-1 p-3 sm:p-4 lg:p-6 max-w-[1440px] w-full mx-auto space-y-4">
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
                    alt={userAccount.displayName}
                    className="w-9 h-9 rounded-full object-cover border border-[#DFD7CC] shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-[#0A2240] text-white font-bold text-xs flex items-center justify-center shrink-0">
                    {(userAccount.displayName || 'S').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-[#0A2240] dark:text-slate-100 truncate">
                    {userAccount.displayName}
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

      {/* Fixed Mobile Bottom Navigation (Staff: 4 Tabs, Admin: 6 Tabs with combined Income/Exp) */}
      <nav
        className={`lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-[#E5DDD3] dark:border-slate-800 grid ${
          isAdmin ? 'grid-cols-6' : 'grid-cols-4'
        } min-h-[64px] pb-safe px-0.5 shadow-[0_-4px_18px_rgba(10,34,64,0.06)]`}
      >
        {(
          (isAdmin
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
                { id: 'profile', label: tr(language, 'Profile', 'ప్రొఫైల్'), icon: User },
              ]) as Array<{
            id: NavPageId;
            label: string;
            icon: React.ComponentType<{ className?: string }>;
          }>
        ).map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <motion.button
              key={item.id}
              whileTap={{ scale: 0.88 }}
              onClick={() => handleNavigate(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-2 px-0 text-[10px] tracking-tight font-semibold transition-colors ${
                active ? 'text-[#0F4C5C] dark:text-white' : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="slp-bottom-nav-indicator"
                  transition={{ type: 'spring', stiffness: 500, damping: 34 }}
                  className="absolute top-0 w-7 h-0.5 rounded-full bg-gradient-to-r from-[#0F4C5C] to-[#C86D1F]"
                />
              )}
              <motion.span
                animate={active ? { scale: 1.14, y: -1 } : { scale: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 450, damping: 24 }}
                className="inline-flex"
              >
                <Icon className="w-4 h-4" />
              </motion.span>
              <span className="leading-none whitespace-nowrap">{item.label}</span>
            </motion.button>
          );
        })}
      </nav>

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
                    <span>{language === 'te' ? 'ఇంగ్లీష్' : 'తెలుగు'}</span>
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
                  {tr(language, `Sign Out (${userAccount?.displayName})`, `సైన్ అవుట్ (${userAccount?.displayName})`)}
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

      {/* Global Add-to-Cart Pop Notification */}
      <AnimatePresence>
        {cartPopToast && (
          <motion.div
            key={cartPopToast.id}
            initial={{ opacity: 0, y: -22, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 460, damping: 26 }}
            className="fixed top-[72px] inset-x-3 sm:inset-x-auto sm:right-6 sm:w-[375px] z-40 rounded-2xl bg-white dark:bg-slate-900 border-2 border-[#0A2240] shadow-xl shadow-[#0A2240]/15 p-3 flex items-center justify-between gap-3"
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
                  className="w-11 h-11 rounded-xl object-cover border border-[#E5DDD3] dark:border-slate-700"
                />
                <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#15803D] text-white flex items-center justify-center shadow">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[#15803D] dark:text-emerald-400">
                  {tr(language, 'Added to Cart', 'కార్ట్‌లో జోడించబడింది')}
                </div>
                <div className="text-xs font-bold text-[#0A2240] dark:text-white truncate">
                  {cartPopToast.title}
                </div>
                <div className="text-[11px] text-[#9A4307] dark:text-amber-400 font-semibold truncate">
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
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#0A2240] hover:bg-[#13325B] text-white text-xs font-bold shadow-sm whitespace-nowrap"
              >
                {tr(language, 'View Cart', 'కార్ట్ చూడండి')}
                <ArrowRight className="w-3.5 h-3.5" />
              </motion.button>
              <button
                type="button"
                onClick={() => setCartPopToast(null)}
                className="p-1.5 rounded-lg text-[#6D665E] hover:text-[#0A2240] dark:hover:text-slate-200"
                aria-label={tr(language, 'Dismiss cart notification', 'నోటిఫికేషన్‌ను మూసివేయండి')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Owner Live Staff-Bill / Approval Notification Toast */}
      <AnimatePresence>
        {isAdmin && ownerLiveAlert && (
          <motion.div
            key={ownerLiveAlert.id}
            initial={{ opacity: 0, y: -20, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 460, damping: 28 }}
            className={`fixed ${cartPopToast ? 'top-[152px]' : 'top-[72px]'} inset-x-3 sm:inset-x-auto sm:right-6 sm:w-[390px] z-40 rounded-2xl bg-white dark:bg-slate-900 border-2 border-[#9A4307] shadow-xl shadow-[#9A4307]/15 p-3.5 flex items-start justify-between gap-3`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#FDF3DF] text-[#9A4307] flex items-center justify-center shrink-0 border border-[#F0D9B5]">
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[#9A4307]">
                  {tr(language, 'Staff Activity Alert', 'సిబ్బంది బిల్ హెచ్చరిక')}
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
                  setOwnerLiveAlert(null);
                  handleNavigate(target);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-[#0A2240] hover:bg-[#13325B] text-white text-[11px] font-bold whitespace-nowrap"
              >
                {tr(language, 'View', 'చూడండి')}
              </button>
              <button
                type="button"
                onClick={() => setOwnerLiveAlert(null)}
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

const SPLASH_DUST: Array<{ left: string; top: string; size: number; dur: string; delay: string; dx: string }> = [
  { left: '14%', top: '74%', size: 4, dur: '4.6s', delay: '0s', dx: '10px' },
  { left: '26%', top: '30%', size: 3, dur: '5.2s', delay: '0.5s', dx: '-10px' },
  { left: '72%', top: '26%', size: 4, dur: '4.8s', delay: '0.3s', dx: '12px' },
  { left: '84%', top: '70%', size: 5, dur: '5.4s', delay: '0.8s', dx: '-12px' },
  { left: '42%', top: '82%', size: 3, dur: '4.4s', delay: '0.2s', dx: '6px' },
  { left: '58%', top: '18%', size: 3, dur: '5.0s', delay: '0.9s', dx: '-8px' },
  { left: '20%', top: '52%', size: 3, dur: '4.9s', delay: '1.1s', dx: '8px' },
  { left: '80%', top: '46%', size: 4, dur: '5.1s', delay: '0.6s', dx: '-9px' },
];

const RootRouter: React.FC = () => {
  const { authReady, activeUid, userAccount, accessDeniedReason, deviceRevoked, mpinLocked, language } = useAuth();
  const [launchSplashVisible, setLaunchSplashVisible] = useState(true);
  const [mpinSetupDismissed, setMpinSetupDismissed] = useState(false);
  const [unlockBurstVisible, setUnlockBurstVisible] = useState(false);
  const wasOnLoginRef = useRef(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLaunchSplashVisible(false);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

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
      const timer = window.setTimeout(() => setUnlockBurstVisible(false), 760);
      return () => window.clearTimeout(timer);
    }
  }, [isOnLoginScreen, activeUid, userAccount, mpinLocked, accessDeniedReason, deviceRevoked]);

  if (!authReady || launchSplashVisible) {
    return (
      <div className="h-[100dvh] w-full bg-gradient-to-b from-[#130A04] via-[#261507] to-[#110803] text-white flex flex-col items-center justify-center p-6 relative overflow-hidden">
        {/* Ambient Golden Sparkles */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[360px] h-[360px] rounded-full bg-[radial-gradient(circle,rgba(245,193,92,0.42)_0%,rgba(217,154,46,0.14)_45%,transparent_72%)] animate-slp-halo" />
          {SPLASH_DUST.map((s, idx) => (
            <span
              key={idx}
              className="absolute rounded-full bg-[#FACC15] shadow-[0_0_10px_rgba(250,204,21,0.9)] animate-slp-gold-dust"
              style={
                {
                  left: s.left,
                  top: s.top,
                  width: `${s.size}px`,
                  height: `${s.size}px`,
                  '--dust-dur': s.dur,
                  '--dust-delay': s.delay,
                  '--dust-dx': s.dx,
                } as React.CSSProperties
              }
            />
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0, scale: 0.86 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 flex flex-col items-center text-center space-y-6"
        >
          {/* Glowing Golden Sun Crest around Business Logo */}
          <div className="relative w-48 h-48 sm:w-56 sm:h-56 flex items-center justify-center">
            <svg
              viewBox="0 0 220 220"
              className="absolute inset-0 w-full h-full animate-slp-orbit"
              aria-hidden="true"
            >
              <circle
                cx="110"
                cy="110"
                r="102"
                fill="none"
                stroke="#F5C15C"
                strokeOpacity="0.55"
                strokeWidth="1.6"
                strokeDasharray="10 9"
              />
              <circle cx="110" cy="8" r="4" fill="#FDE047" />
              <circle cx="110" cy="212" r="3" fill="#F59E0B" />
            </svg>
            <motion.div
              aria-hidden="true"
              animate={{ scale: [0.94, 1.08, 0.94], opacity: [0.55, 0.95, 0.55] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute inset-5 rounded-full bg-[radial-gradient(circle,#FFF8E1_0%,#F5C15C_48%,transparent_75%)] blur-md"
            />
            <motion.div
              initial={{ scale: 0.72, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 230, damping: 18 }}
              className="relative w-36 h-36 sm:w-44 sm:h-44 rounded-full bg-white p-2 border-2 border-[#F5C15C] shadow-[0_0_48px_rgba(245,193,92,0.65)] overflow-hidden"
            >
              <img
                src={DEFAULT_BUSINESS_LOGO}
                alt={translateBusinessName(undefined, language)}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/70 to-transparent animate-slp-sheen"
              />
            </motion.div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.16, duration: 0.4 }}
            className="space-y-1"
          >
            <h1 className="font-regal font-bold text-base sm:text-xl tracking-[0.06em] text-balance max-w-sm text-[#FFF4D6]">
              {translateBusinessName(undefined, language)}
            </h1>
          </motion.div>

          {/* Iconic Circular Golden Loading Ring (Matching Video Frame 00:00–00:01) */}
          <div className="w-9 h-9 rounded-full border-[3px] border-[#F5C15C]/25 border-t-[#FACC15] animate-spin shadow-[0_0_16px_rgba(250,204,21,0.45)]" />
        </motion.div>
      </div>
    );
  }

  if (mpinLocked || !activeUid || !userAccount || accessDeniedReason || deviceRevoked) {
    return <LoginPage />;
  }

  // First-time Google/Password sign-in -> Prompt to create 4-Digit Fast MPIN immediately
  if (!userAccount.mpinEnabled && !mpinSetupDismissed) {
    return (
      <MpinSetupGate
        onComplete={() => {
          setMpinSetupDismissed(true);
        }}
        onSkip={() => {
          markMpinSetupSkipped(activeUid);
          setMpinSetupDismissed(true);
        }}
      />
    );
  }

  return (
    <BillingDataProvider>
      <AuthenticatedShell />
      {/* Golden Portal Burst Unlock Transition (Matching Video Frame 00:07 → 00:08) */}
      <AnimatePresence>
        {unlockBurstVisible && (
          <motion.div
            key="golden-unlock-burst"
            aria-hidden="true"
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center bg-[#180D04]/75 backdrop-blur-xs overflow-hidden"
          >
            <motion.div
              initial={{ scale: 0.2, opacity: 1 }}
              animate={{ scale: 2.8, opacity: 0 }}
              transition={{ duration: 0.68, ease: [0.16, 1, 0.3, 1] }}
              className="w-40 h-40 rounded-full border-4 border-[#FDE047] shadow-[0_0_70px_rgba(250,204,21,0.95)] bg-[radial-gradient(circle,rgba(255,251,235,0.95)_0%,rgba(245,193,92,0.55)_45%,transparent_75%)]"
            />
          </motion.div>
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
