import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { formatTimestamp } from './firebase';
import type {
  Bill,
  BillItem,
  Business,
  BusinessSettings,
  Category,
  Customer,
  LabourWork,
  PaymentRecord,
  Product,
  ShopEntry,
} from '../types/billing';

export type BackupScope = 'daily' | 'full';
export type BackupFormat = 'sqlite' | 'json';

export interface TransactionBackupArchive {
  format: 'slp-cloud-backup';
  version: '2.0';
  scope: BackupScope;
  backupDate: string; // YYYY-MM-DD (local date)
  exportedAt: string; // ISO-8601
  businessId: string;
  businessName: string;
  business: Record<string, unknown> | null;
  businessSettings: Record<string, unknown> | null;
  categories: Record<string, unknown>[];
  products: Record<string, unknown>[];
  customers: Record<string, unknown>[];
  bills: Record<string, unknown>[];
  billItems: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  labourWorks: Record<string, unknown>[];
  shopEntries: Record<string, unknown>[];
}

export interface BackupCollectionCounts {
  categories: number;
  products: number;
  customers: number;
  bills: number;
  billItems: number;
  payments: number;
  labourWorks: number;
  shopEntries: number;
}

export interface ParsedBackupResult {
  format: BackupFormat;
  fileName: string;
  fileSizeBytes: number;
  archive: TransactionBackupArchive;
  counts: BackupCollectionCounts;
  totalRecords: number;
}

export interface RestoreBackupSummary {
  restored: BackupCollectionCounts;
  skipped: BackupCollectionCounts;
  totalRestored: number;
  totalSkipped: number;
  warnings: string[];
}

export interface BuildArchiveInput {
  scope: BackupScope;
  dateYmd: string;
  business: Business | null;
  businessSettings: BusinessSettings | null;
  categories: Category[];
  products: Product[];
  customers: Customer[];
  bills: Bill[];
  billItems: BillItem[];
  payments: PaymentRecord[];
  labourWorks: LabourWork[];
  shopEntries: ShopEntry[];
}

const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SQLITE_MAGIC = 'SQLite format 3\0';

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs({
      locateFile: () => '/sql-wasm-browser.wasm',
    }).catch((err) => {
      sqlJsPromise = null;
      throw err;
    });
  }
  return sqlJsPromise;
}

export function getTodayLocalYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toLocalYmd(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const dt = formatTimestamp(value);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function sanitizePlainValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return null;
  if (value === null || value === undefined) return null;

  const t = typeof value;
  if (t === 'string' || t === 'boolean') return value;
  if (t === 'number') return Number.isFinite(value) ? value : 0;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? new Date().toISOString() : value.toISOString();
  }

  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toDate === 'function') {
      try {
        const dt = (obj.toDate as () => Date)();
        return Number.isNaN(dt.getTime()) ? new Date().toISOString() : dt.toISOString();
      } catch {
        return new Date().toISOString();
      }
    }
    if (
      typeof obj.seconds === 'number' &&
      Object.keys(obj).every((k) => k === 'seconds' || k === 'nanoseconds')
    ) {
      return new Date(obj.seconds * 1000).toISOString();
    }

    if (Array.isArray(value)) {
      return value.map((item) => sanitizePlainValue(item, depth + 1));
    }

    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(obj)) {
      if (FORBIDDEN_KEYS.has(key) || val === undefined) continue;
      out[key] = sanitizePlainValue(val, depth + 1);
    }
    return out;
  }

  return null;
}

function serializeRecord(rec: unknown): Record<string, unknown> {
  const clean = sanitizePlainValue(rec);
  return clean && typeof clean === 'object' && !Array.isArray(clean)
    ? (clean as Record<string, unknown>)
    : {};
}

export function getArchiveCounts(archive: TransactionBackupArchive): BackupCollectionCounts {
  return {
    categories: archive.categories.length,
    products: archive.products.length,
    customers: archive.customers.length,
    bills: archive.bills.length,
    billItems: archive.billItems.length,
    payments: archive.payments.length,
    labourWorks: archive.labourWorks.length,
    shopEntries: archive.shopEntries.length,
  };
}

export function sumArchiveCounts(counts: BackupCollectionCounts): number {
  return (
    counts.categories +
    counts.products +
    counts.customers +
    counts.bills +
    counts.billItems +
    counts.payments +
    counts.labourWorks +
    counts.shopEntries
  );
}

export function buildBackupArchive(input: BuildArchiveInput): TransactionBackupArchive {
  const dateYmd = /^\d{4}-\d{2}-\d{2}$/.test(input.dateYmd)
    ? input.dateYmd
    : getTodayLocalYmd();

  const activeBills = input.bills.filter((b) => !b.isDeleted);
  const activeProducts = input.products.filter((p) => !p.isDeleted);

  if (input.scope === 'daily') {
    const dailyBills = activeBills.filter((b) => toLocalYmd(b.createdAt) === dateYmd);
    const dailyBillIds = new Set(dailyBills.map((b) => b.id));

    const dailyBillItems = input.billItems.filter(
      (bi) => dailyBillIds.has(bi.billId) || toLocalYmd(bi.createdAt) === dateYmd
    );
    const dailyPayments = input.payments.filter(
      (p) => toLocalYmd(p.createdAt) === dateYmd || dailyBillIds.has(p.billId)
    );
    const dailyLabourWorks = input.labourWorks.filter(
      (w) => (w.workDate || toLocalYmd(w.createdAt)) === dateYmd
    );
    const dailyShopEntries = input.shopEntries.filter(
      (e) => (e.entryDate || toLocalYmd(e.createdAt)) === dateYmd
    );

    const linkedCustomerIds = new Set<string>();
    dailyBills.forEach((b) => {
      if (b.customerId) linkedCustomerIds.add(b.customerId);
    });
    dailyPayments.forEach((p) => {
      if (p.customerId) linkedCustomerIds.add(p.customerId);
    });
    const linkedCustomers = input.customers.filter((c) => linkedCustomerIds.has(c.id));

    return {
      format: 'slp-cloud-backup',
      version: '2.0',
      scope: 'daily',
      backupDate: dateYmd,
      exportedAt: new Date().toISOString(),
      businessId: input.business?.id || '',
      businessName: input.business?.name || 'SLP Cement Work',
      business: input.business ? serializeRecord(input.business) : null,
      businessSettings: input.businessSettings ? serializeRecord(input.businessSettings) : null,
      categories: [],
      products: [],
      customers: linkedCustomers.map(serializeRecord),
      bills: dailyBills.map(serializeRecord),
      billItems: dailyBillItems.map(serializeRecord),
      payments: dailyPayments.map(serializeRecord),
      labourWorks: dailyLabourWorks.map(serializeRecord),
      shopEntries: dailyShopEntries.map(serializeRecord),
    };
  }

  return {
    format: 'slp-cloud-backup',
    version: '2.0',
    scope: 'full',
    backupDate: dateYmd,
    exportedAt: new Date().toISOString(),
    businessId: input.business?.id || '',
    businessName: input.business?.name || 'SLP Cement Work',
    business: input.business ? serializeRecord(input.business) : null,
    businessSettings: input.businessSettings ? serializeRecord(input.businessSettings) : null,
    categories: input.categories.map(serializeRecord),
    products: activeProducts.map(serializeRecord),
    customers: input.customers.map(serializeRecord),
    bills: activeBills.map(serializeRecord),
    billItems: input.billItems.map(serializeRecord),
    payments: input.payments.map(serializeRecord),
    labourWorks: input.labourWorks.map(serializeRecord),
    shopEntries: input.shopEntries.map(serializeRecord),
  };
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function buildDownloadFileName(archive: TransactionBackupArchive, ext: 'json' | 'sqlite'): string {
  const prefix =
    archive.scope === 'daily'
      ? `slp-daily-transactions-${archive.backupDate}`
      : `slp-full-cloud-backup-${archive.backupDate}`;
  return `${prefix}.${ext}`;
}

export function exportBackupAsJson(archive: TransactionBackupArchive): string {
  const fileName = buildDownloadFileName(archive, 'json');
  const blob = new Blob([JSON.stringify(archive, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerBlobDownload(blob, fileName);
  return fileName;
}

function asStr(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : v === null || v === undefined ? fallback : String(v);
}

function asNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export async function exportBackupAsSqlite(archive: TransactionBackupArchive): Promise<string> {
  const SQL = await getSqlJs();
  const db: Database = new SQL.Database();

  try {
    db.run(`
      CREATE TABLE backup_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE business_records (
        key TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        name_te TEXT,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE products (
        id TEXT PRIMARY KEY,
        product_code TEXT,
        name TEXT NOT NULL,
        category TEXT,
        purchase_price REAL,
        selling_price REAL,
        stock REAL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE customers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        mobile TEXT,
        total_purchases REAL,
        outstanding_balance REAL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE bills (
        id TEXT PRIMARY KEY,
        bill_number TEXT NOT NULL,
        customer_id TEXT,
        customer_name TEXT NOT NULL,
        customer_mobile TEXT,
        grand_total REAL,
        amount_paid REAL,
        pending_balance REAL,
        payment_method TEXT,
        payment_status TEXT,
        bill_status TEXT,
        created_at_iso TEXT,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE bill_items (
        id TEXT PRIMARY KEY,
        bill_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        quantity REAL,
        unit_price REAL,
        discount REAL,
        tax_rate REAL,
        line_total REAL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE payments (
        id TEXT PRIMARY KEY,
        bill_id TEXT NOT NULL,
        bill_number TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        amount REAL,
        method TEXT,
        type TEXT,
        status TEXT,
        created_at_iso TEXT,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE labour_works (
        id TEXT PRIMARY KEY,
        work_date TEXT NOT NULL,
        worker_name TEXT NOT NULL,
        work_done TEXT NOT NULL,
        wage_amount REAL,
        payment_method TEXT,
        note TEXT,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE shop_entries (
        id TEXT PRIMARY KEY,
        entry_date TEXT NOT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        category TEXT,
        amount REAL,
        payment_method TEXT,
        note TEXT,
        payload_json TEXT NOT NULL
      );
    `);

    db.run('BEGIN TRANSACTION;');

    const metaStmt = db.prepare('INSERT OR REPLACE INTO backup_meta (key, value) VALUES (?, ?)');
    const metaPairs: [string, string][] = [
      ['format', archive.format],
      ['version', archive.version],
      ['scope', archive.scope],
      ['backupDate', archive.backupDate],
      ['exportedAt', archive.exportedAt],
      ['businessId', archive.businessId],
      ['businessName', archive.businessName],
    ];
    for (const [k, v] of metaPairs) {
      metaStmt.run([k, v]);
    }
    metaStmt.free();

    const bizStmt = db.prepare(
      'INSERT OR REPLACE INTO business_records (key, payload_json) VALUES (?, ?)'
    );
    if (archive.business) {
      bizStmt.run(['business', JSON.stringify(archive.business)]);
    }
    if (archive.businessSettings) {
      bizStmt.run(['businessSettings', JSON.stringify(archive.businessSettings)]);
    }
    bizStmt.free();

    const catStmt = db.prepare(
      'INSERT OR REPLACE INTO categories (id, name, name_te, payload_json) VALUES (?, ?, ?, ?)'
    );
    for (const row of archive.categories) {
      catStmt.run([asStr(row.id), asStr(row.name), asStr(row.nameTe), JSON.stringify(row)]);
    }
    catStmt.free();

    const prodStmt = db.prepare(
      'INSERT OR REPLACE INTO products (id, product_code, name, category, purchase_price, selling_price, stock, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const row of archive.products) {
      prodStmt.run([
        asStr(row.id),
        asStr(row.productCode),
        asStr(row.name),
        asStr(row.category),
        asNum(row.purchasePrice),
        asNum(row.sellingPrice),
        asNum(row.stock),
        JSON.stringify(row),
      ]);
    }
    prodStmt.free();

    const custStmt = db.prepare(
      'INSERT OR REPLACE INTO customers (id, name, mobile, total_purchases, outstanding_balance, payload_json) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const row of archive.customers) {
      custStmt.run([
        asStr(row.id),
        asStr(row.name),
        asStr(row.mobile),
        asNum(row.totalPurchases),
        asNum(row.outstandingBalance),
        JSON.stringify(row),
      ]);
    }
    custStmt.free();

    const billStmt = db.prepare(
      'INSERT OR REPLACE INTO bills (id, bill_number, customer_id, customer_name, customer_mobile, grand_total, amount_paid, pending_balance, payment_method, payment_status, bill_status, created_at_iso, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const row of archive.bills) {
      billStmt.run([
        asStr(row.id),
        asStr(row.billNumber),
        asStr(row.customerId),
        asStr(row.customerName),
        asStr(row.customerMobile),
        asNum(row.grandTotal),
        asNum(row.amountPaid),
        asNum(row.pendingBalance),
        asStr(row.paymentMethod),
        asStr(row.paymentStatus),
        asStr(row.billStatus),
        asStr(row.createdAt),
        JSON.stringify(row),
      ]);
    }
    billStmt.free();

    const itemStmt = db.prepare(
      'INSERT OR REPLACE INTO bill_items (id, bill_id, product_id, product_name, quantity, unit_price, discount, tax_rate, line_total, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const row of archive.billItems) {
      itemStmt.run([
        asStr(row.id),
        asStr(row.billId),
        asStr(row.productId),
        asStr(row.productName),
        asNum(row.quantity),
        asNum(row.unitPrice),
        asNum(row.discount),
        asNum(row.taxRate),
        asNum(row.lineTotal),
        JSON.stringify(row),
      ]);
    }
    itemStmt.free();

    const payStmt = db.prepare(
      'INSERT OR REPLACE INTO payments (id, bill_id, bill_number, customer_name, amount, method, type, status, created_at_iso, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const row of archive.payments) {
      payStmt.run([
        asStr(row.id),
        asStr(row.billId),
        asStr(row.billNumber),
        asStr(row.customerName),
        asNum(row.amount),
        asStr(row.method),
        asStr(row.type),
        asStr(row.status),
        asStr(row.createdAt),
        JSON.stringify(row),
      ]);
    }
    payStmt.free();

    const labourStmt = db.prepare(
      'INSERT OR REPLACE INTO labour_works (id, work_date, worker_name, work_done, wage_amount, payment_method, note, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const row of archive.labourWorks) {
      labourStmt.run([
        asStr(row.id),
        asStr(row.workDate),
        asStr(row.workerName),
        asStr(row.workDone),
        asNum(row.wageAmount),
        asStr(row.paymentMethod),
        asStr(row.note),
        JSON.stringify(row),
      ]);
    }
    labourStmt.free();

    const entryStmt = db.prepare(
      'INSERT OR REPLACE INTO shop_entries (id, entry_date, type, title, category, amount, payment_method, note, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const row of archive.shopEntries) {
      entryStmt.run([
        asStr(row.id),
        asStr(row.entryDate),
        asStr(row.type),
        asStr(row.title),
        asStr(row.category),
        asNum(row.amount),
        asStr(row.paymentMethod),
        asStr(row.note),
        JSON.stringify(row),
      ]);
    }
    entryStmt.free();

    db.run('COMMIT;');

    const binary = db.export();
    const copy = new Uint8Array(binary.byteLength);
    copy.set(binary);
    const blob = new Blob([copy.buffer], { type: 'application/x-sqlite3' });
    const fileName = buildDownloadFileName(archive, 'sqlite');
    triggerBlobDownload(blob, fileName);
    return fileName;
  } finally {
    db.close();
  }
}

function isSqliteBinary(bytes: Uint8Array): boolean {
  if (bytes.byteLength < SQLITE_MAGIC.length) return false;
  for (let i = 0; i < SQLITE_MAGIC.length; i += 1) {
    if (bytes[i] !== SQLITE_MAGIC.charCodeAt(i)) return false;
  }
  return true;
}

function readRecordArray(raw: unknown): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  const rows: Record<string, unknown>[] = [];
  for (const item of raw) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      rows.push(serializeRecord(item));
    }
  }
  return rows;
}

function readSqliteTableRows(db: Database, tableName: string): Record<string, unknown>[] {
  const check = db.exec(
    `SELECT name FROM sqlite_master WHERE type='table' AND name='${tableName.replace(/[^a-z_]/gi, '')}'`
  );
  if (!check.length || !check[0].values.length) return [];

  const res = db.exec(`SELECT * FROM ${tableName.replace(/[^a-z_]/gi, '')}`);
  if (!res.length) return [];

  const { columns, values } = res[0];
  const payloadIdx = columns.indexOf('payload_json');
  const out: Record<string, unknown>[] = [];

  for (const rowValues of values) {
    if (payloadIdx >= 0 && typeof rowValues[payloadIdx] === 'string') {
      try {
        const parsed = JSON.parse(rowValues[payloadIdx] as string);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          out.push(serializeRecord(parsed));
          continue;
        }
      } catch {
        // Fall through to column reconstruction
      }
    }
    const obj: Record<string, unknown> = {};
    columns.forEach((col, i) => {
      if (col === 'payload_json') return;
      const camelKey = col.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
      if (!FORBIDDEN_KEYS.has(camelKey)) {
        obj[camelKey] = rowValues[i];
      }
    });
    out.push(serializeRecord(obj));
  }
  return out;
}

export async function parseBackupFile(file: File): Promise<ParsedBackupResult> {
  if (!file) {
    throw new Error('No backup file selected.');
  }
  if (file.size === 0) {
    throw new Error('The selected backup file is empty.');
  }
  if (file.size > MAX_BACKUP_FILE_BYTES) {
    throw new Error('Backup file exceeds the 25 MB safety limit.');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const lowerName = file.name.toLowerCase();

  const looksSqlite =
    isSqliteBinary(bytes) || lowerName.endsWith('.sqlite') || lowerName.endsWith('.db') || lowerName.endsWith('.sqlite3');

  if (looksSqlite) {
    if (!isSqliteBinary(bytes)) {
      throw new Error('Invalid SQLite database file header. Please select a valid .sqlite or .json backup.');
    }

    const SQL = await getSqlJs();
    const db = new SQL.Database(bytes);
    try {
      const metaMap = new Map<string, string>();
      const metaCheck = db.exec(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='backup_meta'"
      );
      if (metaCheck.length && metaCheck[0].values.length) {
        const metaRows = db.exec('SELECT key, value FROM backup_meta');
        if (metaRows.length) {
          for (const [k, v] of metaRows[0].values) {
            if (typeof k === 'string' && typeof v === 'string') {
              metaMap.set(k, v);
            }
          }
        }
      }

      let business: Record<string, unknown> | null = null;
      let businessSettings: Record<string, unknown> | null = null;
      const bizCheck = db.exec(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='business_records'"
      );
      if (bizCheck.length && bizCheck[0].values.length) {
        const bizRows = db.exec('SELECT key, payload_json FROM business_records');
        if (bizRows.length) {
          for (const [k, jsonStr] of bizRows[0].values) {
            if (typeof jsonStr === 'string') {
              try {
                const parsed = serializeRecord(JSON.parse(jsonStr));
                if (k === 'business') business = parsed;
                if (k === 'businessSettings') businessSettings = parsed;
              } catch {
                // ignore malformed metadata row
              }
            }
          }
        }
      }

      const archive: TransactionBackupArchive = {
        format: 'slp-cloud-backup',
        version: '2.0',
        scope: metaMap.get('scope') === 'daily' ? 'daily' : 'full',
        backupDate: metaMap.get('backupDate') || getTodayLocalYmd(),
        exportedAt: metaMap.get('exportedAt') || new Date().toISOString(),
        businessId: metaMap.get('businessId') || '',
        businessName: metaMap.get('businessName') || 'SLP Cement Work',
        business,
        businessSettings,
        categories: readSqliteTableRows(db, 'categories'),
        products: readSqliteTableRows(db, 'products'),
        customers: readSqliteTableRows(db, 'customers'),
        bills: readSqliteTableRows(db, 'bills'),
        billItems: readSqliteTableRows(db, 'bill_items'),
        payments: readSqliteTableRows(db, 'payments'),
        labourWorks: readSqliteTableRows(db, 'labour_works'),
        shopEntries: readSqliteTableRows(db, 'shop_entries'),
      };

      const counts = getArchiveCounts(archive);
      const totalRecords = sumArchiveCounts(counts);
      if (totalRecords === 0 && !metaMap.has('format')) {
        throw new Error('This SQLite file does not contain recognized transaction backup tables.');
      }

      return {
        format: 'sqlite',
        fileName: file.name,
        fileSizeBytes: file.size,
        archive,
        counts,
        totalRecords,
      };
    } finally {
      db.close();
    }
  }

  // Parse JSON backup (supports both v2.0 and legacy v1.0 exports)
  const text = new TextDecoder('utf-8').decode(bytes);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Invalid backup file. Please upload a valid .sqlite or .json backup archive.');
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid JSON backup structure.');
  }

  const cleanObj = serializeRecord(raw);
  const archive: TransactionBackupArchive = {
    format: 'slp-cloud-backup',
    version: '2.0',
    scope: cleanObj.scope === 'daily' ? 'daily' : 'full',
    backupDate:
      typeof cleanObj.backupDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cleanObj.backupDate)
        ? cleanObj.backupDate
        : typeof cleanObj.exportedAt === 'string'
        ? toLocalYmd(cleanObj.exportedAt) || getTodayLocalYmd()
        : getTodayLocalYmd(),
    exportedAt:
      typeof cleanObj.exportedAt === 'string' ? cleanObj.exportedAt : new Date().toISOString(),
    businessId: typeof cleanObj.businessId === 'string' ? cleanObj.businessId : '',
    businessName:
      typeof cleanObj.businessName === 'string'
        ? cleanObj.businessName
        : cleanObj.business && typeof (cleanObj.business as Record<string, unknown>).name === 'string'
        ? String((cleanObj.business as Record<string, unknown>).name)
        : 'SLP Cement Work',
    business:
      cleanObj.business && typeof cleanObj.business === 'object' && !Array.isArray(cleanObj.business)
        ? serializeRecord(cleanObj.business)
        : null,
    businessSettings:
      cleanObj.businessSettings &&
      typeof cleanObj.businessSettings === 'object' &&
      !Array.isArray(cleanObj.businessSettings)
        ? serializeRecord(cleanObj.businessSettings)
        : null,
    categories: readRecordArray(cleanObj.categories),
    products: readRecordArray(cleanObj.products),
    customers: readRecordArray(cleanObj.customers),
    bills: readRecordArray(cleanObj.bills),
    billItems: readRecordArray(cleanObj.billItems),
    payments: readRecordArray(cleanObj.payments),
    labourWorks: readRecordArray(cleanObj.labourWorks),
    shopEntries: readRecordArray(cleanObj.shopEntries),
  };

  const counts = getArchiveCounts(archive);
  const totalRecords = sumArchiveCounts(counts);

  const hasRecognizedKey =
    'exportedAt' in cleanObj ||
    'bills' in cleanObj ||
    'payments' in cleanObj ||
    'products' in cleanObj ||
    'labourWorks' in cleanObj ||
    'shopEntries' in cleanObj;

  if (!hasRecognizedKey) {
    throw new Error('This JSON file is not a recognized SLP Billing backup archive.');
  }

  return {
    format: 'json',
    fileName: file.name,
    fileSizeBytes: file.size,
    archive,
    counts,
    totalRecords,
  };
}
