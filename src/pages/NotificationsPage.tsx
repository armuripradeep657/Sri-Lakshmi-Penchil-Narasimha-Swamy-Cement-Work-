import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  Boxes,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  MessageSquare,
  Pencil,
  ShieldAlert,
  Smartphone,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useBillingData } from '../context/BillingDataContext';
import { useAuth } from '../context/AuthContext';
import { formatTimestamp } from '../lib/firebase';
import { formatCurrency } from '../lib/upiAndExport';
import { formatAppDate, tr, translateStatus, translateSystemText } from '../lib/i18n';
import {
  getMobileNotificationStatus,
  isIosSafariNotStandalone,
  isMobileNotificationMuted,
  MobileNotificationPermissionState,
  requestMobileNotificationPermission,
  sendTestMobileNotification,
  setMobileNotificationMuted,
} from '../lib/mobileNotifications';
import { ApprovalRequest, NavPageId, NotificationItem } from '../types/billing';

export const NotificationsPage: React.FC<{ onNavigate: (page: NavPageId) => void }> = ({ onNavigate }) => {
  const {
    notifications,
    messageLogs,
    approvalRequests,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearReadNotifications,
    reviewApprovalRequest,
  } = useBillingData();
  const { language, isAdmin } = useAuth();
  const [tab, setTab] = useState<'alerts' | 'messages'>('alerts');
  const [busyReqId, setBusyReqId] = useState<string | null>(null);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);
  const [clearingSeen, setClearingSeen] = useState(false);
  const [reviewMsg, setReviewMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [mobilePerm, setMobilePerm] = useState<MobileNotificationPermissionState>(() =>
    getMobileNotificationStatus()
  );
  const [mobileMuted, setMobileMuted] = useState<boolean>(() => isMobileNotificationMuted());
  const [mobileNotifBusy, setMobileNotifBusy] = useState(false);
  const iosNeedsInstall = useMemo(() => isIosSafariNotStandalone(), []);

  const handleEnableMobileNotifications = async () => {
    setMobileNotifBusy(true);
    setReviewMsg(null);
    try {
      const next = await requestMobileNotificationPermission(language);
      setMobilePerm(next);
      setMobileMuted(isMobileNotificationMuted());
      if (next === 'granted') {
        setReviewMsg({
          type: 'ok',
          text: tr(
            language,
            'Direct mobile notifications are now active on this device.',
            'ఈ మొబైల్‌లో డైరెక్ట్ నోటిఫికేషన్లు ఇప్పుడు ఆన్ అయ్యాయి.'
          ),
        });
      } else if (next === 'denied') {
        setReviewMsg({
          type: 'err',
          text: tr(
            language,
            'Notifications are blocked in browser settings. Allow Notifications for this site in Chrome/Safari settings.',
            'బ్రౌజర్ సెట్టింగ్స్‌లో నోటిఫికేషన్లు బ్లాక్ అయ్యాయి. Chrome/Safari సైట్ సెట్టింగ్స్‌లో అనుమతించండి.'
          ),
        });
      }
    } finally {
      setMobileNotifBusy(false);
    }
  };

  const handleSendTestMobileAlert = async () => {
    setMobileNotifBusy(true);
    try {
      const ok = await sendTestMobileNotification(language);
      setReviewMsg(
        ok
          ? {
              type: 'ok',
              text: tr(
                language,
                'Test alert sent directly to your device notification bar.',
                'టెస్ట్ అలర్ట్ నేరుగా మీ మొబైల్ నోటిఫికేషన్ బార్‌కు పంపబడింది.'
              ),
            }
          : {
              type: 'err',
              text: tr(
                language,
                'Could not display device notification. Check device Do Not Disturb or site permissions.',
                'మొబైల్ నోటిఫికేషన్ చూపడం సాధ్యం కాలేదు. పరికర నోటిఫికేషన్ అనుమతులను తనిఖీ చేయండి.'
              ),
            }
      );
    } finally {
      setMobileNotifBusy(false);
    }
  };

  const handleToggleMobileMute = () => {
    const next = !mobileMuted;
    setMobileNotificationMuted(next);
    setMobileMuted(next);
  };

  const pendingApprovals = useMemo(
    () => (isAdmin ? approvalRequests.filter((r) => r.status === 'pending') : []),
    [isAdmin, approvalRequests]
  );

  const unreadCount = useMemo(() => notifications.filter((n) => !n.isRead).length, [notifications]);
  const seenCount = useMemo(() => notifications.filter((n) => n.isRead).length, [notifications]);

  const handleReview = async (req: ApprovalRequest, decision: 'approved' | 'rejected') => {
    setBusyReqId(req.id);
    setReviewMsg(null);
    try {
      await reviewApprovalRequest({ requestId: req.id, decision });
      const okText =
        decision === 'approved'
          ? req.requestType === 'bill_delete'
            ? tr(
                language,
                `Approved & directly deleted ${req.billNumber || 'bill'} (stock restored).`,
                `${req.billNumber || 'బిల్'} ఆమోదించబడి నేరుగా తొలగించబడింది (స్టాక్ తిరిగి చేర్చబడింది).`
              )
            : req.requestType === 'stock_update'
            ? tr(
                language,
                `Approved & updated stock for ${req.productName || 'product'} to ${req.proposedStock ?? req.countedItems ?? 0}.`,
                `${req.productName || 'ఉత్పత్తి'} స్టాక్ ${req.proposedStock ?? req.countedItems ?? 0}కి అప్‌డేట్ చేయబడింది.`
              )
            : tr(
                language,
                `Approved request from ${req.requesterName}.`,
                `${req.requesterName} అభ్యర్థన ఆమోదించబడింది.`
              )
          : tr(
              language,
              `Rejected request from ${req.requesterName}.`,
              `${req.requesterName} అభ్యర్థన తిరస్కరించబడింది.`
            );
      setReviewMsg({ type: 'ok', text: okText });
    } catch (err) {
      setReviewMsg({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : tr(language, 'Failed to process approval.', 'ఆమోదం ప్రాసెస్ చేయడం విఫలమైంది.'),
      });
    } finally {
      setBusyReqId(null);
    }
  };

  const handleOpenNotification = async (n: NotificationItem) => {
    if (!n.isRead) {
      await markNotificationRead(n.id);
    }
    if (n.type === 'security_alert') {
      setTab('alerts');
      return;
    }
    if (n.type === 'approval_request') {
      if (isAdmin) {
        if (n.title.toLowerCase().includes('stock')) {
          onNavigate('settings');
          return;
        }
        onNavigate('users');
        return;
      }
      onNavigate(n.title.toLowerCase().includes('stock') ? 'settings' : 'bill-history');
      return;
    }
    if (n.type === 'low_stock') onNavigate('inventory');
    else if (n.type === 'payment') onNavigate('payments');
    else if (n.type === 'customer') onNavigate('customers');
    else if (n.type === 'device') onNavigate('devices');
    else if (n.type === 'settings') onNavigate('settings');
    else onNavigate('bill-history');
  };

  const handleRemoveNotification = async (notificationId: string) => {
    setBusyDeleteId(notificationId);
    try {
      await deleteNotification(notificationId);
    } finally {
      setBusyDeleteId(null);
    }
  };

  const handleClearSeen = async () => {
    if (seenCount === 0) return;
    setClearingSeen(true);
    try {
      const removed = await clearReadNotifications();
      if (removed > 0) {
        setReviewMsg({
          type: 'ok',
          text: tr(
            language,
            `Removed ${removed} seen notification${removed === 1 ? '' : 's'}.`,
            `${removed} చూసిన నోటిఫికేషన్లు తొలగించబడ్డాయి.`
          ),
        });
      }
    } finally {
      setClearingSeen(false);
    }
  };

  const getNotificationVisual = (n: NotificationItem) => {
    if (n.type === 'security_alert') {
      return {
        bg: 'bg-[#FCE8E6] dark:bg-rose-950/60 text-[#C23B2B] dark:text-rose-300 border-[#F5C6C0] dark:border-rose-900/60',
        icon: <ShieldAlert className="w-4 h-4" />,
      };
    }
    if (n.type === 'low_stock') {
      return {
        bg: 'bg-[#FDF3DF] dark:bg-amber-950/60 text-[#9A4307] dark:text-amber-300 border-[#F0D9B5] dark:border-amber-900/60',
        icon: <AlertTriangle className="w-4 h-4" />,
      };
    }
    if (n.type === 'payment') {
      return {
        bg: 'bg-[#E7F6EC] dark:bg-emerald-950/60 text-[#15803D] dark:text-emerald-300 border-[#C5E8D1] dark:border-emerald-900/60',
        icon: <CreditCard className="w-4 h-4" />,
      };
    }
    if (n.type === 'approval_request') {
      const lowerTitle = n.title.toLowerCase();
      const isDeleteReq = lowerTitle.includes('delete');
      const isStockReq = lowerTitle.includes('stock');
      return {
        bg: isDeleteReq
          ? 'bg-[#FCE8E6] dark:bg-rose-950/60 text-[#C23B2B] dark:text-rose-300 border-[#F5C6C0] dark:border-rose-900/60'
          : isStockReq
          ? 'bg-[#E6F4F7] dark:bg-sky-950/60 text-[#0F4C5C] dark:text-sky-300 border-[#BDDCE3] dark:border-sky-900/60'
          : 'bg-[#FDF3DF] dark:bg-amber-950/60 text-[#9A4307] dark:text-amber-300 border-[#F0D9B5] dark:border-amber-900/60',
        icon: isDeleteReq ? (
          <Trash2 className="w-4 h-4" />
        ) : isStockReq ? (
          <Boxes className="w-4 h-4" />
        ) : (
          <Clock className="w-4 h-4" />
        ),
      };
    }
    if (n.type === 'approval_decision') {
      return {
        bg: 'bg-[#E7F6EC] dark:bg-emerald-950/60 text-[#15803D] dark:text-emerald-300 border-[#C5E8D1] dark:border-emerald-900/60',
        icon: <CheckCircle2 className="w-4 h-4" />,
      };
    }
    return {
      bg: 'bg-[#F3EDE5] dark:bg-slate-800 text-[#0A2240] dark:text-sky-300 border-[#E5DDD3] dark:border-slate-700',
      icon: <Bell className="w-4 h-4" />,
    };
  };

  return (
    <div className="space-y-4">
      {/* Direct Mobile Device Notifications Control Strip */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-3.5 sm:p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              mobilePerm === 'granted' && !mobileMuted
                ? 'bg-[#E7F6EC] dark:bg-emerald-950/50 border-[#C5E8D1] dark:border-emerald-900/60 text-[#15803D] dark:text-emerald-400'
                : 'bg-[#FDF3DF] dark:bg-amber-950/50 border-[#F0D9B5] dark:border-amber-900/60 text-[#9A4307] dark:text-amber-400'
            }`}
          >
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-[#0A2240] dark:text-white flex flex-wrap items-center gap-2">
              <span>{tr(language, 'Direct Mobile Notifications', 'డైరెక్ట్ మొబైల్ నోటిఫికేషన్లు')}</span>
              <span
                className={`text-[11px] font-semibold ${
                  mobilePerm === 'granted' && !mobileMuted
                    ? 'text-[#15803D] dark:text-emerald-400'
                    : mobilePerm === 'denied'
                    ? 'text-[#C23B2B] dark:text-rose-400'
                    : 'text-[#9A4307] dark:text-amber-400'
                }`}
              >
                ·{' '}
                {mobilePerm === 'granted'
                  ? mobileMuted
                    ? tr(language, 'Paused (Security Alerts Always On)', 'పాజ్‌లో ఉంది (భద్రతా అలర్ట్‌లు ఎప్పుడూ ఆన్)')
                    : tr(language, 'Active on This Device', 'ఈ మొబైల్‌లో యాక్టివ్')
                  : mobilePerm === 'denied'
                  ? tr(language, 'Blocked in Browser', 'బ్రౌజర్‌లో బ్లాక్ అయింది')
                  : iosNeedsInstall
                  ? tr(language, 'Add to Home Screen on iPhone/iPad', 'iPhoneలో హోమ్ స్క్రీన్‌కు జోడించండి')
                  : tr(language, 'Not Enabled Yet', 'ఇంకా ఆన్ చేయలేదు')}
              </span>
            </div>
            <p className="text-[11px] text-[#6D665E] dark:text-slate-400 mt-0.5 leading-snug">
              {iosNeedsInstall
                ? tr(
                    language,
                    'On iPhone/iPad, tap Share → Add to Home Screen first, then open the installed app to receive direct mobile notifications.',
                    'iPhone/iPadలో ముందుగా Share → Add to Home Screen చేసి, ఇన్‌స్టాల్ చేసిన యాప్‌లో నోటిఫికేషన్లు ఆన్ చేయండి.'
                  )
                : tr(
                    language,
                    'Receive new bills, payments, approvals, and critical security alerts straight in your phone notification tray.',
                    'కొత్త బిల్లులు, చెల్లింపులు, ఆమోదాలు మరియు భద్రతా హెచ్చరికలు నేరుగా మీ ఫోన్ నోటిఫికేషన్ బార్‌లో పొందండి.'
                  )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mobilePerm === 'granted' ? (
            <>
              <button
                type="button"
                disabled={mobileNotifBusy}
                onClick={() => void handleSendTestMobileAlert()}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0A2240] hover:bg-[#13325B] text-white text-xs font-semibold transition disabled:opacity-50"
              >
                <BellRing className="w-3.5 h-3.5 text-amber-300" />
                {tr(language, 'Send Test Alert', 'టెస్ట్ అలర్ట్ పంపు')}
              </button>
              <button
                type="button"
                onClick={handleToggleMobileMute}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-800 hover:bg-[#F3EDE5] text-xs font-semibold text-[#0A2240] dark:text-slate-200 transition"
              >
                {mobileMuted ? <Bell className="w-3.5 h-3.5 text-[#15803D]" /> : <BellOff className="w-3.5 h-3.5 text-[#6D665E]" />}
                {mobileMuted ? tr(language, 'Resume', 'మళ్లీ ఆన్') : tr(language, 'Pause', 'పాజ్')}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={mobileNotifBusy || mobilePerm === 'unsupported'}
              onClick={() => void handleEnableMobileNotifications()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0A2240] hover:bg-[#13325B] text-white text-xs font-bold shadow-xs transition disabled:opacity-50"
            >
              <BellRing className="w-4 h-4 text-amber-300" />
              {tr(language, 'Enable Mobile Notifications', 'మొబైల్ నోటిఫికేషన్లు ఆన్ చేయి')}
            </button>
          )}
        </div>
      </div>

      {/* Clean Responsive Header Bar */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 p-3 sm:p-4 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Segmented Tab Switcher */}
          <div className="grid grid-cols-2 sm:inline-flex gap-1.5 p-1 rounded-xl bg-[#F3EDE5] dark:bg-slate-800/80 border border-[#E5DDD3] dark:border-slate-700">
            <button
              type="button"
              onClick={() => setTab('alerts')}
              className={`min-h-[40px] px-3 sm:px-4 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                tab === 'alerts'
                  ? 'bg-[#0A2240] text-white shadow-xs'
                  : 'text-[#2D3138] dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700/60'
              }`}
            >
              <Bell className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{tr(language, 'Alerts', 'అలర్ట్‌లు')}</span>
              {unreadCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                    tab === 'alerts' ? 'bg-[#C86D1F] text-white' : 'bg-[#0A2240] text-white'
                  }`}
                >
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('messages')}
              className={`min-h-[40px] px-3 sm:px-4 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                tab === 'messages'
                  ? 'bg-[#0A2240] text-white shadow-xs'
                  : 'text-[#2D3138] dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700/60'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {tr(language, 'WhatsApp / SMS', 'వాట్సాప్ / SMS')} ({messageLogs.length})
              </span>
            </button>
          </div>

          {/* Bulk Alert Actions (Mark All Read + Remove All Seen) */}
          {tab === 'alerts' && (unreadCount > 0 || seenCount > 0) && (
            <div className="flex flex-wrap items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllNotificationsRead()}
                  className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-800 hover:bg-[#F3EDE5] dark:hover:bg-slate-700 text-xs font-semibold text-[#0A2240] dark:text-slate-200 transition"
                >
                  <CheckCheck className="w-4 h-4 text-[#15803D] dark:text-emerald-400 shrink-0" />
                  <span>{tr(language, 'Mark All Seen', 'అన్నీ చూసినవిగా గుర్తించు')}</span>
                </button>
              )}
              {seenCount > 0 && (
                <button
                  type="button"
                  disabled={clearingSeen}
                  onClick={() => void handleClearSeen()}
                  className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#F5C6C0] dark:border-rose-900/60 bg-[#FCE8E6] dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-xs font-bold text-[#C23B2B] dark:text-rose-300 disabled:opacity-50 transition"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {clearingSeen
                      ? tr(language, 'Removing...', 'తొలగిస్తోంది...')
                      : tr(language, `Remove Seen (${seenCount})`, `చూసినవి తొలగించు (${seenCount})`)}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {reviewMsg && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold border flex items-center justify-between gap-2 ${
            reviewMsg.type === 'ok'
              ? 'bg-[#E7F6EC] dark:bg-emerald-950/50 border-[#C5E8D1] dark:border-emerald-900/60 text-[#15803D] dark:text-emerald-300'
              : 'bg-[#FCE8E6] dark:bg-rose-950/50 border-[#F5C6C0] dark:border-rose-900/60 text-[#C23B2B] dark:text-rose-300'
          }`}
        >
          <span>{reviewMsg.text}</span>
          <button
            type="button"
            onClick={() => setReviewMsg(null)}
            className="text-[11px] font-bold underline shrink-0"
          >
            {tr(language, 'Close', 'మూసివేయి')}
          </button>
        </div>
      )}

      {/* Owner Pending Staff Approval Requests (Profile Updates, Bill Edits & Bill Deletions) */}
      {tab === 'alerts' && isAdmin && pendingApprovals.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#F0D9B5] dark:border-amber-900/60 overflow-hidden shadow-xs">
          <div className="px-4 py-3 bg-[#FDF3DF] dark:bg-amber-950/40 border-b border-[#F0D9B5] dark:border-amber-900/60 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#9A4307] dark:text-amber-300">
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                {tr(language, 'Pending Owner Approvals', 'యజమాని ఆమోదం కోసం వేచి ఉన్న అభ్యర్థనలు')} ({pendingApprovals.length})
              </span>
            </div>
          </div>

          <div className="divide-y divide-[#EFEAE2] dark:divide-slate-800">
            {pendingApprovals.map((req) => {
              const isBusy = busyReqId === req.id;
              const isDeleteReq = req.requestType === 'bill_delete';
              const isProfileReq = req.requestType === 'profile_update';
              const isStockReq = req.requestType === 'stock_update';
              return (
                <div key={req.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                        isDeleteReq
                          ? 'bg-[#FCE8E6] dark:bg-rose-950/50 border-[#F5C6C0] dark:border-rose-900/60 text-[#C23B2B] dark:text-rose-300'
                          : isStockReq
                          ? 'bg-[#E6F4F7] dark:bg-sky-950/50 border-[#BDDCE3] dark:border-sky-900/60 text-[#0F4C5C] dark:text-sky-300'
                          : isProfileReq
                          ? 'bg-[#F3EDE5] dark:bg-slate-800 border-[#E5DDD3] dark:border-slate-700 text-[#0A2240] dark:text-sky-300'
                          : 'bg-[#FDF3DF] dark:bg-amber-950/50 border-[#F0D9B5] dark:border-amber-900/60 text-[#9A4307] dark:text-amber-300'
                      }`}
                    >
                      {isDeleteReq ? (
                        <Trash2 className="w-4 h-4" />
                      ) : isStockReq ? (
                        <Boxes className="w-4 h-4" />
                      ) : isProfileReq ? (
                        <UserCheck className="w-4 h-4" />
                      ) : (
                        <Pencil className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs sm:text-sm font-bold text-[#0A2240] dark:text-white">
                          {req.requesterName}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            isDeleteReq
                              ? 'bg-[#FCE8E6] dark:bg-rose-950/60 text-[#C23B2B] dark:text-rose-300'
                              : isStockReq
                              ? 'bg-[#E6F4F7] dark:bg-sky-950/60 text-[#0F4C5C] dark:text-sky-300'
                              : isProfileReq
                              ? 'bg-[#F3EDE5] dark:bg-slate-800 text-[#0A2240] dark:text-sky-300'
                              : 'bg-[#FDF3DF] dark:bg-amber-950/60 text-[#9A4307] dark:text-amber-300'
                          }`}
                        >
                          {isDeleteReq
                            ? tr(language, 'Bill Delete Request', 'బిల్ తొలగింపు అభ్యర్థన')
                            : isStockReq
                            ? tr(language, 'Stock Update Request', 'స్టాక్ అప్‌డేట్ అభ్యర్థన')
                            : isProfileReq
                            ? tr(language, 'Profile Update', 'ప్రొఫైల్ మార్పు')
                            : tr(language, 'Bill Edit Request', 'బిల్ సవరణ అభ్యర్థన')}
                        </span>
                      </div>

                      {isProfileReq ? (
                        <div className="text-xs text-[#2D3138] dark:text-slate-300 space-y-0.5 leading-relaxed">
                          {req.proposedDisplayName !== undefined && (
                            <div>
                              {tr(language, 'Name:', 'పేరు:')} {req.currentDisplayName || '—'} → <strong>{req.proposedDisplayName}</strong>
                            </div>
                          )}
                          {req.proposedPhoneNumber !== undefined && (
                            <div>
                              {tr(language, 'Phone:', 'ఫోన్:')} {req.currentPhoneNumber || '—'} → <strong>{req.proposedPhoneNumber || '—'}</strong>
                            </div>
                          )}
                          {req.proposedUsername !== undefined && (
                            <div>
                              {tr(language, 'Username:', 'యూజర్ పేరు:')} {req.currentUsername ? `@${req.currentUsername}` : '—'} → <strong>@{req.proposedUsername}</strong>
                            </div>
                          )}
                          {req.proposedEmail !== undefined && (
                            <div>
                              {tr(language, 'Email:', 'ఇమెయిల్:')} {req.currentEmail || '—'} → <strong>{req.proposedEmail}</strong>
                            </div>
                          )}
                          {req.proposedPhotoDataUrl !== undefined && (
                            <div>{tr(language, 'Requested a new profile photo', 'కొత్త ప్రొఫైల్ ఫోటో మార్పు')}</div>
                          )}
                        </div>
                      ) : isStockReq ? (
                        <div className="text-xs text-[#2D3138] dark:text-slate-300 leading-relaxed space-y-0.5">
                          <div>
                            <strong className="text-[#0A2240] dark:text-white">{req.productName}</strong>
                            {req.productCode ? (
                              <span className="font-mono text-[11px] text-[#6D665E] ml-1.5">({req.productCode})</span>
                            ) : null}
                          </div>
                          <div>
                            {tr(language, 'Stock:', 'స్టాక్:')}{' '}
                            <span className="font-mono font-semibold">{req.currentStock ?? 0}</span> →{' '}
                            <span className="font-mono font-bold text-[#15803D] dark:text-emerald-400">
                              {req.proposedStock ?? req.countedItems ?? 0}
                            </span>{' '}
                            <span className="text-[11px] text-[#6D665E]">
                              ({tr(language, 'Counted:', 'లెక్కించినది:')} {req.countedItems ?? 0} ·{' '}
                              {req.stockUpdateMode === 'add'
                                ? tr(language, 'Add to stock', 'స్టాక్‌కు జోడించు')
                                : tr(language, 'Set exact stock', 'ఖచ్చితమైన స్టాక్ సెట్')})
                            </span>
                          </div>
                          {req.countSummary && (
                            <div className="text-[11px] text-[#6D665E] dark:text-slate-400">{req.countSummary}</div>
                          )}
                          {req.reason && (
                            <div className="text-[#6D665E] dark:text-slate-400">
                              {tr(language, 'Note:', 'గమనిక:')} {req.reason}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-xs text-[#2D3138] dark:text-slate-300 leading-relaxed space-y-0.5">
                          <div>
                            <strong className="text-[#0A2240] dark:text-white">{req.billNumber}</strong> · {req.customerName} ·{' '}
                            <span className="font-mono font-bold text-[#0A2240] dark:text-white">
                              {formatCurrency(req.grandTotal || 0)}
                            </span>
                          </div>
                          {req.reason && (
                            <div className="text-[#6D665E] dark:text-slate-400">
                              {tr(language, 'Reason:', 'కారణం:')} {req.reason}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="text-[11px] text-[#8A8279] dark:text-slate-500">
                        {formatAppDate(formatTimestamp(req.createdAt), language, true)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleReview(req, 'approved')}
                      className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-white text-xs font-bold disabled:opacity-50 transition ${
                        isDeleteReq
                          ? 'bg-[#C23B2B] hover:bg-[#A32E20]'
                          : 'bg-[#15803D] hover:bg-[#166534]'
                      }`}
                    >
                      {isDeleteReq ? <Trash2 className="w-3.5 h-3.5 shrink-0" /> : <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                      <span>
                        {isBusy
                          ? '...'
                          : isDeleteReq
                          ? tr(language, 'Approve & Delete', 'ఆమోదించి తొలగించు')
                          : isStockReq
                          ? tr(language, 'Approve & Update Stock', 'ఆమోదించి స్టాక్ అప్‌డేట్')
                          : tr(language, 'Approve', 'ఆమోదించు')}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleReview(req, 'rejected')}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-800 hover:bg-[#F3EDE5] dark:hover:bg-slate-700 text-[#0A2240] dark:text-slate-200 text-xs font-bold disabled:opacity-50 transition"
                    >
                      <XCircle className="w-3.5 h-3.5 text-[#C23B2B] shrink-0" />
                      <span>{tr(language, 'Reject', 'తిరస్కరించు')}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Alerts Feed */}
      {tab === 'alerts' ? (
        <div className="space-y-2.5">
          {notifications.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 py-14 px-6 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-[#F3EDE5] dark:bg-slate-800 text-[#8A8279] mx-auto flex items-center justify-center">
                <Bell className="w-5 h-5" />
              </div>
              <div className="text-sm font-bold text-[#0A2240] dark:text-white">
                {tr(language, 'All caught up', 'అన్నీ క్లియర్‌గా ఉన్నాయి')}
              </div>
              <p className="text-xs text-[#6D665E] dark:text-slate-400">
                {tr(
                  language,
                  'No notifications right now. Staff bills, offline syncs, and approval requests appear here.',
                  'ప్రస్తుతం నోటిఫికేషన్లు ఏవీ లేవు. సిబ్బంది బిల్లులు మరియు ఆమోద అభ్యర్థనలు ఇక్కడ కనిపిస్తాయి.'
                )}
              </p>
            </div>
          ) : (
            notifications.map((n) => {
              const dt = formatTimestamp(n.createdAt);
              const visual = getNotificationVisual(n);
              const isDeleting = busyDeleteId === n.id;
              return (
                <div
                  key={n.id}
                  onClick={() => {
                    if (!n.isRead) void markNotificationRead(n.id);
                  }}
                  className={`rounded-2xl border p-3.5 sm:p-4 transition shadow-xs ${
                    !n.isRead
                      ? 'bg-[#FFFDF8] dark:bg-slate-900 border-[#E8C88C] dark:border-amber-800/70'
                      : 'bg-white dark:bg-slate-900/80 border-[#E5DDD3] dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {/* Left Icon */}
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${visual.bg}`}
                    >
                      {visual.icon}
                    </div>

                    {/* Center Content */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {!n.isRead && (
                            <span className="w-2 h-2 rounded-full bg-[#C86D1F] shrink-0" />
                          )}
                          <h3 className="text-xs sm:text-sm font-bold text-[#0A2240] dark:text-white leading-snug break-words">
                            {translateSystemText(n.title, language)}
                          </h3>
                        </div>
                        {n.isRead && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E7F6EC] dark:bg-emerald-950/50 text-[#15803D] dark:text-emerald-300 text-[10px] font-bold shrink-0">
                            <Check className="w-3 h-3" />
                            {tr(language, 'Seen', 'చూశారు')}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-[#4A4640] dark:text-slate-300 leading-relaxed break-words">
                        {translateSystemText(n.message, language)}
                      </p>

                      {/* Meta & Action Row */}
                      <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#F0EAE2] dark:border-slate-800/80">
                        <div className="text-[11px] text-[#7D756C] dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span className="tabular-nums">{formatAppDate(dt, language, true)}</span>
                          {n.creatorName && (
                            <>
                              <span>·</span>
                              <span className="font-semibold text-[#0A2240] dark:text-slate-300">{n.creatorName}</span>
                            </>
                          )}
                        </div>

                        <div
                          className="flex items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {!n.isRead && (
                            <button
                              type="button"
                              onClick={() => void markNotificationRead(n.id)}
                              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E5DDD3] dark:border-slate-700 bg-[#FAF8F5] dark:bg-slate-800 hover:bg-[#F3EDE5] dark:hover:bg-slate-700 text-[11px] font-semibold text-[#0A2240] dark:text-slate-200 transition"
                            >
                              <Check className="w-3 h-3 text-[#15803D]" />
                              <span>{tr(language, 'Mark Seen', 'చూసినట్లు')}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleOpenNotification(n)}
                            className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0A2240] hover:bg-[#13325B] text-white text-[11px] font-bold transition"
                          >
                            <span>{tr(language, 'Open', 'తెరవండి')}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                          {(n.isRead || isAdmin) && (
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void handleRemoveNotification(n.id)}
                              title={tr(language, 'Remove notification', 'నోటిఫికేషన్ తొలగించు')}
                              className={`min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition disabled:opacity-50 ${
                                n.isRead
                                  ? 'bg-[#FCE8E6] dark:bg-rose-950/60 border border-[#F5C6C0] dark:border-rose-900/60 text-[#C23B2B] dark:text-rose-300 hover:bg-rose-100'
                                  : 'border border-[#E5DDD3] dark:border-slate-700 text-[#7D756C] hover:text-[#C23B2B] hover:border-[#F5C6C0]'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{tr(language, 'Remove', 'తొలగించు')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* WhatsApp & SMS Delivery Logs */
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 overflow-hidden shadow-xs">
          {messageLogs.length === 0 ? (
            <div className="py-12 px-6 text-center text-xs text-[#6D665E] dark:text-slate-400">
              {tr(language, 'No WhatsApp or SMS messages logged yet.', 'వాట్సాప్ లేదా SMS లాగ్స్ ఇంకా లేవు.')}
            </div>
          ) : (
            <>
              {/* Mobile Card List */}
              <div className="md:hidden divide-y divide-[#EFEAE2] dark:divide-slate-800">
                {messageLogs.map((log) => (
                  <div key={log.id} className="p-3.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#0A2240] dark:text-white">{log.billNumber}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          log.status === 'sent'
                            ? 'bg-[#E7F6EC] text-[#15803D]'
                            : log.status === 'failed'
                            ? 'bg-[#FCE8E6] text-[#C23B2B]'
                            : 'bg-[#FDF3DF] text-[#9A4307]'
                        }`}
                      >
                        {translateStatus(log.status, language)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#6D665E] dark:text-slate-400">
                      <span className="uppercase font-semibold">{log.channel} · {log.recipientMobile}</span>
                      <span>{formatAppDate(formatTimestamp(log.createdAt), language, true)}</span>
                    </div>
                    {log.errorMessage && (
                      <div className="text-[11px] text-[#C23B2B]">{log.errorMessage}</div>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#FAF8F5] dark:bg-slate-800/70 border-b border-[#E5DDD3] dark:border-slate-800 text-[11px] uppercase text-[#6D665E] dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4">{tr(language, 'Time', 'సమయం')}</th>
                      <th className="py-3 px-4">{tr(language, 'Channel', 'మాధ్యమం')}</th>
                      <th className="py-3 px-4">{tr(language, 'Bill #', 'బిల్ #')}</th>
                      <th className="py-3 px-4">{tr(language, 'Mobile', 'మొబైల్')}</th>
                      <th className="py-3 px-4">{tr(language, 'Status', 'స్థితి')}</th>
                      <th className="py-3 px-4">{tr(language, 'Details', 'వివరాలు')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFEAE2] dark:divide-slate-800">
                    {messageLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#FAF8F5] dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 text-[#6D665E] dark:text-slate-400 whitespace-nowrap">
                          {formatAppDate(formatTimestamp(log.createdAt), language, true)}
                        </td>
                        <td className="py-3 px-4 uppercase font-bold text-[#0A2240] dark:text-white">{log.channel}</td>
                        <td className="py-3 px-4 font-mono font-bold text-[#0A2240] dark:text-white">{log.billNumber}</td>
                        <td className="py-3 px-4 font-mono text-[#2D3138] dark:text-slate-300">{log.recipientMobile}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              log.status === 'sent'
                                ? 'bg-[#E7F6EC] text-[#15803D]'
                                : log.status === 'failed'
                                ? 'bg-[#FCE8E6] text-[#C23B2B]'
                                : 'bg-[#FDF3DF] text-[#9A4307]'
                            }`}
                          >
                            {translateStatus(log.status, language)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[#6D665E] dark:text-slate-400 max-w-xs truncate">
                          {log.errorMessage || log.providerMessageId || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
