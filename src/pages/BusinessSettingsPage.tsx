import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  Building2,
  Clock,
  Globe,
  Lock,
  MessageCircle,
  Package,
  Printer,
  ReceiptText,
  RotateCcw,
  Save,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useBillingData } from '../context/BillingDataContext';
import { useAuth } from '../context/AuthContext';
import { formatTimestamp } from '../lib/firebase';
import { formatCurrency } from '../lib/upiAndExport';
import { resolveBusinessLogoUrl } from '../lib/seedData';
import {
  getMobileNotificationStatus,
  requestMobileNotificationPermission,
  sendTestMobileNotification,
} from '../lib/mobileNotifications';
import {
  getLowStockSoundVolume,
  isLowStockSoundEnabled,
  playLowStockAlertSound,
  setLowStockSoundEnabled,
  setLowStockSoundVolume,
  subscribeLowStockSoundPref,
  subscribeLowStockSoundVolume,
} from '../lib/lowStockSound';
import { emergencyPurgePersonalData, isSecureHttpsContext } from '../lib/securityGuard';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { ProductItemCounter } from '../components/ProductItemCounter';
import { BackupRestorePanel } from '../components/BackupRestorePanel';
import { AppPermissionsPanel, LegalDocType, LegalModal } from '../components/LegalModals';
import {
  formatAppDate,
  tr,
  translateBusinessName,
  translateCategory,
  translateCustomerName,
  translateItemsSummary,
  translateProductName,
  translateUnit,
} from '../lib/i18n';

const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;

export const BusinessSettingsPage: React.FC = () => {
  const {
    business,
    businessSettings,
    products,
    removedProducts,
    removedBills,
    categories,
    approvalRequests,
    saveBusinessProfile,
    saveBusinessSettings,
    adjustStockAtomic,
    requestStockUpdateApproval,
    reviewApprovalRequest,
    restoreDeletedBillAtomic,
    permanentlyDeleteBillAtomic,
    restoreDeletedProduct,
    permanentlyDeleteProduct,
  } = useBillingData();
  const { activeUid, isAdmin, language, toggleLanguage } = useAuth();
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocType | null>(null);

  // Business Profile State
  const [name, setName] = useState(business?.name || '');
  const [proprietor, setProprietor] = useState(business?.proprietor || '');
  const [phone, setPhone] = useState(business?.phone || '');
  const [address, setAddress] = useState(business?.address || '');
  const [billPrefix, setBillPrefix] = useState(business?.billPrefix || 'SLP');
  const [nextBillNumber, setNextBillNumber] = useState<number>(business?.nextBillNumber ?? 1001);
  const [logoUrl, setLogoUrl] = useState(business?.logoUrl || '');

  // Receipt, Printer & Messaging State
  const [paperWidth, setPaperWidth] = useState<'58mm' | '80mm'>(businessSettings?.paperWidth || '80mm');
  const [fontSize, setFontSize] = useState<'sm' | 'md' | 'lg'>(businessSettings?.fontSize || 'md');
  const [showLogo, setShowLogo] = useState(businessSettings?.showLogo ?? true);
  const [showThermalLogo, setShowThermalLogo] = useState(
    businessSettings?.showThermalLogo ?? businessSettings?.showLogo ?? true
  );
  const [showQrCode, setShowQrCode] = useState(businessSettings?.showQrCode ?? true);
  const [footerMessage, setFooterMessage] = useState(businessSettings?.footerMessage || '');
  const [invoiceNotes, setInvoiceNotes] = useState(businessSettings?.invoiceNotes || '');
  const [autoWhatsAppThankYou, setAutoWhatsAppThankYou] = useState(
    businessSettings?.autoWhatsAppThankYou ?? true
  );
  const [enableStaffItemCounter, setEnableStaffItemCounter] = useState(
    businessSettings?.enableStaffItemCounter !== false
  );
  const [enableCustomerItemCounter, setEnableCustomerItemCounter] = useState(
    businessSettings?.enableCustomerItemCounter !== false
  );
  const [togglingAutoWa, setTogglingAutoWa] = useState(false);
  const [togglingCounterAccess, setTogglingCounterAccess] = useState<'staff' | 'customer' | null>(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recoveryTab, setRecoveryTab] = useState<'bills' | 'products'>('bills');
  const [recoveryBusyId, setRecoveryBusyId] = useState<string | null>(null);
  const [confirmPermanentId, setConfirmPermanentId] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmPanicWipe, setConfirmPanicWipe] = useState(false);
  const [wipingLocalData, setWipingLocalData] = useState(false);
  const [mobileAlertStatus, setMobileAlertStatus] = useState(() => getMobileNotificationStatus());
  const [mobileAlertMsg, setMobileAlertMsg] = useState<string | null>(null);
  const [audioChimesEnabled, setAudioChimesEnabled] = useState<boolean>(() => isLowStockSoundEnabled());
  const [alarmVolume, setAlarmVolume] = useState<number>(() => getLowStockSoundVolume());
  const [audioTestMsg, setAudioTestMsg] = useState<string | null>(null);
  const httpsActive = isSecureHttpsContext();

  useEffect(() => {
    const unsubPref = subscribeLowStockSoundPref(setAudioChimesEnabled);
    const unsubVol = subscribeLowStockSoundVolume(setAlarmVolume);
    return () => {
      unsubPref();
      unsubVol();
    };
  }, []);

  const pendingStockRequests = useMemo(
    () =>
      isAdmin
        ? approvalRequests.filter((r) => r.requestType === 'stock_update' && r.status === 'pending')
        : [],
    [isAdmin, approvalRequests]
  );

  const myRecentStockRequests = useMemo(
    () =>
      !isAdmin
        ? approvalRequests
            .filter((r) => r.requestType === 'stock_update' && (!activeUid || r.requesterUid === activeUid))
            .slice(0, 6)
        : [],
    [isAdmin, approvalRequests, activeUid]
  );

  useEffect(() => {
    if (business) {
      setName(business.name || '');
      setProprietor(business.proprietor || '');
      setPhone(business.phone || '');
      setAddress(business.address || '');
      setBillPrefix(business.billPrefix || 'SLP');
      setNextBillNumber(business.nextBillNumber ?? 1001);
      setLogoUrl(business.logoUrl || '');
    }
  }, [business]);

  useEffect(() => {
    if (businessSettings) {
      setPaperWidth(businessSettings.paperWidth || '80mm');
      setFontSize(businessSettings.fontSize || 'md');
      setShowLogo(businessSettings.showLogo ?? true);
      setShowThermalLogo(businessSettings.showThermalLogo ?? businessSettings.showLogo ?? true);
      setShowQrCode(businessSettings.showQrCode ?? true);
      setFooterMessage(businessSettings.footerMessage || '');
      setInvoiceNotes(businessSettings.invoiceNotes || '');
      setAutoWhatsAppThankYou(businessSettings.autoWhatsAppThankYou ?? true);
      setEnableStaffItemCounter(businessSettings.enableStaffItemCounter !== false);
      setEnableCustomerItemCounter(businessSettings.enableCustomerItemCounter !== false);
    }
  }, [businessSettings]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 350 * 1024) {
      setError(tr(language, 'Logo image must be under 350 KB.', 'లోగో చిత్రం 350 కేబీ కంటే తక్కువగా ఉండాలి.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setLogoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      setError(
        tr(
          language,
          'Only administrators can modify central business settings.',
          'వ్యాపార సెట్టింగ్స్‌ను అడ్మిన్ మాత్రమే మార్చగలరు.'
        )
      );
      return;
    }
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await saveBusinessProfile({
        name: name.trim(),
        proprietor: proprietor.trim(),
        phone: phone.trim(),
        address: address.trim(),
        gstin: '',
        taxEnabled: false,
        defaultTaxRate: 0,
        billPrefix: billPrefix.trim().toUpperCase() || 'SLP',
        nextBillNumber: Number(nextBillNumber || 1001),
        logoUrl: logoUrl.trim(),
      });
      await saveBusinessSettings({
        paperWidth,
        fontSize,
        showLogo,
        showThermalLogo,
        showQrCode,
        footerMessage: footerMessage.trim(),
        invoiceNotes: invoiceNotes.trim(),
        autoWhatsAppThankYou,
        enableStaffItemCounter,
        enableCustomerItemCounter,
      });
      setFeedback(
        tr(
          language,
          'All business settings saved and synchronized across every terminal.',
          'అన్ని వ్యాపార సెట్టింగ్స్ సేవ్ చేయబడి, అన్ని పరికరాల్లో సింక్ చేయబడ్డాయి.'
        )
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr(language, 'Failed to save settings.', 'సెట్టింగ్స్ సేవ్ చేయడం విఫలమైంది.')
      );
    } finally {
      setSaving(false);
    }
  };

  const computeDaysLeft = (deletedAtMs?: number, deleteExpiresAtMs?: number) => {
    const expiry =
      Number(deleteExpiresAtMs || 0) ||
      (Number(deletedAtMs || 0) > 0 ? Number(deletedAtMs) + TEN_DAYS_MS : Date.now() + TEN_DAYS_MS);
    const remaining = Math.max(0, expiry - Date.now());
    return Math.max(0, Math.ceil(remaining / (24 * 60 * 60 * 1000)));
  };

  return (
    <div className="space-y-6">
      {/* AI Camera / Photo Product & Stock Item Counter (Owner: Direct Stock Update + Approvals, Staff: Count + Request Approval) */}
      {isAdmin ? (
        <div className="space-y-4">
          <ProductItemCounter
            mode="admin"
            language={language}
            products={products}
            pendingStockRequests={pendingStockRequests}
            onAdminUpdateStock={adjustStockAtomic}
            onAdminReviewRequest={reviewApprovalRequest}
          />

          {/* Role Access Toggles for Staff & Customer Item Counter */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-5 space-y-3.5">
            <div className="flex items-center gap-2 border-b border-[#EFEAE2] dark:border-slate-800 pb-3">
              <ScanLine className="w-4 h-4 text-[#0F4C5C] dark:text-sky-400" />
              <h3 className="text-sm font-bold text-[#0A2240] dark:text-white">
                {tr(language, 'Product Item Counter Access (Staff & Customers)', 'వస్తువుల లెక్కింపు అనుమతులు (సిబ్బంది & కస్టమర్లు)')}
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Staff Toggle */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5DDD3] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950 p-3.5">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#0A2240] dark:text-white">
                      {tr(language, 'Enable for Staff', 'సిబ్బందికి అనుమతి')}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        enableStaffItemCounter
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'
                          : 'bg-slate-200 text-[#2D3138] dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {enableStaffItemCounter ? tr(language, 'ON', 'ఆన్') : tr(language, 'OFF', 'ఆఫ్')}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#6D665E] dark:text-slate-400 leading-relaxed">
                    {tr(
                      language,
                      'Staff can scan or upload photos to count items and send a stock update approval request to Owner (cannot change stock directly).',
                      'సిబ్బంది స్కాన్ లేదా ఫోటో ద్వారా వస్తువులను లెక్కించి, స్టాక్ అప్‌డేట్ కోసం యజమాని ఆమోదం కోరవచ్చు (నేరుగా స్టాక్ మార్చలేరు).'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enableStaffItemCounter}
                  aria-label={tr(language, 'Enable Item Counter for Staff', 'సిబ్బందికి ఐటెమ్ కౌంటర్ అనుమతి')}
                  disabled={togglingCounterAccess === 'staff'}
                  onClick={async () => {
                    const nextVal = !enableStaffItemCounter;
                    setEnableStaffItemCounter(nextVal);
                    setTogglingCounterAccess('staff');
                    setError(null);
                    try {
                      await saveBusinessSettings({ enableStaffItemCounter: nextVal });
                      setFeedback(
                        nextVal
                          ? tr(language, 'Item Counter enabled for Staff.', 'సిబ్బందికి ఐటెమ్ కౌంటర్ ఆన్ చేయబడింది.')
                          : tr(language, 'Item Counter disabled for Staff.', 'సిబ్బందికి ఐటెమ్ కౌంటర్ ఆఫ్ చేయబడింది.')
                      );
                    } catch (err) {
                      setEnableStaffItemCounter(!nextVal);
                      setError(
                        err instanceof Error
                          ? err.message
                          : tr(language, 'Failed to update Staff Counter setting.', 'సిబ్బంది సెట్టింగ్ మార్చడం విఫలమైంది.')
                      );
                    } finally {
                      setTogglingCounterAccess(null);
                    }
                  }}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 ${
                    enableStaffItemCounter
                      ? 'bg-[#16A34A] border-[#15803D]'
                      : 'bg-slate-300 dark:bg-slate-700 border-slate-400/50 dark:border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      enableStaffItemCounter ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Customer Toggle */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5DDD3] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950 p-3.5">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#0A2240] dark:text-white">
                      {tr(language, 'Enable for Customers', 'కస్టమర్లకు అనుమతి')}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        enableCustomerItemCounter
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'
                          : 'bg-slate-200 text-[#2D3138] dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {enableCustomerItemCounter ? tr(language, 'ON', 'ఆన్') : tr(language, 'OFF', 'ఆఫ్')}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#6D665E] dark:text-slate-400 leading-relaxed">
                    {tr(
                      language,
                      'Customers viewing their digital bill link can scan or upload photos to verify item counts (count-only mode, no stock access).',
                      'డిజిటల్ బిల్ లింక్ చూసే కస్టమర్లు స్కాన్ లేదా ఫోటో ద్వారా వస్తువుల సంఖ్యను సరిచూసుకోవచ్చు (లెక్కింపు మాత్రమే).'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enableCustomerItemCounter}
                  aria-label={tr(language, 'Enable Item Counter for Customers', 'కస్టమర్లకు ఐటెమ్ కౌంటర్ అనుమతి')}
                  disabled={togglingCounterAccess === 'customer'}
                  onClick={async () => {
                    const nextVal = !enableCustomerItemCounter;
                    setEnableCustomerItemCounter(nextVal);
                    setTogglingCounterAccess('customer');
                    setError(null);
                    try {
                      await saveBusinessSettings({ enableCustomerItemCounter: nextVal });
                      setFeedback(
                        nextVal
                          ? tr(language, 'Item Counter enabled for Customers.', 'కస్టమర్లకు ఐటెమ్ కౌంటర్ ఆన్ చేయబడింది.')
                          : tr(language, 'Item Counter disabled for Customers.', 'కస్టమర్లకు ఐటెమ్ కౌంటర్ ఆఫ్ చేయబడింది.')
                      );
                    } catch (err) {
                      setEnableCustomerItemCounter(!nextVal);
                      setError(
                        err instanceof Error
                          ? err.message
                          : tr(language, 'Failed to update Customer Counter setting.', 'కస్టమర్ సెట్టింగ్ మార్చడం విఫలమైంది.')
                      );
                    } finally {
                      setTogglingCounterAccess(null);
                    }
                  }}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 ${
                    enableCustomerItemCounter
                      ? 'bg-[#16A34A] border-[#15803D]'
                      : 'bg-slate-300 dark:bg-slate-700 border-slate-400/50 dark:border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      enableCustomerItemCounter ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : enableStaffItemCounter ? (
        <ProductItemCounter
          mode="staff"
          language={language}
          products={products}
          myRecentStockRequests={myRecentStockRequests}
          onStaffRequestApproval={requestStockUpdateApproval}
        />
      ) : (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-5 flex items-center gap-3 text-xs text-[#6D665E] dark:text-slate-300">
          <ShieldCheck className="w-5 h-5 text-[#9A4307] shrink-0" />
          <div>
            <div className="font-bold text-[#0A2240] dark:text-white">
              {tr(language, 'Product Item Counter is Currently Disabled', 'వస్తువుల లెక్కింపు ప్రస్తుతం ఆఫ్‌లో ఉంది')}
            </div>
            <p className="mt-0.5">
              {tr(
                language,
                'Ask the shop owner to enable Staff Product Item Counter in Settings.',
                'సిబ్బంది వస్తువుల లెక్కింపును ఆన్ చేయమని యజమానిని కోరండి.'
              )}
            </p>
          </div>
        </div>
      )}

    <form onSubmit={handleSaveAll} className="space-y-6">
      {feedback && (
        <div className="rounded-xl border border-[#C5E8D1] dark:border-emerald-900/50 bg-[#E7F6EC] dark:bg-emerald-950/30 px-4 py-2.5 text-xs text-[#15803D] dark:text-emerald-300">
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-[#F5C6C0] dark:border-rose-900/50 bg-[#FCE8E6] dark:bg-rose-950/30 px-4 py-2.5 text-xs text-[#C23B2B] dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Mobile App Installation (Android & iOS) */}
      <PWAInstallButton variant="card" />

      {/* HTTPS Security Shield, Auto Personal-Data Wipe & Direct Mobile Alerts */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#E7F6EC] dark:bg-emerald-950/50 border border-[#C5E8D1] dark:border-emerald-900/60 text-[#15803D] dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#0A2240] dark:text-white flex flex-wrap items-center gap-2">
                <span>{tr(language, 'Full Security Shield & Personal Data Protection', 'పూర్తి భద్రతా కవచం & వ్యక్తిగత డేటా రక్షణ')}</span>
              </h3>
              <p className="text-xs text-[#6D665E] dark:text-slate-400 mt-0.5 leading-relaxed">
                {tr(
                  language,
                  'HTTPS encrypted transport is enforced. If hacking, link tampering, script injection, or vault tampering is detected, all local personal details are automatically deleted while keeping your cloud records safe.',
                  'HTTPS ఎన్‌క్రిప్టెడ్ భద్రత యాక్టివ్‌లో ఉంది. హ్యాకింగ్, లింక్ మార్పు లేదా అనధికార దాడి గుర్తించిన వెంటనే ఈ పరికరంలోని వ్యక్తిగత సమాచారం మొత్తం ఆటోమేటిక్‌గా తొలగించబడుతుంది.'
                )}
              </p>
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-xl bg-[#FAF8F5] dark:bg-slate-950 border border-[#E5DDD3] dark:border-slate-800 p-3">
            <div className="font-bold text-[#0A2240] dark:text-white flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#15803D]" />
              {tr(language, 'HTTPS Encryption', 'HTTPS ఎన్‌క్రిప్షన్')}
            </div>
            <div className="text-[11px] text-[#15803D] dark:text-emerald-400 font-semibold mt-1">
              {httpsActive
                ? tr(language, 'Active · TLS Protected', 'యాక్టివ్ · TLS సురక్షితం')
                : tr(language, 'Auto-Upgrades on Public Web', 'పబ్లిక్ వెబ్‌లో ఆటో-అప్‌గ్రేడ్')}
            </div>
          </div>
          <div className="rounded-xl bg-[#FAF8F5] dark:bg-slate-950 border border-[#E5DDD3] dark:border-slate-800 p-3">
            <div className="font-bold text-[#0A2240] dark:text-white flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-[#9A4307]" />
              {tr(language, 'Anti-Hack Auto Wipe', 'యాంటీ-హ్యాక్ ఆటో వైప్')}
            </div>
            <div className="text-[11px] text-[#15803D] dark:text-emerald-400 font-semibold mt-1">
              {tr(language, 'Armed · Link & Vault Guard', 'సిద్ధంగా ఉంది · లింక్ & వాల్ట్ రక్షణ')}
            </div>
          </div>
          <div className="rounded-xl bg-[#FAF8F5] dark:bg-slate-950 border border-[#E5DDD3] dark:border-slate-800 p-3">
            <div className="font-bold text-[#0A2240] dark:text-white flex items-center gap-1.5">
              <BellRing className="w-3.5 h-3.5 text-[#0A2240] dark:text-amber-400" />
              {tr(language, 'Direct Mobile Alerts', 'డైరెక్ట్ మొబైల్ అలర్ట్‌లు')}
            </div>
            <div className="text-[11px] font-semibold mt-1 text-[#6D665E] dark:text-slate-300">
              {mobileAlertStatus === 'granted'
                ? tr(language, 'Enabled on This Phone', 'ఈ ఫోన్‌లో ఆన్ అయింది')
                : mobileAlertStatus === 'denied'
                ? tr(language, 'Blocked in Browser Settings', 'బ్రౌజర్ సెట్టింగ్స్‌లో బ్లాక్')
                : tr(language, 'Tap below to enable', 'ఆన్ చేయడానికి క్రింద నొక్కండి')}
            </div>
          </div>
        </div>

        {mobileAlertMsg && (
          <div className="rounded-xl bg-[#E7F6EC] dark:bg-emerald-950/40 border border-[#C5E8D1] dark:border-emerald-900/60 px-3 py-2 text-xs text-[#15803D] dark:text-emerald-300 font-medium">
            {mobileAlertMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {mobileAlertStatus === 'granted' ? (
              <button
                type="button"
                onClick={async () => {
                  const ok = await sendTestMobileNotification(language);
                  setMobileAlertMsg(
                    ok
                      ? tr(language, 'Test alert sent to your mobile notification tray.', 'టెస్ట్ అలర్ట్ మీ మొబైల్ నోటిఫికేషన్ బార్‌కు పంపబడింది.')
                      : tr(language, 'Please check device notification settings.', 'దయచేసి ఫోన్ నోటిఫికేషన్ సెట్టింగ్స్ తనిఖీ చేయండి.')
                  );
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0A2240] hover:bg-[#13325B] text-white text-xs font-semibold transition"
              >
                <BellRing className="w-3.5 h-3.5 text-amber-300" />
                {tr(language, 'Test Mobile Notification', 'మొబైల్ నోటిఫికేషన్ పరీక్షించు')}
              </button>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  const next = await requestMobileNotificationPermission(language);
                  setMobileAlertStatus(next);
                  setMobileAlertMsg(
                    next === 'granted'
                      ? tr(language, 'Direct mobile notifications enabled!', 'డైరెక్ట్ మొబైల్ నోటిఫికేషన్లు ఆన్ అయ్యాయి!')
                      : tr(language, 'Allow Notifications in your browser site settings.', 'మీ బ్రౌజర్ సైట్ సెట్టింగ్స్‌లో నోటిఫికేషన్లను అనుమతించండి.')
                  );
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0A2240] hover:bg-[#13325B] text-white text-xs font-semibold transition"
              >
                <BellRing className="w-3.5 h-3.5 text-amber-300" />
                {tr(language, 'Enable Direct Mobile Notifications', 'డైరెక్ట్ మొబైల్ నోటిఫికేషన్లు ఆన్ చేయి')}
              </button>
            )}
          </div>

          {!confirmPanicWipe ? (
            <button
              type="button"
              onClick={() => setConfirmPanicWipe(true)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#F5C6C0] dark:border-rose-900/60 bg-[#FCE8E6]/60 dark:bg-rose-950/30 text-[#C23B2B] dark:text-rose-300 hover:bg-[#FCE8E6] text-xs font-semibold transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {tr(language, 'Clear Local Personal Info', 'స్థానిక వ్యక్తిగత డేటా క్లియర్ చేయి')}
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={wipingLocalData}
                onClick={async () => {
                  setWipingLocalData(true);
                  try {
                    await emergencyPurgePersonalData('manual_panic');
                    window.location.replace('/');
                  } finally {
                    setWipingLocalData(false);
                  }
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C23B2B] hover:bg-[#9B1C1C] text-white text-xs font-bold transition disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {wipingLocalData
                  ? tr(language, 'Clearing...', 'క్లియర్ చేస్తోంది...')
                  : tr(language, 'Confirm Wipe & Sign Out', 'తొలగించి సైన్ అవుట్ నిర్ధారించు')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmPanicWipe(false)}
                className="min-h-[40px] px-3 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 text-xs font-semibold text-[#6D665E]"
              >
                {tr(language, 'Cancel', 'రద్దు')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Low-Stock Sound Alarm & Audio Chimes Settings */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFEAE2] dark:border-slate-800 pb-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                audioChimesEnabled && alarmVolume > 0
                  ? 'bg-[#FDF3DF] dark:bg-amber-950/50 border-[#F0D9B5] dark:border-amber-800/60 text-[#9A4307] dark:text-amber-300'
                  : 'bg-[#F3EDE5] dark:bg-slate-800 border-[#E5DDD3] dark:border-slate-700 text-[#8A8279]'
              }`}
            >
              {!audioChimesEnabled || alarmVolume === 0 ? (
                <VolumeX className="w-5 h-5" />
              ) : alarmVolume < 50 ? (
                <Volume1 className="w-5 h-5" />
              ) : (
                <Volume2 className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-[#0A2240] dark:text-white">
                  {tr(language, 'Low-Stock Sound Alarm & Audio Chimes', 'తక్కువ స్టాక్ అలారం & ఆడియో చైమ్స్')}
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    audioChimesEnabled && alarmVolume > 0
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'
                      : 'bg-slate-200 text-[#2D3138] dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {audioChimesEnabled && alarmVolume > 0
                    ? `${tr(language, 'Active', 'ఆన్')} · ${alarmVolume}%`
                    : tr(language, 'Muted', 'మ్యూట్')}
                </span>
              </div>
              <p className="text-xs text-[#6D665E] dark:text-slate-400 mt-0.5 leading-relaxed">
                {tr(
                  language,
                  'Customize the volume of low-stock and out-of-stock warning alarms, or enable/disable audio chimes on this device.',
                  'తక్కువ స్టాక్ మరియు స్టాక్ అయిపోయిన అలారం శబ్ద పరిమాణాన్ని మార్చుకోండి లేదా ఈ పరికరంలో ఆడియో చైమ్స్‌ను ఆన్/ఆఫ్ చేయండి.'
                )}
              </p>
            </div>
          </div>

          {/* Enable / Disable Audio Chimes Switch */}
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-xs font-semibold text-[#0A2240] dark:text-slate-200">
              {audioChimesEnabled
                ? tr(language, 'Audio Chimes ON', 'ఆడియో చైమ్స్ ఆన్')
                : tr(language, 'Audio Chimes OFF', 'ఆడియో చైమ్స్ ఆఫ్')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={audioChimesEnabled}
              aria-label={tr(language, 'Enable or disable audio chimes', 'ఆడియో చైమ్స్ ఆన్ లేదా ఆఫ్ చేయండి')}
              onClick={() => {
                const next = !audioChimesEnabled;
                setAudioChimesEnabled(next);
                setLowStockSoundEnabled(next);
                setAudioTestMsg(null);
                if (next) {
                  const targetVol = alarmVolume === 0 ? 75 : alarmVolume;
                  if (alarmVolume === 0) {
                    setAlarmVolume(targetVol);
                    setLowStockSoundVolume(targetVol);
                  }
                  void playLowStockAlertSound({ severity: 'low', force: true, volume: targetVol });
                }
              }}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                audioChimesEnabled
                  ? 'bg-[#16A34A] border-[#15803D]'
                  : 'bg-slate-300 dark:bg-slate-700 border-slate-400/50 dark:border-slate-600'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  audioChimesEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Alarm Volume Slider & Quick Presets */}
        <div
          className={`rounded-xl border border-[#E5DDD3] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950 p-4 space-y-3 transition-opacity ${
            audioChimesEnabled ? 'opacity-100' : 'opacity-65'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <label
              htmlFor="low-stock-alarm-volume"
              className="font-semibold text-[#0A2240] dark:text-white flex items-center gap-1.5"
            >
              <Volume2 className="w-3.5 h-3.5 text-[#9A4307]" />
              {tr(language, 'Low-Stock Alarm Volume', 'తక్కువ స్టాక్ అలారం శబ్దం')}
            </label>
            <span className="font-mono font-bold text-[#0A2240] dark:text-amber-300 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-700">
              {alarmVolume}%
            </span>
          </div>

          <div className="flex items-center gap-3">
            <VolumeX className="w-4 h-4 text-[#8A8279] shrink-0" />
            <input
              id="low-stock-alarm-volume"
              type="range"
              min={0}
              max={100}
              step={5}
              value={alarmVolume}
              onChange={(e) => {
                const nextVol = setLowStockSoundVolume(Number(e.target.value));
                setAlarmVolume(nextVol);
              }}
              onPointerUp={() => {
                if (audioChimesEnabled && alarmVolume > 0) {
                  void playLowStockAlertSound({ severity: 'low', force: true, volume: alarmVolume });
                }
              }}
              className="w-full h-2 rounded-lg appearance-none cursor-pointer bg-[#E5DDD3] dark:bg-slate-800 accent-[#0A2240] dark:accent-amber-400"
            />
            <Volume2 className="w-4 h-4 text-[#0A2240] dark:text-amber-400 shrink-0" />
          </div>

          {/* Quick volume presets + test buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { val: 25, label: tr(language, '25% Quiet', '25% తక్కువ') },
                { val: 50, label: tr(language, '50% Medium', '50% మధ్యస్థం') },
                { val: 75, label: tr(language, '75% Loud', '75% ఎక్కువ') },
                { val: 100, label: tr(language, '100% Max', '100% పూర్తి') },
              ].map((preset) => (
                <button
                  key={preset.val}
                  type="button"
                  onClick={() => {
                    const nextVol = setLowStockSoundVolume(preset.val);
                    setAlarmVolume(nextVol);
                    if (!audioChimesEnabled) {
                      setAudioChimesEnabled(true);
                      setLowStockSoundEnabled(true);
                    }
                    void playLowStockAlertSound({ severity: 'low', force: true, volume: nextVol });
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                    alarmVolume === preset.val
                      ? 'bg-[#0A2240] text-white border-[#0A2240]'
                      : 'bg-white dark:bg-slate-900 text-[#6D665E] dark:text-slate-300 border-[#E5DDD3] dark:border-slate-700 hover:bg-[#F3EDE5] dark:hover:bg-slate-800'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={alarmVolume === 0}
                onClick={async () => {
                  const ok = await playLowStockAlertSound({
                    severity: 'low',
                    force: true,
                    volume: alarmVolume,
                  });
                  setAudioTestMsg(
                    ok
                      ? tr(language, `Played low-stock chime at ${alarmVolume}% volume.`, `${alarmVolume}% శబ్దంతో తక్కువ స్టాక్ చైమ్ ప్లే అయింది.`)
                      : tr(language, 'Audio playback was blocked by the browser. Tap again to unlock sound.', 'బ్రౌజర్ శబ్దాన్ని నిరోధించింది. మళ్లీ నొక్కండి.')
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A2240] hover:bg-[#13325B] text-white text-xs font-semibold disabled:opacity-40 transition"
              >
                <Volume2 className="w-3.5 h-3.5 text-amber-300" />
                {tr(language, 'Test Low-Stock Chime', 'తక్కువ స్టాక్ శబ్దం పరీక్షించు')}
              </button>
              <button
                type="button"
                disabled={alarmVolume === 0}
                onClick={async () => {
                  const ok = await playLowStockAlertSound({
                    severity: 'critical',
                    force: true,
                    volume: alarmVolume,
                  });
                  setAudioTestMsg(
                    ok
                      ? tr(language, `Played out-of-stock alarm at ${alarmVolume}% volume.`, `${alarmVolume}% శబ్దంతో అవుట్ ఆఫ్ స్టాక్ అలారం ప్లే అయింది.`)
                      : tr(language, 'Audio playback was blocked by the browser. Tap again to unlock sound.', 'బ్రౌజర్ శబ్దాన్ని నిరోధించింది. మళ్లీ నొక్కండి.')
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F0D9B5] dark:border-amber-800/60 bg-[#FDF3DF] dark:bg-amber-950/40 text-[#9A4307] dark:text-amber-300 hover:bg-[#FCE8C3] text-xs font-semibold disabled:opacity-40 transition"
              >
                <BellRing className="w-3.5 h-3.5" />
                {tr(language, 'Test Urgent Alarm', 'అత్యవసర అలారం పరీక్షించు')}
              </button>
            </div>
          </div>

          {!audioChimesEnabled && (
            <p className="text-[11px] text-[#9A4307] dark:text-amber-300 font-medium">
              {tr(
                language,
                'Audio chimes are currently disabled. Turn on the switch above to hear automatic low-stock and notification chimes.',
                'ఆడియో చైమ్స్ ప్రస్తుతం ఆఫ్‌లో ఉన్నాయి. ఆటోమేటిక్ అలారం శబ్దం కోసం పై స్విచ్‌ను ఆన్ చేయండి.'
              )}
            </p>
          )}

          {audioTestMsg && (
            <p className="text-[11px] text-[#15803D] dark:text-emerald-400 font-medium">
              {audioTestMsg}
            </p>
          )}
        </div>
      </div>

      {/* Language Preference */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-bold text-[#0A2240] dark:text-white">
            {tr(language, 'Catalog & App Language', 'యాప్ & కేటలాగ్ భాష')}
          </h3>
          <p className="text-xs text-[#6D665E]">
            {tr(
              language,
              'Switch product names and the entire app between English and Telugu.',
              'ఉత్పత్తుల పేర్లు మరియు మొత్తం యాప్‌ను తెలుగు లేదా ఇంగ్లీష్ లోకి మార్చుకోండి.'
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={toggleLanguage}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DFD7CC] bg-[#F6F1EA] text-[#0A2240] text-xs font-semibold hover:bg-[#EFE8DF]"
          >
            <Globe className="w-4 h-4 text-[#9A4307]" />
            {language === 'te' ? 'యాప్ భాష: తెలుగు' : 'Catalog Language: English'}
          </button>
        </div>
      </div>

      {isAdmin && (
      <>
      {/* Business Profile */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-[#EFEAE2] dark:border-slate-800 pb-3">
          <Building2 className="w-4 h-4 text-[#9A4307]" />
          <h3 className="text-sm font-bold text-[#0A2240] dark:text-white">
            {tr(language, 'Business Identity & Invoice Numbering', 'వ్యాపార వివరాలు & బిల్ నంబర్లు')}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <img
            src={resolveBusinessLogoUrl(logoUrl, language)}
            alt={tr(language, 'Business Emblem', 'వ్యాపార లోగో')}
            className="w-16 h-16 rounded-xl object-contain bg-white p-0.5 border border-[#E5DDD3] dark:border-slate-700"
            loading="lazy"
            decoding="async"
          />
          <div className="space-y-1 text-xs">
            <div className="font-medium text-[#2D3138] dark:text-slate-300">
              {tr(language, 'Business Seal / Logo', 'వ్యాపార సీల్ / లోగో')}
            </div>
            {isAdmin && (
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5DDD3] dark:border-slate-700 cursor-pointer hover:bg-[#FAF8F5] dark:hover:bg-slate-800">
                <Upload className="w-3.5 h-3.5" /> {tr(language, 'Upload Logo Image', 'లోగో చిత్రం అప్‌లోడ్ చేయండి')}
                <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
              </label>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
              {tr(language, 'Business Name *', 'వ్యాపార పేరు *')}
            </label>
            <input
              required
              disabled={!isAdmin}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
              {tr(language, 'Proprietor Name', 'యజమాని పేరు')}
            </label>
            <input
              disabled={!isAdmin}
              value={proprietor}
              onChange={(e) => setProprietor(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
              {tr(language, 'Phone Number', 'ఫోన్ నంబర్')}
            </label>
            <input
              disabled={!isAdmin}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 font-mono rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
              {tr(language, 'Yard / Shop Address', 'యార్డ్ / షాప్ చిరునామా')}
            </label>
            <input
              disabled={!isAdmin}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
              {tr(language, 'Invoice Prefix', 'ఇన్వాయిస్ ప్రిఫిక్స్')}
            </label>
            <input
              disabled={!isAdmin}
              value={billPrefix}
              onChange={(e) => setBillPrefix(e.target.value)}
              className="w-full px-3 py-2 font-mono uppercase rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
              {tr(language, 'Next Bill Number', 'తదుపరి బిల్ నంబర్')}
            </label>
            <input
              type="number"
              disabled={!isAdmin}
              value={nextBillNumber}
              onChange={(e) => setNextBillNumber(Number(e.target.value))}
              className="w-full px-3 py-2 font-mono rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
            />
          </div>
        </div>
      </div>

      {/* Thermal Printer & Receipt Defaults */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-[#EFEAE2] dark:border-slate-800 pb-3">
          <Printer className="w-4 h-4 text-[#9A4307]" />
          <h3 className="text-sm font-bold text-[#0A2240] dark:text-white">
            {tr(language, 'Thermal Printer & Receipt Customization', 'థర్మల్ ప్రింటర్ & రసీదు సెట్టింగ్స్')}
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
              {tr(language, 'Thermal Paper Width', 'థర్మల్ పేపర్ వెడల్పు')}
            </label>
            <select
              disabled={!isAdmin}
              value={paperWidth}
              onChange={(e) => setPaperWidth(e.target.value as '58mm' | '80mm')}
              className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
            >
              <option value="58mm">{tr(language, '58mm Compact Thermal', '58 మి.మీ. కాంపాక్ట్ థర్మల్')}</option>
              <option value="80mm">{tr(language, '80mm Standard POS Thermal', '80 మి.మీ. స్టాండర్డ్ థర్మల్')}</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
              {tr(language, 'Receipt Font Density', 'రసీదు అక్షరాల పరిమాణం')}
            </label>
            <select
              disabled={!isAdmin}
              value={fontSize}
              onChange={(e) => setFontSize(e.target.value as 'sm' | 'md' | 'lg')}
              className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
            >
              <option value="sm">{tr(language, 'Compact', 'చిన్నది')}</option>
              <option value="md">{tr(language, 'Standard', 'మధ్యస్థం')}</option>
              <option value="lg">{tr(language, 'Large Print', 'పెద్దది')}</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
              {tr(language, 'Receipt Thank-You Footer', 'రసీదు ధన్యవాద సందేశం')}
            </label>
            <input
              disabled={!isAdmin}
              value={footerMessage}
              onChange={(e) => setFooterMessage(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block font-medium text-[#6D665E] dark:text-slate-300 mb-1">
              {tr(language, 'A4 Invoice Terms / Notes', 'ఏ4 ఇన్వాయిస్ నియమాలు / గమనికలు')}
            </label>
            <input
              disabled={!isAdmin}
              value={invoiceNotes}
              onChange={(e) => setInvoiceNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-950"
            />
          </div>
          <div className="space-y-2.5 pt-2 md:col-span-2">
            <label className="flex items-start justify-between gap-3 rounded-xl border border-[#E5DDD3] dark:border-slate-800 bg-[#F6F1EA] dark:bg-slate-950 p-3 cursor-pointer">
              <div>
                <div className="font-semibold text-[#0A2240] dark:text-white">
                  {tr(language, 'Print Business Logo on Thermal Receipts', 'థర్మల్ రసీదులపై వ్యాపార లోగో ముద్రించండి')}
                </div>
                <div className="text-[11px] text-[#6D665E] dark:text-slate-400 mt-0.5">
                  {tr(
                    language,
                    'Turn off to skip logo bitmap printing on 58mm / 80mm thermal receipts and optimize printer memory & print speed.',
                    '58 మి.మీ. / 80 మి.మీ. థర్మల్ రసీదులపై వేగంగా ప్రింట్ కావడానికి లోగోను ఆఫ్ చేయవచ్చు.'
                  )}
                </div>
              </div>
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={showThermalLogo}
                onChange={(e) => setShowThermalLogo(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#0A2240] shrink-0"
              />
            </label>
            <div className="flex flex-wrap gap-5 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" disabled={!isAdmin} checked={showLogo} onChange={(e) => setShowLogo(e.target.checked)} />
                {tr(language, 'Print Business Logo on A4 Invoices', 'ఏ4 ఇన్వాయిస్‌లపై వ్యాపార లోగో ముద్రించు')}
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={showQrCode}
                  onChange={(e) => setShowQrCode(e.target.checked)}
                />
                {tr(language, 'Print UPI QR Code on Invoices & Receipts', 'ఇన్వాయిస్‌లు & రసీదులపై యూపీఐ క్యూఆర్ కోడ్ ముద్రించు')}
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* WhatsApp Auto-Messaging */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-[#EFEAE2] dark:border-slate-800 pb-3">
          <MessageCircle className="w-4 h-4 text-[#16A34A]" />
          <h3 className="text-sm font-bold text-[#0A2240] dark:text-white">
            {tr(language, 'WhatsApp Customer Messaging', 'వాట్సాప్ కస్టమర్ మెసేజింగ్')}
          </h3>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-[#C5E8D1]/80 dark:border-emerald-900/60 bg-[#E7F6EC]/50 dark:bg-emerald-950/20 p-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm font-bold text-[#0A2240] dark:text-white">
                {tr(language, 'Auto-Send WhatsApp Thank You', 'ఆటో-సెండ్ వాట్సాప్ ధన్యవాదాలు')}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                  autoWhatsAppThankYou
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'
                    : 'bg-slate-200 text-[#2D3138] dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {autoWhatsAppThankYou
                  ? tr(language, 'Enabled', 'ఆన్')
                  : tr(language, 'Disabled', 'ఆఫ్')}
              </span>
            </div>
            <p className="text-xs text-[#6D665E] dark:text-slate-300">
              {tr(
                language,
                'When enabled, saving a new invoice automatically triggers a preview of the Thank You message (with your business name & bill link) so you can confirm sending via WhatsApp.',
                'ఇది ఆన్ చేసినప్పుడు, కొత్త ఇన్వాయిస్ సేవ్ చేసిన వెంటనే మీ వ్యాపార పేరు & బిల్ లింక్‌తో ధన్యవాదాలు మెసేజ్ ప్రివ్యూ స్వయంచాలకంగా కనిపిస్తుంది మరియు వాట్సాప్ ద్వారా పంపడానికి నిర్ధారించవచ్చు.'
              )}
            </p>
            {!isAdmin && (
              <p className="text-[11px] text-[#9A4307] dark:text-amber-300 font-medium">
                {tr(language, 'Only admins can change this setting.', 'ఈ సెట్టింగ్‌ను అడ్మిన్ మాత్రమే మార్చగలరు.')}
              </p>
            )}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={autoWhatsAppThankYou}
            aria-label={tr(language, 'Auto-Send WhatsApp Thank You', 'ఆటో-సెండ్ వాట్సాప్ ధన్యవాదాలు')}
            disabled={!isAdmin || togglingAutoWa}
            onClick={async () => {
              if (!isAdmin) return;
              const nextVal = !autoWhatsAppThankYou;
              setAutoWhatsAppThankYou(nextVal);
              setTogglingAutoWa(true);
              setError(null);
              try {
                await saveBusinessSettings({ autoWhatsAppThankYou: nextVal });
                setFeedback(
                  nextVal
                    ? tr(
                        language,
                        'Auto-Send WhatsApp Thank You enabled across all devices.',
                        'అన్ని పరికరాల్లో ఆటో-సెండ్ వాట్సాప్ ధన్యవాదాలు ఆన్ చేయబడింది.'
                      )
                    : tr(
                        language,
                        'Auto-Send WhatsApp Thank You disabled across all devices.',
                        'అన్ని పరికరాల్లో ఆటో-సెండ్ వాట్సాప్ ధన్యవాదాలు ఆఫ్ చేయబడింది.'
                      )
                );
              } catch (err) {
                setAutoWhatsAppThankYou(!nextVal);
                setError(
                  err instanceof Error
                    ? err.message
                    : tr(language, 'Failed to update WhatsApp setting.', 'వాట్సాప్ సెట్టింగ్ మార్చడం విఫలమైంది.')
                );
              } finally {
                setTogglingAutoWa(false);
              }
            }}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-[#16A34A] disabled:opacity-50 ${
              autoWhatsAppThankYou
                ? 'bg-[#16A34A] border-[#15803D]'
                : 'bg-slate-300 dark:bg-slate-700 border-slate-400/50 dark:border-slate-600'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                autoWhatsAppThankYou ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#0A2240] text-white text-xs font-semibold hover:bg-[#0A2240] disabled:opacity-50"
          >
            <Save className="w-4 h-4" />{' '}
            {saving
              ? tr(language, 'Saving Settings...', 'సెట్టింగ్స్ సేవ్ అవుతున్నాయి...')
              : tr(language, 'Save & Sync All Settings', 'అన్ని సెట్టింగ్స్ సేవ్ & సింక్ చేయి')}
          </button>
        </div>
      </>
      )}
    </form>

      {/* One-Click Local SQLite / JSON Cloud Backup & Restore */}
      <BackupRestorePanel />

      {/* Removed Bills & Products (10-Day Recovery Bin — Owner Only) */}
      {isAdmin && (
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFEAE2] dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-bold text-[#0A2240] dark:text-white flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-[#C23B2B]" />
              {tr(language, 'Removed Bills & Products', 'తొలగించిన బిల్లులు & ఉత్పత్తులు')}
            </h3>
            <p className="text-xs text-[#6D665E] mt-0.5">
              {tr(
                language,
                'Deleted bills and products stay here for 10 days so you can restore them anytime, then auto-delete permanently.',
                'తొలగించిన బిల్లులు మరియు ఉత్పత్తులు 10 రోజుల పాటు ఇక్కడ ఉంటాయి. మీరు ఎప్పుడైనా పునరుద్ధరించవచ్చు, ఆ తర్వాత శాశ్వతంగా తొలగించబడతాయి.'
              )}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FDF3DF] border border-[#F0D9B5] text-[#9A4307] text-[11px] font-bold">
            <Clock className="w-3.5 h-3.5" /> {tr(language, '10-Day Auto-Purge', '10-రోజుల ఆటో తొలగింపు')}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F6F1EA] dark:bg-slate-950 border border-[#E5DDD3] dark:border-slate-800 max-w-sm">
          <button
            type="button"
            onClick={() => {
              setRecoveryTab('bills');
              setConfirmPermanentId(null);
            }}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              recoveryTab === 'bills'
                ? 'bg-[#0A2240] text-white shadow-sm'
                : 'text-[#0A2240] dark:text-slate-300 hover:bg-white'
            }`}
          >
            <ReceiptText className="w-3.5 h-3.5" />
            {tr(language, 'Removed Bills', 'తొలగించిన బిల్లులు')} ({removedBills.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setRecoveryTab('products');
              setConfirmPermanentId(null);
            }}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              recoveryTab === 'products'
                ? 'bg-[#0A2240] text-white shadow-sm'
                : 'text-[#0A2240] dark:text-slate-300 hover:bg-white'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            {tr(language, 'Removed Products', 'తొలగించిన ఉత్పత్తులు')} ({removedProducts.length})
          </button>
        </div>

        {recoveryNotice && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ${
              recoveryNotice.type === 'ok'
                ? 'bg-[#E7F6EC] border border-[#C5E8D1] text-[#15803D]'
                : 'bg-[#FCE8E6] border border-[#F5C6C0] text-[#C23B2B]'
            }`}
          >
            {recoveryNotice.text}
          </div>
        )}

        {recoveryTab === 'bills' ? (
          removedBills.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#8A8279]">
              {tr(language, 'No removed bills in the 10-day recovery bin.', '10-రోజుల రికవరీ బిన్‌లో తొలగించిన బిల్లులు ఏవీ లేవు.')}
            </div>
          ) : (
            <div className="divide-y divide-[#EFEAE2] dark:divide-slate-800">
              {removedBills.map((bill) => {
                const daysLeft = computeDaysLeft(bill.deletedAtMs, bill.deleteExpiresAtMs);
                const deletedDate = bill.deletedAtMs
                  ? formatAppDate(new Date(bill.deletedAtMs), language)
                  : formatAppDate(formatTimestamp(bill.updatedAt), language);
                const isBusy = recoveryBusyId === bill.id;
                const isConfirming = confirmPermanentId === bill.id;
                return (
                  <div
                    key={bill.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-xs text-[#0A2240] dark:text-white">
                          {bill.billNumber}
                        </span>
                        <span className="font-mono font-bold text-xs text-[#9A4307]">
                          {formatCurrency(bill.grandTotal)}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#FDF3DF] border border-[#F0D9B5] text-[#9A4307] text-[10px] font-bold">
                          {daysLeft}{' '}
                          {language === 'te'
                            ? daysLeft === 1
                              ? 'రోజు మిగిలి ఉంది'
                              : 'రోజులు మిగిలి ఉన్నాయి'
                            : `${daysLeft === 1 ? 'day' : 'days'} left`}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-[#2D3138] dark:text-slate-300 truncate">
                        {translateCustomerName(bill.customerName, language)}{' '}
                        {bill.customerMobile ? `· ${bill.customerMobile}` : ''}
                      </div>
                      <div className="text-[11px] text-[#6D665E]">
                        {tr(language, 'Removed on', 'తొలగించిన తేదీ')} {deletedDate}
                        {bill.deletedByName ? ` ${tr(language, 'by', '·')} ${bill.deletedByName}` : ''} ·{' '}
                        {bill.itemsSummary
                          ? translateItemsSummary(bill.itemsSummary, products, language)
                          : `${bill.itemCount} ${tr(language, 'items', 'వస్తువులు')}`}
                      </div>
                    </div>

                    {isAdmin && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setRecoveryBusyId(bill.id);
                            setRecoveryNotice(null);
                            try {
                              await restoreDeletedBillAtomic(bill.id);
                              setRecoveryNotice({
                                type: 'ok',
                                text: tr(
                                  language,
                                  `Restored bill ${bill.billNumber} back to Bill History.`,
                                  `బిల్ ${bill.billNumber} తిరిగి బిల్ చరిత్రలోకి పునరుద్ధరించబడింది.`
                                ),
                              });
                            } catch (err) {
                              setRecoveryNotice({
                                type: 'err',
                                text:
                                  err instanceof Error
                                    ? err.message
                                    : tr(language, 'Failed to restore bill.', 'బిల్ పునరుద్ధరణ విఫలమైంది.'),
                              });
                            } finally {
                              setRecoveryBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {tr(language, 'Restore', 'పునరుద్ధరించు')}
                        </button>
                        {isConfirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setRecoveryBusyId(bill.id);
                                setRecoveryNotice(null);
                                try {
                                  await permanentlyDeleteBillAtomic(bill.id);
                                  setConfirmPermanentId(null);
                                  setRecoveryNotice({
                                    type: 'ok',
                                    text: tr(
                                      language,
                                      `Permanently removed bill ${bill.billNumber}.`,
                                      `బిల్ ${bill.billNumber} శాశ్వతంగా తొలగించబడింది.`
                                    ),
                                  });
                                } catch (err) {
                                  setRecoveryNotice({
                                    type: 'err',
                                    text:
                                      err instanceof Error
                                        ? err.message
                                        : tr(
                                            language,
                                            'Failed to delete bill permanently.',
                                            'బిల్ శాశ్వతంగా తొలగించడం విఫలమైంది.'
                                          ),
                                  });
                                } finally {
                                  setRecoveryBusyId(null);
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-[#C23B2B] hover:bg-[#A32E20] text-white text-xs font-bold disabled:opacity-50"
                            >
                              {tr(language, 'Confirm Delete', 'తొలగింపు నిర్ధారించు')}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmPermanentId(null)}
                              className="px-2.5 py-1.5 rounded-lg border border-[#E5DDD3] text-xs font-medium text-[#6D665E]"
                            >
                              {tr(language, 'Cancel', 'రద్దు')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmPermanentId(bill.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#F5C6C0] text-[#C23B2B] hover:bg-[#FCE8E6] text-xs font-semibold disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {tr(language, 'Delete Permanently', 'శాశ్వతంగా తొలగించు')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : removedProducts.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#8A8279]">
            {tr(
              language,
              'No removed products in the 10-day recovery bin.',
              '10-రోజుల రికవరీ బిన్‌లో తొలగించిన ఉత్పత్తులు ఏవీ లేవు.'
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#EFEAE2] dark:divide-slate-800">
            {removedProducts.map((product) => {
              const daysLeft = computeDaysLeft(product.deletedAtMs, product.deleteExpiresAtMs);
              const deletedDate = product.deletedAtMs
                ? formatAppDate(new Date(product.deletedAtMs), language)
                : formatAppDate(formatTimestamp(product.updatedAt), language);
              const isBusy = recoveryBusyId === product.id;
              const isConfirming = confirmPermanentId === product.id;
              const dispProdName = translateProductName(product, language);
              return (
                <div
                  key={product.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-xs text-[#0A2240] dark:text-white">
                        {dispProdName}
                      </span>
                      <span className="font-mono text-xs text-[#9A4307] font-bold">
                        {formatCurrency(product.sellingPrice)}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#FDF3DF] border border-[#F0D9B5] text-[#9A4307] text-[10px] font-bold">
                        {daysLeft}{' '}
                        {language === 'te'
                          ? daysLeft === 1
                            ? 'రోజు మిగిలి ఉంది'
                            : 'రోజులు మిగిలి ఉన్నాయి'
                          : `${daysLeft === 1 ? 'day' : 'days'} left`}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#6D665E]">
                      {translateCategory(product.category, categories, language)} ·{' '}
                      <span className="font-mono">{product.productCode}</span> ·{' '}
                      {tr(language, 'Stock:', 'స్టాక్:')} {product.stock} {translateUnit(product.unit, language)}
                    </div>
                    <div className="text-[11px] text-[#6D665E]">
                      {tr(language, 'Removed on', 'తొలగించిన తేదీ')} {deletedDate}
                      {product.deletedByName ? ` ${tr(language, 'by', '·')} ${product.deletedByName}` : ''}
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setRecoveryBusyId(product.id);
                          setRecoveryNotice(null);
                          try {
                            await restoreDeletedProduct(product.id);
                            setRecoveryNotice({
                              type: 'ok',
                              text: tr(
                                language,
                                `Restored product "${product.name}" back to Products.`,
                                `ఉత్పత్తి "${dispProdName}" తిరిగి ఉత్పత్తులలోకి పునరుద్ధరించబడింది.`
                              ),
                            });
                          } catch (err) {
                            setRecoveryNotice({
                              type: 'err',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : tr(language, 'Failed to restore product.', 'ఉత్పత్తి పునరుద్ధరణ విఫలమైంది.'),
                            });
                          } finally {
                            setRecoveryBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        {tr(language, 'Restore', 'పునరుద్ధరించు')}
                      </button>
                      {isConfirming ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setRecoveryBusyId(product.id);
                              setRecoveryNotice(null);
                              try {
                                await permanentlyDeleteProduct(product.id);
                                setConfirmPermanentId(null);
                                setRecoveryNotice({
                                  type: 'ok',
                                  text: tr(
                                    language,
                                    `Permanently removed product "${product.name}".`,
                                    `ఉత్పత్తి "${dispProdName}" శాశ్వతంగా తొలగించబడింది.`
                                  ),
                                });
                              } catch (err) {
                                setRecoveryNotice({
                                  type: 'err',
                                  text:
                                    err instanceof Error
                                      ? err.message
                                      : tr(
                                          language,
                                          'Failed to delete product permanently.',
                                          'ఉత్పత్తిని శాశ్వతంగా తొలగించడం విఫలమైంది.'
                                        ),
                                });
                              } finally {
                                setRecoveryBusyId(null);
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#C23B2B] hover:bg-[#A32E20] text-white text-xs font-bold disabled:opacity-50"
                          >
                            {tr(language, 'Confirm Delete', 'తొలగింపు నిర్ధారించు')}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmPermanentId(null)}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E5DDD3] text-xs font-medium text-[#6D665E]"
                          >
                            {tr(language, 'Cancel', 'రద్దు')}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmPermanentId(product.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#F5C6C0] text-[#C23B2B] hover:bg-[#FCE8E6] text-xs font-semibold disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {tr(language, 'Delete Permanently', 'శాశ్వతంగా తొలగించు')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* About App, Terms & Conditions, Privacy & Device Permissions (Visible to Owner & Staff) */}
      <div className="bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-white p-1 border-2 border-[#DFB65D] shadow-sm shrink-0 overflow-hidden">
              <img
                src={resolveBusinessLogoUrl(business?.logoUrl, language)}
                alt={translateBusinessName(business?.name, language)}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-sm sm:text-base text-[#0A2240] dark:text-white truncate">
                {tr(language, 'About App, Terms & Permissions', 'యాప్ గురించి, నిబంధనలు & అనుమతులు')}
              </h2>
              <p className="text-xs text-[#6D665E] dark:text-slate-400">
                {tr(
                  language,
                  'v2.5 · Works on Android, iOS & Web (Online + Offline)',
                  'v2.5 · Android, iOS & వెబ్‌లో ఆన్‌లైన్ + ఆఫ్‌లైన్‌లో పనిచేస్తుంది'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveLegalDoc('about')}
              className="px-3 py-1.5 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-800 hover:bg-[#F3ECE0] dark:hover:bg-slate-700 text-xs font-bold text-[#0A2240] dark:text-slate-100 transition"
            >
              {tr(language, 'About App', 'యాప్ గురించి')}
            </button>
            <button
              type="button"
              onClick={() => setActiveLegalDoc('terms')}
              className="px-3 py-1.5 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-800 hover:bg-[#F3ECE0] dark:hover:bg-slate-700 text-xs font-bold text-[#0A2240] dark:text-slate-100 transition"
            >
              {tr(language, 'Terms & Conditions', 'నిబంధనలు & షరతులు')}
            </button>
            <button
              type="button"
              onClick={() => setActiveLegalDoc('privacy')}
              className="px-3 py-1.5 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-800 hover:bg-[#F3ECE0] dark:hover:bg-slate-700 text-xs font-bold text-[#0A2240] dark:text-slate-100 transition"
            >
              {tr(language, 'Privacy Policy', 'గోప్యతా విధానం')}
            </button>
          </div>
        </div>

        <AppPermissionsPanel
          language={language}
          onOpenTerms={() => setActiveLegalDoc('terms')}
        />
      </div>

      <LegalModal
        docType={activeLegalDoc}
        language={language}
        businessName={business?.name}
        onClose={() => setActiveLegalDoc(null)}
        onSwitchDoc={(doc) => setActiveLegalDoc(doc)}
      />
    </div>
  );
};
