import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatTimestamp } from './firebase';
import {
  translateAddress,
  translateBusinessName,
  translateCustomerName,
  translateProprietor,
} from './i18n';
import { resolveWatermarkLogoUrl } from './seedData';
import { loadFadedWatermarkDataUrl } from './upiAndExport';
import { Bill, Business, BusinessSettings, Customer, PaymentRecord } from '../types/billing';

const NAVY: [number, number, number] = [11, 31, 68];
const BRONZE: [number, number, number] = [154, 67, 7];
const SLATE_DARK: [number, number, number] = [15, 23, 42];
const SLATE_MUTED: [number, number, number] = [100, 116, 139];
const CREAM_BG: [number, number, number] = [250, 248, 245];
const BORDER_LIGHT: [number, number, number] = [229, 221, 211];
const EMERALD: [number, number, number] = [21, 128, 61];
const AMBER_TEXT: [number, number, number] = [180, 83, 9];
const RED_TEXT: [number, number, number] = [194, 59, 43];

/**
 * Built-in jsPDF Helvetica font does not render the Indian Rupee (₹) or some Unicode punctuation reliably.
 * Normalizes text to crisp ASCII-safe strings for consistent cross-browser PDF typography.
 */
export function sanitizePdfText(input?: string | null): string {
  if (!input) return '';
  return String(input)
    .replace(/₹/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[•·]/g, '|')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/½/g, ' 1/2')
    .replace(/¼/g, ' 1/4')
    .replace(/¾/g, ' 3/4')
    .replace(/⅛/g, ' 1/8')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatPdfRs(amount: number): string {
  const num = Number(amount || 0);
  const abs = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-Rs. ${abs}` : `Rs. ${abs}`;
}

export function formatPdfAmount(amount: number): string {
  const num = Number(amount || 0);
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatPdfDate(ts: unknown): string {
  const dt = formatTimestamp(ts);
  if (!dt || Number.isNaN(dt.getTime())) return '-';
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatPdfDateTime(dt: Date): string {
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getPdfFilenameDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function slugifyFilenamePart(raw: string): string {
  const clean = sanitizePdfText(raw)
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean.slice(0, 36) || 'Report';
}

async function drawWatermark(doc: jsPDF, business: Business): Promise<void> {
  const wmLogoUrl = await loadFadedWatermarkDataUrl(
    resolveWatermarkLogoUrl(business.logoUrl, 'en'),
    false,
    0.075
  );
  if (!wmLogoUrl) return;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const size = Math.min(pageW, pageH) * 0.45;
  doc.addImage(wmLogoUrl, 'PNG', (pageW - size) / 2, (pageH - size) / 2 + 10, size, size);
}

function drawBrandedHeader(
  doc: jsPDF,
  params: {
    business: Business;
    reportTitle: string;
    subtitle?: string;
    rightMetaLines?: string[];
  }
): number {
  const { business, reportTitle, subtitle, rightMetaLines = [] } = params;
  const pageW = doc.internal.pageSize.getWidth();
  const headerH = 34;

  // Navy header banner
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageW, headerH, 'F');

  // Warm bronze accent rule below banner
  doc.setFillColor(...BRONZE);
  doc.rect(0, headerH, pageW, 1.4, 'F');

  // Left: Business identity
  const bizName = sanitizePdfText(translateBusinessName(business.name, 'en'));
  const proprietor = sanitizePdfText(translateProprietor(business.proprietor, 'en'));
  const address = sanitizePdfText(translateAddress(business.address, 'en'));

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(bizName, 14, 13, { maxWidth: pageW * 0.56 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  const contactParts = [
    proprietor ? `Prop: ${proprietor}` : '',
    business.phone ? `Ph: ${sanitizePdfText(business.phone)}` : '',
    business.gstin ? `GSTIN: ${sanitizePdfText(business.gstin)}` : '',
  ].filter(Boolean);
  if (contactParts.length > 0) {
    doc.text(contactParts.join('  |  '), 14, 21, { maxWidth: pageW * 0.62 });
  }
  if (address) {
    doc.setFontSize(8);
    doc.setTextColor(203, 213, 225);
    doc.text(address, 14, 28, { maxWidth: pageW * 0.62 });
  }

  // Right: Report title & metadata
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text(sanitizePdfText(reportTitle), pageW - 14, 13, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(253, 230, 138);
  if (subtitle) {
    doc.text(sanitizePdfText(subtitle), pageW - 14, 20, { align: 'right' });
  }

  doc.setTextColor(226, 232, 240);
  doc.setFontSize(8);
  rightMetaLines.slice(0, 2).forEach((line, idx) => {
    doc.text(sanitizePdfText(line), pageW - 14, 25.5 + idx * 4.5, { align: 'right' });
  });

  return headerH + 6;
}

interface KpiCardSpec {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'navy' | 'emerald' | 'amber' | 'neutral';
}

function drawKpiRow(doc: jsPDF, startY: number, cards: KpiCardSpec[]): number {
  const pageW = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const gap = 3.5;
  const count = cards.length;
  const cardW = (pageW - marginX * 2 - gap * (count - 1)) / count;
  const cardH = 19;

  cards.forEach((card, idx) => {
    const x = marginX + idx * (cardW + gap);
    const bg: [number, number, number] =
      card.tone === 'amber'
        ? [253, 243, 223]
        : card.tone === 'emerald'
          ? [231, 246, 236]
          : CREAM_BG;
    const border: [number, number, number] =
      card.tone === 'amber'
        ? [240, 217, 181]
        : card.tone === 'emerald'
          ? [197, 232, 209]
          : BORDER_LIGHT;
    const valueColor: [number, number, number] =
      card.tone === 'amber'
        ? AMBER_TEXT
        : card.tone === 'emerald'
          ? EMERALD
          : NAVY;

    doc.setFillColor(...bg);
    doc.setDrawColor(...border);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, startY, cardW, cardH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(sanitizePdfText(card.label).toUpperCase(), x + 3.2, startY + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...valueColor);
    doc.text(sanitizePdfText(card.value), x + 3.2, startY + 11.8, { maxWidth: cardW - 6 });

    if (card.subtext) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...SLATE_MUTED);
      doc.text(sanitizePdfText(card.subtext), x + 3.2, startY + 16.5, { maxWidth: cardW - 6 });
    }
  });

  return startY + cardH + 6;
}

function stampReportFooters(doc: jsPDF, business: Business, note?: string): void {
  const totalPages = doc.getNumberOfPages();
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const bizName = sanitizePdfText(translateBusinessName(business.name, 'en'));
  const footerNote = sanitizePdfText(note || 'Computer-generated accounting statement');

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...BORDER_LIGHT);
    doc.setLineWidth(0.3);
    doc.line(14, pageH - 13, pageW - 14, pageH - 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(`${bizName}  |  ${footerNote}`, 14, pageH - 8.2, { maxWidth: pageW - 60 });
    doc.setFont('helvetica', 'bold');
    doc.text(`Page ${i} of ${totalPages}`, pageW - 14, pageH - 8.2, { align: 'right' });
  }
}

interface LedgerLine {
  timestampMs: number;
  dateStr: string;
  ref: string;
  particulars: string;
  debit: number;
  credit: number;
  orderPriority: number; // 0 = debit/invoice, 1 = payment credit, 2 = refund
}

/**
 * Generates an executive Customer Ledger Statement PDF (Portrait A4)
 * combining chronological invoices (Debit), payments/settlements (Credit),
 * running balance, and an invoice-wise breakdown.
 */
export async function generateCustomerLedgerPdf(params: {
  customer: Customer;
  bills: Bill[];
  payments: PaymentRecord[];
  business: Business;
  settings?: BusinessSettings | null;
}): Promise<jsPDF> {
  const { customer, bills, payments, business, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  await drawWatermark(doc, business);

  const now = new Date();
  let y = drawBrandedHeader(doc, {
    business,
    reportTitle: 'CUSTOMER LEDGER STATEMENT',
    subtitle: `Account Statement`,
    rightMetaLines: [`Generated: ${formatPdfDateTime(now)}`],
  });

  // Match bills & payments belonging to this customer
  const customerNameLower = customer.name.trim().toLowerCase();
  const matchedBills = bills
    .filter(
      (b) =>
        b.customerId === customer.id ||
        b.customerName.trim().toLowerCase() === customerNameLower
    )
    .sort((a, b) => formatTimestamp(a.createdAt).getTime() - formatTimestamp(b.createdAt).getTime());

  const activeBills = matchedBills.filter((b) => b.billStatus === 'active');
  const billIdSet = new Set(matchedBills.map((b) => b.id));

  const matchedPayments = payments
    .filter(
      (p) =>
        p.customerId === customer.id ||
        billIdSet.has(p.billId) ||
        p.customerName.trim().toLowerCase() === customerNameLower
    )
    .sort((a, b) => formatTimestamp(a.createdAt).getTime() - formatTimestamp(b.createdAt).getTime());

  // Build chronological ledger lines
  const lines: LedgerLine[] = [];
  const recordedPayByBill = new Map<string, number>();

  for (const p of matchedPayments) {
    if (p.type === 'payment' && p.status !== 'refunded') {
      recordedPayByBill.set(p.billId, (recordedPayByBill.get(p.billId) || 0) + Number(p.amount || 0));
    }
  }

  for (const b of activeBills) {
    const dt = formatTimestamp(b.createdAt);
    const tsMs = dt.getTime();
    const summaryPart = b.itemsSummary ? ` - ${sanitizePdfText(b.itemsSummary).slice(0, 42)}` : '';
    lines.push({
      timestampMs: tsMs,
      dateStr: formatPdfDate(b.createdAt),
      ref: sanitizePdfText(b.billNumber),
      particulars: `Tax Invoice (${b.itemCount || 1} item${(b.itemCount || 1) === 1 ? '' : 's'})${summaryPart}`,
      debit: Number(b.grandTotal || 0),
      credit: 0,
      orderPriority: 0,
    });

    // If bill records paid amount not represented in payments collection, add synthesized initial receipt so balance reconciles cleanly
    const recordedForBill = recordedPayByBill.get(b.id) || 0;
    const unloggedPaid = Number(b.amountPaid || 0) - recordedForBill;
    if (unloggedPaid > 0.01) {
      lines.push({
        timestampMs: tsMs,
        dateStr: formatPdfDate(b.createdAt),
        ref: sanitizePdfText(b.billNumber),
        particulars: `Payment Received (${sanitizePdfText(b.paymentMethod || 'Cash')})`,
        debit: 0,
        credit: unloggedPaid,
        orderPriority: 1,
      });
    }
  }

  for (const p of matchedPayments) {
    const dt = formatTimestamp(p.createdAt);
    const tsMs = dt.getTime();
    const refText = p.referenceId ? ` | Ref: ${sanitizePdfText(p.referenceId)}` : '';
    const noteText = p.notes ? ` (${sanitizePdfText(p.notes).slice(0, 28)})` : '';
    if (p.type === 'refund') {
      lines.push({
        timestampMs: tsMs,
        dateStr: formatPdfDate(p.createdAt),
        ref: sanitizePdfText(p.billNumber || 'REFUND'),
        particulars: `Refund Issued - ${sanitizePdfText(p.method)}${refText}`,
        debit: Number(p.amount || 0),
        credit: 0,
        orderPriority: 2,
      });
    } else if (p.status !== 'refunded') {
      lines.push({
        timestampMs: tsMs,
        dateStr: formatPdfDate(p.createdAt),
        ref: sanitizePdfText(p.billNumber || 'RECEIPT'),
        particulars: `Payment Received - ${sanitizePdfText(p.method)}${refText}${noteText}`,
        debit: 0,
        credit: Number(p.amount || 0),
        orderPriority: 1,
      });
    }
  }

  lines.sort((a, b) => a.timestampMs - b.timestampMs || a.orderPriority - b.orderPriority);

  const totalDebit = lines.reduce((sum, l) => sum + l.debit, 0);
  const totalCredit = lines.reduce((sum, l) => sum + l.credit, 0);
  const closingBalance =
    activeBills.length > 0
      ? Math.max(0, totalDebit - totalCredit)
      : Number(customer.outstandingBalance || 0);
  const totalBilled =
    activeBills.length > 0
      ? activeBills.reduce((s, b) => s + Number(b.grandTotal || 0), 0)
      : Number(customer.totalPurchases || 0);
  const totalPaid =
    activeBills.length > 0
      ? activeBills.reduce((s, b) => s + Number(b.amountPaid || 0), 0)
      : Math.max(0, totalBilled - closingBalance);

  // Customer info box
  const infoBoxH = 24;
  doc.setFillColor(...CREAM_BG);
  doc.setDrawColor(...BORDER_LIGHT);
  doc.setLineWidth(0.3);
  doc.roundedRect(14, y, pageW - 28, infoBoxH, 2, 2, 'FD');

  // Navy accent bar on left of card
  doc.setFillColor(...NAVY);
  doc.rect(14, y, 2.2, infoBoxH, 'F');

  const custName = sanitizePdfText(translateCustomerName(customer.name, 'en'));
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...SLATE_MUTED);
  doc.text('ACCOUNT HOLDER', 19, y + 5.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...NAVY);
  doc.text(custName, 19, y + 11.2, { maxWidth: 110 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_DARK);
  const custMeta1 = [
    customer.mobile ? `Mobile: ${sanitizePdfText(customer.mobile)}` : '',
    customer.email ? `Email: ${sanitizePdfText(customer.email)}` : '',
  ]
    .filter(Boolean)
    .join('   |   ');
  if (custMeta1) {
    doc.text(custMeta1, 19, y + 16.5, { maxWidth: 120 });
  }
  if (customer.address) {
    doc.setTextColor(...SLATE_MUTED);
    doc.setFontSize(8);
    doc.text(`Address: ${sanitizePdfText(customer.address)}`, 19, y + 21.2, { maxWidth: 125 });
  }

  // Right status pill inside customer card
  const isDue = closingBalance > 0.01;
  const badgeText = isDue ? 'BALANCE DUE' : 'ACCOUNT SETTLED';
  const badgeBg: [number, number, number] = isDue ? [253, 243, 223] : [231, 246, 236];
  const badgeFg: [number, number, number] = isDue ? AMBER_TEXT : EMERALD;
  doc.setFillColor(...badgeBg);
  doc.setDrawColor(...badgeFg);
  doc.setLineWidth(0.3);
  doc.roundedRect(pageW - 56, y + 4.5, 38, 7.5, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...badgeFg);
  doc.text(badgeText, pageW - 37, y + 9.4, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...SLATE_MUTED);
  doc.text(`Statement Date: ${formatPdfDate(now)}`, pageW - 18, y + 17.2, { align: 'right' });
  doc.text(`Total Transactions: ${lines.length}`, pageW - 18, y + 21.5, { align: 'right' });

  y += infoBoxH + 5;

  // KPI summary row
  y = drawKpiRow(doc, y, [
    {
      label: 'Total Billed',
      value: formatPdfRs(totalBilled),
      subtext: `${activeBills.length} active invoice${activeBills.length === 1 ? '' : 's'}`,
      tone: 'navy',
    },
    {
      label: 'Total Paid',
      value: formatPdfRs(totalPaid),
      subtext: 'Payments received',
      tone: 'emerald',
    },
    {
      label: 'Closing Balance',
      value: formatPdfRs(closingBalance),
      subtext: isDue ? 'Pending receivable' : 'No dues pending',
      tone: isDue ? 'amber' : 'emerald',
    },
    {
      label: 'Entries',
      value: String(lines.length),
      subtext: `${matchedPayments.length} payment receipt${matchedPayments.length === 1 ? '' : 's'}`,
      tone: 'neutral',
    },
  ]);

  // Section 1: Chronological Ledger Statement
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...NAVY);
  doc.text('CHRONOLOGICAL LEDGER STATEMENT', 14, y);
  y += 2.5;

  let runningBalance = 0;
  const ledgerBody = lines.map((line) => {
    runningBalance += line.debit - line.credit;
    return [
      line.dateStr,
      line.ref,
      line.particulars,
      line.debit > 0 ? formatPdfAmount(line.debit) : '-',
      line.credit > 0 ? formatPdfAmount(line.credit) : '-',
      formatPdfAmount(runningBalance),
    ];
  });

  if (ledgerBody.length === 0) {
    ledgerBody.push(['-', '-', 'No ledger transactions recorded yet.', '0.00', '0.00', '0.00']);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 18 },
    head: [['Date', 'Ref / Bill #', 'Particulars', 'Debit (Rs.)', 'Credit (Rs.)', 'Balance (Rs.)']],
    body: ledgerBody,
    foot: [
      [
        '',
        '',
        'CLOSING TOTALS',
        formatPdfAmount(totalDebit),
        formatPdfAmount(totalCredit),
        formatPdfAmount(closingBalance),
      ],
    ],
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: 255,
      fontSize: 8,
      fontStyle: 'bold',
      cellPadding: 2.6,
    },
    bodyStyles: {
      fontSize: 8,
      textColor: SLATE_DARK,
      cellPadding: 2.3,
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: NAVY,
      fontSize: 8.5,
      fontStyle: 'bold',
      cellPadding: 2.8,
    },
    alternateRowStyles: {
      fillColor: [252, 251, 249],
    },
    columnStyles: {
      0: { cellWidth: 23 },
      1: { cellWidth: 26, fontStyle: 'bold' },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 25, halign: 'right' },
      4: { cellWidth: 25, halign: 'right', textColor: EMERALD },
      5: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
    },
  });

  // Section 2: Invoice-Wise Breakdown
  if (matchedBills.length > 0) {
    const afterLedgerY =
      (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 40;
    let invStartY = afterLedgerY + 9;
    if (invStartY > doc.internal.pageSize.getHeight() - 48) {
      doc.addPage();
      invStartY = 18;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...NAVY);
    doc.text(`INVOICE-WISE SUMMARY (${matchedBills.length})`, 14, invStartY);

    const invRows = matchedBills.map((b) => [
      sanitizePdfText(b.billNumber),
      formatPdfDate(b.createdAt),
      sanitizePdfText(b.paymentMethod),
      formatPdfAmount(b.subtotal),
      formatPdfAmount(b.totalTax || 0),
      formatPdfAmount(b.grandTotal),
      formatPdfAmount(b.amountPaid),
      formatPdfAmount(b.pendingBalance),
      b.billStatus !== 'active' ? b.billStatus.toUpperCase() : b.paymentStatus.toUpperCase(),
    ]);

    autoTable(doc, {
      startY: invStartY + 2.5,
      margin: { left: 14, right: 14, bottom: 18 },
      head: [
        [
          'Invoice #',
          'Date',
          'Mode',
          'Subtotal',
          'Tax',
          'Total (Rs.)',
          'Paid (Rs.)',
          'Due (Rs.)',
          'Status',
        ],
      ],
      body: invRows,
      theme: 'grid',
      headStyles: {
        fillColor: [30, 58, 102],
        textColor: 255,
        fontSize: 7.6,
        fontStyle: 'bold',
        cellPadding: 2.2,
      },
      bodyStyles: {
        fontSize: 7.6,
        textColor: SLATE_DARK,
        cellPadding: 2.1,
      },
      alternateRowStyles: { fillColor: [252, 251, 249] },
      columnStyles: {
        0: { cellWidth: 25, fontStyle: 'bold' },
        1: { cellWidth: 21 },
        2: { cellWidth: 20 },
        3: { cellWidth: 20, halign: 'right' },
        4: { cellWidth: 16, halign: 'right' },
        5: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
        6: { cellWidth: 21, halign: 'right', textColor: EMERALD },
        7: { cellWidth: 20, halign: 'right', textColor: AMBER_TEXT },
        8: { cellWidth: 17, halign: 'center', fontStyle: 'bold' },
      },
    });
  }

  stampReportFooters(
    doc,
    business,
    settings?.footerMessage || 'Customer Ledger Statement - Computer-generated report'
  );
  return doc;
}

/**
 * Generates an All Customers Ledger Summary PDF (Portrait A4).
 */
export async function generateAllCustomersLedgerPdf(params: {
  customers: Customer[];
  business: Business;
  settings?: BusinessSettings | null;
  filterLabel?: string;
}): Promise<jsPDF> {
  const { customers, business, settings, filterLabel } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  await drawWatermark(doc, business);

  const now = new Date();
  let y = drawBrandedHeader(doc, {
    business,
    reportTitle: 'CUSTOMER LEDGERS REPORT',
    subtitle: filterLabel || 'All Customer Accounts',
    rightMetaLines: [
      `Accounts Included: ${customers.length}`,
      `Generated: ${formatPdfDateTime(now)}`,
    ],
  });

  const sorted = [...customers].sort(
    (a, b) =>
      Number(b.outstandingBalance || 0) - Number(a.outstandingBalance || 0) ||
      Number(b.totalPurchases || 0) - Number(a.totalPurchases || 0)
  );

  const totalLifetimeBilled = sorted.reduce((s, c) => s + Number(c.totalPurchases || 0), 0);
  const totalPending = sorted.reduce((s, c) => s + Number(c.outstandingBalance || 0), 0);
  const totalBillsCount = sorted.reduce((s, c) => s + Number(c.billCount || 0), 0);
  const accountsWithDue = sorted.filter((c) => Number(c.outstandingBalance || 0) > 0.01).length;

  y = drawKpiRow(doc, y, [
    {
      label: 'Total Customers',
      value: String(sorted.length),
      subtext: `${totalBillsCount} total invoices`,
      tone: 'navy',
    },
    {
      label: 'Lifetime Billed',
      value: formatPdfRs(totalLifetimeBilled),
      subtext: 'Cumulative sales',
      tone: 'neutral',
    },
    {
      label: 'Total Receivables',
      value: formatPdfRs(totalPending),
      subtext: 'Outstanding balance',
      tone: totalPending > 0 ? 'amber' : 'emerald',
    },
    {
      label: 'Accounts With Due',
      value: String(accountsWithDue),
      subtext: `${sorted.length - accountsWithDue} fully settled`,
      tone: accountsWithDue > 0 ? 'amber' : 'emerald',
    },
  ]);

  const bodyRows = sorted.map((c, idx) => {
    const due = Number(c.outstandingBalance || 0);
    return [
      String(idx + 1),
      sanitizePdfText(translateCustomerName(c.name, 'en')),
      sanitizePdfText(c.mobile) || '-',
      sanitizePdfText(c.address) || '-',
      String(c.billCount || 0),
      formatPdfAmount(c.totalPurchases || 0),
      formatPdfAmount(due),
      due > 0.01 ? 'DUE' : 'SETTLED',
    ];
  });

  if (bodyRows.length === 0) {
    bodyRows.push(['-', 'No customers found for the current filter.', '-', '-', '0', '0.00', '0.00', '-']);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 18 },
    head: [
      [
        '#',
        'Customer Name',
        'Mobile',
        'Address / Area',
        'Bills',
        'Total Billed (Rs.)',
        'Pending (Rs.)',
        'Status',
      ],
    ],
    body: bodyRows,
    foot: [
      [
        '',
        `TOTAL (${sorted.length} Accounts)`,
        '',
        '',
        String(totalBillsCount),
        formatPdfAmount(totalLifetimeBilled),
        formatPdfAmount(totalPending),
        '',
      ],
    ],
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: 255,
      fontSize: 8,
      fontStyle: 'bold',
      cellPadding: 2.5,
    },
    bodyStyles: {
      fontSize: 7.8,
      textColor: SLATE_DARK,
      cellPadding: 2.2,
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: NAVY,
      fontSize: 8.2,
      fontStyle: 'bold',
      cellPadding: 2.6,
    },
    alternateRowStyles: { fillColor: [252, 251, 249] },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 38, fontStyle: 'bold' },
      2: { cellWidth: 24 },
      3: { cellWidth: 'auto' },
      4: { cellWidth: 13, halign: 'right' },
      5: { cellWidth: 27, halign: 'right' },
      6: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 17, halign: 'center', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 7) {
        const val = String(data.cell.raw || '');
        data.cell.styles.textColor = val === 'DUE' ? AMBER_TEXT : EMERALD;
      }
      if (data.section === 'body' && data.column.index === 6) {
        const raw = String(data.cell.raw || '0').replace(/,/g, '');
        if (Number(raw) > 0) {
          data.cell.styles.textColor = AMBER_TEXT;
        } else {
          data.cell.styles.textColor = EMERALD;
        }
      }
    },
  });

  stampReportFooters(
    doc,
    business,
    settings?.footerMessage || 'Customer Ledgers Summary - Computer-generated report'
  );
  return doc;
}

/**
 * Generates a professionally formatted Tax Invoices Register PDF Report (Landscape A4)
 * with GST / Tax breakdowns, payment status, and grand accounting totals.
 */
export async function generateTaxInvoiceRegisterPdf(params: {
  bills: Bill[];
  business: Business;
  settings?: BusinessSettings | null;
  filterLabel?: string;
}): Promise<jsPDF> {
  const { bills, business, settings, filterLabel } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  await drawWatermark(doc, business);

  const now = new Date();
  const activeBills = bills.filter((b) => b.billStatus === 'active');

  let y = drawBrandedHeader(doc, {
    business,
    reportTitle: 'TAX INVOICE REGISTER REPORT',
    subtitle: filterLabel || 'Complete Tax Invoices Summary',
    rightMetaLines: [
      `Invoices Listed: ${bills.length} (${activeBills.length} Active)`,
      `Generated: ${formatPdfDateTime(now)}`,
    ],
  });

  const totalTaxable = activeBills.reduce(
    (s, b) => s + Number(b.taxableAmount ?? Math.max(0, b.subtotal - (b.discountAmount || 0))),
    0
  );
  const totalTax = activeBills.reduce((s, b) => s + Number(b.totalTax || 0), 0);
  const totalGrand = activeBills.reduce((s, b) => s + Number(b.grandTotal || 0), 0);
  const totalCollected = activeBills.reduce((s, b) => s + Number(b.amountPaid || 0), 0);
  const totalPending = activeBills.reduce((s, b) => s + Number(b.pendingBalance || 0), 0);

  y = drawKpiRow(doc, y, [
    {
      label: 'Active Invoices',
      value: String(activeBills.length),
      subtext: `${bills.length - activeBills.length} cancelled/refunded`,
      tone: 'navy',
    },
    {
      label: 'Taxable Value',
      value: formatPdfRs(totalTaxable),
      subtext: 'Net after discounts',
      tone: 'neutral',
    },
    {
      label: 'Total GST / Tax',
      value: formatPdfRs(totalTax),
      subtext: 'CGST + SGST + IGST',
      tone: 'neutral',
    },
    {
      label: 'Grand Total',
      value: formatPdfRs(totalGrand),
      subtext: `Collected: ${formatPdfRs(totalCollected)}`,
      tone: 'emerald',
    },
    {
      label: 'Pending Balance',
      value: formatPdfRs(totalPending),
      subtext: totalPending > 0 ? 'Receivable dues' : 'All invoices settled',
      tone: totalPending > 0 ? 'amber' : 'emerald',
    },
  ]);

  const sorted = [...bills].sort(
    (a, b) => formatTimestamp(b.createdAt).getTime() - formatTimestamp(a.createdAt).getTime()
  );

  const bodyRows = sorted.map((b, idx) => {
    const taxable = Number(b.taxableAmount ?? Math.max(0, b.subtotal - (b.discountAmount || 0)));
    const gstLabel =
      b.gstType === 'CGST_SGST'
        ? 'CGST+SGST'
        : b.gstType === 'IGST'
          ? 'IGST'
          : 'NON-GST';
    const statusLabel =
      b.billStatus !== 'active'
        ? b.billStatus.toUpperCase()
        : b.paymentStatus.toUpperCase();
    return [
      String(idx + 1),
      sanitizePdfText(b.billNumber),
      formatPdfDate(b.createdAt),
      sanitizePdfText(translateCustomerName(b.customerName, 'en')),
      sanitizePdfText(b.customerMobile) || '-',
      gstLabel,
      formatPdfAmount(taxable),
      formatPdfAmount(b.totalTax || 0),
      formatPdfAmount(b.grandTotal),
      formatPdfAmount(b.amountPaid),
      formatPdfAmount(b.pendingBalance),
      statusLabel,
    ];
  });

  if (bodyRows.length === 0) {
    bodyRows.push([
      '-',
      '-',
      '-',
      'No invoices match the current filter.',
      '-',
      '-',
      '0.00',
      '0.00',
      '0.00',
      '0.00',
      '0.00',
      '-',
    ]);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 18 },
    head: [
      [
        '#',
        'Invoice #',
        'Date',
        'Customer Name',
        'Mobile',
        'GST Type',
        'Taxable (Rs.)',
        'GST / Tax',
        'Grand Total',
        'Paid (Rs.)',
        'Pending (Rs.)',
        'Status',
      ],
    ],
    body: bodyRows,
    foot: [
      [
        '',
        'ACTIVE TOTALS',
        '',
        `${activeBills.length} Active Invoice${activeBills.length === 1 ? '' : 's'}`,
        '',
        '',
        formatPdfAmount(totalTaxable),
        formatPdfAmount(totalTax),
        formatPdfAmount(totalGrand),
        formatPdfAmount(totalCollected),
        formatPdfAmount(totalPending),
        '',
      ],
    ],
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: 255,
      fontSize: 7.8,
      fontStyle: 'bold',
      cellPadding: 2.4,
    },
    bodyStyles: {
      fontSize: 7.6,
      textColor: SLATE_DARK,
      cellPadding: 2.1,
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: NAVY,
      fontSize: 8.1,
      fontStyle: 'bold',
      cellPadding: 2.6,
    },
    alternateRowStyles: { fillColor: [252, 251, 249] },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 27, fontStyle: 'bold' },
      2: { cellWidth: 22 },
      3: { cellWidth: 'auto' },
      4: { cellWidth: 24 },
      5: { cellWidth: 20, halign: 'center' },
      6: { cellWidth: 24, halign: 'right' },
      7: { cellWidth: 21, halign: 'right' },
      8: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
      9: { cellWidth: 24, halign: 'right', textColor: EMERALD },
      10: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
      11: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 11) {
        const val = String(data.cell.raw || '');
        if (val === 'PAID') data.cell.styles.textColor = EMERALD;
        else if (val === 'CANCELLED' || val === 'REFUNDED') data.cell.styles.textColor = RED_TEXT;
        else data.cell.styles.textColor = AMBER_TEXT;
      }
      if (data.section === 'body' && data.column.index === 10) {
        const raw = String(data.cell.raw || '0').replace(/,/g, '');
        data.cell.styles.textColor = Number(raw) > 0 ? AMBER_TEXT : EMERALD;
      }
    },
  });

  stampReportFooters(
    doc,
    business,
    settings?.footerMessage || 'Tax Invoice Register - Computer-generated accounting report'
  );
  return doc;
}
