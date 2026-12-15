import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  MessageCircle,
  MessageSquare,
  Printer,
  QrCode,
  Send,
  Smartphone,
  User,
  X,
} from 'lucide-react';
import { ModalPortal } from './ModalPortal';
import { Bill, BillItem, Business, BusinessSettings, Language, Product, UpiSetting } from '../types/billing';
import {
  buildPhonePeUri,
  buildUpiUri,
  formatCurrency,
  generateAndVerifyUpiQr,
} from '../lib/upiAndExport';
import {
  generateCode128SvgDataUrl,
  generateShareableBillImage,
  getBillVerificationBarcode,
} from '../lib/barcodeAndBillImage';
import { getDefaultProductImage, resolveProductImage } from '../lib/productImages';
import { formatTimestamp } from '../lib/firebase';
import { resolveBusinessLogoUrl } from '../lib/seedData';
import {
  loadTransparentCompanyLogoDataUrl,
  resolveOwnerDisplay,
  resolveOwnerPhoneDisplay,
} from '../lib/brandWatermark';
import { InvoiceWatermarkOverlay } from './InvoiceWatermarkOverlay';
import {
  buildWhatsAppDirectUrl,
  buildWhatsAppReceiptText,
  formatReadableWhatsAppPhone,
  formatWhatsAppPhone,
  openExternalLinkSafely,
} from '../lib/whatsapp';
import { useBillingData } from '../context/BillingDataContext';
import { useAuth } from '../context/AuthContext';
import {
  formatAppDate,
  getCopyrightNoticeLocalized,
  tr,
  translateAddress,
  translateBusinessName,
  translateCartProductName,
  translateCustomerName,
  translateFooterMessage,
  translatePaymentMethod,
  translatePersonName,
  translateProprietor,
  translateVariantLabel,
} from '../lib/i18n';

interface PostBillActionsModalProps {
  bill: Bill | null;
  items: BillItem[];
  onClose: () => void;
  justSaved?: boolean;
}

export const PostBillActionsModal: React.FC<PostBillActionsModalProps> = ({
  bill,
  items,
  onClose,
}) => {
  const { business, businessSettings, upiSetting, products, logMessageDispatch } = useBillingData();
  const { language, isAdmin } = useAuth();

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [viewMode, setViewMode] = useState<'a4' | 'thermal'>('a4');
  const [thermalWidth, setThermalWidth] = useState<'58mm' | '80mm'>(businessSettings?.paperWidth || '80mm');
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sendingSms, setSendingSms] = useState(false);
  const [sharingImage, setSharingImage] = useState(false);
  const [whatsappMobile, setWhatsappMobile] = useState(bill?.customerMobile || '');

  useEffect(() => {
    setWhatsappMobile(bill?.customerMobile || '');
    setStatusBanner(null);
  }, [bill?.id, bill?.customerMobile]);

  const productImagesMap = useMemo(() => {
    const map = new Map<string, string>();
    products.forEach((p) => {
      if (p.imageUrl) map.set(p.id, p.imageUrl);
    });
    return map;
  }, [products]);

  useEffect(() => {
    if (!bill || bill.pendingBalance <= 0 || !upiSetting?.upiId) {
      setQrDataUrl('');
      return;
    }
    if (upiSetting.activeMode === 'uploaded' && upiSetting.uploadedQrDataUrl) {
      setQrDataUrl(upiSetting.uploadedQrDataUrl);
      return;
    }
    const uri = buildUpiUri({
      upiId: upiSetting.upiId,
      payeeName: upiSetting.accountHolderName || business?.name || 'Sri Lakshmi Penchil Narasimha Swamy Cement Work',
      amount: bill.pendingBalance,
      billNumber: bill.billNumber,
    });
    generateAndVerifyUpiQr(uri).then((res) => setQrDataUrl(res.dataUrl));
  }, [bill, upiSetting, business]);

  if (!bill || !business) return null;

  const publicUrl = `${window.location.origin}/?invoice=${bill.publicToken}${language === 'te' ? '&lang=te' : ''}`;
  const isDue = bill.pendingBalance > 0 && bill.billStatus === 'active';
  const bizDisplay = translateBusinessName(business.name, language);
  const custDisplay = translateCustomerName(bill.customerName, language);
  const methodDisplay = translatePaymentMethod(bill.paymentMethod, language);
  const effectiveMobile = (whatsappMobile || bill.customerMobile || '').trim();
  const waTarget = formatWhatsAppPhone(effectiveMobile);
  const fullReceiptText = buildWhatsAppReceiptText({
    bill,
    items,
    business,
    products,
    publicUrl,
    language,
  });
  const directWhatsAppUrl = buildWhatsAppDirectUrl(effectiveMobile, fullReceiptText);
  const upiPayUri =
    isDue && upiSetting?.upiId
      ? buildUpiUri({
          upiId: upiSetting.upiId,
          payeeName: upiSetting.accountHolderName || business.name,
          amount: bill.pendingBalance,
          billNumber: bill.billNumber,
        })
      : '';
  const phonePeUri =
    isDue && upiSetting?.upiId
      ? buildPhonePeUri({
          upiId: upiSetting.upiId,
          payeeName: upiSetting.accountHolderName || business.name,
          amount: bill.pendingBalance,
          billNumber: bill.billNumber,
        })
      : '';

  const handleLogDirectWhatsApp = () => {
    if (waTarget) {
      logMessageDispatch({
        channel: 'whatsapp',
        recipientMobile: effectiveMobile || waTarget,
        billId: bill.id,
        billNumber: bill.billNumber,
        messageBody: fullReceiptText,
        status: 'opened_share_screen',
      });
      setStatusBanner({
        type: 'success',
        text: tr(
          language,
          `Opening WhatsApp chat directly for ${formatReadableWhatsAppPhone(effectiveMobile)} (works even if unsaved).`,
          `${formatReadableWhatsAppPhone(effectiveMobile)} కోసం నేరుగా వాట్సాప్ చాట్ తెరుస్తోంది (కాంటాక్ట్ సేవ్ లేకపోయినా పనిచేస్తుంది).`
        ),
      });
    } else {
      setStatusBanner({
        type: 'info',
        text: tr(
          language,
          'Opened WhatsApp share screen. Enter a 10-digit customer mobile above to send in 1 click without saving the contact.',
          'వాట్సాప్ షేర్ స్క్రీన్ తెరవబడింది. కాంటాక్ట్ సేవ్ చేయకుండా 1 క్లిక్‌లో పంపడానికి పైన 10 అంకెల మొబైల్ నంబర్ ఇవ్వండి.'
        ),
      });
    }
  };

  const handleShareBillImageWhatsApp = async () => {
    setSharingImage(true);
    setStatusBanner(null);
    try {
      const { dataUrl, file } = await generateShareableBillImage({
        bill,
        items,
        business,
        upi: businessSettings?.showQrCode === false ? null : upiSetting,
        productImagesMap,
        products,
        language,
        footerMessage: businessSettings?.footerMessage,
      });

      const statusNote = isDue
        ? language === 'te'
          ? `బాకీ మొత్తం: ₹${bill.pendingBalance.toFixed(2)}\nమీ బిల్ లింక్ ద్వారా ఫోన్‌పే / జీపే / యూపీఐతో చెల్లించండి:`
          : `Due Balance: ₹${bill.pendingBalance.toFixed(2)}\nPay using PhonePe / GPay / Any UPI on your bill link:`
        : language === 'te'
          ? `స్థితి: పూర్తిగా చెల్లించబడింది (₹${bill.amountPaid.toFixed(2)} · ${methodDisplay})`
          : `Status: AMOUNT PAID (₹${bill.amountPaid.toFixed(2)} via ${bill.paymentMethod})`;

      const shareText =
        language === 'te'
          ? `${bizDisplay}\n${custDisplay} బిల్ #${bill.billNumber}\nమొత్తం: ₹${bill.grandTotal.toFixed(2)}\n${statusNote}\n${publicUrl}`
          : `${business.name}\nBill #${bill.billNumber} for ${bill.customerName}\nTotal: ₹${bill.grandTotal.toFixed(2)}\n${statusNote}\n${publicUrl}`;

      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({
          title: `${tr(language, 'Bill', 'బిల్')} ${bill.billNumber} - ${bizDisplay}`,
          text: shareText,
          files: [file],
        });
        if (effectiveMobile) {
          await logMessageDispatch({
            channel: 'whatsapp',
            recipientMobile: effectiveMobile,
            billId: bill.id,
            billNumber: bill.billNumber,
            messageBody: shareText,
            status: 'opened_share_screen',
          });
        }
        setStatusBanner({
          type: 'success',
          text: tr(
            language,
            'Shared bill image via device share sheet (select WhatsApp).',
            'పరికర షేర్ మెనూ ద్వారా బిల్ చిత్రం షేర్ చేయబడింది (వాట్సాప్ ఎంచుకోండి).'
          ),
        });
        return;
      }

      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${bill.billNumber}_Bill.png`;
      a.click();

      const waUrl = buildWhatsAppDirectUrl(effectiveMobile, shareText);
      openExternalLinkSafely(waUrl);
      if (effectiveMobile) {
        await logMessageDispatch({
          channel: 'whatsapp',
          recipientMobile: effectiveMobile,
          billId: bill.id,
          billNumber: bill.billNumber,
          messageBody: shareText,
          status: 'opened_share_screen',
        });
      }
      setStatusBanner({
        type: 'info',
        text:
          language === 'te'
            ? `${bill.billNumber}_Bill.png సేవ్ చేయబడింది మరియు వాట్సాప్ తెరవబడింది. డౌన్‌లోడ్ చేసిన బిల్ చిత్రాన్ని వాట్సాప్‌లో జతచేయండి!`
            : `Saved ${bill.billNumber}_Bill.png and opened WhatsApp. Attach the downloaded bill image in WhatsApp!`,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setStatusBanner({
        type: 'error',
        text: err instanceof Error ? err.message : tr(language, 'Unable to share bill image.', 'బిల్ చిత్రాన్ని షేర్ చేయడం సాధ్యం కాలేదు.'),
      });
    } finally {
      setSharingImage(false);
    }
  };

  const handleSharePaymentLink = async () => {
    const paymentMsg =
      language === 'te'
        ? `${bizDisplay} - బిల్ #${bill.billNumber} చెల్లింపు లింక్\nకస్టమర్: ${custDisplay}\nమొత్తం: ₹${bill.grandTotal.toFixed(2)} | బాకీ: ₹${bill.pendingBalance.toFixed(2)}\nఫోన్‌పే / జీపే / యూపీఐ ద్వారా చెల్లించండి & ప్రత్యక్ష స్థితిని చూడండి:\n${publicUrl}`
        : `${business.name} - Payment Link for Bill #${bill.billNumber}\nCustomer: ${bill.customerName}\nTotal: ₹${bill.grandTotal.toFixed(2)} | Due Balance: ₹${bill.pendingBalance.toFixed(2)}\nPay via PhonePe / GPay / Any UPI & View Live Status:\n${publicUrl}`;

    if (navigator.share && !waTarget) {
      try {
        await navigator.share({
          title: `${tr(language, 'Pay Due', 'బాకీ చెల్లించండి')} ${formatCurrency(bill.pendingBalance)} · ${bill.billNumber}`,
          text: paymentMsg,
          url: publicUrl,
        });
        setStatusBanner({
          type: 'success',
          text: tr(language, 'Shared customer payment link.', 'కస్టమర్ చెల్లింపు లింక్ షేర్ చేయబడింది.'),
        });
        return;
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return;
      }
    }

    await navigator.clipboard.writeText(paymentMsg).catch(() => {});
    const waUrl = buildWhatsAppDirectUrl(effectiveMobile, paymentMsg);
    openExternalLinkSafely(waUrl);
    if (effectiveMobile) {
      logMessageDispatch({
        channel: 'whatsapp',
        recipientMobile: effectiveMobile,
        billId: bill.id,
        billNumber: bill.billNumber,
        messageBody: paymentMsg,
        status: 'opened_share_screen',
      });
    }
    setStatusBanner({
      type: 'success',
      text: tr(
        language,
        'Copied PhonePe/UPI payment link & opened direct WhatsApp chat.',
        'ఫోన్‌పే/యూపీఐ చెల్లింపు లింక్ కాపీ చేసి నేరుగా వాట్సాప్ చాట్ తెరవబడింది.'
      ),
    });
  };

  const handleSmsSend = async () => {
    if (!effectiveMobile) {
      setStatusBanner({
        type: 'error',
        text: tr(language, 'Customer mobile number is required to send SMS.', 'ఎస్‌ఎంఎస్ పంపడానికి కస్టమర్ మొబైల్ నంబర్ అవసరం.'),
      });
      return;
    }
    setSendingSms(true);
    setStatusBanner(null);
    const messageBody =
      language === 'te'
        ? `${bizDisplay}: బిల్ ${bill.billNumber} · మొత్తం ₹${bill.grandTotal.toFixed(2)}${
            bill.pendingBalance > 0 ? ` · బాకీ ₹${bill.pendingBalance.toFixed(2)}` : ' · పూర్తిగా చెల్లించబడింది'
          }. బిల్ చూడండి: ${publicUrl}`
        : `${business.name}: Bill ${bill.billNumber} · Total ₹${bill.grandTotal.toFixed(2)}${
            bill.pendingBalance > 0 ? ` · Due ₹${bill.pendingBalance.toFixed(2)}` : ' · AMOUNT PAID'
          }. View bill: ${publicUrl}`;
    try {
      const cleanPhone = effectiveMobile.replace(/[^0-9+]/g, '');
      window.location.href = `sms:${cleanPhone}?body=${encodeURIComponent(messageBody)}`;
      await logMessageDispatch({
        channel: 'sms',
        recipientMobile: effectiveMobile,
        billId: bill.id,
        billNumber: bill.billNumber,
        messageBody,
        status: 'opened_share_screen',
      });
      setStatusBanner({
        type: 'success',
        text: tr(language, 'Opened device SMS app with bill details.', 'బిల్ వివరాలతో ఎస్‌ఎంఎస్ యాప్ తెరవబడింది.'),
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err instanceof Error ? err.message : tr(language, 'Unable to open SMS app.', 'ఎస్‌ఎంఎస్ యాప్ తెరవడం సాధ్యం కాలేదు.'),
      });
    } finally {
      setSendingSms(false);
    }
  };

  const handleCopyPublicLink = async () => {
    await navigator.clipboard.writeText(publicUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <ModalPortal>
    <div className="print-modal-root fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/65 p-1.5 sm:p-4 overflow-y-auto print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible">
      <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DDD3] dark:border-slate-800 shadow-2xl overflow-hidden max-h-[94dvh] flex flex-col print:max-w-none print:max-h-none print:rounded-none print:border-none print:shadow-none print:overflow-visible print:bg-white">
        {/* Header */}
        <div className="no-print flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-[#E5DDD3] dark:border-slate-800 bg-[#0A2240] text-white shrink-0">
          <div>
            <h3 className="text-sm sm:text-base font-semibold">
              {tr(language, 'Invoice & Receipt', 'ఇన్వాయిస్ & రసీదు')} · {bill.billNumber}
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              {custDisplay} · {formatCurrency(bill.grandTotal)} ·{' '}
              {isDue
                ? `${tr(language, 'DUE', 'బాకీ')} ${formatCurrency(bill.pendingBalance)}`
                : tr(language, 'AMOUNT PAID', 'పూర్తిగా చెల్లించబడింది')}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto print:overflow-visible">
        {/* 1-Click Direct WhatsApp Customer Share Bar (Works for Saved & Unsaved Numbers) */}
        <div className="no-print p-3 sm:px-4 sm:py-3 border-b border-[#C5E8D1]/80 dark:border-emerald-900 bg-[#E7F6EC]/75 dark:bg-emerald-950/30">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex-1 flex items-center gap-2 bg-white dark:bg-slate-900 border border-[#C5E8D1] dark:border-emerald-800 rounded-xl px-3 py-1.5">
              <MessageCircle className="w-4 h-4 text-[#16A34A] shrink-0" />
              <input
                type="tel"
                value={whatsappMobile}
                onChange={(e) => setWhatsappMobile(e.target.value)}
                placeholder={tr(
                  language,
                  'Enter customer WhatsApp mobile (10 digits)',
                  'కస్టమర్ వాట్సాప్ మొబైల్ నంబర్ (10 అంకెలు)'
                )}
                className="w-full bg-transparent text-xs sm:text-sm font-mono text-[#0A2240] dark:text-slate-100 focus:outline-none"
              />
            </div>

            <a
              href={directWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleLogDirectWhatsApp}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold shadow-sm transition shrink-0"
            >
              <MessageCircle className="w-4 h-4" />
              {waTarget
                ? tr(
                    language,
                    `Send Receipt (${formatReadableWhatsAppPhone(effectiveMobile)})`,
                    `రసీదు పంపండి (${formatReadableWhatsAppPhone(effectiveMobile)})`
                  )
                : tr(language, 'Send on WhatsApp (1-Click)', 'వాట్సాప్‌లో పంపండి (1-క్లిక్)')}
            </a>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="no-print p-3 sm:p-4 border-b border-[#E5DDD3] dark:border-slate-800 bg-[#FAF8F5] dark:bg-slate-950 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0A2240] text-white text-xs font-semibold hover:bg-[#16346e]"
          >
            <Printer className="w-3.5 h-3.5" />
            {tr(language, 'Print / PDF', 'ప్రింట్ / పీడీఎఫ్')}
          </button>

          <button
            type="button"
            onClick={handleShareBillImageWhatsApp}
            disabled={sharingImage}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            {sharingImage
              ? tr(language, 'Rendering PNG...', 'చిత్రం తయారవుతోంది...')
              : tr(language, 'Share Bill Image (PNG)', 'బిల్ చిత్రం షేర్ చేయండి')}
          </button>

          {isDue && (
            <button
              type="button"
              onClick={handleSharePaymentLink}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
            >
              <Smartphone className="w-3.5 h-3.5" />
              {tr(language, 'Share PhonePe / UPI Pay Link', 'ఫోన్‌పే / యూపీఐ చెల్లింపు లింక్ షేర్')}
            </button>
          )}

          <button
            type="button"
            onClick={handleSmsSend}
            disabled={sendingSms}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0A2240] text-white text-xs font-semibold hover:bg-[#13325B] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {tr(language, 'SMS', 'ఎస్‌ఎంఎస్')}
          </button>
        </div>

        {/* Public Invoice URL + Mode Switch */}
        <div
          className={`no-print px-4 sm:px-5 py-3 border-b border-[#E5DDD3] dark:border-slate-800 flex flex-wrap items-center gap-3 bg-white dark:bg-slate-900 ${
            isAdmin ? 'justify-between' : 'justify-end'
          }`}
        >
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[#6D665E]">{tr(language, 'Customer Bill Link:', 'కస్టమర్ బిల్ లింక్:')}</span>
              <code className="font-mono text-[#2D3138] dark:text-slate-300 bg-[#F3EDE5] dark:bg-slate-800 px-2 py-1 rounded max-w-[210px] sm:max-w-[260px] truncate">
                {publicUrl}
              </code>
              <button
                onClick={handleCopyPublicLink}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E5DDD3] dark:border-slate-700 text-[#2D3138] dark:text-slate-200 hover:bg-[#F3EDE5] dark:hover:bg-slate-800"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? tr(language, 'Copied', 'కాపీ అయింది') : tr(language, 'Copy', 'కాపీ')}
              </button>
              <a
                href={publicUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E5DDD3] dark:border-slate-700 text-[#9A4307] dark:text-sky-400 hover:bg-[#F3EDE5] dark:hover:bg-slate-800"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {tr(language, 'Open', 'తెరువు')}
              </a>
            </div>
          )}

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#F3EDE5] dark:bg-slate-800 rounded-lg">
              <button
                onClick={() => setViewMode('a4')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  viewMode === 'a4' ? 'bg-white dark:bg-slate-900 text-[#0A2240] dark:text-white shadow-sm' : 'text-[#6D665E]'
                }`}
              >
                {tr(language, 'A4 Invoice', 'ఏ4 ఇన్వాయిస్')}
              </button>
              <button
                onClick={() => setViewMode('thermal')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  viewMode === 'thermal' ? 'bg-white dark:bg-slate-900 text-[#0A2240] dark:text-white shadow-sm' : 'text-[#6D665E]'
                }`}
              >
                {tr(language, 'Thermal Slip', 'థర్మల్ స్లిప్')}
              </button>
            </div>

            {viewMode === 'thermal' && (
              <div className="flex items-center gap-1 p-1 bg-[#F3EDE5] dark:bg-slate-800 rounded-lg">
                <button
                  onClick={() => setThermalWidth('58mm')}
                  className={`px-2.5 py-1 text-xs font-mono rounded-md ${
                    thermalWidth === '58mm' ? 'bg-white dark:bg-slate-900 text-[#0A2240] dark:text-white shadow-sm' : 'text-[#6D665E]'
                  }`}
                >
                  {language === 'te' ? '58 మి.మీ.' : '58mm'}
                </button>
                <button
                  onClick={() => setThermalWidth('80mm')}
                  className={`px-2.5 py-1 text-xs font-mono rounded-md ${
                    thermalWidth === '80mm' ? 'bg-white dark:bg-slate-900 text-[#0A2240] dark:text-white shadow-sm' : 'text-[#6D665E]'
                  }`}
                >
                  {language === 'te' ? '80 మి.మీ.' : '80mm'}
                </button>
              </div>
            )}
          </div>
        </div>

        {statusBanner && (
          <div
            className={`no-print mx-4 sm:mx-5 mt-3 px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2 ${
              statusBanner.type === 'success'
                ? 'bg-[#E7F6EC] text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border border-[#C5E8D1] dark:border-emerald-800'
                : statusBanner.type === 'error'
                ? 'bg-[#FCE8E6] text-rose-800 dark:bg-rose-950/50 dark:text-rose-300 border border-[#F5C6C0] dark:border-rose-800'
                : 'bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
            }`}
          >
            <MessageSquare className="w-4 h-4 shrink-0" />
            <span>{statusBanner.text}</span>
          </div>
        )}

        {/* Preview Area */}
        <div className="p-2.5 sm:p-5 bg-[#F3EDE5] dark:bg-slate-950 flex justify-center print:p-0 print:bg-white print:block">
          {viewMode === 'a4' ? (
            <A4InvoicePreview
              bill={bill}
              items={items}
              business={business}
              settings={businessSettings}
              products={products}
              qrDataUrl={qrDataUrl}
              upiId={upiSetting?.upiId}
              upiPayUri={upiPayUri}
              phonePeUri={phonePeUri}
              language={language}
              hideBarcodeMatter={!isAdmin}
            />
          ) : (
            <ThermalReceiptPreview
              bill={bill}
              items={items}
              business={business}
              settings={businessSettings}
              paperWidth={thermalWidth}
              qrDataUrl={qrDataUrl}
              products={products}
              language={language}
              hideBarcodeMatter={!isAdmin}
            />
          )}
        </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};

export const A4GeometricPrintSheet: React.FC<{
  bill: Bill;
  items: BillItem[];
  business: Business;
  settings?: BusinessSettings | null;
  products?: Product[];
  qrDataUrl?: string;
  language?: Language;
  hideBarcodeMatter?: boolean;
}> = ({
  bill,
  items,
  business,
  settings,
  products = [],
  qrDataUrl,
  language = 'en',
  hideBarcodeMatter = false,
}) => {
  const isDue = bill.pendingBalance > 0 && bill.billStatus === 'active';
  const verificationCode = useMemo(() => getBillVerificationBarcode(bill), [bill]);
  const barcodeDataUrl = useMemo(() => generateCode128SvgDataUrl(verificationCode), [verificationCode]);
  const companyLogoSrc = useMemo(
    () => resolveBusinessLogoUrl(business.logoUrl, language),
    [business.logoUrl, language]
  );
  const [watermarkUrl, setWatermarkUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    loadTransparentCompanyLogoDataUrl(companyLogoSrc, 0.22).then((url) => {
      if (active && url) setWatermarkUrl(url);
    });
    return () => {
      active = false;
    };
  }, [companyLogoSrc]);

  const bizName = translateBusinessName(business.name, language);
  const ownerDisplay = resolveOwnerDisplay(business.proprietor, language);
  const phoneDisplay = resolveOwnerPhoneDisplay(business.phone);
  const custName = translateCustomerName(bill.customerName, language);
  const payMethod = translatePaymentMethod(bill.paymentMethod, language);
  const dateDisplay = formatAppDate(formatTimestamp(bill.createdAt), language, false);
  const footerText = (translateFooterMessage(settings?.footerMessage, language) || 'Thank you for choosing SLPNSCW').replace(/!+$/, '');

  const fmtRs = (val: number) => `Rs. ${Number(val || 0).toFixed(2)}`;

  return (
    <div className="hidden print:flex print-only-container relative w-full bg-[#FAF4E8] text-[#133457] overflow-hidden flex-col">
      {/* Geometric Diagonal Navy / Coral / Teal / Marigold Header */}
      <div className="relative bg-[#133457] text-white overflow-hidden">
        <svg
          viewBox="0 0 1050 320"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="absolute inset-0 w-full h-full pointer-events-none select-none"
        >
          <rect x="0" y="0" width="1050" height="312" fill="#133457" />
          <polygon points="615,0 850,0 730,178" fill="#DF6448" />
          <polygon points="730,178 758,194 652,312 628,312" fill="#25918C" />
          <polygon points="850,0 1050,0 1050,312 652,312" fill="#EB9B45" />
          <rect x="0" y="312" width="632" height="8" fill="#133457" />
          <rect x="632" y="312" width="188" height="8" fill="#25918C" />
          <rect x="820" y="312" width="230" height="8" fill="#EB9B45" />
        </svg>

        <div className="relative z-10 px-6 py-5 flex items-center justify-between gap-4">
          {/* Top-Left: Company Logo + Brand Title + Split Prop/Ph Bar */}
          <div className="flex items-center gap-4 min-w-0 flex-1">
            {settings?.showLogo !== false && (
              <div className="w-20 h-20 rounded-full bg-white p-1 border-[2.5px] border-[#E6C068] shrink-0 overflow-hidden flex items-center justify-center">
                <img
                  src={companyLogoSrc}
                  alt={bizName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-cover"
                  loading="eager"
                  decoding="async"
                />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-[19px] font-extrabold tracking-tight leading-snug uppercase text-white break-words">
                {bizName}
              </h1>
              <div className="mt-2 inline-flex items-stretch rounded-md overflow-hidden text-[11px] font-bold leading-none">
                <span className="bg-[#25918C] text-white px-2.5 py-1.5">
                  {tr(language, 'Prop:', 'యజమాని:')} {ownerDisplay}
                </span>
                <span className="bg-[#EEF4F7] text-[#133457] px-2.5 py-1.5 font-mono">
                  {tr(language, 'Ph:', 'ఫోన్:')} {phoneDisplay}
                </span>
              </div>
            </div>
          </div>

          {/* Top-Right: Floating White Invoice Card with Angled Golden INVOICE Ribbon */}
          <div className="relative bg-white text-[#133457] rounded-2xl w-[228px] shrink-0 overflow-visible pt-9 pb-3.5 px-4">
            <div
              aria-hidden="true"
              className="absolute top-0 right-0 w-24 h-7 bg-[#133457] rounded-tr-2xl"
              style={{ clipPath: 'polygon(22% 0, 100% 0, 100% 100%, 0 100%)' }}
            />
            <div
              className="absolute top-2.5 -left-2.5 bg-[#F2CB57] text-[#133457] font-extrabold text-sm tracking-[0.08em] uppercase px-4 py-1"
              style={{ clipPath: 'polygon(0 0, 100% 0, 91% 100%, 0 100%)' }}
            >
              {tr(language, 'INVOICE', 'ఇన్వాయిస్')}
            </div>

            <div className="space-y-1 text-xs mt-1">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[#4B5B6B] font-medium">{tr(language, 'Bill #:', 'బిల్ #:')}</span>
                <span className="font-mono font-extrabold text-[#133457] truncate">{bill.billNumber}</span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-[#4B5B6B] font-medium">{tr(language, 'Date:', 'తేదీ:')}</span>
                <span className="font-semibold text-[#1E2F42] truncate">{dateDisplay}</span>
              </div>
            </div>

            <div
              className={`mt-2.5 rounded-lg py-1.5 px-2.5 text-center font-extrabold text-[13px] tracking-wide text-white ${
                isDue ? 'bg-[#DF6448]' : 'bg-[#15803D]'
              }`}
            >
              {isDue
                ? `${tr(language, 'DUE:', 'బాకీ:')} ${fmtRs(bill.pendingBalance)}`
                : tr(language, 'AMOUNT PAID', 'పూర్తిగా చెల్లించబడింది')}
            </div>
          </div>
        </div>
      </div>

      {/* Warm Ivory-Cream Main Body */}
      <div className="relative flex-1 bg-gradient-to-b from-[#FCFBF8] via-[#FAF4E8] to-[#F4E9D6] px-7 pt-6 pb-14">
        {/* Centered Transparent Company Logo Watermark (No Box) */}
        {watermarkUrl && (
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-x-0 bottom-10 flex justify-center z-0"
          >
            <img
              src={watermarkUrl}
              alt=""
              className="w-64 h-64 object-contain opacity-95"
              loading="eager"
            />
          </div>
        )}

        <div className="relative z-10 space-y-5">
          {/* CUSTOMER Card */}
          <div className="rounded-xl p-[2px] bg-gradient-to-r from-[#25918C] via-[#6AAFA2] to-[#DF6448]">
            <div className="relative bg-white rounded-[10px] px-4 py-3.5 flex items-center gap-3 overflow-hidden">
              <div aria-hidden="true" className="absolute top-0 right-0 flex items-center">
                <div
                  className="w-28 h-2 bg-[#25918C]"
                  style={{ clipPath: 'polygon(10% 0, 100% 0, 100% 100%, 0 100%)' }}
                />
                <div className="w-28 h-2 bg-[#DF6448]" />
              </div>

              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#D6EBE9] to-[#F6E2D8] border border-[#25918C]/40 flex items-center justify-center shrink-0">
                <User className="w-5 h-5 text-[#133457]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-extrabold tracking-[0.06em] uppercase text-[#133457]">
                  {tr(language, 'CUSTOMER:', 'కస్టమర్:')}
                </div>
                <div className="text-[15px] font-bold text-[#1B2A3B] break-words leading-snug">
                  {custName}
                </div>
                {(bill.customerMobile || bill.customerAddress) && (
                  <div className="text-[11px] text-[#5B6B7A] mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                    {bill.customerMobile && (
                      <span className="font-mono">
                        {tr(language, 'Ph:', 'ఫోన్:')} {bill.customerMobile}
                      </span>
                    )}
                    {bill.customerAddress && <span className="break-words">{bill.customerAddress}</span>}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Rounded Items Table — ONLY exact items in cart, zero blank filler rows */}
          <div className="rounded-xl overflow-hidden border border-[#C3CFD9] bg-white">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-gradient-to-r from-[#133457] via-[#1B5F74] to-[#25918C] text-white divide-x divide-white/20">
                  <th className="py-2.5 px-3 text-center font-bold w-14">
                    {tr(language, 'S.No.', 'క్ర.సం.')}
                  </th>
                  <th className="py-2.5 px-3.5 text-left font-bold">
                    {tr(language, 'Item Description', 'వస్తువు వివరణ')}
                  </th>
                  <th className="py-2.5 px-3 text-center font-bold w-16">
                    {tr(language, 'Qty', 'పరి.')}
                  </th>
                  <th className="py-2.5 px-3 text-right font-bold w-28">
                    {tr(language, 'Rate', 'ధర')}
                  </th>
                  <th className="py-2.5 px-3.5 text-right font-bold w-32">
                    {tr(language, 'Total Amount', 'మొత్తం')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D6DFE7]">
                {items.map((item, idx) => {
                  const itemName = translateCartProductName(item.productName, item.productId, products, language);
                  const varLabel = translateVariantLabel(item.variantLabel, language);
                  return (
                    <tr
                      key={item.id || idx}
                      className={`divide-x divide-[#D6DFE7] ${idx % 2 === 1 ? 'bg-[#EDF4F7]' : 'bg-white'}`}
                    >
                      <td className="py-2.5 px-3 text-center font-mono font-semibold text-[#1B2A3B]">
                        {String(idx + 1).padStart(2, '0')}
                      </td>
                      <td className="py-2.5 px-3.5 font-semibold text-[#13293D] break-words">
                        {itemName}
                        {varLabel ? <span className="font-normal text-[#566777]"> ({varLabel})</span> : null}
                        {item.discount > 0 && (
                          <span className="block text-[10px] font-medium text-[#15803D]">
                            {tr(language, 'Disc:', 'తగ్గింపు:')} -{fmtRs(item.discount)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-semibold tabular-nums text-[#1B2A3B]">
                        {item.quantity}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#1B2A3B]">
                        {fmtRs(item.unitPrice)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono font-bold tabular-nums text-[#133457]">
                        {fmtRs(item.lineTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Lower Split: Left UPI QR / Settled Card & Right Color-Coded Totals Stack */}
          <div className="pt-2 flex items-start justify-between gap-5">
            <div className="w-[218px] shrink-0">
              {isDue && qrDataUrl && settings?.showQrCode !== false ? (
                <div className="rounded-2xl p-[2.5px] bg-gradient-to-br from-[#25918C] via-[#6AAFA2] to-[#EB9B45]">
                  <div className="bg-white rounded-[14px] p-3 flex flex-col items-center">
                    <div className="w-full flex items-center gap-2 pb-2">
                      <QrCode className="w-7 h-7 text-[#133457] shrink-0" />
                      <div className="min-w-0 leading-tight">
                        <div className="text-[10.5px] font-semibold text-[#3C4D5D]">
                          {tr(language, 'Scan QR to Pay Due:', 'బాకీ చెల్లించడానికి స్కాన్:')}
                        </div>
                        <div className="text-sm font-extrabold font-mono text-[#133457] tabular-nums">
                          {fmtRs(bill.pendingBalance)}
                        </div>
                      </div>
                    </div>

                    <div className="relative p-2 bg-white">
                      <span aria-hidden="true" className="absolute top-0 left-0 w-4 h-4 border-t-[3px] border-l-[3px] border-[#25918C] rounded-tl-md" />
                      <span aria-hidden="true" className="absolute top-0 right-0 w-4 h-4 border-t-[3px] border-r-[3px] border-[#DF6448] rounded-tr-md" />
                      <span aria-hidden="true" className="absolute bottom-0 left-0 w-4 h-4 border-b-[3px] border-l-[3px] border-[#DF6448] rounded-bl-md" />
                      <span aria-hidden="true" className="absolute bottom-0 right-0 w-4 h-4 border-b-[3px] border-r-[3px] border-[#25918C] rounded-br-md" />
                      <img
                        src={qrDataUrl}
                        alt={tr(language, 'UPI Payment QR', 'యూపీఐ చెల్లింపు క్యూఆర్')}
                        className="w-36 h-36 object-contain"
                        loading="eager"
                        decoding="async"
                      />
                    </div>

                    <div className="mt-2 pt-1.5 border-t border-[#ECE7DE] w-full flex items-center justify-center gap-1.5 text-[11px] font-bold text-[#133457]">
                      <span>{tr(language, 'Scan & Pay via', 'యూపీఐతో చెల్లించండి')}</span>
                      <span className="italic font-black tracking-tight text-[#25918C]">UPI</span>
                      <span className="text-[#DF6448] text-xs leading-none">▸</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl p-[2.5px] bg-gradient-to-br from-[#15803D] to-[#25918C]">
                  <div className="bg-[#ECFDF5] rounded-[14px] p-4 flex items-center gap-3">
                    <CheckCircle2 className="w-9 h-9 text-[#15803D] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-[#166534] tracking-wide">
                        {tr(language, 'AMOUNT PAID', 'పూర్తిగా చెల్లించబడింది')}
                      </div>
                      <div className="text-xs font-mono font-bold text-[#15803D] mt-0.5 tabular-nums">
                        {fmtRs(bill.amountPaid || bill.grandTotal)} · {payMethod}
                      </div>
                      <div className="text-[10.5px] text-[#15803D]/90 mt-0.5">
                        {tr(language, 'Settled in full · No balance due', 'పూర్తిగా చెల్లించబడింది · బాకీ లేదు')}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="w-[305px] space-y-2.5">
              {(bill.discountAmount > 0 ||
                (bill.totalTax || 0) > 0 ||
                (bill.labourCharge || 0) > 0 ||
                (bill.autoCharge || 0) > 0) && (
                <div className="rounded-xl bg-white/85 border border-[#D8CFC2] px-3.5 py-2 space-y-1 text-[11.5px] text-[#2D3D4E]">
                  <div className="flex justify-between">
                    <span>{tr(language, 'Subtotal', 'ఉప మొత్తం')}</span>
                    <span className="font-mono font-semibold tabular-nums">{fmtRs(bill.subtotal)}</span>
                  </div>
                  {bill.discountAmount > 0 && (
                    <div className="flex justify-between text-[#15803D]">
                      <span>{tr(language, 'Discount', 'తగ్గింపు')}</span>
                      <span className="font-mono font-semibold tabular-nums">-{fmtRs(bill.discountAmount)}</span>
                    </div>
                  )}
                  {(bill.totalTax || 0) > 0 && (
                    <div className="flex justify-between">
                      <span>{tr(language, 'Tax / GST', 'జీఎస్టీ / పన్ను')}</span>
                      <span className="font-mono font-semibold tabular-nums">+{fmtRs(bill.totalTax || 0)}</span>
                    </div>
                  )}
                  {(bill.labourCharge || 0) > 0 && (
                    <div className="flex justify-between">
                      <span>
                        {(bill.labourRatePerPiece || 0) > 0
                          ? tr(
                              language,
                              `Labour (₹${Number(bill.labourRatePerPiece).toFixed(2)}/pc)`,
                              `లేబర్ (₹${Number(bill.labourRatePerPiece).toFixed(2)}/పీస్)`
                            )
                          : tr(language, 'Labour Charges', 'లేబర్ ఛార్జీలు')}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">+{fmtRs(bill.labourCharge || 0)}</span>
                    </div>
                  )}
                  {(bill.autoCharge || 0) > 0 && (
                    <div className="flex justify-between">
                      <span>{tr(language, 'Auto Charges', 'ఆటో ఛార్జీలు')}</span>
                      <span className="font-mono font-semibold tabular-nums">+{fmtRs(bill.autoCharge || 0)}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-xl px-4 py-2.5 bg-gradient-to-r from-[#F9DF8C] to-[#F2C363] border border-[#DEAA42] flex items-center justify-between gap-2 text-[#133457]">
                <span className="text-sm font-extrabold">
                  {tr(language, 'Grand Total:', 'మొత్తం విలువ:')}
                </span>
                <span className="font-mono text-base font-extrabold tabular-nums">
                  {fmtRs(bill.grandTotal)}
                </span>
              </div>

              <div className="rounded-xl px-4 py-2.5 bg-[#D6EFE5] border border-[#3FA38D] flex items-center justify-between gap-2 text-[#133457]">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                  <span className="w-4 h-4 rounded-full bg-[#25918C] text-white inline-flex items-center justify-center shrink-0">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                  {tr(language, 'Paid Amount:', 'చెల్లించిన మొత్తం:')}
                </span>
                <span className="font-mono text-base font-bold tabular-nums">
                  {fmtRs(bill.amountPaid)}
                </span>
              </div>

              <div
                className={`rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 text-white ${
                  isDue
                    ? 'bg-gradient-to-r from-[#E87255] to-[#D85A40]'
                    : 'bg-gradient-to-r from-[#168A47] to-[#15803D]'
                }`}
              >
                <span className="text-sm font-extrabold">
                  {tr(language, 'Balance Due:', 'బాకీ మొత్తం:')}
                </span>
                <span className="font-mono text-base font-extrabold tabular-nums">
                  {isDue
                    ? `${tr(language, 'DUE', 'బాకీ')} ${fmtRs(bill.pendingBalance)}`
                    : tr(language, 'PAID', 'చెల్లించబడింది')}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Deep Navy Geometric Footer with Overlapping White Verification Barcode Pill */}
      <div className="relative bg-[#133457] text-white pt-9 pb-5 px-6">
        <div aria-hidden="true" className="absolute top-0 inset-x-0 h-[5px] flex">
          <div className="flex-1 bg-[#133457]" />
          <div className="w-1/4 bg-[#25918C]" />
          <div className="w-1/4 bg-[#DF6448]" />
          <div className="w-1/5 bg-[#EB9B45]" />
        </div>

        {!hideBarcodeMatter && (
          <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-white rounded-xl border border-[#E5DDD3] px-4 py-1.5 flex flex-col items-center">
            <img
              src={barcodeDataUrl}
              alt={`${tr(language, 'Verification Barcode', 'తనిఖీ బార్‌కోడ్')} ${verificationCode}`}
              className="h-10 w-auto object-contain"
              loading="eager"
              decoding="async"
            />
            <span className="text-[9px] font-mono font-semibold text-[#1E2F42] tracking-wider -mt-0.5">
              {verificationCode}
            </span>
          </div>
        )}

        <div className="mt-3 flex items-center justify-center gap-5">
          <svg viewBox="0 0 36 32" className="w-7 h-6 shrink-0" aria-hidden="true">
            <polygon points="0,30 18,2 34,30" fill="#DF6448" />
            <polygon points="10,30 22,10 34,30" fill="#EB9B45" />
            <polygon points="0,30 10,16 18,30" fill="#25918C" />
          </svg>

          <div className="border-y border-[#EB9B45]/75 py-1.5 px-5 text-center">
            <span className="text-sm font-extrabold uppercase tracking-[0.12em] text-white">
              {footerText}
            </span>
          </div>

          <svg viewBox="0 0 42 30" className="w-8 h-6 shrink-0" aria-hidden="true">
            <rect x="2" y="20" width="12" height="8" rx="1" fill="#DF6448" />
            <rect x="16" y="20" width="12" height="8" rx="1" fill="#25918C" />
            <rect x="30" y="20" width="10" height="8" rx="1" fill="#EB9B45" />
            <rect x="10" y="10" width="14" height="8" rx="1" fill="#EB9B45" />
            <rect x="26" y="10" width="14" height="8" rx="1" fill="#DF6448" />
            <rect x="20" y="1" width="14" height="7" rx="1" fill="#25918C" />
          </svg>
        </div>
      </div>
    </div>
  );
};

export const A4InvoicePreview: React.FC<{
  bill: Bill;
  items: BillItem[];
  business: Business;
  settings?: BusinessSettings | null;
  products?: Product[];
  qrDataUrl?: string;
  upiId?: string;
  upiPayUri?: string;
  phonePeUri?: string;
  language?: Language;
  hideBarcodeMatter?: boolean;
}> = ({
  bill,
  items,
  business,
  settings,
  products = [],
  qrDataUrl,
  upiId: _upiId,
  upiPayUri,
  phonePeUri,
  language = 'en',
  hideBarcodeMatter = false,
}) => {
  const isDue = bill.pendingBalance > 0 && bill.billStatus === 'active';
  const verificationCode = useMemo(() => getBillVerificationBarcode(bill), [bill]);
  const barcodeDataUrl = useMemo(() => generateCode128SvgDataUrl(verificationCode), [verificationCode]);
  const bizName = translateBusinessName(business.name, language);
  const bizProp = translateProprietor(business.proprietor, language);
  const bizAddress = translateAddress(business.address, language);
  const custName = translateCustomerName(bill.customerName, language);
  const payMethod = translatePaymentMethod(bill.paymentMethod, language);

  return (
    <>
      {/* Normal clean on-screen bill viewing (hidden during print) */}
      <div className="no-print relative w-full max-w-[780px] bg-white text-[#0A2240] rounded-xl border border-[#E5DDD3] shadow-sm overflow-hidden">
        <div className="bg-[#0A2240] text-white px-4 py-4 sm:px-6 sm:py-5 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            {settings?.showLogo !== false && (
              <img
                src={resolveBusinessLogoUrl(business.logoUrl, language)}
                alt={bizName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl object-contain bg-white p-1 shrink-0"
                loading="lazy"
                decoding="async"
              />
            )}
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold tracking-tight break-words">{bizName}</h2>
              <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5 break-words">
                {[
                  bizProp ? `${tr(language, 'Prop:', 'యజమాని:')} ${bizProp}` : '',
                  business.phone ? `${tr(language, 'Ph:', 'ఫోన్:')} ${business.phone}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {bizAddress && <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5 break-words">{bizAddress}</p>}
            </div>
          </div>
          <div className="text-left sm:text-right">
            <div className="text-xs sm:text-sm font-bold tracking-wider uppercase text-sky-300">
              {tr(language, 'Invoice', 'ఇన్వాయిస్')}
            </div>
            <div className="font-mono text-sm sm:text-base font-bold mt-0.5">{bill.billNumber}</div>
            <div className="text-[11px] sm:text-xs text-slate-300 mt-0.5">
              {formatAppDate(formatTimestamp(bill.createdAt), language, true)}
            </div>
          </div>
        </div>

        <div className="relative p-3.5 sm:p-6">
          <InvoiceWatermarkOverlay
            proprietor={business.proprietor}
            phone={business.phone}
            language={language}
            variant="a4"
          />
          <div className="relative z-10 space-y-4 sm:space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-5 pb-3.5 sm:pb-4 border-b border-[#E5DDD3]">
              <div>
                <div className="text-xs font-semibold text-[#6D665E]">{tr(language, 'Billed To', 'బిల్ చేయబడినవారు')}</div>
                <div className="text-sm font-bold text-[#0A2240] mt-1">{custName}</div>
                {bill.customerMobile && (
                  <div className="text-xs text-[#6D665E] mt-0.5">
                    {tr(language, 'Mobile:', 'మొబైల్:')} {bill.customerMobile}
                  </div>
                )}
                {bill.customerAddress && <div className="text-xs text-[#6D665E] mt-0.5 break-words">{bill.customerAddress}</div>}
              </div>
              <div className="sm:text-right">
                <div className="text-xs font-semibold text-[#6D665E]">{tr(language, 'Payment Summary', 'చెల్లింపు సారాంశం')}</div>
                <div className={`text-sm font-bold mt-1 ${isDue ? 'text-[#9A4307]' : 'text-[#15803D]'}`}>
                  {isDue
                    ? `${tr(language, 'DUE', 'బాకీ')} ${formatCurrency(bill.pendingBalance)}`
                    : tr(language, 'AMOUNT PAID', 'పూర్తిగా చెల్లించబడింది')}{' '}
                  · {payMethod}
                </div>
                <div className="text-xs text-[#6D665E] mt-0.5">
                  {tr(language, 'Billed by:', 'బిల్ చేసినవారు:')} {translatePersonName(bill.createdByName, language)}
                </div>
              </div>
            </div>

            {/* Mobile Stacked Item List */}
            <div className="sm:hidden space-y-2.5">
              {items.map((item, idx) => {
                const matchedProd = products.find((p) => p.id === item.productId);
                const imgSrc = item.imageUrl || resolveProductImage(matchedProd, item.productName);
                const itemName = translateCartProductName(item.productName, item.productId, products, language);
                const varLabel = translateVariantLabel(item.variantLabel, language);
                return (
                  <div key={item.id || idx} className="p-2.5 rounded-xl border border-[#E5DDD3] bg-[#FAF8F5] flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={imgSrc}
                        alt={itemName}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          const fallback = getDefaultProductImage(item.productName);
                          if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
                        }}
                        className="w-10 h-10 rounded-lg object-cover border border-[#E5DDD3] bg-white shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#0A2240] truncate">
                          {idx + 1}. {itemName}
                          {varLabel ? <span className="text-[#6D665E]"> ({varLabel})</span> : null}
                        </div>
                        <div className="text-[11px] font-mono text-[#6D665E] mt-0.5">
                          {item.quantity} × ₹{item.unitPrice.toFixed(2)}
                          {item.discount > 0 ? ` · -₹${item.discount.toFixed(2)}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-xs font-mono font-bold text-[#0A2240] tabular-nums shrink-0">
                      ₹{item.lineTotal.toFixed(2)}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Invoice Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-[#E5DDD3] text-xs text-[#6D665E]">
                    <th className="py-2.5 text-left font-semibold">#</th>
                    <th className="py-2.5 text-left font-semibold">{tr(language, 'Item & Photo', 'వస్తువు & చిత్రం')}</th>
                    <th className="py-2.5 text-right font-semibold">{tr(language, 'Qty', 'పరిమాణం')}</th>
                    <th className="py-2.5 text-right font-semibold">{tr(language, 'Rate', 'ధర')}</th>
                    <th className="py-2.5 text-right font-semibold">{tr(language, 'Disc', 'తగ్గింపు')}</th>
                    <th className="py-2.5 text-right font-semibold">{tr(language, 'Total', 'మొత్తం')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEAE2] font-mono text-xs">
                  {items.map((item, idx) => {
                    const matchedProd = products.find((p) => p.id === item.productId);
                    const imgSrc = item.imageUrl || resolveProductImage(matchedProd, item.productName);
                    const itemName = translateCartProductName(item.productName, item.productId, products, language);
                    const varLabel = translateVariantLabel(item.variantLabel, language);
                    return (
                      <tr key={item.id || idx}>
                        <td className="py-2.5 text-[#6D665E]">{idx + 1}</td>
                        <td className="py-2.5 font-sans font-medium text-[#0A2240]">
                          <div className="flex items-center gap-2.5">
                            <img
                              loading="lazy"
                              decoding="async"
                              src={imgSrc}
                              alt={itemName}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                const fallback = getDefaultProductImage(item.productName);
                                if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
                              }}
                              className="w-10 h-10 rounded-lg object-cover border border-[#E5DDD3] bg-[#FAF8F5] shrink-0"
                            />
                            <div>
                              <div>
                                {itemName}
                                {varLabel ? <span className="text-[#6D665E]"> ({varLabel})</span> : null}
                              </div>
                              {!hideBarcodeMatter && item.productCode && (
                                <div className="text-[10px] font-mono text-[#8A8279]">{item.productCode}</div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 text-right tabular-nums">{item.quantity}</td>
                        <td className="py-2.5 text-right tabular-nums">{item.unitPrice.toFixed(2)}</td>
                        <td className="py-2.5 text-right tabular-nums">{item.discount.toFixed(2)}</td>
                        <td className="py-2.5 text-right font-semibold tabular-nums">{item.lineTotal.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Conditional Payment QR Scanner if Due > 0, else AMOUNT PAID */}
            <div className="flex flex-wrap items-start justify-between gap-6 pt-4 border-t border-[#E5DDD3]">
              <div className="flex-1 min-w-[240px]">
                {isDue ? (
                  <div className="p-3.5 rounded-xl border border-[#F0D9B5] bg-[#FDF3DF] space-y-3">
                    <div className="flex items-center gap-3">
                      {qrDataUrl && settings?.showQrCode !== false && (
                        <img
                          src={qrDataUrl}
                          alt={tr(language, 'UPI Payment QR', 'యూపీఐ చెల్లింపు క్యూఆర్')}
                          className="w-24 h-24 object-contain bg-white rounded-lg p-1 border border-[#F0D9B5]"
                          loading="lazy"
                          decoding="async"
                        />
                      )}
                      <div className="text-xs">
                        <div className="font-bold text-[#7C3405]">
                          {tr(language, 'Due Balance:', 'బాకీ మొత్తం:')} {formatCurrency(bill.pendingBalance)}
                        </div>
                        <div className="text-[#9A4307] mt-0.5">
                          {tr(language, 'Scan QR with PhonePe / GPay / Any UPI', 'ఫోన్‌పే / జీపే / ఏదైనా యూపీఐతో క్యూఆర్ స్కాన్ చేయండి')}
                        </div>
                      </div>
                    </div>
                    {upiPayUri && (
                      <div className="no-print flex flex-wrap gap-2">
                        <a
                          href={phonePeUri || upiPayUri}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#5F259F] text-white text-xs font-semibold hover:opacity-90"
                        >
                          {tr(language, 'Pay via PhonePe', 'ఫోన్‌పే ద్వారా చెల్లించండి')}
                        </a>
                        <a
                          href={upiPayUri}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A2240] text-white text-xs font-semibold hover:bg-[#13325B]"
                        >
                          {tr(language, 'Pay Any UPI App', 'ఏదైనా యూపీఐ యాప్')}
                        </a>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-3 p-4 rounded-xl border border-[#C5E8D1] bg-[#E7F6EC]">
                    <CheckCircle2 className="w-8 h-8 text-[#15803D] shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-emerald-800">
                        {tr(language, 'AMOUNT PAID', 'పూర్తిగా చెల్లించబడింది')}
                      </div>
                      <div className="text-xs text-[#15803D] font-mono">
                        {formatCurrency(bill.amountPaid)} · {payMethod}
                      </div>
                      <div className="text-[11px] text-[#15803D] mt-0.5">
                        {tr(language, 'Settled in full · No due remaining', 'పూర్తిగా చెల్లించబడింది · బాకీ లేదు')}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="w-full sm:w-64 space-y-2 text-xs font-mono">
                <div className="flex justify-between text-[#6D665E]">
                  <span className="font-sans">{tr(language, 'Subtotal', 'ఉప మొత్తం')}</span>
                  <span className="tabular-nums">{formatCurrency(bill.subtotal)}</span>
                </div>
                {bill.discountAmount > 0 && (
                  <div className="flex justify-between text-[#15803D]">
                    <span className="font-sans">{tr(language, 'Discount', 'తగ్గింపు')}</span>
                    <span className="tabular-nums">-{formatCurrency(bill.discountAmount)}</span>
                  </div>
                )}
                {(bill.labourCharge || 0) > 0 && (
                  <div className="flex justify-between text-[#2D3138]">
                    <span className="font-sans">
                      {(bill.labourRatePerPiece || 0) > 0
                        ? tr(
                            language,
                            `Labour Charges (₹${Number(bill.labourRatePerPiece).toFixed(2)}/pc)`,
                            `లేబర్ ఛార్జీలు (₹${Number(bill.labourRatePerPiece).toFixed(2)}/పీస్)`
                          )
                        : tr(language, 'Labour Charges', 'లేబర్ ఛార్జీలు')}
                    </span>
                    <span className="tabular-nums">+{formatCurrency(bill.labourCharge || 0)}</span>
                  </div>
                )}
                {(bill.autoCharge || 0) > 0 && (
                  <div className="flex justify-between text-[#2D3138]">
                    <span className="font-sans">{tr(language, 'Auto Charges', 'ఆటో ఛార్జీలు')}</span>
                    <span className="tabular-nums">+{formatCurrency(bill.autoCharge || 0)}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-bold text-[#0A2240] pt-2 border-t border-[#E5DDD3]">
                  <span className="font-sans">{tr(language, 'Grand Total', 'మొత్తం విలువ')}</span>
                  <span className="tabular-nums">{formatCurrency(bill.grandTotal)}</span>
                </div>
                <div className="flex justify-between text-[#15803D] font-semibold">
                  <span className="font-sans">{tr(language, 'Amount Paid', 'చెల్లించిన మొత్తం')}</span>
                  <span className="tabular-nums">{formatCurrency(bill.amountPaid)}</span>
                </div>
                <div className={`flex justify-between font-semibold ${isDue ? 'text-[#C23B2B]' : 'text-[#6D665E]'}`}>
                  <span className="font-sans">{tr(language, 'Balance Due', 'బాకీ మొత్తం')}</span>
                  <span className="tabular-nums">{formatCurrency(bill.pendingBalance)}</span>
                </div>
              </div>
            </div>

            {/* Scannable Code128 Bill Verification Barcode */}
            <div className="pt-4 border-t border-[#E5DDD3] flex flex-col items-center gap-1.5">
              {!hideBarcodeMatter && (
                <img
                  src={barcodeDataUrl}
                  alt={`${tr(language, 'Verification Barcode', 'తనిఖీ బార్‌కోడ్')} ${verificationCode}`}
                  className="h-14 w-auto object-contain"
                  loading="lazy"
                  decoding="async"
                />
              )}
              <div className="text-[11px] text-[#6D665E]">
                {!hideBarcodeMatter && (
                  <>
                    {tr(language, 'Verify Code:', 'తనిఖీ కోడ్:')}{' '}
                    <span className="font-mono font-semibold text-[#2D3138]">{verificationCode}</span> ·{' '}
                  </>
                )}
                {translateFooterMessage(settings?.footerMessage, language)}
              </div>
              <div className="text-[10px] text-[#8A8279]">
                {getCopyrightNoticeLocalized(business.name, language)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Print-only Geometric A4 Design — shown ONLY when printing */}
      <A4GeometricPrintSheet
        bill={bill}
        items={items}
        business={business}
        settings={settings}
        products={products}
        qrDataUrl={qrDataUrl}
        language={language}
        hideBarcodeMatter={hideBarcodeMatter}
      />
    </>
  );
};

export const ThermalReceiptPreview: React.FC<{
  bill: Bill;
  items: BillItem[];
  business: Business;
  settings?: BusinessSettings | null;
  paperWidth: '58mm' | '80mm';
  qrDataUrl?: string;
  products?: Product[];
  language?: Language;
  hideBarcodeMatter?: boolean;
}> = ({
  bill,
  items,
  business,
  settings,
  paperWidth,
  qrDataUrl,
  products = [],
  language = 'en',
  hideBarcodeMatter = false,
}) => {
  const widthClass = paperWidth === '58mm' ? 'w-[240px]' : 'w-[320px]';
  const fontSizeClass =
    settings?.fontSize === 'sm' ? 'text-[10px]' : settings?.fontSize === 'lg' ? 'text-[13px]' : 'text-[11px]';
  const isDue = bill.pendingBalance > 0 && bill.billStatus === 'active';
  const verificationCode = useMemo(() => getBillVerificationBarcode(bill), [bill]);
  const barcodeDataUrl = useMemo(() => generateCode128SvgDataUrl(verificationCode), [verificationCode]);
  const bizName = translateBusinessName(business.name, language);
  const bizAddress = translateAddress(business.address, language);
  const custName = translateCustomerName(bill.customerName, language);
  const payMethod = translatePaymentMethod(bill.paymentMethod, language);

  const thermalHeaderLogoUrl = resolveBusinessLogoUrl(business.logoUrl, language);

  return (
    <div
      className={`print-only-container relative overflow-hidden ${widthClass} max-w-full mx-auto bg-white text-black font-mono ${fontSizeClass} p-4 rounded border border-[#DFD7CC] shadow-sm leading-snug`}
    >
      <InvoiceWatermarkOverlay
        proprietor={business.proprietor}
        phone={business.phone}
        language={language}
        variant={paperWidth === '58mm' ? 'thermal-58' : 'thermal-80'}
      />
      <div className="relative z-10">
      <div className="text-center space-y-1 pb-2 border-b border-dashed border-slate-400">
        {(settings?.showThermalLogo ?? settings?.showLogo) !== false && (
          <img
            src={thermalHeaderLogoUrl}
            alt={bizName}
            referrerPolicy="no-referrer"
            className="w-16 h-16 mx-auto bg-transparent object-contain rounded-lg"
            loading="lazy"
            decoding="async"
          />
        )}
        <div className="font-bold text-xs uppercase">{bizName}</div>
        {bizAddress && <div className="text-[10px]">{bizAddress}</div>}
        {business.phone && (
          <div>
            {tr(language, 'Ph:', 'ఫోన్:')} {business.phone}
          </div>
        )}
      </div>

      <div className="py-2 space-y-0.5 border-b border-dashed border-slate-400">
        <div className="flex justify-between">
          <span>{tr(language, 'Bill:', 'బిల్:')}</span>
          <span className="font-bold">{bill.billNumber}</span>
        </div>
        <div className="flex justify-between">
          <span>{tr(language, 'Date:', 'తేదీ:')}</span>
          <span>{formatAppDate(formatTimestamp(bill.createdAt), language, true)}</span>
        </div>
        <div>
          {tr(language, 'Cust:', 'కస్టమర్:')} {custName}
        </div>
        {bill.customerMobile && (
          <div>
            {tr(language, 'Mob :', 'మొబైల్:')} {bill.customerMobile}
          </div>
        )}
      </div>

      <div className="py-2 space-y-1.5 border-b border-dashed border-slate-400">
        {items.map((item, idx) => {
          const itemName = translateCartProductName(item.productName, item.productId, products, language);
          const varLabel = translateVariantLabel(item.variantLabel, language);
          return (
            <div key={item.id || idx}>
              <div className="font-semibold break-words">
                {itemName}
                {varLabel ? ` (${varLabel})` : ''}
              </div>
              <div className="flex justify-between tabular-nums">
                <span>
                  {item.quantity} × {item.unitPrice.toFixed(2)}
                </span>
                <span>{item.lineTotal.toFixed(2)}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="py-2 space-y-0.5 border-b border-dashed border-slate-400 tabular-nums">
        <div className="flex justify-between">
          <span>{tr(language, 'Subtotal', 'ఉప మొత్తం')}</span>
          <span>{bill.subtotal.toFixed(2)}</span>
        </div>
        {bill.discountAmount > 0 && (
          <div className="flex justify-between">
            <span>{tr(language, 'Discount', 'తగ్గింపు')}</span>
            <span>-{bill.discountAmount.toFixed(2)}</span>
          </div>
        )}
        {(bill.labourCharge || 0) > 0 && (
          <div className="flex justify-between">
            <span>{tr(language, 'Labour Charges', 'లేబర్ ఛార్జీలు')}</span>
            <span>+{Number(bill.labourCharge || 0).toFixed(2)}</span>
          </div>
        )}
        {(bill.autoCharge || 0) > 0 && (
          <div className="flex justify-between">
            <span>{tr(language, 'Auto Charges', 'ఆటో ఛార్జీలు')}</span>
            <span>+{Number(bill.autoCharge || 0).toFixed(2)}</span>
          </div>
        )}
        <div className="flex justify-between font-bold text-sm pt-1 border-t border-dotted border-slate-400">
          <span>{tr(language, 'GRAND TOTAL', 'మొత్తం విలువ')}</span>
          <span>₹{bill.grandTotal.toFixed(2)}</span>
        </div>
        <div className="flex justify-between pt-1">
          <span>
            {tr(language, 'Paid', 'చెల్లించినది')} ({payMethod})
          </span>
          <span>₹{bill.amountPaid.toFixed(2)}</span>
        </div>
        <div className="flex justify-between font-semibold">
          <span>{tr(language, 'Balance', 'బాకీ')}</span>
          <span>₹{bill.pendingBalance.toFixed(2)}</span>
        </div>
      </div>

      {isDue && qrDataUrl && settings?.showQrCode !== false ? (
        <div className="py-3 text-center border-b border-dashed border-slate-400">
          <img src={qrDataUrl} alt={tr(language, 'UPI QR', 'యూపీఐ క్యూఆర్')} className="w-28 h-28 mx-auto object-contain"  loading="lazy" decoding="async" />
          <div className="text-[10px] font-bold mt-1">
            {tr(language, 'Scan to Pay Due:', 'బాకీ చెల్లించడానికి స్కాన్ చేయండి:')} ₹{bill.pendingBalance.toFixed(2)}
          </div>
        </div>
      ) : (
        <div className="py-2.5 text-center border-b border-dashed border-slate-400 font-bold text-xs">
          {tr(language, '*** AMOUNT PAID ***', '*** పూర్తిగా చెల్లించబడింది ***')}
        </div>
      )}

      {!hideBarcodeMatter && (
        <div className="py-2 text-center border-b border-dashed border-slate-400">
          <img
            src={barcodeDataUrl}
            alt={`${tr(language, 'Verification Barcode', 'తనిఖీ బార్‌కోడ్')} ${verificationCode}`}
            className="h-11 mx-auto object-contain"
            loading="lazy"
            decoding="async"
          />
        </div>
      )}

      <div className="pt-2 text-center text-[10px]">
        {translateFooterMessage(settings?.footerMessage, language)}
      </div>
      </div>
    </div>
  );
};

