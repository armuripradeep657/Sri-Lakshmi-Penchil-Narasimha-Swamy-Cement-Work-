import type {
  ApprovalRequest,
  AuditLog,
  Bill,
  BillItem,
  Customer,
  InvoiceRecord,
  NotificationItem,
  PaymentRecord,
  PublicInvoice,
} from '../types/billing';

const FAST_CACHE_PREFIX = 'slp_fast_v1_';
const OFFLINE_QUEUE_KEY = 'slp_offline_sync_queue_v1';

// Keep fast in-memory mirror so switching pages or remounting is literally 0ms
const memCache = new Map<string, unknown>();

function serializeTimestamps(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) {
    return { __slpDateMs: value.getTime() };
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toDate === 'function') {
      try {
        const d = (obj.toDate as () => Date)();
        return { __slpDateMs: d.getTime() };
      } catch {
        return { __slpDateMs: Date.now() };
      }
    }
    if (typeof obj.seconds === 'number') {
      return { __slpDateMs: obj.seconds * 1000 };
    }
    if (Array.isArray(value)) {
      return value.map((item) => serializeTimestamps(item));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = serializeTimestamps(v);
    }
    return out;
  }
  return value;
}

function hydrateTimestamps<T>(value: unknown): T {
  if (value === null || value === undefined) return value as T;
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.__slpDateMs === 'number') {
      return new Date(obj.__slpDateMs) as unknown as T;
    }
    if (Array.isArray(value)) {
      return value.map((item) => hydrateTimestamps(item)) as unknown as T;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = hydrateTimestamps(v);
    }
    return out as T;
  }
  return value as T;
}

export function readFastDocCache<T>(businessId: string, key: string): T | null {
  const fullKey = `${FAST_CACHE_PREFIX}${businessId}_${key}`;
  if (memCache.has(fullKey)) {
    return memCache.get(fullKey) as T;
  }
  try {
    const raw = localStorage.getItem(fullKey);
    if (!raw) return null;
    const parsed = hydrateTimestamps<T>(JSON.parse(raw));
    memCache.set(fullKey, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function writeFastDocCache<T>(businessId: string, key: string, value: T): void {
  const fullKey = `${FAST_CACHE_PREFIX}${businessId}_${key}`;
  memCache.set(fullKey, value);
  try {
    localStorage.setItem(fullKey, JSON.stringify(serializeTimestamps(value)));
  } catch {
    // Ignore storage quota overflow safely
  }
}

export function readFastCollectionCache<T>(businessId: string, colName: string): T[] {
  const fullKey = `${FAST_CACHE_PREFIX}${businessId}_col_${colName}`;
  if (memCache.has(fullKey)) {
    return memCache.get(fullKey) as T[];
  }
  try {
    const raw = localStorage.getItem(fullKey);
    if (!raw) return [];
    const parsed = hydrateTimestamps<T[]>(JSON.parse(raw));
    if (!Array.isArray(parsed)) return [];
    memCache.set(fullKey, parsed);
    return parsed;
  } catch {
    return [];
  }
}

export function writeFastCollectionCache<T>(businessId: string, colName: string, list: T[]): void {
  const fullKey = `${FAST_CACHE_PREFIX}${businessId}_col_${colName}`;
  memCache.set(fullKey, list);

  // Trim oversized collections gracefully to stay well within mobile localStorage quota
  const maxItems = colName === 'products' || colName === 'categories' ? 600 : 250;
  const trimmed = list.slice(0, maxItems);

  try {
    localStorage.setItem(fullKey, JSON.stringify(serializeTimestamps(trimmed)));
  } catch {
    // If quota exceeded (e.g., large inline product images), retry stripping bulky data URLs
    try {
      const compact = trimmed.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const copy = { ...(item as Record<string, unknown>) };
        for (const field of ['imageUrl', 'photoDataUrl', 'currentPhotoDataUrl', 'proposedPhotoDataUrl']) {
          const val = copy[field];
          if (typeof val === 'string' && val.startsWith('data:') && val.length > 25000) {
            copy[field] = '';
          }
        }
        return copy;
      });
      localStorage.setItem(fullKey, JSON.stringify(serializeTimestamps(compact)));
    } catch {
      // Ignore storage quota failure gracefully
    }
  }
}

export interface OfflineStockDelta {
  productId: string;
  productName: string;
  variantLabel?: string;
  quantity: number;
  unit: string;
  lowStockThreshold: number;
  prevStock: number;
  nextStock: number;
  invTxId: string;
  lowNotifId?: string;
}

export interface OfflineCreateBillOp {
  opId: string;
  kind: 'create_bill';
  businessId: string;
  createdAtMs: number;
  bill: Bill;
  billItems: BillItem[];
  invoice: InvoiceRecord;
  publicInvoice: PublicInvoice;
  payment?: PaymentRecord;
  stockDeltas: OfflineStockDelta[];
  customerUpdate?: {
    existingCustomerId: string;
    grandTotal: number;
    pendingBalance: number;
  };
  newCustomer?: Customer;
  notification: NotificationItem;
  auditLog: AuditLog;
}

export interface OfflineRequestBillDeleteOp {
  opId: string;
  kind: 'request_bill_delete';
  businessId: string;
  createdAtMs: number;
  approvalRequest: ApprovalRequest;
  notification: NotificationItem;
  auditLog: AuditLog;
}

export interface OfflineRequestStockUpdateOp {
  opId: string;
  kind: 'request_stock_update';
  businessId: string;
  createdAtMs: number;
  approvalRequest: ApprovalRequest;
  notification: NotificationItem;
  auditLog: AuditLog;
}

export interface OfflineDeleteNotificationOp {
  opId: string;
  kind: 'delete_notification';
  businessId: string;
  createdAtMs: number;
  notificationId: string;
}

export interface OfflineMarkNotificationReadOp {
  opId: string;
  kind: 'mark_notification_read';
  businessId: string;
  createdAtMs: number;
  notificationId: string;
}

export type OfflineQueueOp =
  | OfflineCreateBillOp
  | OfflineRequestBillDeleteOp
  | OfflineRequestStockUpdateOp
  | OfflineDeleteNotificationOp
  | OfflineMarkNotificationReadOp;

export function getOfflineQueue(businessId?: string): OfflineQueueOp[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = hydrateTimestamps<OfflineQueueOp[]>(JSON.parse(raw));
    if (!Array.isArray(parsed)) return [];
    return businessId ? parsed.filter((op) => op.businessId === businessId) : parsed;
  } catch {
    return [];
  }
}

function saveOfflineQueue(ops: OfflineQueueOp[]): void {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(serializeTimestamps(ops)));
  } catch {
    // Ignore storage error
  }
}

export function enqueueOfflineOp(op: OfflineQueueOp): OfflineQueueOp[] {
  const existing = getOfflineQueue();
  const deduped = existing.filter((item) => item.opId !== op.opId);
  const next = [...deduped, op];
  saveOfflineQueue(next);
  return next;
}

export function removeOfflineOp(opId: string): OfflineQueueOp[] {
  const existing = getOfflineQueue();
  const next = existing.filter((item) => item.opId !== opId);
  saveOfflineQueue(next);
  return next;
}

export function getOfflineQueueCount(businessId?: string): number {
  return getOfflineQueue(businessId).length;
}
