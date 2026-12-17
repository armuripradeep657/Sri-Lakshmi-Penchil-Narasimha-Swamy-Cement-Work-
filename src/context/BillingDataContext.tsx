import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { createUserWithEmailAndPassword, signOut as authSignOut } from 'firebase/auth';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  increment,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  deleteDoc,
  deleteField,
} from 'firebase/firestore';
import {
  auth,
  commitWithOfflineSupport,
  db,
  emailToInviteId,
  formatTimestamp,
  generateSafeId,
  generateSecureToken,
  getStaffProvisionerAuth,
  handleFirestoreError,
  isTransientFirestoreNetworkError,
  OperationType,
  waitForPendingWrites,
} from '../lib/firebase';
import {
  generateMpinSalt,
  hashSecretPassword,
  isValidSecretPassword,
  isValidUsername,
  normalizeUsername,
  toFirebaseAuthPassword,
  usernameToSyntheticEmail,
} from '../lib/mpinCrypto';
import {
  BOOT_ADMIN_EMAILS,
  computeVariantStockUpdate,
  DEFAULT_BUSINESS_ID,
  hasVariantStocks,
  isBootAdminEmail,
  parseVariants,
  serializeVariants,
} from '../lib/seedData';
import { generateUniqueMixedBarcode } from '../lib/barcodeAndBillImage';
import { useAuth } from './AuthContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  ApprovalRequest,
  AuditLog,
  Bill,
  BillItem,
  Business,
  BusinessSettings,
  Category,
  Customer,
  DeviceSession,
  GstType,
  InventoryTransaction,
  InviteRecord,
  InvoiceRecord,
  LabourWork,
  MessageLog,
  NotificationItem,
  PaymentMethod,
  PaymentRecord,
  Product,
  PublicInvoice,
  ShopEntry,
  SyncState,
  UpiSetting,
  UserAccount,
  UserRole,
} from '../types/billing';

import { apiFetch } from '../lib/apiClient';
import { decryptJsonE2E, encryptJsonE2E, isE2EEncryptedPayload } from '../lib/e2eCrypto';
import { registerOwnerSecurityAlertSink } from '../lib/securityGuard';
import {
  enqueueOfflineOp,
  getOfflineQueue,
  getOfflineQueueCount,
  OfflineCreateBillOp,
  OfflineQueueOp,
  OfflineStockDelta,
  readFastCollectionCache,
  readFastDocCache,
  removeOfflineOp,
  writeFastCollectionCache,
  writeFastDocCache,
} from '../lib/offlineSyncQueue';
import {
  getTodayLocalYmd,
  type BackupCollectionCounts,
  type RestoreBackupSummary,
  type TransactionBackupArchive,
} from '../lib/backupRestore';
import { emitPaymentCelebration, primePaymentAudio } from '../lib/paymentSuccessSound';

const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;
const encryptedCacheMem = new Map<string, unknown>();

const BILL_ALLOWED_KEYS = new Set([
  'id', 'businessId', 'ownerUid', 'authorizedUids', 'authorizedEmails',
  'billNumber', 'customerId', 'customerName', 'customerMobile', 'customerAddress',
  'itemsSummary', 'itemCount', 'subtotal', 'discountAmount', 'taxableAmount',
  'gstType', 'cgstAmount', 'sgstAmount', 'igstAmount', 'totalTax',
  'labourCharge', 'labourRatePerPiece', 'autoCharge', 'grandTotal', 'amountPaid',
  'pendingBalance', 'paymentMethod', 'paymentStatus', 'billStatus', 'publicToken',
  'publicLinkRevoked', 'verificationBarcode', 'createdByUid', 'createdByName',
  'editedByUid', 'editedByName', 'editedAt', 'editApprovedForUid', 'editApprovalRequestId',
  'editApprovedAt', 'editApprovedByName', 'notes', 'isDeleted', 'deletedAt',
  'deletedAtMs', 'deleteExpiresAtMs', 'deletedByUid', 'deletedByName',
  'createdAt', 'updatedAt',
]);

const BILL_IMMUTABLE_KEYS = new Set([
  'id', 'businessId', 'ownerUid', 'billNumber', 'createdByUid', 'createdAt',
]);

function sanitizeBillUpdatePatch(
  liveData: Record<string, unknown> | null | undefined,
  patch: Record<string, unknown>,
  fallbackAccess: { ownerUid: string; authorizedUids: string[]; authorizedEmails: string[] }
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...patch };
  if (!liveData) return out;

  for (const key of Object.keys(liveData)) {
    if (BILL_IMMUTABLE_KEYS.has(key) || key in out) continue;
    if (!BILL_ALLOWED_KEYS.has(key)) {
      out[key] = deleteField();
      continue;
    }
    if (liveData[key] === null) {
      out[key] = deleteField();
    }
  }

  const authUids = liveData.authorizedUids;
  if (!Array.isArray(authUids) || authUids.length === 0 || authUids.length > 25) {
    out.authorizedUids = (fallbackAccess.authorizedUids.length ? fallbackAccess.authorizedUids : [fallbackAccess.ownerUid]).slice(0, 25);
  }
  const authEmails = liveData.authorizedEmails;
  if (authEmails !== undefined && authEmails !== null && (!Array.isArray(authEmails) || authEmails.length > 25)) {
    out.authorizedEmails = fallbackAccess.authorizedEmails.slice(0, 25);
  }
  if (!('customerName' in out)) {
    if (typeof liveData.customerName !== 'string' || liveData.customerName.length === 0) {
      out.customerName = 'Walk-in Customer';
    } else if (liveData.customerName.length > 160) {
      out.customerName = liveData.customerName.slice(0, 160);
    }
  }
  if (!('itemsSummary' in out) && typeof liveData.itemsSummary === 'string' && liveData.itemsSummary.length > 1500) {
    out.itemsSummary = liveData.itemsSummary.slice(0, 1500);
  }
  if (!('notes' in out) && typeof liveData.notes === 'string' && liveData.notes.length > 600) {
    out.notes = liveData.notes.slice(0, 600);
  }
  if (!('itemCount' in out) && (typeof liveData.itemCount !== 'number' || !Number.isFinite(liveData.itemCount) || liveData.itemCount < 0)) {
    out.itemCount = 1;
  }
  const nonNegFields = [
    'subtotal', 'discountAmount', 'taxableAmount', 'totalTax', 'grandTotal', 'amountPaid', 'pendingBalance',
  ] as const;
  for (const f of nonNegFields) {
    if (!(f in out)) {
      const val = liveData[f];
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
        out[f] = Math.max(0, Number(val) || 0);
      }
    }
  }
  if (!('gstType' in out) && !['NONE', 'CGST_SGST', 'IGST'].includes(String(liveData.gstType || ''))) {
    out.gstType = 'NONE';
  }
  if (!('paymentMethod' in out) && !['Cash', 'UPI', 'Bank Transfer', 'Other', 'Unpaid'].includes(String(liveData.paymentMethod || ''))) {
    out.paymentMethod = 'Cash';
  }
  if (!('paymentStatus' in out) && !['paid', 'partial', 'pending', 'cancelled', 'refunded'].includes(String(liveData.paymentStatus || ''))) {
    out.paymentStatus = 'paid';
  }
  if (!('billStatus' in out) && !['active', 'cancelled', 'refunded'].includes(String(liveData.billStatus || ''))) {
    out.billStatus = 'active';
  }
  if (!('publicToken' in out) && (typeof liveData.publicToken !== 'string' || liveData.publicToken.length > 128)) {
    out.publicToken = typeof liveData.publicToken === 'string' ? liveData.publicToken.slice(0, 128) : generateSecureToken();
  }
  if (!('publicLinkRevoked' in out) && typeof liveData.publicLinkRevoked !== 'boolean') {
    out.publicLinkRevoked = Boolean(liveData.publicLinkRevoked);
  }
  if (!('createdByName' in out) && (typeof liveData.createdByName !== 'string' || liveData.createdByName.length > 120)) {
    out.createdByName = String(liveData.createdByName || 'Staff').slice(0, 120);
  }

  return out;
}

const PRODUCT_ALLOWED_KEYS = new Set([
  'id', 'businessId', 'ownerUid', 'authorizedUids', 'authorizedEmails',
  'productCode', 'name', 'nameTe', 'category', 'barcode', 'purchasePrice',
  'sellingPrice', 'stock', 'lowStockThreshold', 'taxRate', 'unit',
  'variantsSummary', 'variantStocksSummary', 'imageUrl', 'description', 'isDeleted', 'deletedAt',
  'deletedAtMs', 'deleteExpiresAtMs', 'deletedByUid', 'deletedByName',
  'createdAt', 'updatedAt',
]);

const PRODUCT_IMMUTABLE_KEYS = new Set(['id', 'businessId', 'ownerUid', 'createdAt']);

function sanitizeProductUpdatePatch(
  liveData: Record<string, unknown> | null | undefined,
  patch: Record<string, unknown>,
  fallbackAccess: { ownerUid: string; authorizedUids: string[]; authorizedEmails: string[] }
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...patch };
  if (!liveData) return out;

  for (const key of Object.keys(liveData)) {
    if (PRODUCT_IMMUTABLE_KEYS.has(key) || key in out) continue;
    if (!PRODUCT_ALLOWED_KEYS.has(key)) {
      out[key] = deleteField();
      continue;
    }
    if (liveData[key] === null) {
      out[key] = deleteField();
    }
  }
  const authUids = liveData.authorizedUids;
  if (!Array.isArray(authUids) || authUids.length === 0 || authUids.length > 25) {
    out.authorizedUids = (fallbackAccess.authorizedUids.length ? fallbackAccess.authorizedUids : [fallbackAccess.ownerUid]).slice(0, 25);
  }
  if (!('productCode' in out) && (typeof liveData.productCode !== 'string' || liveData.productCode.length === 0)) {
    out.productCode = 'SLP-000';
  }
  if (!('name' in out) && (typeof liveData.name !== 'string' || liveData.name.length === 0)) {
    out.name = 'Product';
  }
  if (!('category' in out) && (typeof liveData.category !== 'string' || liveData.category.length === 0)) {
    out.category = 'General';
  }
  if (!('purchasePrice' in out) && (typeof liveData.purchasePrice !== 'number' || liveData.purchasePrice < 0)) {
    out.purchasePrice = Math.max(0, Number(liveData.purchasePrice) || 0);
  }
  if (!('sellingPrice' in out) && (typeof liveData.sellingPrice !== 'number' || liveData.sellingPrice < 0)) {
    out.sellingPrice = Math.max(0, Number(liveData.sellingPrice) || 0);
  }
  if (!('stock' in out) && typeof liveData.stock !== 'number') {
    out.stock = Number(liveData.stock) || 0;
  }
  if (!('taxRate' in out) && (typeof liveData.taxRate !== 'number' || liveData.taxRate < 0 || liveData.taxRate > 100)) {
    out.taxRate = Math.min(100, Math.max(0, Number(liveData.taxRate) || 0));
  }
  return out;
}

function readCachedJson<T>(key: string): T | null {
  if (encryptedCacheMem.has(key)) {
    return encryptedCacheMem.get(key) as T;
  }
  try {
    const raw = localStorage.getItem(key);
    if (!raw || isE2EEncryptedPayload(raw)) return null;
    const parsed = JSON.parse(raw) as T;
    encryptedCacheMem.set(key, parsed);
    // Migrate legacy plaintext cache entry into AES-256-GCM encrypted storage
    void encryptJsonE2E(parsed, key)
      .then((cipher) => {
        try {
          localStorage.setItem(key, cipher);
        } catch {
          // ignore
        }
      })
      .catch(() => {});
    return parsed;
  } catch {
    return null;
  }
}

async function hydrateEncryptedCacheKey<T>(key: string): Promise<T | null> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    if (isE2EEncryptedPayload(raw)) {
      const val = await decryptJsonE2E<T>(raw, key);
      encryptedCacheMem.set(key, val);
      return val;
    }
    const parsed = JSON.parse(raw) as T;
    encryptedCacheMem.set(key, parsed);
    void encryptJsonE2E(parsed, key)
      .then((cipher) => {
        try {
          localStorage.setItem(key, cipher);
        } catch {
          // ignore
        }
      })
      .catch(() => {});
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedJson(key: string, val: unknown): void {
  encryptedCacheMem.set(key, val);
  void encryptJsonE2E(val, key)
    .then((cipher) => {
      try {
        localStorage.setItem(key, cipher);
      } catch {
        // ignore storage quota errors
      }
    })
    .catch(() => {});
}

export interface CartItemInput {
  productId: string;
  productCode: string;
  productName: string;
  variantLabel?: string;
  barcode?: string;
  imageUrl?: string;
  quantity: number;
  fixedPrice?: number;
  unitPrice: number;
  discount: number;
  taxRate: number;
}

export interface CreateBillPayload {
  idempotencyKey: string;
  customerId?: string;
  customerName: string;
  customerMobile?: string;
  customerAddress?: string;
  items: CartItemInput[];
  overallDiscount: number;
  gstType: GstType;
  labourCharge?: number;
  labourRatePerPiece?: number;
  autoCharge?: number;
  amountPaid: number;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  notes?: string;
}

export interface EditBillPayload {
  billId: string;
  customerName: string;
  customerMobile?: string;
  customerAddress?: string;
  items: CartItemInput[];
  overallDiscount: number;
  gstType: GstType;
  labourCharge?: number;
  labourRatePerPiece?: number;
  autoCharge?: number;
  amountPaid: number;
  paymentMethod: PaymentMethod;
  notes?: string;
}

interface BillingDataContextValue {
  business: Business | null;
  businessSettings: BusinessSettings | null;
  upiSetting: UpiSetting | null;
  users: UserAccount[];
  invites: InviteRecord[];
  devices: DeviceSession[];
  categories: Category[];
  products: Product[];
  removedProducts: Product[];
  customers: Customer[];
  bills: Bill[];
  removedBills: Bill[];
  billItems: BillItem[];
  payments: PaymentRecord[];
  invoices: InvoiceRecord[];
  inventoryTransactions: InventoryTransaction[];
  notifications: NotificationItem[];
  messageLogs: MessageLog[];
  auditLogs: AuditLog[];
  labourWorks: LabourWork[];
  shopEntries: ShopEntry[];
  approvalRequests: ApprovalRequest[];
  syncState: SyncState;
  pendingSyncCount: number;
  cloudNotice: { id: number; status: 'offline' | 'syncing' | 'synced'; message: string } | null;
  dismissCloudNotice: () => void;
  lastSyncedAt: Date | null;
  loadingData: boolean;
  createBillAtomic: (payload: CreateBillPayload) => Promise<Bill>;
  editBillAtomic: (payload: EditBillPayload) => Promise<void>;
  recordPaymentAtomic: (params: {
    billId: string;
    amount: number;
    method: 'Cash' | 'UPI' | 'Bank Transfer' | 'Other';
    referenceId?: string;
    notes?: string;
  }) => Promise<void>;
  cancelBillAtomic: (billId: string, reason: string) => Promise<void>;
  softDeleteBillAtomic: (billId: string) => Promise<void>;
  softDeleteBillsBulkAtomic: (billIds: string[]) => Promise<number>;
  restoreDeletedBillAtomic: (billId: string) => Promise<void>;
  permanentlyDeleteBillAtomic: (billId: string) => Promise<void>;
  recordRefundAtomic: (params: {
    billId: string;
    amount: number;
    method: 'Cash' | 'UPI' | 'Bank Transfer' | 'Other';
    reason: string;
  }) => Promise<void>;
  updateBillNotes: (billId: string, notes: string) => Promise<void>;
  togglePublicInvoiceRevoke: (billId: string, publicToken: string, revoked: boolean) => Promise<void>;
  saveProduct: (product: Partial<Product> & { name: string; category: string; purchasePrice: number; sellingPrice: number; stock: number; taxRate: number }) => Promise<string>;
  deleteProduct: (productId: string) => Promise<void>;
  restoreDeletedProduct: (productId: string) => Promise<void>;
  permanentlyDeleteProduct: (productId: string) => Promise<void>;
  adjustStockAtomic: (
    productId: string,
    quantityChange: number,
    type: 'restock' | 'adjustment' | 'return',
    note: string,
    options?: { variantLabel?: string; mode?: 'add' | 'set'; exactQuantity?: number }
  ) => Promise<void>;
  addItemSizeStockAtomic: (params: {
    existingProductId?: string;
    newItemName?: string;
    newItemCategory?: string;
    newItemUnit?: string;
    sizeLabel: string;
    sellingPrice?: number;
    purchasePrice?: number;
    lowStockThreshold?: number;
    quantity: number;
    mode: 'add' | 'set';
    note?: string;
  }) => Promise<{ productId: string; productName: string; sizeLabel: string; newSizeStock: number; newTotalStock: number }>;
  saveCategory: (name: string, nameTe?: string, id?: string) => Promise<void>;
  saveCustomer: (customer: Partial<Customer> & { name: string }) => Promise<string>;
  saveLabourWork: (entry: {
    id?: string;
    workerName: string;
    workDone: string;
    workDate: string;
    wageAmount: number;
    paymentMethod: 'Cash' | 'UPI' | 'Bank Transfer' | 'Unpaid';
    note?: string;
  }) => Promise<string>;
  deleteLabourWork: (workId: string) => Promise<void>;
  saveShopEntry: (entry: {
    id?: string;
    entryDate: string;
    type: 'income' | 'expense';
    title: string;
    category?: string;
    amount: number;
    paymentMethod: 'Cash' | 'UPI' | 'Bank Transfer' | 'Other';
    note?: string;
  }) => Promise<string>;
  deleteShopEntry: (entryId: string) => Promise<void>;
  saveBusinessProfile: (updates: Partial<Business>) => Promise<void>;
  saveBusinessSettings: (updates: Partial<BusinessSettings>) => Promise<void>;
  saveUpiSettings: (updates: Partial<UpiSetting>) => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (notificationId: string) => Promise<void>;
  clearReadNotifications: () => Promise<number>;
  logMessageDispatch: (entry: Omit<MessageLog, 'id' | 'businessId' | 'ownerUid' | 'authorizedUids' | 'authorizedEmails' | 'sentByUid' | 'createdAt'>) => Promise<void>;
  inviteStaffMember: (params: {
    email: string;
    displayName: string;
    role: UserRole;
    canEditBills: boolean;
    canCancelBills: boolean;
    canViewReports: boolean;
    canManageProducts: boolean;
  }) => Promise<void>;
  createStaffAccountWithPassword: (params: {
    username: string;
    password: string;
    displayName: string;
    phoneNumber?: string;
    email?: string;
    role: UserRole;
    canEditBills: boolean;
    canCancelBills: boolean;
    canViewReports: boolean;
    canManageProducts: boolean;
  }) => Promise<{ uid: string; username: string; authEmail: string }>;
  adminUpdateUserCredentials: (
    uid: string,
    params: { username?: string }
  ) => Promise<void>;
  updateUserAccess: (uid: string, updates: Partial<UserAccount>) => Promise<void>;
  revokeInvite: (inviteId: string) => Promise<void>;
  setDeviceStatus: (deviceId: string, status: 'authorized' | 'revoked') => Promise<void>;
  submitProfileUpdateRequest: (params: {
    displayName: string;
    phoneNumber?: string;
    photoDataUrl?: string;
    username?: string;
    email?: string;
  }) => Promise<string>;
  requestBillEditApproval: (params: { billId: string; reason?: string }) => Promise<string>;
  requestBillDeleteApproval: (params: { billId: string; reason?: string }) => Promise<string>;
  requestStockUpdateApproval: (params: {
    productId: string;
    countedItems: number;
    mode: 'set' | 'add';
    countSummary?: string;
    reason?: string;
  }) => Promise<string>;
  reviewApprovalRequest: (params: {
    requestId: string;
    decision: 'approved' | 'rejected';
    decisionNote?: string;
  }) => Promise<void>;
  restoreCloudBackupArchive: (archive: TransactionBackupArchive) => Promise<RestoreBackupSummary>;
}

const BillingDataContext = createContext<BillingDataContextValue | null>(null);

function calculateBillTotalsLocal(params: {
  items: CartItemInput[];
  overallDiscount: number;
  taxEnabled: boolean;
  gstType: GstType;
  labourCharge?: number;
  autoCharge?: number;
  amountPaid: number;
}) {
  let subtotal = 0;
  let totalItemDiscount = 0;
  let totalTax = 0;

  const calculatedItems = params.items.map((item) => {
    const qty = Number(item.quantity);
    const price = Number(item.unitPrice);
    const itemDisc = Math.max(0, Number(item.discount || 0));
    const rate = 0;

    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      throw new Error(`Invalid quantity or price for ${item.productName || 'item'}`);
    }

    const gross = Math.round(qty * price * 100) / 100;
    const clampedDisc = Math.min(gross, Math.round(itemDisc * 100) / 100);
    const netBeforeTax = Math.round((gross - clampedDisc) * 100) / 100;
    const itemTax = 0;
    const lineTotal = netBeforeTax;

    subtotal += gross;
    totalItemDiscount += clampedDisc;

    return {
      productId: item.productId,
      productName: item.productName,
      quantity: qty,
      unitPrice: price,
      discount: clampedDisc,
      taxRate: rate,
      taxAmount: itemTax,
      lineTotal,
    };
  });

  subtotal = Math.round(subtotal * 100) / 100;
  totalItemDiscount = Math.round(totalItemDiscount * 100) / 100;
  totalTax = 0;

  const netBeforeOverallDisc = Math.max(0, subtotal - totalItemDiscount);
  const clampedOverallDisc = Math.min(
    netBeforeOverallDisc,
    Math.max(0, Math.round(Number(params.overallDiscount || 0) * 100) / 100)
  );
  const totalDiscount = Math.round((totalItemDiscount + clampedOverallDisc) * 100) / 100;
  const taxableAmount = Math.max(0, Math.round((subtotal - totalDiscount) * 100) / 100);
  const labourCharge = Math.max(0, Math.round((Number(params.labourCharge) || 0) * 100) / 100);
  const autoCharge = Math.max(0, Math.round((Number(params.autoCharge) || 0) * 100) / 100);
  const grandTotal = Math.round((taxableAmount + labourCharge + autoCharge) * 100) / 100;

  const cgstAmount = 0;
  const sgstAmount = 0;
  const igstAmount = 0;

  const paid = Math.min(grandTotal, Math.max(0, Math.round(Number(params.amountPaid || 0) * 100) / 100));
  const pendingBalance = Math.max(0, Math.round((grandTotal - paid) * 100) / 100);

  let paymentStatus: 'paid' | 'partial' | 'pending' = 'pending';
  if (pendingBalance === 0 && grandTotal > 0) paymentStatus = 'paid';
  else if (paid > 0 && pendingBalance > 0) paymentStatus = 'partial';

  return {
    items: calculatedItems,
    subtotal,
    discountAmount: totalDiscount,
    taxableAmount,
    gstType: 'NONE' as GstType,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalTax,
    labourCharge,
    autoCharge,
    grandTotal,
    amountPaid: paid,
    pendingBalance,
    paymentStatus,
  };
}

export const BillingDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { firebaseUser, activeUid, userAccount, deviceRevoked, accessDeniedReason, authReady, isAdmin, language } = useAuth();
  const languageRef = useRef(language);
  languageRef.current = language;
  const pickMsg = useCallback((en: string, te: string) => (languageRef.current === 'te' ? te : en), []);
  const isOnline = useOnlineStatus();

  const businessId = userAccount?.businessId || DEFAULT_BUSINESS_ID;
  const firebaseUid = firebaseUser?.uid || '';
  const firebaseEmailVerified = Boolean(firebaseUser?.emailVerified);
  const userUid = activeUid || firebaseUid || userAccount?.uid || '';
  const userEmail = (firebaseUser?.email || userAccount?.email || '').toLowerCase();
  const accountStatus = userAccount?.status || '';

  const [business, setBusiness] = useState<Business | null>(
    () => readFastDocCache<Business>(businessId, 'business') || readCachedJson<Business>(`slp_cached_biz_${businessId}`)
  );
  const [businessSettings, setBusinessSettings] = useState<BusinessSettings | null>(
    () => readFastDocCache<BusinessSettings>(businessId, 'businessSettings') || readCachedJson<BusinessSettings>(`slp_cached_settings_${businessId}`)
  );
  const [upiSetting, setUpiSetting] = useState<UpiSetting | null>(
    () => readFastDocCache<UpiSetting>(businessId, 'upiSetting') || readCachedJson<UpiSetting>(`slp_cached_upi_${businessId}`)
  );
  const [users, setUsers] = useState<UserAccount[]>(() => readFastCollectionCache<UserAccount>(businessId, 'users'));
  const [invites, setInvites] = useState<InviteRecord[]>(() => readFastCollectionCache<InviteRecord>(businessId, 'invites'));
  const [devices, setDevices] = useState<DeviceSession[]>(() => readFastCollectionCache<DeviceSession>(businessId, 'devices'));
  const [categories, setCategories] = useState<Category[]>(() => readFastCollectionCache<Category>(businessId, 'categories'));
  const [rawProducts, setRawProducts] = useState<Product[]>(() => readFastCollectionCache<Product>(businessId, 'products'));
  const [customers, setCustomers] = useState<Customer[]>(() => readFastCollectionCache<Customer>(businessId, 'customers'));
  const [rawBills, setRawBills] = useState<Bill[]>(() => readFastCollectionCache<Bill>(businessId, 'bills'));
  const [billItems, setBillItems] = useState<BillItem[]>(() => readFastCollectionCache<BillItem>(businessId, 'billItems'));
  const [payments, setPayments] = useState<PaymentRecord[]>(() => readFastCollectionCache<PaymentRecord>(businessId, 'payments'));
  const [invoices, setInvoices] = useState<InvoiceRecord[]>(() => readFastCollectionCache<InvoiceRecord>(businessId, 'invoices'));
  const [inventoryTransactions, setInventoryTransactions] = useState<InventoryTransaction[]>(() =>
    readFastCollectionCache<InventoryTransaction>(businessId, 'inventoryTransactions')
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>(() =>
    readFastCollectionCache<NotificationItem>(businessId, 'notifications')
  );
  const [messageLogs, setMessageLogs] = useState<MessageLog[]>(() => readFastCollectionCache<MessageLog>(businessId, 'messageLogs'));
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() => readFastCollectionCache<AuditLog>(businessId, 'auditLogs'));
  const [labourWorks, setLabourWorks] = useState<LabourWork[]>(() => readFastCollectionCache<LabourWork>(businessId, 'labourWorks'));
  const [shopEntries, setShopEntries] = useState<ShopEntry[]>(() => readFastCollectionCache<ShopEntry>(businessId, 'shopEntries'));
  const [approvalRequests, setApprovalRequests] = useState<ApprovalRequest[]>(() =>
    readFastCollectionCache<ApprovalRequest>(businessId, 'approvalRequests')
  );

  const [syncState, setSyncState] = useState<SyncState>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connected'
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() => getOfflineQueueCount(businessId));
  const [cloudNotice, setCloudNotice] = useState<{
    id: number;
    status: 'offline' | 'syncing' | 'synced';
    message: string;
  } | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [loadingData, setLoadingData] = useState<boolean>(
    () =>
      readFastCollectionCache<Product>(businessId, 'products').length === 0 &&
      !readFastDocCache<Business>(businessId, 'business') &&
      !readCachedJson(`slp_cached_biz_${businessId}`)
  );

  const submittedKeysRef = useRef<Set<string>>(new Set());
  const pendingColsRef = useRef<Set<string>>(new Set());
  const wasOfflineRef = useRef<boolean>(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const hadOfflineMutationsRef = useRef<boolean>(getOfflineQueueCount(businessId) > 0);
  const syncingQueueRef = useRef<boolean>(false);
  const noticeTimerRef = useRef<number | null>(null);
  const hasLoadedOnceRef = useRef<boolean>(
    readFastCollectionCache<Product>(businessId, 'products').length > 0 ||
      Boolean(readFastDocCache<Business>(businessId, 'business')) ||
      Boolean(readCachedJson(`slp_cached_biz_${businessId}`))
  );
  const activeSubKeyRef = useRef<string>('');
  const purgedExpiredRef = useRef<boolean>(false);

  const products = useMemo(() => rawProducts.filter((p) => !p.isDeleted), [rawProducts]);
  const removedProducts = useMemo(
    () =>
      rawProducts
        .filter((p) => Boolean(p.isDeleted))
        .sort((a, b) => Number(b.deletedAtMs || 0) - Number(a.deletedAtMs || 0)),
    [rawProducts]
  );

  const bills = useMemo(() => rawBills.filter((b) => !b.isDeleted), [rawBills]);
  const removedBills = useMemo(
    () =>
      rawBills
        .filter((b) => Boolean(b.isDeleted))
        .sort((a, b) => Number(b.deletedAtMs || 0) - Number(a.deletedAtMs || 0)),
    [rawBills]
  );

  // Unified actor identity supporting online Firebase Auth and offline-unlocked cached sessions
  const actorUser = useMemo(
    () => (userUid ? { uid: userUid, email: userEmail } : null),
    [userUid, userEmail]
  );

  // Hydrate AES-256-GCM encrypted business/settings/UPI caches on startup
  useEffect(() => {
    let active = true;
    void Promise.all([
      hydrateEncryptedCacheKey<Business>(`slp_cached_biz_${businessId}`),
      hydrateEncryptedCacheKey<BusinessSettings>(`slp_cached_settings_${businessId}`),
      hydrateEncryptedCacheKey<UpiSetting>(`slp_cached_upi_${businessId}`),
    ]).then(([biz, settings, upi]) => {
      if (!active) return;
      if (biz) setBusiness((prev) => prev || biz);
      if (settings) setBusinessSettings((prev) => prev || settings);
      if (upi) setUpiSetting((prev) => prev || upi);
    });
    return () => {
      active = false;
    };
  }, [businessId]);

  // Persist security/intrusion warnings to Firestore so the Owner receives immediate real-time alerts
  useEffect(() => {
    if (!firebaseUid || !userAccount) {
      registerOwnerSecurityAlertSink(null);
      return;
    }
    const ownerUidVal = business?.ownerUid || userAccount.ownerUid || firebaseUid;
    const authUids = Array.from(
      new Set([ownerUidVal, firebaseUid, ...(business?.authorizedUids || []), ...(userAccount.authorizedUids || [])].filter(Boolean))
    );
    const authEmails = Array.from(
      new Set([...BOOT_ADMIN_EMAILS, ...(business?.authorizedEmails || [])].map((e) => e.toLowerCase()).filter(Boolean))
    ).slice(0, 25);

    registerOwnerSecurityAlertSink(async (event) => {
      if (!navigator.onLine) return;
      const notifId = generateSafeId('sec_notif');
      try {
        await setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          businessId,
          ownerUid: ownerUidVal,
          authorizedUids: authUids,
          authorizedEmails: authEmails,
          title: event.title.slice(0, 160),
          message: event.message.slice(0, 400),
          type: 'security_alert',
          relatedRecordType: 'security',
          relatedRecordId: event.id,
          creatorName: 'Security Shield',
          isRead: false,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Never block UI if security log write fails offline
      }
    });

    return () => {
      registerOwnerSecurityAlertSink(null);
    };
  }, [firebaseUid, userAccount, business, businessId]);

  const showNotice = useCallback(
    (status: 'offline' | 'syncing' | 'synced', message: string, autoHideMs?: number) => {
      if (status === 'offline') {
        hadOfflineMutationsRef.current = true;
      }
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      setCloudNotice({ id: Date.now(), status, message });
      if (autoHideMs) {
        noticeTimerRef.current = window.setTimeout(() => {
          setCloudNotice(null);
        }, autoHideMs);
      }
    },
    []
  );

  const dismissCloudNotice = useCallback(() => {
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setCloudNotice(null);
  }, []);

  const mergeQueuedIntoCollection = useCallback(
    <T extends { id?: string }>(colName: string, incomingList: T[]): T[] => {
      const queue = getOfflineQueue(businessId);
      if (queue.length === 0) return incomingList;

      if (colName === 'bills') {
        const queuedBills = queue
          .filter((op): op is OfflineCreateBillOp => op.kind === 'create_bill')
          .map((op) => op.bill as unknown as T);
        const existingIds = new Set(incomingList.map((i) => i.id));
        const missing = queuedBills.filter((b) => b.id && !existingIds.has(b.id));
        return [...missing, ...incomingList];
      }
      if (colName === 'billItems') {
        const queuedItems = queue
          .filter((op): op is OfflineCreateBillOp => op.kind === 'create_bill')
          .flatMap((op) => op.billItems as unknown as T[]);
        const existingIds = new Set(incomingList.map((i) => i.id));
        const missing = queuedItems.filter((it) => it.id && !existingIds.has(it.id));
        return [...missing, ...incomingList];
      }
      if (colName === 'invoices') {
        const queuedInvs = queue
          .filter((op): op is OfflineCreateBillOp => op.kind === 'create_bill')
          .map((op) => op.invoice as unknown as T);
        const existingIds = new Set(incomingList.map((i) => i.id));
        const missing = queuedInvs.filter((inv) => inv.id && !existingIds.has(inv.id));
        return [...missing, ...incomingList];
      }
      if (colName === 'payments') {
        const queuedPays = queue
          .filter((op): op is OfflineCreateBillOp => op.kind === 'create_bill' && Boolean(op.payment))
          .map((op) => op.payment as unknown as T);
        const existingIds = new Set(incomingList.map((i) => i.id));
        const missing = queuedPays.filter((p) => p.id && !existingIds.has(p.id));
        return [...missing, ...incomingList];
      }
      if (colName === 'approvalRequests') {
        const queuedReqs = queue
          .filter(
            (
              op
            ): op is Extract<OfflineQueueOp, { kind: 'request_bill_delete' | 'request_stock_update' }> =>
              op.kind === 'request_bill_delete' || op.kind === 'request_stock_update'
          )
          .map((op) => op.approvalRequest as unknown as T);
        const existingIds = new Set(incomingList.map((i) => i.id));
        const missing = queuedReqs.filter((r) => r.id && !existingIds.has(r.id));
        return [...missing, ...incomingList];
      }
      if (colName === 'notifications') {
        const deletedIds = new Set(
          queue
            .filter((op): op is Extract<OfflineQueueOp, { kind: 'delete_notification' }> => op.kind === 'delete_notification')
            .map((op) => op.notificationId)
        );
        const readIds = new Set(
          queue
            .filter((op): op is Extract<OfflineQueueOp, { kind: 'mark_notification_read' }> => op.kind === 'mark_notification_read')
            .map((op) => op.notificationId)
        );
        const queuedNotifs = queue
          .filter(
            (op) =>
              op.kind === 'create_bill' ||
              op.kind === 'request_bill_delete' ||
              op.kind === 'request_stock_update'
          )
          .map((op) => ('notification' in op ? (op.notification as unknown as T) : null))
          .filter((n): n is T => Boolean(n && n.id && !deletedIds.has(n.id)));

        const existingIds = new Set(incomingList.map((i) => i.id));
        const filtered = incomingList
          .filter((n) => !n.id || !deletedIds.has(n.id))
          .map((n) => (n.id && readIds.has(n.id) ? ({ ...n, isRead: true } as T) : n));
        const missing = queuedNotifs.filter((n) => n.id && !existingIds.has(n.id));
        return [...missing, ...filtered];
      }
      if (colName === 'products') {
        const billOps = queue.filter((op): op is OfflineCreateBillOp => op.kind === 'create_bill');
        if (billOps.length === 0) return incomingList;
        const deltaMap = new Map<string, number>();
        for (const op of billOps) {
          for (const d of op.stockDeltas) {
            deltaMap.set(d.productId, (deltaMap.get(d.productId) || 0) + d.quantity);
          }
        }
        return incomingList.map((p) => {
          const prod = p as unknown as Product;
          const sold = deltaMap.get(prod.id) || 0;
          if (!sold) return p;
          return { ...prod, stock: Number(prod.stock || 0) - sold } as unknown as T;
        });
      }
      return incomingList;
    },
    [businessId]
  );

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      setSyncState('offline');
    } else if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      const queuedCount = getOfflineQueueCount(businessId);
      if (hadOfflineMutationsRef.current || pendingColsRef.current.size > 0 || queuedCount > 0) {
        setSyncState('synchronizing');
        waitForPendingWrites(db)
          .then(() => {
            if (getOfflineQueueCount(businessId) === 0) {
              hadOfflineMutationsRef.current = false;
              pendingColsRef.current.clear();
              setPendingSyncCount(0);
              setSyncState('connected');
              setLastSyncedAt(new Date());
              showNotice(
                'synced',
                pickMsg('Offline changes synced to cloud', 'ఆఫ్‌లైన్ మార్పులు క్లౌడ్‌కు సింక్ అయ్యాయి'),
                3200
              );
            }
          })
          .catch(() => {
            setSyncState('connected');
          });
      } else {
        setSyncState('connected');
      }
    } else {
      setSyncState((prev) => (prev === 'offline' ? 'connected' : prev));
    }
  }, [isOnline, businessId, showNotice, pickMsg]);

  useEffect(() => {
    if (!authReady || !userUid || accountStatus !== 'active' || accessDeniedReason || deviceRevoked) {
      activeSubKeyRef.current = '';
      setLoadingData(false);
      return;
    }

    const subKey = `${userUid}::${businessId}::${isAdmin}`;
    activeSubKeyRef.current = subKey;

    if (!hasLoadedOnceRef.current) {
      setLoadingData(true);
    }

    const isBoot = Boolean((firebaseUid ? firebaseEmailVerified : true) && isBootAdminEmail(userEmail));

    const buildScopedQuery = (colName: string) => {
      if (isBoot || userAccount?.businessId === businessId) {
        return query(collection(db, colName), where('businessId', '==', businessId));
      }
      return query(collection(db, colName), where('authorizedUids', 'array-contains', userUid));
    };

    // Offline-unlocked session without an active Firebase Auth token:
    // Hydrate immediately from our durable fast local cache (survives reloads & restarts!) + Firestore memory cache.
    if (!firebaseUid) {
      let cancelled = false;
      setSyncState('offline');
      setPendingSyncCount(getOfflineQueueCount(businessId));

      const fastBiz = readFastDocCache<Business>(businessId, 'business');
      const fastSettings = readFastDocCache<BusinessSettings>(businessId, 'businessSettings');
      const fastUpi = readFastDocCache<UpiSetting>(businessId, 'upiSetting');
      if (fastBiz) setBusiness(fastBiz);
      if (fastSettings) setBusinessSettings(fastSettings);
      if (fastUpi) setUpiSetting(fastUpi);

      const hydrateOfflineCol = <T extends { id?: string }>(
        colName: string,
        setter: React.Dispatch<React.SetStateAction<T[]>>
      ) => {
        const cachedList = readFastCollectionCache<T>(businessId, colName);
        const merged = mergeQueuedIntoCollection<T>(colName, cachedList);
        if (merged.length > 0) {
          setter(merged);
        }
      };

      hydrateOfflineCol<DeviceSession>('devices', setDevices);
      hydrateOfflineCol<Category>('categories', setCategories);
      hydrateOfflineCol<Product>('products', setRawProducts);
      hydrateOfflineCol<Customer>('customers', setCustomers);
      hydrateOfflineCol<Bill>('bills', setRawBills);
      hydrateOfflineCol<BillItem>('billItems', setBillItems);
      hydrateOfflineCol<PaymentRecord>('payments', setPayments);
      hydrateOfflineCol<InvoiceRecord>('invoices', setInvoices);
      hydrateOfflineCol<InventoryTransaction>('inventoryTransactions', setInventoryTransactions);
      hydrateOfflineCol<NotificationItem>('notifications', setNotifications);
      hydrateOfflineCol<MessageLog>('messageLogs', setMessageLogs);
      hydrateOfflineCol<AuditLog>('auditLogs', setAuditLogs);
      hydrateOfflineCol<LabourWork>('labourWorks', setLabourWorks);
      hydrateOfflineCol<ShopEntry>('shopEntries', setShopEntries);
      hydrateOfflineCol<ApprovalRequest>('approvalRequests', setApprovalRequests);

      hasLoadedOnceRef.current = true;
      setLoadingData(false);

      const loadCacheCol = async <T extends { id?: string }>(
        colName: string,
        setter: React.Dispatch<React.SetStateAction<T[]>>,
        sortDescByCreatedAt = true
      ) => {
        try {
          const snap = await getDocsFromCache(buildScopedQuery(colName));
          if (cancelled || snap.empty) return;
          const list = snap.docs.map((d) => d.data() as T & { createdAt?: unknown });
          if (sortDescByCreatedAt) {
            list.sort((a, b) => formatTimestamp(b.createdAt).getTime() - formatTimestamp(a.createdAt).getTime());
          }
          const merged = mergeQueuedIntoCollection<T>(colName, list as T[]);
          setter(merged);
          writeFastCollectionCache(businessId, colName, merged);
        } catch {
          // Local fast cache already hydrated above
        }
      };

      void Promise.all([
        getDocFromCache(doc(db, 'businesses', businessId))
          .then((snap) => {
            if (!cancelled && snap.exists()) {
              const data = snap.data() as Business;
              setBusiness(data);
              writeFastDocCache(businessId, 'business', data);
            }
          })
          .catch(() => {}),
        getDocFromCache(doc(db, 'businessSettings', businessId))
          .then((snap) => {
            if (!cancelled && snap.exists()) {
              const data = snap.data() as BusinessSettings;
              setBusinessSettings(data);
              writeFastDocCache(businessId, 'businessSettings', data);
            }
          })
          .catch(() => {}),
        getDocFromCache(doc(db, 'upiSettings', businessId))
          .then((snap) => {
            if (!cancelled && snap.exists()) {
              const data = snap.data() as UpiSetting;
              setUpiSetting(data);
              writeFastDocCache(businessId, 'upiSetting', data);
            }
          })
          .catch(() => {}),
        loadCacheCol<DeviceSession>('devices', setDevices),
        loadCacheCol<Category>('categories', setCategories, false),
        loadCacheCol<Product>('products', setRawProducts, false),
        loadCacheCol<Customer>('customers', setCustomers),
        loadCacheCol<Bill>('bills', setRawBills),
        loadCacheCol<BillItem>('billItems', setBillItems),
        loadCacheCol<PaymentRecord>('payments', setPayments),
        loadCacheCol<InvoiceRecord>('invoices', setInvoices),
        loadCacheCol<InventoryTransaction>('inventoryTransactions', setInventoryTransactions),
        loadCacheCol<NotificationItem>('notifications', setNotifications),
        loadCacheCol<MessageLog>('messageLogs', setMessageLogs),
        loadCacheCol<AuditLog>('auditLogs', setAuditLogs),
        loadCacheCol<LabourWork>('labourWorks', setLabourWorks),
        loadCacheCol<ShopEntry>('shopEntries', setShopEntries),
        loadCacheCol<ApprovalRequest>('approvalRequests', setApprovalRequests),
      ]);

      return () => {
        cancelled = true;
      };
    }

    const unsubs: Array<() => void> = [];

    const markReady = (sourceKey: string) => {
      pendingColsRef.current.delete(sourceKey);
      setPendingSyncCount(pendingColsRef.current.size + getOfflineQueueCount(businessId));
      if (navigator.onLine) {
        setSyncState('connected');
        setLastSyncedAt(new Date());
      } else {
        setSyncState('offline');
      }
    };

    const handleListenerError = (err: unknown, op: OperationType, path: string) => {
      if (isTransientFirestoreNetworkError(err)) {
        setSyncState('offline');
        setLoadingData(false);
        return;
      }
      setSyncState('error');
      handleFirestoreError(err, op, path);
    };

    unsubs.push(
      onSnapshot(
        doc(db, 'businesses', businessId),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Business;
            setBusiness(data);
            writeFastDocCache(businessId, 'business', data);
            writeCachedJson(`slp_cached_biz_${businessId}`, data);
          }
          markReady('businesses');
          hasLoadedOnceRef.current = true;
          setLoadingData(false);
        },
        (err) => handleListenerError(err, OperationType.GET, `businesses/${businessId}`)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'businessSettings', businessId),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as BusinessSettings;
            setBusinessSettings(data);
            writeFastDocCache(businessId, 'businessSettings', data);
            writeCachedJson(`slp_cached_settings_${businessId}`, data);
          }
          markReady('businessSettings');
        },
        (err) => handleListenerError(err, OperationType.GET, `businessSettings/${businessId}`)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'upiSettings', businessId),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as UpiSetting;
            setUpiSetting(data);
            writeFastDocCache(businessId, 'upiSetting', data);
            writeCachedJson(`slp_cached_upi_${businessId}`, data);
          }
          markReady('upiSettings');
        },
        (err) => handleListenerError(err, OperationType.GET, `upiSettings/${businessId}`)
      )
    );

    if (isAdmin) {
      const usersQ = isBoot
        ? query(collection(db, 'users'), where('businessId', '==', businessId))
        : query(collection(db, 'users'), where('authorizedUids', 'array-contains', userUid));
      unsubs.push(
        onSnapshot(
          usersQ,
          (snap) => {
            const list = snap.docs.map((d) => d.data() as UserAccount);
            setUsers(list);
            writeFastCollectionCache(businessId, 'users', list);
          },
          (err) => handleListenerError(err, OperationType.LIST, 'users')
        )
      );

      const invQ = isBoot
        ? query(collection(db, 'invites'), where('businessId', '==', businessId))
        : query(collection(db, 'invites'), where('authorizedUids', 'array-contains', userUid));
      unsubs.push(
        onSnapshot(
          invQ,
          (snap) => {
            const list = snap.docs.map((d) => d.data() as InviteRecord);
            setInvites(list);
            writeFastCollectionCache(businessId, 'invites', list);
          },
          (err) => handleListenerError(err, OperationType.LIST, 'invites')
        )
      );
    }

    const subscribeCol = <T extends { id?: string }>(
      colName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      sortDescByCreatedAt = true
    ) => {
      unsubs.push(
        onSnapshot(
          buildScopedQuery(colName),
          (snap) => {
            const list = snap.docs.map((d) => d.data() as T & { createdAt?: unknown });
            if (sortDescByCreatedAt) {
              list.sort((a, b) => formatTimestamp(b.createdAt).getTime() - formatTimestamp(a.createdAt).getTime());
            }
            const merged = mergeQueuedIntoCollection<T>(colName, list as T[]);
            setter(merged);
            writeFastCollectionCache(businessId, colName, merged);
            markReady(colName);
          },
          (err) => handleListenerError(err, OperationType.LIST, colName)
        )
      );
    };

    subscribeCol<DeviceSession>('devices', setDevices);
    subscribeCol<Category>('categories', setCategories, false);
    subscribeCol<Product>('products', setRawProducts, false);
    subscribeCol<Customer>('customers', setCustomers);
    subscribeCol<Bill>('bills', setRawBills);
    subscribeCol<BillItem>('billItems', setBillItems);
    subscribeCol<PaymentRecord>('payments', setPayments);
    subscribeCol<InvoiceRecord>('invoices', setInvoices);
    subscribeCol<InventoryTransaction>('inventoryTransactions', setInventoryTransactions);
    subscribeCol<NotificationItem>('notifications', setNotifications);
    subscribeCol<MessageLog>('messageLogs', setMessageLogs);
    subscribeCol<AuditLog>('auditLogs', setAuditLogs);
    subscribeCol<LabourWork>('labourWorks', setLabourWorks);
    subscribeCol<ShopEntry>('shopEntries', setShopEntries);
    subscribeCol<ApprovalRequest>('approvalRequests', setApprovalRequests);

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, firebaseUid, firebaseEmailVerified, userUid, userEmail, accountStatus, accessDeniedReason, deviceRevoked, businessId, userAccount?.businessId, isAdmin, mergeQueuedIntoCollection]);

  const accessContext = useMemo(() => {
    const ownerUid = business?.ownerUid || userAccount?.ownerUid || userUid || '';
    const activeUserUids = users.filter((u) => u.status === 'active').map((u) => u.uid);
    const mergedUids = [
      ...new Set([
        ...(ownerUid ? [ownerUid] : []),
        ...(userUid ? [userUid] : []),
        ...(business?.authorizedUids || []),
        ...(userAccount?.authorizedUids || []),
        ...activeUserUids,
      ]),
    ].slice(0, 25);
    const authorizedUids = mergedUids.length ? mergedUids : ownerUid ? [ownerUid] : [];
    const authorizedEmails = Array.from(
      new Set([
        ...BOOT_ADMIN_EMAILS,
        ...(business?.authorizedEmails || []),
        ...(userEmail ? [userEmail] : []),
      ].map((e) => e.toLowerCase()).filter(Boolean))
    ).slice(0, 25);
    return { ownerUid, authorizedUids, authorizedEmails };
  }, [business, userAccount, userUid, userEmail, users]);

  // Automatic Durable Offline Queue -> Cloud Sync Runner (syncs all offline staff bills, requests & changes to Owner as soon as online!)
  const flushOfflineSyncQueue = useCallback(async () => {
    if (syncingQueueRef.current) return;
    if (!navigator.onLine || !firebaseUid || !authReady || accountStatus !== 'active') return;
    const queue = getOfflineQueue(businessId);
    if (queue.length === 0) return;

    syncingQueueRef.current = true;
    setSyncState('synchronizing');
    let syncedCount = 0;

    type SyncWriteOp =
      | { type: 'set'; ref: ReturnType<typeof doc>; data: Record<string, unknown>; critical?: boolean }
      | { type: 'update'; ref: ReturnType<typeof doc>; data: Record<string, unknown>; critical?: boolean };

    const commitSyncChunks = async (ops: SyncWriteOp[]) => {
      const CHUNK_SIZE = 3;
      for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
        const chunk = ops.slice(i, i + CHUNK_SIZE);
        try {
          const batch = writeBatch(db);
          for (const op of chunk) {
            if (op.type === 'set') batch.set(op.ref, op.data);
            else batch.update(op.ref, op.data);
          }
          await batch.commit();
        } catch {
          for (const op of chunk) {
            try {
              if (op.type === 'set') await setDoc(op.ref, op.data);
              else await updateDoc(op.ref, op.data);
            } catch (singleErr) {
              if (op.critical) {
                throw singleErr;
              }
              console.warn('Non-critical offline sync op skipped:', op.ref.path, singleErr);
            }
          }
        }
      }
    };

    try {
      const ownerUid = accessContext.ownerUid || business?.ownerUid || userAccount?.ownerUid || firebaseUid;
      const authorizedUids = accessContext.authorizedUids.length ? accessContext.authorizedUids : [ownerUid, firebaseUid];
      const authorizedEmails = accessContext.authorizedEmails;

      // Batch-check existing cloud bill IDs upfront (1 query per 30 IDs) to eliminate N+1 getDoc per queued op
      const queuedCreateBillIds = queue
        .filter((op): op is OfflineCreateBillOp => op.kind === 'create_bill')
        .map((op) => op.bill.id);
      const existingCloudBillIds = new Set<string>();
      if (queuedCreateBillIds.length > 0 && navigator.onLine) {
        const uniqueIds = [...new Set(queuedCreateBillIds)];
        const chunks: string[][] = [];
        for (let i = 0; i < uniqueIds.length; i += 30) {
          chunks.push(uniqueIds.slice(i, i + 30));
        }
        await Promise.all(
          chunks.map(async (chunk) => {
            try {
              const snap = await getDocs(
                query(collection(db, 'bills'), where('businessId', '==', businessId), where(documentId(), 'in', chunk))
              );
              snap.forEach((d) => existingCloudBillIds.add(d.id));
            } catch {
              const hits = await Promise.all(
                chunk.map((id) => getDoc(doc(db, 'bills', id)).then((s) => (s.exists() ? id : null)).catch(() => null))
              );
              hits.forEach((id) => {
                if (id) existingCloudBillIds.add(id);
              });
            }
          })
        );
      }

      for (const op of queue) {
        if (!navigator.onLine) break;
        try {
          if (op.kind === 'create_bill') {
            // Idempotency guard using batched lookup (zero N+1 getDoc reads)
            if (existingCloudBillIds.has(op.bill.id)) {
              removeOfflineOp(op.opId);
              syncedCount += 1;
              continue;
            }

            const billPayload: Record<string, unknown> = {
              ...op.bill,
              ownerUid,
              authorizedUids,
              authorizedEmails,
              createdByUid: firebaseUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };

            const pubPayload: Record<string, unknown> = {
              ...op.publicInvoice,
              ownerUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };

            const notifPayload: Record<string, unknown> = {
              ...op.notification,
              ownerUid,
              authorizedUids,
              authorizedEmails,
              title: `${op.notification.title}`.slice(0, 160),
              message: `${op.notification.message}`.slice(0, 400),
              isRead: false,
              createdAt: serverTimestamp(),
            };

            const opsToCommit: SyncWriteOp[] = [
              {
                type: 'update',
                ref: doc(db, 'businesses', businessId),
                data: {
                  nextBillNumber: increment(1),
                  updatedAt: serverTimestamp(),
                },
              },
              {
                type: 'set',
                ref: doc(db, 'bills', op.bill.id),
                critical: true,
                data: billPayload,
              },
              {
                type: 'set',
                ref: doc(db, 'publicInvoices', op.publicInvoice.token),
                data: pubPayload,
              },
              {
                type: 'set',
                ref: doc(db, 'notifications', op.notification.id),
                data: notifPayload,
              },
            ];

            if (op.customerUpdate) {
              opsToCommit.push({
                type: 'update',
                ref: doc(db, 'customers', op.customerUpdate.existingCustomerId),
                data: {
                  totalPurchases: increment(op.customerUpdate.grandTotal),
                  outstandingBalance: increment(op.customerUpdate.pendingBalance),
                  billCount: increment(1),
                  lastPurchaseAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                },
              });
            } else if (op.newCustomer) {
              opsToCommit.push({
                type: 'set',
                ref: doc(db, 'customers', op.newCustomer.id),
                data: {
                  ...op.newCustomer,
                  ownerUid,
                  authorizedUids,
                  authorizedEmails,
                  lastPurchaseAt: serverTimestamp(),
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                },
              });
            }

            if (op.payment) {
              opsToCommit.push({
                type: 'set',
                ref: doc(db, 'payments', op.payment.id),
                data: {
                  ...op.payment,
                  ownerUid,
                  authorizedUids,
                  authorizedEmails,
                  recordedByUid: firebaseUid,
                  createdAt: serverTimestamp(),
                },
              });
            }

            opsToCommit.push({
              type: 'set',
              ref: doc(db, 'invoices', op.invoice.id),
              data: {
                ...op.invoice,
                ownerUid,
                authorizedUids,
                authorizedEmails,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
            });

            for (const item of op.billItems) {
              opsToCommit.push({
                type: 'set',
                ref: doc(db, 'billItems', item.id),
                data: {
                  ...item,
                  ownerUid,
                  authorizedUids,
                  authorizedEmails,
                  createdAt: serverTimestamp(),
                },
              });
            }

            const syncProdAgg = new Map<
              string,
              { totalQty: number; variantDeltas: Map<string, number> }
            >();
            for (const delta of op.stockDeltas) {
              const cur = syncProdAgg.get(delta.productId) || {
                totalQty: 0,
                variantDeltas: new Map<string, number>(),
              };
              cur.totalQty += delta.quantity;
              const vLbl = (delta.variantLabel || '').trim();
              if (vLbl) {
                cur.variantDeltas.set(vLbl, (cur.variantDeltas.get(vLbl) || 0) + delta.quantity);
              }
              syncProdAgg.set(delta.productId, cur);

              const cleanVariantLabel = (delta.variantLabel || '').trim().slice(0, 80);
              opsToCommit.push({
                type: 'set',
                ref: doc(db, 'inventoryTransactions', delta.invTxId),
                data: {
                  id: delta.invTxId,
                  businessId,
                  ownerUid,
                  authorizedUids,
                  authorizedEmails,
                  productId: delta.productId,
                  productName: delta.productName,
                  ...(cleanVariantLabel ? { variantLabel: cleanVariantLabel } : {}),
                  type: 'sale',
                  quantityChange: -delta.quantity,
                  previousStock: delta.prevStock,
                  newStock: delta.nextStock,
                  billId: op.bill.id,
                  billNumber: op.bill.billNumber,
                  note: `Sold offline via ${op.bill.billNumber}${cleanVariantLabel ? ` (${cleanVariantLabel})` : ''} (synced)`.slice(0, 300),
                  createdByUid: firebaseUid,
                  createdAt: serverTimestamp(),
                },
              });
              if (delta.lowNotifId) {
                opsToCommit.push({
                  type: 'set',
                  ref: doc(db, 'notifications', delta.lowNotifId),
                  data: {
                    id: delta.lowNotifId,
                    businessId,
                    ownerUid,
                    authorizedUids,
                    authorizedEmails,
                    title: `Low Stock Alert: ${delta.productName}`.slice(0, 160),
                    message: `Remaining stock is ${delta.nextStock} ${delta.unit || 'units'} after ${op.bill.billNumber}.`.slice(0, 400),
                    type: 'low_stock',
                    relatedRecordType: 'product',
                    relatedRecordId: delta.productId,
                    billNumber: op.bill.billNumber,
                    creatorName: op.bill.createdByName,
                    isRead: false,
                    createdAt: serverTimestamp(),
                  },
                });
              }
            }

            syncProdAgg.forEach((agg, prodId) => {
              const cachedProd = products.find((p) => p.id === prodId);
              const prodPatch: Record<string, unknown> = {
                stock: increment(-agg.totalQty),
                updatedAt: serverTimestamp(),
              };
              if (cachedProd && hasVariantStocks(cachedProd.variantStocksSummary) && agg.variantDeltas.size > 0) {
                let runningSummary = cachedProd.variantStocksSummary || '';
                let runningTotal = Number(cachedProd.stock || 0);
                agg.variantDeltas.forEach((qtySold, vLbl) => {
                  const res = computeVariantStockUpdate({
                    currentVariantStocksSummary: runningSummary,
                    currentTotalStock: runningTotal,
                    variantLabel: vLbl,
                    quantity: -qtySold,
                    mode: 'add',
                  });
                  runningSummary = res.nextVariantStocksSummary;
                  runningTotal = res.nextTotalStock;
                });
                prodPatch.variantStocksSummary = runningSummary;
              }
              opsToCommit.push({
                type: 'update',
                ref: doc(db, 'products', prodId),
                data: prodPatch,
              });
            });

            opsToCommit.push({
              type: 'set',
              ref: doc(db, 'auditLogs', op.auditLog.id),
              data: {
                ...op.auditLog,
                ownerUid,
                authorizedUids,
                authorizedEmails,
                actorUid: firebaseUid,
                createdAt: serverTimestamp(),
              },
            });

            await commitSyncChunks(opsToCommit);
            removeOfflineOp(op.opId);
            syncedCount += 1;
          } else if (op.kind === 'request_bill_delete' || op.kind === 'request_stock_update') {
            const batch = writeBatch(db);
            batch.set(doc(db, 'approvalRequests', op.approvalRequest.id), {
              ...op.approvalRequest,
              ownerUid,
              authorizedUids,
              authorizedEmails,
              requesterUid: firebaseUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'notifications', op.notification.id), {
              ...op.notification,
              ownerUid,
              authorizedUids,
              authorizedEmails,
              isRead: false,
              createdAt: serverTimestamp(),
            });
            batch.set(doc(db, 'auditLogs', op.auditLog.id), {
              ...op.auditLog,
              ownerUid,
              authorizedUids,
              authorizedEmails,
              actorUid: firebaseUid,
              createdAt: serverTimestamp(),
            });
            await batch.commit();
            removeOfflineOp(op.opId);
            syncedCount += 1;
          } else if (op.kind === 'mark_notification_read') {
            await updateDoc(doc(db, 'notifications', op.notificationId), { isRead: true }).catch(() => {});
            removeOfflineOp(op.opId);
            syncedCount += 1;
          } else if (op.kind === 'delete_notification') {
            if (!isAdmin) {
              await updateDoc(doc(db, 'notifications', op.notificationId), { isRead: true }).catch(() => {});
            }
            await deleteDoc(doc(db, 'notifications', op.notificationId)).catch(() => {});
            removeOfflineOp(op.opId);
            syncedCount += 1;
          }
        } catch (opErr) {
          console.warn('Offline queue item deferred for retry:', op.kind, op.opId, opErr);
          if (isTransientFirestoreNetworkError(opErr) || !navigator.onLine) {
            break;
          }
        }
      }
    } finally {
      syncingQueueRef.current = false;
      const remaining = getOfflineQueueCount(businessId);
      setPendingSyncCount(pendingColsRef.current.size + remaining);
      if (syncedCount > 0 && remaining === 0) {
        hadOfflineMutationsRef.current = false;
        setSyncState('connected');
        setLastSyncedAt(new Date());
        showNotice(
          'synced',
          pickMsg(
            `${syncedCount} offline update${syncedCount === 1 ? '' : 's'} synced to cloud & owner`,
            `${syncedCount} ఆఫ్‌లైన్ మార్పులు క్లౌడ్ & యజమానికి సింక్ అయ్యాయి`
          ),
          3600
        );
      } else if (navigator.onLine) {
        setSyncState('connected');
      } else {
        setSyncState('offline');
      }
    }
  }, [firebaseUid, authReady, accountStatus, businessId, accessContext, business?.ownerUid, userAccount?.ownerUid, isAdmin, showNotice, pickMsg]);

  useEffect(() => {
    if (!isOnline || !firebaseUid || !authReady || accountStatus !== 'active') return;
    void flushOfflineSyncQueue();
    const onOnlineEvent = () => void flushOfflineSyncQueue();
    window.addEventListener('online', onOnlineEvent);
    const interval = window.setInterval(() => {
      if (navigator.onLine && getOfflineQueueCount(businessId) > 0) {
        void flushOfflineSyncQueue();
      }
    }, 12_000);
    return () => {
      window.removeEventListener('online', onOnlineEvent);
      window.clearInterval(interval);
    };
  }, [isOnline, firebaseUid, authReady, accountStatus, businessId, flushOfflineSyncQueue]);

  const createBillAtomic = useCallback(
    async (payload: CreateBillPayload): Promise<Bill> => {
      if (!actorUser || !userAccount) {
        throw new Error(pickMsg('Authentication and business profile required.', 'లాగిన్ మరియు వ్యాపార ప్రొఫైల్ అవసరం.'));
      }
      const effectiveBusiness: Business = business || {
        id: businessId,
        name: 'Sri Lakshmi Penchil Narasimha Swamy Cement Works',
        proprietor: 'Armuri Prasad',
        phone: '9912179771',
        currency: 'INR',
        taxEnabled: false,
        defaultTaxRate: 0,
        billPrefix: 'SLP',
        nextBillNumber: 1001,
        ownerUid: accessContext.ownerUid || actorUser.uid,
        authorizedUids: accessContext.authorizedUids,
      };
      if (submittedKeysRef.current.has(payload.idempotencyKey)) {
        throw new Error(pickMsg('Duplicate bill submission blocked.', 'డూప్లికేట్ బిల్ సమర్పణ నిలిపివేయబడింది.'));
      }
      submittedKeysRef.current.add(payload.idempotencyKey);

      const effectiveUid = (auth.currentUser?.uid || actorUser.uid || '').trim().slice(0, 128);
      const safeOwnerUid = (accessContext.ownerUid || effectiveUid || 'owner').trim().slice(0, 128);
      const cleanedAuthUids = Array.from(
        new Set(
          [
            ...(Array.isArray(accessContext.authorizedUids) ? accessContext.authorizedUids : []),
            safeOwnerUid,
            effectiveUid,
          ]
            .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
            .map((u) => u.trim().slice(0, 128))
        )
      ).slice(0, 25);
      const safeAuthorizedUids = cleanedAuthUids.length ? cleanedAuthUids : [safeOwnerUid];
      const safeAuthorizedEmails = Array.from(
        new Set(
          (Array.isArray(accessContext.authorizedEmails) ? accessContext.authorizedEmails : [])
            .filter((e): e is string => typeof e === 'string' && e.trim().length > 0)
            .map((e) => e.trim().toLowerCase().slice(0, 160))
        )
      ).slice(0, 25);
      const isSafeDocId = (val?: string | null): val is string =>
        typeof val === 'string' && val.length >= 1 && val.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(val);
      const sanitizeSafeDocId = (val: string | undefined | null, prefix: string): string => {
        const cleaned = String(val || '')
          .trim()
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .slice(0, 120);
        return cleaned.length >= 1 ? cleaned : generateSafeId(prefix);
      };

      const useOfflineMode = !navigator.onLine || !firebaseUid || !auth.currentUser;
      if (useOfflineMode) setSyncState('offline');

      try {
        let calcData: ReturnType<typeof calculateBillTotalsLocal>;

        if (navigator.onLine && auth.currentUser) {
          try {
            const calcRes = await apiFetch('/api/bills/calculate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                items: payload.items,
                overallDiscount: payload.overallDiscount,
                taxEnabled: false,
                gstType: 'NONE',
                labourCharge: payload.labourCharge || 0,
                autoCharge: payload.autoCharge || 0,
                amountPaid: payload.amountPaid,
              }),
            });
            const json = await calcRes.json();
            if (!calcRes.ok) {
              if (calcRes.status === 400) {
                submittedKeysRef.current.delete(payload.idempotencyKey);
                throw new Error(json.error || pickMsg('Server financial validation failed.', 'సర్వర్ లెక్కల నిర్ధారణ విఫలమైంది.'));
              }
              throw new Error('FALLBACK_LOCAL_CALC');
            }
            calcData = json;
          } catch (fetchErr) {
            if (
              fetchErr instanceof Error &&
              fetchErr.message !== 'FALLBACK_LOCAL_CALC' &&
              (fetchErr.message.includes('validation') || fetchErr.message.includes('line item') || fetchErr.message.includes('Maximum 200'))
            ) {
              throw fetchErr;
            }
            calcData = calculateBillTotalsLocal({
              items: payload.items,
              overallDiscount: payload.overallDiscount,
              taxEnabled: false,
              gstType: 'NONE',
              labourCharge: payload.labourCharge || 0,
              autoCharge: payload.autoCharge || 0,
              amountPaid: payload.amountPaid,
            });
          }
        } else {
          calcData = calculateBillTotalsLocal({
            items: payload.items,
            overallDiscount: payload.overallDiscount,
            taxEnabled: false,
            gstType: 'NONE',
            labourCharge: payload.labourCharge || 0,
            autoCharge: payload.autoCharge || 0,
            amountPaid: payload.amountPaid,
          });
        }

        const billId = generateSafeId('bill');
        const publicToken = generateSecureToken();
        const verificationBarcode = generateUniqueMixedBarcode();
        const invoiceId = generateSafeId('inv');
        const creatorName = (userAccount.displayName || actorUser.email || 'Staff').trim().slice(0, 120) || 'Staff';
        const safeCustomerName = (payload.customerName || '').trim().slice(0, 160) || 'Walk-in Customer';
        const safeCustomerMobile = (payload.customerMobile || '').trim().slice(0, 30);
        const safeCustomerAddress = (payload.customerAddress || '').trim().slice(0, 400);
        const safeCustomerId = isSafeDocId(payload.customerId) ? payload.customerId : '';
        const allowedPayMethods: PaymentMethod[] = ['Cash', 'UPI', 'Bank Transfer', 'Other', 'Unpaid'];
        const normalizedPayMethod: PaymentMethod = allowedPayMethods.includes(payload.paymentMethod)
          ? payload.paymentMethod
          : calcData.amountPaid > 0
            ? 'Cash'
            : 'Unpaid';
        const effectivePaymentMethod: PaymentMethod =
          calcData.amountPaid > 0 ? (normalizedPayMethod === 'Unpaid' ? 'Cash' : normalizedPayMethod) : 'Unpaid';
        const createdItemIds = payload.items.map(() => generateSafeId('bi'));
        const createdPaymentId = calcData.amountPaid > 0 && effectivePaymentMethod !== 'Unpaid' ? generateSafeId('pay') : '';

        type BatchWriteOp =
          | { type: 'set'; ref: ReturnType<typeof doc>; data: Record<string, unknown>; critical?: boolean }
          | { type: 'update'; ref: ReturnType<typeof doc>; data: Record<string, unknown>; critical?: boolean };

        const commitOpsInChunks = async (ops: BatchWriteOp[], useOfflineSupport = true) => {
          const CHUNK_SIZE = 3;
          for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
            const chunk = ops.slice(i, i + CHUNK_SIZE);
            try {
              const batch = writeBatch(db);
              for (const op of chunk) {
                if (op.type === 'set') batch.set(op.ref, op.data);
                else batch.update(op.ref, op.data);
              }
              if (useOfflineSupport) {
                await commitWithOfflineSupport(batch.commit());
              } else {
                await batch.commit();
              }
            } catch {
              // Resilient per-operation fallback so a single non-critical write (e.g. deleted product stock update) never breaks staff billing
              for (const op of chunk) {
                try {
                  const singlePromise =
                    op.type === 'set' ? setDoc(op.ref, op.data) : updateDoc(op.ref, op.data);
                  if (useOfflineSupport) {
                    await commitWithOfflineSupport(singlePromise);
                  } else {
                    await singlePromise;
                  }
                } catch (singleErr) {
                  if (op.critical) {
                    console.error('Critical post-bill write failed:', op.ref.path, singleErr);
                    throw singleErr;
                  }
                  console.warn('Non-critical post-bill write skipped:', op.ref.path, singleErr);
                }
              }
            }
          }
        };

        const buildPostBillOps = (
          billNo: string,
          offlineMode: boolean,
          bizSourceForPublic?: Business
        ): BatchWriteOp[] => {
          const safeBillNo = billNo.trim().slice(0, 40) || 'SLP-1';
          const ops: BatchWriteOp[] = [];

          if (bizSourceForPublic) {
            ops.push({
              type: 'set',
              ref: doc(db, 'publicInvoices', publicToken),
              data: buildPublicInvoicePayload(safeBillNo, bizSourceForPublic),
            });
          }

          if (createdPaymentId && calcData.amountPaid > 0 && effectivePaymentMethod !== 'Unpaid') {
            ops.push({
              type: 'set',
              ref: doc(db, 'payments', createdPaymentId),
              critical: true,
              data: {
                id: createdPaymentId,
                businessId,
                ownerUid: safeOwnerUid,
                authorizedUids: safeAuthorizedUids,
                authorizedEmails: safeAuthorizedEmails,
                billId,
                billNumber: safeBillNo,
                customerId: safeCustomerId,
                customerName: safeCustomerName,
                amount: calcData.amountPaid,
                method: effectivePaymentMethod,
                referenceId: (payload.paymentReference || '').trim().slice(0, 120),
                status: 'completed',
                type: 'payment',
                recordedByUid: effectiveUid,
                recordedByName: creatorName,
                notes: `${offlineMode ? 'Offline payment' : 'Initial payment'} for ${safeBillNo}`.slice(0, 300),
                createdAt: serverTimestamp(),
              },
            });
          }

          ops.push({
            type: 'set',
            ref: doc(db, 'invoices', invoiceId),
            critical: true,
            data: {
              id: invoiceId,
              businessId,
              ownerUid: safeOwnerUid,
              authorizedUids: safeAuthorizedUids,
              authorizedEmails: safeAuthorizedEmails,
              billId,
              invoiceNumber: safeBillNo,
              publicToken,
              revoked: false,
              customerName: safeCustomerName,
              grandTotal: calcData.grandTotal,
              paymentStatus: calcData.paymentStatus,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          });

          if (safeCustomerId) {
            const cachedCust = customers.find((c) => c.id === safeCustomerId);
            if (cachedCust) {
              ops.push({
                type: 'update',
                ref: doc(db, 'customers', safeCustomerId),
                data: {
                  totalPurchases: Math.max(0, Math.round((Number(cachedCust.totalPurchases || 0) + calcData.grandTotal) * 100) / 100),
                  outstandingBalance: Math.max(0, Math.round((Number(cachedCust.outstandingBalance || 0) + calcData.pendingBalance) * 100) / 100),
                  billCount: Math.max(0, Math.trunc(Number(cachedCust.billCount || 0))) + 1,
                  lastPurchaseAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                },
              });
            }
          } else if (safeCustomerName.toLowerCase() !== 'walk-in customer') {
            const newCustId = generateSafeId('cust');
            ops.push({
              type: 'set',
              ref: doc(db, 'customers', newCustId),
              data: {
                id: newCustId,
                businessId,
                ownerUid: safeOwnerUid,
                authorizedUids: safeAuthorizedUids,
                authorizedEmails: safeAuthorizedEmails,
                name: safeCustomerName,
                mobile: safeCustomerMobile,
                email: '',
                address: safeCustomerAddress,
                totalPurchases: calcData.grandTotal,
                outstandingBalance: calcData.pendingBalance,
                billCount: 1,
                lastPurchaseAt: serverTimestamp(),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
            });
          }

          const billNotif = buildBillNotifPayload(safeBillNo);
          ops.push({
            type: 'set',
            ref: doc(db, 'notifications', billNotif.id),
            data: billNotif,
          });

          const billProdAgg = new Map<
            string,
            {
              prod: Product;
              totalQty: number;
              runningStock: number;
              runningVariantSummary: string;
              hasTrackedVariants: boolean;
            }
          >();

          for (let i = 0; i < payload.items.length; i++) {
            const rawItem = payload.items[i];
            const calcItem = calcData.items[i];
            const itemId = createdItemIds[i];
            const safeProductId = sanitizeSafeDocId(rawItem.productId, 'custom');
            const cleanVariantLabel = (rawItem.variantLabel || '').trim().slice(0, 80);
            const cleanItemName = (rawItem.productName || '').trim().slice(0, 160) || 'Item';
            ops.push({
              type: 'set',
              ref: doc(db, 'billItems', itemId),
              critical: true,
              data: {
                id: itemId,
                billId,
                businessId,
                ownerUid: safeOwnerUid,
                authorizedUids: safeAuthorizedUids,
                authorizedEmails: safeAuthorizedEmails,
                productId: safeProductId,
                productCode: (rawItem.productCode || '').slice(0, 40),
                productName: cleanItemName,
                variantLabel: cleanVariantLabel,
                barcode: (rawItem.barcode || '').slice(0, 80),
                imageUrl: rawItem.imageUrl && rawItem.imageUrl.length <= 2000 ? rawItem.imageUrl : '',
                quantity: calcItem.quantity,
                unitPrice: calcItem.unitPrice,
                discount: calcItem.discount,
                taxRate: calcItem.taxRate,
                taxAmount: calcItem.taxAmount,
                lineTotal: calcItem.lineTotal,
                createdAt: serverTimestamp(),
              },
            });

            const cachedProd = products.find((p) => p.id === rawItem.productId && !p.isDeleted);
            if (cachedProd && isSafeDocId(cachedProd.id)) {
              let agg = billProdAgg.get(cachedProd.id);
              if (!agg) {
                agg = {
                  prod: cachedProd,
                  totalQty: 0,
                  runningStock: Number(cachedProd.stock || 0),
                  runningVariantSummary: cachedProd.variantStocksSummary || '',
                  hasTrackedVariants: hasVariantStocks(cachedProd.variantStocksSummary),
                };
                billProdAgg.set(cachedProd.id, agg);
              }
              const prevStock = agg.runningStock;
              const nextStock = prevStock - calcItem.quantity;
              agg.totalQty += calcItem.quantity;
              agg.runningStock = nextStock;

              let txPrev = prevStock;
              let txNext = nextStock;
              if (agg.hasTrackedVariants && cleanVariantLabel) {
                const vRes = computeVariantStockUpdate({
                  currentVariantStocksSummary: agg.runningVariantSummary,
                  currentTotalStock: prevStock,
                  variantLabel: cleanVariantLabel,
                  quantity: -calcItem.quantity,
                  mode: 'add',
                });
                agg.runningVariantSummary = vRes.nextVariantStocksSummary;
                txPrev = vRes.prevSizeStock;
                txNext = vRes.nextSizeStock;
              }

              const invTxId = generateSafeId('itx');
              ops.push({
                type: 'set',
                ref: doc(db, 'inventoryTransactions', invTxId),
                data: {
                  id: invTxId,
                  businessId,
                  ownerUid: safeOwnerUid,
                  authorizedUids: safeAuthorizedUids,
                  authorizedEmails: safeAuthorizedEmails,
                  productId: cachedProd.id,
                  productName: cleanItemName || (cachedProd.name || '').trim().slice(0, 160) || 'Product',
                  ...(cleanVariantLabel ? { variantLabel: cleanVariantLabel } : {}),
                  type: 'sale',
                  quantityChange: -calcItem.quantity,
                  previousStock: txPrev,
                  newStock: txNext,
                  billId,
                  billNumber: safeBillNo,
                  note: `${offlineMode ? 'Sold offline via' : 'Sold via'} ${safeBillNo}${cleanVariantLabel ? ` (${cleanVariantLabel})` : ''}`.slice(0, 300),
                  createdByUid: effectiveUid,
                  createdAt: serverTimestamp(),
                },
              });
            }
          }

          billProdAgg.forEach((agg, prodId) => {
            const prodUpdate: Record<string, unknown> = {
              stock: increment(-agg.totalQty),
              updatedAt: serverTimestamp(),
            };
            if (agg.hasTrackedVariants) {
              prodUpdate.variantStocksSummary = agg.runningVariantSummary;
            }
            ops.push({
              type: 'update',
              ref: doc(db, 'products', prodId),
              data: prodUpdate,
            });

            const threshold = Number(agg.prod.lowStockThreshold ?? 10);
            if (agg.runningStock <= threshold) {
              const lowNotifId = generateSafeId('notif');
              ops.push({
                type: 'set',
                ref: doc(db, 'notifications', lowNotifId),
                data: {
                  id: lowNotifId,
                  businessId,
                  ownerUid: safeOwnerUid,
                  authorizedUids: safeAuthorizedUids,
                  authorizedEmails: safeAuthorizedEmails,
                  title: `Low Stock Alert: ${agg.prod.name}`.slice(0, 160),
                  message: `Remaining stock is ${agg.runningStock} ${agg.prod.unit || 'units'} after ${safeBillNo}.`.slice(0, 400),
                  type: 'low_stock',
                  relatedRecordType: 'product',
                  relatedRecordId: prodId,
                  billNumber: safeBillNo,
                  creatorName,
                  isRead: false,
                  createdAt: serverTimestamp(),
                },
              });
            }
          });

          const auditId = generateSafeId('aud');
          ops.push({
            type: 'set',
            ref: doc(db, 'auditLogs', auditId),
            data: {
              id: auditId,
              businessId,
              ownerUid: safeOwnerUid,
              authorizedUids: safeAuthorizedUids,
              authorizedEmails: safeAuthorizedEmails,
              action: 'CREATE_BILL',
              entityType: 'bill',
              entityId: billId,
              summary: `Created ${safeBillNo}${offlineMode ? ' offline' : ''} for ${safeCustomerName} · Total ₹${calcData.grandTotal.toFixed(2)} · Paid ₹${calcData.amountPaid.toFixed(2)}`.slice(0, 400),
              actorUid: effectiveUid,
              actorEmail: (actorUser.email || '').slice(0, 160),
              actorName: creatorName,
              createdAt: serverTimestamp(),
            },
          });

          return ops;
        };

        let createdBillNumber = '';

        const buildPublicInvoicePayload = (billNo: string, bizSource: Business) => {
          const safeBillNo = billNo.slice(0, 40);
          const mobileRaw = safeCustomerMobile;
          const maskedMobile =
            mobileRaw.length >= 4 ? `${'*'.repeat(Math.max(0, mobileRaw.length - 4))}${mobileRaw.slice(-4)}` : '';
          const rawLogo = bizSource.logoUrl || '';
          const safeLogo = rawLogo.length <= 495000 ? rawLogo : '';
          return {
            token: publicToken,
            billId,
            businessId,
            ownerUid: safeOwnerUid,
            revoked: false,
            invoiceNumber: safeBillNo,
            verificationBarcode: verificationBarcode.slice(0, 64),
            issuedAtIso: new Date().toISOString(),
            businessName: (bizSource.name || '').trim().slice(0, 160) || 'SLP Cement Work',
            businessPhone: (bizSource.phone || '').slice(0, 30),
            businessAddress: (bizSource.address || '').slice(0, 400),
            businessGstin: (bizSource.gstin || '').slice(0, 20),
            businessLogoUrl: safeLogo,
            customerName: safeCustomerName,
            customerPhoneMasked: maskedMobile.slice(0, 30),
            customerAddress: safeCustomerAddress,
            itemsSummary: payload.items
              .map(
                (it, idx) =>
                  `${it.productName}${it.variantLabel ? ` (${it.variantLabel})` : ''} | ${it.quantity} x ₹${it.unitPrice.toFixed(2)} = ₹${calcData.items[idx].lineTotal.toFixed(2)}`
              )
              .join('\n')
              .slice(0, 1450),
            itemsJson: JSON.stringify(
              payload.items.map((it, idx) => ({
                n: it.productName.slice(0, 100),
                v: (it.variantLabel || '').slice(0, 40),
                q: it.quantity,
                p: it.unitPrice,
                t: calcData.items[idx].lineTotal,
                img: it.imageUrl && it.imageUrl.length <= 500 && !it.imageUrl.startsWith('data:') ? it.imageUrl : '',
              }))
            ).slice(0, 7900),
            subtotal: calcData.subtotal,
            discountAmount: calcData.discountAmount,
            cgstAmount: calcData.cgstAmount,
            sgstAmount: calcData.sgstAmount,
            igstAmount: calcData.igstAmount,
            totalTax: calcData.totalTax,
            labourCharge: calcData.labourCharge,
            labourRatePerPiece: Math.max(0, Math.round((Number(payload.labourRatePerPiece) || 0) * 100) / 100),
            autoCharge: calcData.autoCharge,
            grandTotal: calcData.grandTotal,
            amountPaid: calcData.amountPaid,
            pendingBalance: calcData.pendingBalance,
            paymentMethod: effectivePaymentMethod.slice(0, 40),
            paymentStatus: calcData.paymentStatus,
            upiId: (upiSetting?.upiId || '').slice(0, 120),
            upiName: (upiSetting?.accountHolderName || bizSource.name || 'SLP Cement Work').slice(0, 120),
            enableCustomerItemCounter: businessSettings?.enableCustomerItemCounter !== false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
        };

        const buildBillDocPayload = (billNo: string) => {
          const safeBillNo = billNo.slice(0, 40);
          const itemsSummary = payload.items
            .map((it) => `${it.productName}${it.variantLabel ? ` (${it.variantLabel})` : ''} x${it.quantity}`)
            .join(', ')
            .slice(0, 580);
          return {
            id: billId,
            businessId,
            ownerUid: safeOwnerUid,
            authorizedUids: safeAuthorizedUids,
            authorizedEmails: safeAuthorizedEmails,
            billNumber: safeBillNo,
            verificationBarcode: verificationBarcode.slice(0, 64),
            customerId: safeCustomerId,
            customerName: safeCustomerName,
            customerMobile: safeCustomerMobile,
            customerAddress: safeCustomerAddress,
            itemsSummary,
            itemCount: payload.items.length,
            subtotal: calcData.subtotal,
            discountAmount: calcData.discountAmount,
            taxableAmount: calcData.taxableAmount,
            gstType: calcData.gstType,
            cgstAmount: calcData.cgstAmount,
            sgstAmount: calcData.sgstAmount,
            igstAmount: calcData.igstAmount,
            totalTax: calcData.totalTax,
            labourCharge: calcData.labourCharge,
            labourRatePerPiece: Math.max(0, Math.round((Number(payload.labourRatePerPiece) || 0) * 100) / 100),
            autoCharge: calcData.autoCharge,
            grandTotal: calcData.grandTotal,
            amountPaid: calcData.amountPaid,
            pendingBalance: calcData.pendingBalance,
            paymentMethod: effectivePaymentMethod,
            paymentStatus: calcData.paymentStatus,
            billStatus: 'active',
            publicToken,
            publicLinkRevoked: false,
            createdByUid: effectiveUid,
            createdByName: creatorName,
            notes: (payload.notes || '').trim().slice(0, 600),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
        };

        const buildBillNotifPayload = (billNo: string) => {
          const safeBillNo = billNo.slice(0, 40);
          return {
            id: generateSafeId('notif'),
            businessId,
            ownerUid: safeOwnerUid,
            authorizedUids: safeAuthorizedUids,
            authorizedEmails: safeAuthorizedEmails,
            title: (!isAdmin ? `New Bill ${safeBillNo} · ${creatorName}` : `New Bill ${safeBillNo}`).slice(0, 160),
            message: `${creatorName} billed ${safeCustomerName} for ₹${calcData.grandTotal.toFixed(2)} (${calcData.paymentStatus}).`.slice(0, 400),
            type: 'bill',
            relatedRecordType: 'bill',
            relatedRecordId: billId,
            billNumber: safeBillNo,
            amount: calcData.grandTotal,
            customerName: safeCustomerName,
            creatorName,
            isRead: false,
            createdAt: serverTimestamp(),
          };
        };

        const runOfflineBatchBill = async () => {
          const prefix = effectiveBusiness.billPrefix || 'SLP';
          const seq = Math.trunc(Number(effectiveBusiness.nextBillNumber || 1001));
          const uniqueSuffix = String(Date.now()).slice(-4);
          createdBillNumber = `${prefix}-OFF-${seq}-${uniqueSuffix}`;
          const nowDate = new Date();

          const itemsSummary = payload.items
            .map((it) => `${it.productName}${it.variantLabel ? ` (${it.variantLabel})` : ''} x${it.quantity}`)
            .join(', ')
            .slice(0, 580);

          const offlineBill: Bill = {
            id: billId,
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            authorizedEmails: accessContext.authorizedEmails,
            billNumber: createdBillNumber,
            verificationBarcode,
            customerId: payload.customerId || '',
            customerName: payload.customerName.trim(),
            customerMobile: (payload.customerMobile || '').trim(),
            customerAddress: (payload.customerAddress || '').trim(),
            itemsSummary,
            itemCount: payload.items.length,
            subtotal: calcData.subtotal,
            discountAmount: calcData.discountAmount,
            taxableAmount: calcData.taxableAmount,
            gstType: calcData.gstType,
            cgstAmount: calcData.cgstAmount,
            sgstAmount: calcData.sgstAmount,
            igstAmount: calcData.igstAmount,
            totalTax: calcData.totalTax,
            labourCharge: calcData.labourCharge,
            labourRatePerPiece: Math.max(0, Math.round((Number(payload.labourRatePerPiece) || 0) * 100) / 100),
            autoCharge: calcData.autoCharge,
            grandTotal: calcData.grandTotal,
            amountPaid: calcData.amountPaid,
            pendingBalance: calcData.pendingBalance,
            paymentMethod: calcData.amountPaid > 0 ? payload.paymentMethod : 'Unpaid',
            paymentStatus: calcData.paymentStatus,
            billStatus: 'active',
            publicToken,
            publicLinkRevoked: false,
            createdByUid: actorUser.uid,
            createdByName: creatorName,
            notes: (payload.notes || '').trim(),
            createdAt: nowDate,
            updatedAt: nowDate,
          };

          const offlineBillItems: BillItem[] = payload.items.map((rawItem, idx) => {
            const calcItem = calcData.items[idx];
            return {
              id: generateSafeId('bi'),
              billId,
              businessId,
              ownerUid: accessContext.ownerUid,
              authorizedUids: accessContext.authorizedUids,
              authorizedEmails: accessContext.authorizedEmails,
              productId: rawItem.productId,
              productCode: rawItem.productCode || '',
              productName: rawItem.productName,
              variantLabel: rawItem.variantLabel || '',
              barcode: rawItem.barcode || '',
              imageUrl: rawItem.imageUrl && rawItem.imageUrl.length <= 2000 ? rawItem.imageUrl : '',
              quantity: calcItem.quantity,
              unitPrice: calcItem.unitPrice,
              discount: calcItem.discount,
              taxRate: calcItem.taxRate,
              taxAmount: calcItem.taxAmount,
              lineTotal: calcItem.lineTotal,
              createdAt: nowDate,
            };
          });

          const offlineInvoice: InvoiceRecord = {
            id: invoiceId,
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            authorizedEmails: accessContext.authorizedEmails,
            billId,
            invoiceNumber: createdBillNumber,
            publicToken,
            revoked: false,
            customerName: payload.customerName.trim(),
            grandTotal: calcData.grandTotal,
            paymentStatus: calcData.paymentStatus,
            createdAt: nowDate,
            updatedAt: nowDate,
          };

          const pubRaw = buildPublicInvoicePayload(createdBillNumber, effectiveBusiness);
          const offlinePublicInvoice: PublicInvoice = {
            ...(pubRaw as unknown as PublicInvoice),
            createdAt: nowDate,
            updatedAt: nowDate,
          };

          const offlinePayment: PaymentRecord | undefined =
            calcData.amountPaid > 0 && payload.paymentMethod !== 'Unpaid'
              ? {
                  id: generateSafeId('pay'),
                  businessId,
                  ownerUid: accessContext.ownerUid,
                  authorizedUids: accessContext.authorizedUids,
                  authorizedEmails: accessContext.authorizedEmails,
                  billId,
                  billNumber: createdBillNumber,
                  customerId: payload.customerId || '',
                  customerName: payload.customerName.trim(),
                  amount: calcData.amountPaid,
                  method: payload.paymentMethod,
                  referenceId: (payload.paymentReference || '').trim(),
                  status: 'completed',
                  type: 'payment',
                  recordedByUid: actorUser.uid,
                  recordedByName: creatorName,
                  notes: `Offline payment for ${createdBillNumber}`,
                  createdAt: nowDate,
                }
              : undefined;

          const stockDeltas: OfflineStockDelta[] = [];
          for (let i = 0; i < payload.items.length; i++) {
            const rawItem = payload.items[i];
            const calcItem = calcData.items[i];
            const cachedProd = products.find((p) => p.id === rawItem.productId);
            if (cachedProd) {
              const prevStock = Number(cachedProd.stock || 0);
              const nextStock = prevStock - calcItem.quantity;
              const threshold = Number(cachedProd.lowStockThreshold ?? 10);
              const cleanVariantLabel = (rawItem.variantLabel || '').trim().slice(0, 80);
              stockDeltas.push({
                productId: rawItem.productId,
                productName: rawItem.productName,
                ...(cleanVariantLabel ? { variantLabel: cleanVariantLabel } : {}),
                quantity: calcItem.quantity,
                unit: cachedProd.unit || 'units',
                lowStockThreshold: threshold,
                prevStock,
                nextStock,
                invTxId: generateSafeId('itx'),
                ...(nextStock <= threshold ? { lowNotifId: generateSafeId('notif') } : {}),
              });
            }
          }

          let customerUpdate: OfflineCreateBillOp['customerUpdate'];
          let newCustomer: Customer | undefined;
          if (payload.customerId) {
            customerUpdate = {
              existingCustomerId: payload.customerId,
              grandTotal: calcData.grandTotal,
              pendingBalance: calcData.pendingBalance,
            };
          } else if (payload.customerName.trim().toLowerCase() !== 'walk-in customer') {
            newCustomer = {
              id: generateSafeId('cust'),
              businessId,
              ownerUid: accessContext.ownerUid,
              authorizedUids: accessContext.authorizedUids,
              authorizedEmails: accessContext.authorizedEmails,
              name: payload.customerName.trim(),
              mobile: (payload.customerMobile || '').trim(),
              email: '',
              address: (payload.customerAddress || '').trim(),
              totalPurchases: calcData.grandTotal,
              outstandingBalance: calcData.pendingBalance,
              billCount: 1,
              lastPurchaseAt: nowDate,
              createdAt: nowDate,
              updatedAt: nowDate,
            };
          }

          const offlineNotif: NotificationItem = {
            id: generateSafeId('notif'),
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            authorizedEmails: accessContext.authorizedEmails,
            title: (!isAdmin ? `Offline Bill ${createdBillNumber} · ${creatorName}` : `Offline Bill ${createdBillNumber}`).slice(0, 160),
            message: `${creatorName} created ${createdBillNumber} offline for ${payload.customerName.trim()} · ₹${calcData.grandTotal.toFixed(2)} (${calcData.paymentStatus}).`.slice(0, 400),
            type: 'bill',
            relatedRecordType: 'bill',
            relatedRecordId: billId,
            billNumber: createdBillNumber,
            amount: calcData.grandTotal,
            customerName: payload.customerName.trim(),
            creatorName,
            isRead: false,
            createdAt: nowDate,
          };

          const offlineAudit: AuditLog = {
            id: generateSafeId('aud'),
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            authorizedEmails: accessContext.authorizedEmails,
            action: 'CREATE_BILL',
            entityType: 'bill',
            entityId: billId,
            summary: `Created ${createdBillNumber} offline for ${payload.customerName.trim()} · Total ₹${calcData.grandTotal.toFixed(2)} · Paid ₹${calcData.amountPaid.toFixed(2)}`.slice(0, 400),
            actorUid: actorUser.uid,
            actorEmail: actorUser.email || '',
            actorName: creatorName,
            createdAt: nowDate,
          };

          // Persist durably into localStorage sync queue so it survives reloads/app restarts
          const queueOp: OfflineCreateBillOp = {
            opId: `bill_${billId}`,
            kind: 'create_bill',
            businessId,
            createdAtMs: Date.now(),
            bill: offlineBill,
            billItems: offlineBillItems,
            invoice: offlineInvoice,
            publicInvoice: offlinePublicInvoice,
            payment: offlinePayment,
            stockDeltas,
            customerUpdate,
            newCustomer,
            notification: offlineNotif,
            auditLog: offlineAudit,
          };
          enqueueOfflineOp(queueOp);
          hadOfflineMutationsRef.current = true;
          setPendingSyncCount(pendingColsRef.current.size + getOfflineQueueCount(businessId));

          // Immediately reflect in local React state & fast local cache (0ms!)
          const nextBiz: Business = { ...effectiveBusiness, nextBillNumber: seq + 1 };
          setBusiness(nextBiz);
          writeFastDocCache(businessId, 'business', nextBiz);

          setRawBills((prev) => {
            const next = [offlineBill, ...prev.filter((b) => b.id !== billId)];
            writeFastCollectionCache(businessId, 'bills', next);
            return next;
          });
          setBillItems((prev) => {
            const next = [...offlineBillItems, ...prev];
            writeFastCollectionCache(businessId, 'billItems', next);
            return next;
          });
          setInvoices((prev) => {
            const next = [offlineInvoice, ...prev];
            writeFastCollectionCache(businessId, 'invoices', next);
            return next;
          });
          if (offlinePayment) {
            setPayments((prev) => {
              const next = [offlinePayment, ...prev];
              writeFastCollectionCache(businessId, 'payments', next);
              return next;
            });
          }
          if (stockDeltas.length > 0) {
            setRawProducts((prev) => {
              const deltaByProd = new Map<string, OfflineStockDelta[]>();
              stockDeltas.forEach((d) => {
                const list = deltaByProd.get(d.productId) || [];
                list.push(d);
                deltaByProd.set(d.productId, list);
              });
              const next = prev.map((p) => {
                const list = deltaByProd.get(p.id);
                if (!list || list.length === 0) return p;
                let totalDeduct = 0;
                let nextVarSummary = p.variantStocksSummary || '';
                const tracked = hasVariantStocks(p.variantStocksSummary);
                let runningTotal = Number(p.stock || 0);
                for (const d of list) {
                  totalDeduct += d.quantity;
                  if (tracked && d.variantLabel) {
                    const res = computeVariantStockUpdate({
                      currentVariantStocksSummary: nextVarSummary,
                      currentTotalStock: runningTotal,
                      variantLabel: d.variantLabel,
                      quantity: -d.quantity,
                      mode: 'add',
                    });
                    nextVarSummary = res.nextVariantStocksSummary;
                    runningTotal = res.nextTotalStock;
                  }
                }
                return {
                  ...p,
                  stock: Number(p.stock || 0) - totalDeduct,
                  ...(tracked ? { variantStocksSummary: nextVarSummary } : {}),
                };
              });
              writeFastCollectionCache(businessId, 'products', next);
              return next;
            });
          }
          if (customerUpdate) {
            setCustomers((prev) => {
              const next = prev.map((c) =>
                c.id === customerUpdate!.existingCustomerId
                  ? {
                      ...c,
                      totalPurchases: Math.round(((c.totalPurchases || 0) + customerUpdate!.grandTotal) * 100) / 100,
                      outstandingBalance: Math.round(((c.outstandingBalance || 0) + customerUpdate!.pendingBalance) * 100) / 100,
                      billCount: (c.billCount || 0) + 1,
                      lastPurchaseAt: nowDate,
                    }
                  : c
              );
              writeFastCollectionCache(businessId, 'customers', next);
              return next;
            });
          } else if (newCustomer) {
            setCustomers((prev) => {
              const next = [newCustomer!, ...prev];
              writeFastCollectionCache(businessId, 'customers', next);
              return next;
            });
          }
          setNotifications((prev) => {
            const next = [offlineNotif, ...prev];
            writeFastCollectionCache(businessId, 'notifications', next);
            return next;
          });
        };

        if (useOfflineMode) {
          await runOfflineBatchBill();
          setSyncState('offline');
          showNotice(
            'offline',
            pickMsg(
              `Bill ${createdBillNumber} saved offline · Will sync to Owner automatically when online`,
              `బిల్ ${createdBillNumber} ఆఫ్‌లైన్‌లో సేవ్ అయింది · నెట్ రాగానే యజమానికి సింక్ అవుతుంది`
            ),
            4200
          );
        } else {
          try {
            let txBizData: Business = effectiveBusiness;
            // Ultra-lean atomic transaction (1 read + 2 writes) so staff bill creation stays well under Firestore rule lookup budgets
            try {
              await runTransaction(db, async (tx) => {
                const bizRef = doc(db, 'businesses', businessId);
                const bizSnap = await tx.get(bizRef);
                if (!bizSnap.exists()) {
                  throw new Error(pickMsg('Central business document not found.', 'ప్రధాన వ్యాపార వివరాలు కనుగొనబడలేదు.'));
                }
                const bizData = bizSnap.data() as Business;
                txBizData = bizData;

                const seq = Math.max(1, Math.trunc(Number(bizData.nextBillNumber || 1001)));
                const prefix = ((bizData.billPrefix || 'SLP').trim() || 'SLP').slice(0, 20);
                createdBillNumber = `${prefix}-${seq}`.slice(0, 40);

                tx.update(bizRef, {
                  nextBillNumber: seq + 1,
                  updatedAt: serverTimestamp(),
                });

                tx.set(doc(db, 'bills', billId), buildBillDocPayload(createdBillNumber));
              });
            } catch (primaryTxErr) {
              const primaryMsg = primaryTxErr instanceof Error ? primaryTxErr.message.toLowerCase() : '';
              const isPermErr =
                primaryMsg.includes('permission') ||
                (typeof primaryTxErr === 'object' &&
                  primaryTxErr !== null &&
                  'code' in primaryTxErr &&
                  String((primaryTxErr as { code?: unknown }).code) === 'permission-denied');
              if (!isPermErr) {
                throw primaryTxErr;
              }
              console.warn('Primary bill transaction encountered permission denial; retrying direct bill creation:', primaryTxErr);
              // Ensure fresh ID token before fallback write
              await auth.currentUser?.getIdToken(true).catch(() => {});
              const freshBizSnap = await getDoc(doc(db, 'businesses', businessId)).catch(() => null);
              if (freshBizSnap && freshBizSnap.exists()) {
                txBizData = freshBizSnap.data() as Business;
              }
              const seq = Math.max(1, Math.trunc(Number(txBizData.nextBillNumber || effectiveBusiness.nextBillNumber || 1001)));
              const prefix = ((txBizData.billPrefix || effectiveBusiness.billPrefix || 'SLP').trim() || 'SLP').slice(0, 20);
              createdBillNumber = `${prefix}-${seq}`.slice(0, 40);
              await setDoc(doc(db, 'bills', billId), buildBillDocPayload(createdBillNumber));
              await updateDoc(doc(db, 'businesses', businessId), {
                nextBillNumber: seq + 1,
                updatedAt: serverTimestamp(),
              }).catch((counterErr) => {
                console.warn('Non-blocking business bill counter increment skipped:', counterErr);
              });
            }

            // Commit public invoice, line items, invoice, payment, customer balance, stock deductions, alerts, and audit log in <=3-write batches
            await commitOpsInChunks(buildPostBillOps(createdBillNumber, false, txBizData), true);

            // Immediately hydrate local React state so PostBillActionsModal & Bill History have all items with zero snapshot race
            const nowDate = new Date();
            const hydratedBill: Bill = {
              id: billId,
              businessId,
              ownerUid: safeOwnerUid,
              authorizedUids: safeAuthorizedUids,
              authorizedEmails: safeAuthorizedEmails,
              billNumber: createdBillNumber,
              verificationBarcode,
              customerId: safeCustomerId || undefined,
              customerName: safeCustomerName,
              customerMobile: safeCustomerMobile,
              customerAddress: safeCustomerAddress,
              itemsSummary: payload.items
                .map((it) => `${it.productName}${it.variantLabel ? ` (${it.variantLabel})` : ''} x${it.quantity}`)
                .join(', ')
                .slice(0, 580),
              itemCount: payload.items.length,
              subtotal: calcData.subtotal,
              discountAmount: calcData.discountAmount,
              taxableAmount: calcData.taxableAmount,
              gstType: calcData.gstType,
              cgstAmount: calcData.cgstAmount,
              sgstAmount: calcData.sgstAmount,
              igstAmount: calcData.igstAmount,
              totalTax: calcData.totalTax,
              labourCharge: calcData.labourCharge,
              labourRatePerPiece: Math.max(0, Math.round((Number(payload.labourRatePerPiece) || 0) * 100) / 100),
              autoCharge: calcData.autoCharge,
              grandTotal: calcData.grandTotal,
              amountPaid: calcData.amountPaid,
              pendingBalance: calcData.pendingBalance,
              paymentMethod: effectivePaymentMethod,
              paymentStatus: calcData.paymentStatus,
              billStatus: 'active',
              publicToken,
              publicLinkRevoked: false,
              createdByUid: effectiveUid,
              createdByName: creatorName,
              notes: (payload.notes || '').trim(),
              createdAt: nowDate,
              updatedAt: nowDate,
            };
            const hydratedItems: BillItem[] = payload.items.map((rawItem, idx) => {
              const calcItem = calcData.items[idx];
              return {
                id: createdItemIds[idx],
                billId,
                businessId,
                ownerUid: safeOwnerUid,
                authorizedUids: safeAuthorizedUids,
                authorizedEmails: safeAuthorizedEmails,
                productId: sanitizeSafeDocId(rawItem.productId, 'custom'),
                productCode: (rawItem.productCode || '').slice(0, 40),
                productName: (rawItem.productName || '').trim().slice(0, 160) || 'Item',
                variantLabel: (rawItem.variantLabel || '').trim().slice(0, 80),
                barcode: (rawItem.barcode || '').slice(0, 80),
                imageUrl: rawItem.imageUrl && rawItem.imageUrl.length <= 2000 ? rawItem.imageUrl : '',
                quantity: calcItem.quantity,
                unitPrice: calcItem.unitPrice,
                discount: calcItem.discount,
                taxRate: calcItem.taxRate,
                taxAmount: calcItem.taxAmount,
                lineTotal: calcItem.lineTotal,
                createdAt: nowDate,
              };
            });
            setRawBills((prev) => {
              const next = [hydratedBill, ...prev.filter((b) => b.id !== billId)];
              writeFastCollectionCache(businessId, 'bills', next);
              return next;
            });
            setBillItems((prev) => {
              const newIds = new Set(hydratedItems.map((it) => it.id));
              const next = [...hydratedItems, ...prev.filter((it) => !newIds.has(it.id))];
              writeFastCollectionCache(businessId, 'billItems', next);
              return next;
            });
            setInvoices((prev) => {
              const hydratedInv: InvoiceRecord = {
                id: invoiceId,
                businessId,
                ownerUid: safeOwnerUid,
                authorizedUids: safeAuthorizedUids,
                authorizedEmails: safeAuthorizedEmails,
                billId,
                invoiceNumber: createdBillNumber,
                publicToken,
                revoked: false,
                customerName: safeCustomerName,
                grandTotal: calcData.grandTotal,
                paymentStatus: calcData.paymentStatus,
                createdAt: nowDate,
                updatedAt: nowDate,
              };
              const next = [hydratedInv, ...prev.filter((inv) => inv.id !== invoiceId)];
              writeFastCollectionCache(businessId, 'invoices', next);
              return next;
            });
            if (createdPaymentId && calcData.amountPaid > 0 && effectivePaymentMethod !== 'Unpaid') {
              setPayments((prev) => {
                const hydratedPay: PaymentRecord = {
                  id: createdPaymentId,
                  businessId,
                  ownerUid: safeOwnerUid,
                  authorizedUids: safeAuthorizedUids,
                  authorizedEmails: safeAuthorizedEmails,
                  billId,
                  billNumber: createdBillNumber,
                  customerId: safeCustomerId,
                  customerName: safeCustomerName,
                  amount: calcData.amountPaid,
                  method: effectivePaymentMethod as PaymentRecord['method'],
                  referenceId: (payload.paymentReference || '').trim().slice(0, 120),
                  status: 'completed',
                  type: 'payment',
                  recordedByUid: effectiveUid,
                  recordedByName: creatorName,
                  notes: `Initial payment for ${createdBillNumber}`,
                  createdAt: nowDate,
                };
                const next = [hydratedPay, ...prev.filter((p) => p.id !== createdPaymentId)];
                writeFastCollectionCache(businessId, 'payments', next);
                return next;
              });
            }

            setSyncState('saved');
            setLastSyncedAt(new Date());
          } catch (txErr) {
            const msg = txErr instanceof Error ? txErr.message.toLowerCase() : '';
            if (!navigator.onLine || msg.includes('offline') || msg.includes('unavailable') || msg.includes('network') || msg.includes('failed to get')) {
              await runOfflineBatchBill();
              setSyncState('offline');
              showNotice(
                'offline',
                pickMsg(
                  `Bill ${createdBillNumber} saved offline · Will sync to Owner automatically when online`,
                  `బిల్ ${createdBillNumber} ఆఫ్‌లైన్‌లో సేవ్ అయింది · నెట్ రాగానే యజమానికి సింక్ అవుతుంది`
                ),
                4200
              );
            } else {
              throw txErr;
            }
          }
        }

        return {
          id: billId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          billNumber: createdBillNumber,
          verificationBarcode,
          customerId: payload.customerId,
          customerName: payload.customerName.trim(),
          customerMobile: payload.customerMobile,
          customerAddress: payload.customerAddress,
          itemCount: payload.items.length,
          subtotal: calcData.subtotal,
          discountAmount: calcData.discountAmount,
          taxableAmount: calcData.taxableAmount,
          gstType: calcData.gstType,
          cgstAmount: calcData.cgstAmount,
          sgstAmount: calcData.sgstAmount,
          igstAmount: calcData.igstAmount,
          totalTax: calcData.totalTax,
          labourCharge: calcData.labourCharge,
          labourRatePerPiece: Math.max(0, Math.round((Number(payload.labourRatePerPiece) || 0) * 100) / 100),
          autoCharge: calcData.autoCharge,
          grandTotal: calcData.grandTotal,
          amountPaid: calcData.amountPaid,
          pendingBalance: calcData.pendingBalance,
          paymentMethod: calcData.amountPaid > 0 ? payload.paymentMethod : 'Unpaid',
          paymentStatus: calcData.paymentStatus,
          billStatus: 'active',
          publicToken,
          publicLinkRevoked: false,
          createdByUid: effectiveUid,
          createdByName: creatorName,
          notes: payload.notes,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      } catch (err) {
        submittedKeysRef.current.delete(payload.idempotencyKey);
        setSyncState('error');
        throw err;
      }
    },
    [actorUser, firebaseUid, userAccount, business, businessId, accessContext, upiSetting, businessSettings, products, customers, showNotice, isAdmin, pickMsg]
  );

  const recordPaymentAtomic = useCallback(
    async (params: {
      billId: string;
      amount: number;
      method: 'Cash' | 'UPI' | 'Bank Transfer' | 'Other';
      referenceId?: string;
      notes?: string;
    }) => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      if (params.amount <= 0) throw new Error(pickMsg('Payment amount must be greater than zero.', 'చెల్లింపు మొత్తం సున్నా కంటే ఎక్కువగా ఉండాలి.'));
      primePaymentAudio();
      const isSafeDocId = (val?: string | null): val is string =>
        typeof val === 'string' && val.length >= 1 && val.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(val);

      setSyncState(navigator.onLine ? 'synchronizing' : 'offline');
      const creatorName = (userAccount.displayName || actorUser.email || 'Staff').slice(0, 120);

      const runOfflinePayment = async () => {
        const cachedBill = bills.find((b) => b.id === params.billId);
        if (!cachedBill) throw new Error(pickMsg('Bill not found in offline cache.', 'ఆఫ్‌లైన్ క్యాష్‌లో బిల్ కనుగొనబడలేదు.'));
        if (cachedBill.billStatus !== 'active') throw new Error(pickMsg('Cannot record payment on a cancelled or refunded bill.', 'రద్దు చేసిన లేదా వాపసు చేసిన బిల్‌పై చెల్లింపు నమోదు చేయలేరు.'));
        const payAmount = Math.min(cachedBill.pendingBalance, Math.round(params.amount * 100) / 100);
        if (payAmount <= 0) throw new Error(pickMsg('Bill has no pending balance.', 'బిల్‌లో బాకీ మొత్తం లేదు.'));

        const nextPaid = Math.round((cachedBill.amountPaid + payAmount) * 100) / 100;
        const nextPending = Math.max(0, Math.round((cachedBill.grandTotal - nextPaid) * 100) / 100);
        const nextStatus: Bill['paymentStatus'] = nextPending === 0 ? 'paid' : 'partial';

        const batch = writeBatch(db);
        batch.update(doc(db, 'bills', params.billId), {
          amountPaid: nextPaid,
          pendingBalance: nextPending,
          paymentMethod: params.method,
          paymentStatus: nextStatus,
          updatedAt: serverTimestamp(),
        });
        const matchingInvoice = invoices.find((inv) => inv.billId === cachedBill.id);
        if (matchingInvoice && isSafeDocId(matchingInvoice.id)) {
          batch.update(doc(db, 'invoices', matchingInvoice.id), {
            paymentStatus: nextStatus,
            updatedAt: serverTimestamp(),
          });
        }
        if (isSafeDocId(cachedBill.publicToken)) {
          batch.update(doc(db, 'publicInvoices', cachedBill.publicToken), {
            amountPaid: nextPaid,
            pendingBalance: nextPending,
            paymentMethod: params.method,
            paymentStatus: nextStatus,
            updatedAt: serverTimestamp(),
          });
        }
        if (isSafeDocId(cachedBill.customerId)) {
          const cachedCust = customers.find((c) => c.id === cachedBill.customerId);
          const nextOutstanding = Math.max(
            0,
            Math.round((((cachedCust?.outstandingBalance ?? cachedBill.pendingBalance) || 0) - payAmount) * 100) / 100
          );
          batch.update(doc(db, 'customers', cachedBill.customerId), {
            outstandingBalance: nextOutstanding,
            updatedAt: serverTimestamp(),
          });
        }
        const effectiveUid = auth.currentUser?.uid || actorUser.uid;
        const payId = generateSafeId('pay');
        batch.set(doc(db, 'payments', payId), {
          id: payId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          billId: cachedBill.id,
          billNumber: cachedBill.billNumber.slice(0, 40),
          customerId: cachedBill.customerId || '',
          customerName: cachedBill.customerName.slice(0, 160),
          amount: payAmount,
          method: params.method,
          referenceId: (params.referenceId || '').trim().slice(0, 120),
          status: 'completed',
          type: 'payment',
          recordedByUid: effectiveUid,
          recordedByName: creatorName,
          notes: (params.notes || '').trim().slice(0, 300),
          createdAt: serverTimestamp(),
        });
        await commitWithOfflineSupport(batch.commit());
        setRawBills((prev) =>
          prev.map((b) =>
            b.id === params.billId
              ? { ...b, amountPaid: nextPaid, pendingBalance: nextPending, paymentMethod: params.method, paymentStatus: nextStatus }
              : b
          )
        );
        setSyncState('offline');
        emitPaymentCelebration({
          amount: payAmount,
          method: params.method,
          billNumber: cachedBill.billNumber,
          customerName: cachedBill.customerName,
          isFullPaid: nextPending === 0,
          pendingBalance: nextPending,
          offline: true,
        });
        showNotice(
          'offline',
          pickMsg(
            `Payment ₹${payAmount.toFixed(0)} saved offline · Will sync to database`,
            `చెల్లింపు ₹${payAmount.toFixed(0)} ఆఫ్‌లైన్‌లో సేవ్ అయింది · డేటాబేస్‌కు సింక్ అవుతుంది`
          )
        );
      };

      if (!navigator.onLine) {
        await runOfflinePayment();
        return;
      }

      if (!auth.currentUser) {
        throw new Error(
          pickMsg(
            'Please sign in again with Google or your password to record payments online.',
            'ఆన్‌లైన్‌లో చెల్లింపు నమోదు చేయడానికి దయచేసి గూగుల్ లేదా పాస్‌వర్డ్‌తో మళ్లీ లాగిన్ అవ్వండి.'
          )
        );
      }

      // Optimistic UI: update bill, customer balance, and payments list BEFORE Firestore responds
      const prevBillsSnap = rawBills;
      const prevCustomersSnap = customers;
      const prevPaymentsSnap = payments;
      const optimisticBill = rawBills.find((b) => b.id === params.billId);
      const optimisticPayId = generateSafeId('pay');
      if (optimisticBill && optimisticBill.billStatus === 'active' && optimisticBill.pendingBalance > 0) {
        const optPay = Math.min(optimisticBill.pendingBalance, Math.round(params.amount * 100) / 100);
        const optNextPaid = Math.round((optimisticBill.amountPaid + optPay) * 100) / 100;
        const optNextPending = Math.max(0, Math.round((optimisticBill.grandTotal - optNextPaid) * 100) / 100);
        const optStatus: Bill['paymentStatus'] = optNextPending === 0 ? 'paid' : 'partial';
        setRawBills((prev) => {
          const next = prev.map((b) =>
            b.id === params.billId
              ? { ...b, amountPaid: optNextPaid, pendingBalance: optNextPending, paymentMethod: params.method, paymentStatus: optStatus }
              : b
          );
          writeFastCollectionCache(businessId, 'bills', next);
          return next;
        });
        if (optimisticBill.customerId) {
          setCustomers((prev) => {
            const next = prev.map((c) =>
              c.id === optimisticBill.customerId
                ? { ...c, outstandingBalance: Math.max(0, Math.round((Number(c.outstandingBalance || 0) - optPay) * 100) / 100) }
                : c
            );
            writeFastCollectionCache(businessId, 'customers', next);
            return next;
          });
        }
        setPayments((prev) => [
          {
            id: optimisticPayId,
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            billId: optimisticBill.id,
            billNumber: optimisticBill.billNumber,
            customerId: optimisticBill.customerId || '',
            customerName: optimisticBill.customerName,
            amount: optPay,
            method: params.method,
            referenceId: (params.referenceId || '').trim().slice(0, 120),
            status: 'completed',
            type: 'payment',
            recordedByUid: auth.currentUser?.uid || actorUser.uid,
            recordedByName: creatorName,
            notes: (params.notes || '').trim().slice(0, 300),
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      }

      let finalPaid = 0;
      let finalPending = 0;
      let finalStatus: Bill['paymentStatus'] = 'paid';
      let finalPayAmount = 0;
      let finalBillNumber = optimisticBill?.billNumber || '';
      let finalCustomerName = optimisticBill?.customerName || 'Customer';

      try {
        await runTransaction(db, async (tx) => {
          const billRef = doc(db, 'bills', params.billId);
          const billSnap = await tx.get(billRef);
          if (!billSnap.exists()) throw new Error(pickMsg('Bill not found.', 'బిల్ కనుగొనబడలేదు.'));
          const billData = billSnap.data() as Bill;
          if (billData.billStatus !== 'active') {
            throw new Error(pickMsg('Cannot record payment on a cancelled or refunded bill.', 'రద్దు చేసిన లేదా వాపసు చేసిన బిల్‌పై చెల్లింపు నమోదు చేయలేరు.'));
          }

          const payAmount = Math.min(Number(billData.pendingBalance || 0), Math.round(params.amount * 100) / 100);
          if (payAmount <= 0) throw new Error(pickMsg('Bill has no pending balance.', 'బిల్‌లో బాకీ మొత్తం లేదు.'));

          const nextPaid = Math.round((Number(billData.amountPaid || 0) + payAmount) * 100) / 100;
          const nextPending = Math.max(0, Math.round((Number(billData.grandTotal || 0) - nextPaid) * 100) / 100);
          const nextStatus: Bill['paymentStatus'] = nextPending === 0 ? 'paid' : 'partial';

          finalPaid = nextPaid;
          finalPending = nextPending;
          finalStatus = nextStatus;
          finalPayAmount = payAmount;
          finalBillNumber = String(billData.billNumber || billData.id);
          finalCustomerName = String(billData.customerName || 'Customer');

          const matchingInvoice = invoices.find((inv) => inv.billId === billData.id);
          const safeCustId = isSafeDocId(billData.customerId) ? billData.customerId : null;
          const safeInvId = matchingInvoice && isSafeDocId(matchingInvoice.id) ? matchingInvoice.id : null;
          const safePubToken = isSafeDocId(billData.publicToken) ? billData.publicToken : null;

          const [custSnap, invSnap, pubSnap] = await Promise.all([
            safeCustId ? tx.get(doc(db, 'customers', safeCustId)) : Promise.resolve(null),
            safeInvId ? tx.get(doc(db, 'invoices', safeInvId)) : Promise.resolve(null),
            safePubToken ? tx.get(doc(db, 'publicInvoices', safePubToken)) : Promise.resolve(null),
          ]);

          tx.update(billRef, {
            amountPaid: nextPaid,
            pendingBalance: nextPending,
            paymentMethod: params.method,
            paymentStatus: nextStatus,
            updatedAt: serverTimestamp(),
          });

          if (safeInvId && invSnap && invSnap.exists()) {
            tx.update(doc(db, 'invoices', safeInvId), {
              paymentStatus: nextStatus,
              updatedAt: serverTimestamp(),
            });
          }

          if (safePubToken && pubSnap && pubSnap.exists()) {
            tx.update(doc(db, 'publicInvoices', safePubToken), {
              amountPaid: nextPaid,
              pendingBalance: nextPending,
              paymentMethod: params.method,
              paymentStatus: nextStatus,
              updatedAt: serverTimestamp(),
            });
          }

          if (safeCustId && custSnap && custSnap.exists()) {
            const cData = custSnap.data() as Customer;
            tx.update(doc(db, 'customers', safeCustId), {
              outstandingBalance: Math.max(0, Math.round((Number(cData.outstandingBalance || 0) - payAmount) * 100) / 100),
              updatedAt: serverTimestamp(),
            });
          }

          const effectiveUid = auth.currentUser?.uid || actorUser.uid;
          const safeBillNumber = String(billData.billNumber || billData.id).slice(0, 40);
          const safeCustomerName = String(billData.customerName || 'Customer').slice(0, 160);
          tx.set(doc(db, 'payments', optimisticPayId), {
            id: optimisticPayId,
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            authorizedEmails: accessContext.authorizedEmails,
            billId: billData.id,
            billNumber: safeBillNumber,
            customerId: safeCustId || '',
            customerName: safeCustomerName,
            amount: payAmount,
            method: params.method,
            referenceId: (params.referenceId || '').trim().slice(0, 120),
            status: 'completed',
            type: 'payment',
            recordedByUid: effectiveUid,
            recordedByName: creatorName,
            notes: (params.notes || '').trim().slice(0, 300),
            createdAt: serverTimestamp(),
          });
        });

        // Write payment notification & audit log outside the transaction so staff payment transactions stay ultra-lean
        const effectiveUid = auth.currentUser?.uid || actorUser.uid;
        const safeBillNoPost = finalBillNumber.slice(0, 40) || params.billId.slice(0, 40);
        const safeCustNamePost = finalCustomerName.slice(0, 160) || 'Customer';
        const notifId = generateSafeId('notif');
        const audId = generateSafeId('aud');
        void Promise.allSettled([
          setDoc(doc(db, 'notifications', notifId), {
            id: notifId,
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            authorizedEmails: accessContext.authorizedEmails,
            title: `Payment Received · ${safeBillNoPost}`.slice(0, 160),
            message: `₹${finalPayAmount.toFixed(2)} received via ${params.method} from ${safeCustNamePost}.`.slice(0, 400),
            type: 'payment',
            relatedRecordType: 'bill',
            relatedRecordId: params.billId,
            billNumber: safeBillNoPost,
            amount: finalPayAmount,
            customerName: safeCustNamePost,
            creatorName,
            isRead: false,
            createdAt: serverTimestamp(),
          }),
          setDoc(doc(db, 'auditLogs', audId), {
            id: audId,
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            authorizedEmails: accessContext.authorizedEmails,
            action: 'RECORD_PAYMENT',
            entityType: 'bill',
            entityId: params.billId,
            summary: `Recorded ₹${finalPayAmount.toFixed(2)} (${params.method}) on ${safeBillNoPost}. New status: ${finalStatus}.`.slice(0, 400),
            actorUid: effectiveUid,
            actorEmail: (actorUser.email || '').slice(0, 160),
            actorName: creatorName,
            createdAt: serverTimestamp(),
          }),
        ]);

        setRawBills((prev) =>
          prev.map((b) =>
            b.id === params.billId
              ? { ...b, amountPaid: finalPaid, pendingBalance: finalPending, paymentMethod: params.method, paymentStatus: finalStatus }
              : b
          )
        );
        setSyncState('saved');
        setLastSyncedAt(new Date());
        emitPaymentCelebration({
          amount: finalPayAmount,
          method: params.method,
          billNumber: finalBillNumber,
          customerName: finalCustomerName,
          isFullPaid: finalPending === 0,
          pendingBalance: finalPending,
        });
        showNotice(
          'synced',
          pickMsg(
            `Payment ₹${finalPayAmount.toFixed(2)} recorded (${finalStatus === 'paid' ? 'Paid' : 'Partial'})`,
            `చెల్లింపు ₹${finalPayAmount.toFixed(2)} నమోదైంది (${finalStatus === 'paid' ? 'చెల్లించబడింది' : 'పాక్షికం'})`
          )
        );
      } catch (txErr) {
        // Roll back optimistic state on server rejection before handling offline fallback or throwing
        setRawBills(prevBillsSnap);
        setCustomers(prevCustomersSnap);
        setPayments(prevPaymentsSnap);
        writeFastCollectionCache(businessId, 'bills', prevBillsSnap);
        writeFastCollectionCache(businessId, 'customers', prevCustomersSnap);
        const msg = txErr instanceof Error ? txErr.message.toLowerCase() : '';
        if (!navigator.onLine || msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
          await runOfflinePayment();
        } else {
          throw txErr;
        }
      }
    },
    [actorUser, userAccount, businessId, accessContext, invoices, bills, customers, showNotice, pickMsg]
  );

  const cancelBillAtomic = useCallback(
    async (billId: string, reason: string) => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      if (!isAdmin) {
        throw new Error(
          pickMsg(
            'Staff cannot cancel or delete bills directly. Request owner approval instead.',
            'సిబ్బంది నేరుగా బిల్లులను రద్దు లేదా తొలగించలేరు. దయచేసి యజమాని ఆమోదం అభ్యర్థించండి.'
          )
        );
      }
      if (navigator.onLine && !auth.currentUser) {
        throw new Error(
          pickMsg(
            'Please sign in again with Google or your password to cancel bills online.',
            'ఆన్‌లైన్‌లో బిల్ రద్దు చేయడానికి దయచేసి గూగుల్ లేదా పాస్‌వర్డ్‌తో మళ్లీ లాగిన్ అవ్వండి.'
          )
        );
      }
      setSyncState('synchronizing');
      const creatorName = userAccount.displayName || actorUser.email || 'Admin';

      await runTransaction(db, async (tx) => {
        const billRef = doc(db, 'bills', billId);
        const billSnap = await tx.get(billRef);
        if (!billSnap.exists()) throw new Error(pickMsg('Bill not found.', 'బిల్ కనుగొనబడలేదు.'));
        const billData = billSnap.data() as Bill;
        if (billData.billStatus === 'cancelled') throw new Error(pickMsg('Bill is already cancelled.', 'ఈ బిల్ ఇప్పటికే రద్దు చేయబడింది.'));

        const isSafeDocId = (val?: string | null): val is string =>
          typeof val === 'string' && val.length >= 1 && val.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(val);
        const itemsForBill = billItems.filter((bi) => bi.billId === billId);
        const inv = invoices.find((i) => i.billId === billId);
        const safeCustId = isSafeDocId(billData.customerId) ? billData.customerId : null;
        const safeInvId = inv && isSafeDocId(inv.id) ? inv.id : null;
        const safePubToken = isSafeDocId(billData.publicToken) ? billData.publicToken : null;
        const [prodSnaps, custSnap, invSnap, pubSnap] = await Promise.all([
          Promise.all(
            itemsForBill.map((bi) =>
              isSafeDocId(bi.productId) ? tx.get(doc(db, 'products', bi.productId)) : Promise.resolve(null)
            )
          ),
          safeCustId ? tx.get(doc(db, 'customers', safeCustId)) : Promise.resolve(null),
          safeInvId ? tx.get(doc(db, 'invoices', safeInvId)) : Promise.resolve(null),
          safePubToken ? tx.get(doc(db, 'publicInvoices', safePubToken)) : Promise.resolve(null),
        ]);

        tx.update(billRef, {
          billStatus: 'cancelled',
          paymentStatus: 'cancelled',
          publicLinkRevoked: true,
          notes: `${billData.notes ? billData.notes + ' | ' : ''}Cancelled: ${reason}`.slice(0, 400),
          updatedAt: serverTimestamp(),
        });

        if (safeInvId && invSnap && invSnap.exists()) {
          tx.update(doc(db, 'invoices', safeInvId), {
            paymentStatus: 'cancelled',
            revoked: true,
            updatedAt: serverTimestamp(),
          });
        }

        if (safePubToken && pubSnap && pubSnap.exists()) {
          tx.update(doc(db, 'publicInvoices', safePubToken), {
            paymentStatus: 'cancelled',
            revoked: true,
            updatedAt: serverTimestamp(),
          });
        }

        // Restock items (aggregated per product so multi-size bills restore cleanly)
        const cancelProdAgg = new Map<
          string,
          {
            runningStock: number;
            runningVariantSummary: string;
            hasTrackedVariants: boolean;
          }
        >();
        for (let i = 0; i < itemsForBill.length; i++) {
          const item = itemsForBill[i];
          const snap = prodSnaps[i];
          if (snap && snap.exists()) {
            const p = snap.data() as Product;
            let agg = cancelProdAgg.get(item.productId);
            if (!agg) {
              agg = {
                runningStock: Number(p.stock || 0),
                runningVariantSummary: p.variantStocksSummary || '',
                hasTrackedVariants: hasVariantStocks(p.variantStocksSummary),
              };
              cancelProdAgg.set(item.productId, agg);
            }
            const prevStock = agg.runningStock;
            const nextStock = prevStock + item.quantity;
            agg.runningStock = nextStock;

            const cleanVariantLabel = (item.variantLabel || '').trim().slice(0, 80);
            let txPrev = prevStock;
            let txNext = nextStock;
            if (agg.hasTrackedVariants && cleanVariantLabel) {
              const vRes = computeVariantStockUpdate({
                currentVariantStocksSummary: agg.runningVariantSummary,
                currentTotalStock: prevStock,
                variantLabel: cleanVariantLabel,
                quantity: item.quantity,
                mode: 'add',
              });
              agg.runningVariantSummary = vRes.nextVariantStocksSummary;
              txPrev = vRes.prevSizeStock;
              txNext = vRes.nextSizeStock;
            }

            const txId = generateSafeId('itx');
            tx.set(doc(db, 'inventoryTransactions', txId), {
              id: txId,
              businessId,
              ownerUid: accessContext.ownerUid,
              authorizedUids: accessContext.authorizedUids,
              authorizedEmails: accessContext.authorizedEmails,
              productId: item.productId,
              productName: item.productName,
              ...(cleanVariantLabel ? { variantLabel: cleanVariantLabel } : {}),
              type: 'return',
              quantityChange: item.quantity,
              previousStock: txPrev,
              newStock: txNext,
              billId,
              billNumber: billData.billNumber,
              note: `Restocked from cancelled bill ${billData.billNumber}${cleanVariantLabel ? ` (${cleanVariantLabel})` : ''}`.slice(0, 300),
              createdByUid: auth.currentUser?.uid || actorUser.uid,
              createdAt: serverTimestamp(),
            });
          }
        }
        cancelProdAgg.forEach((agg, prodId) => {
          const patch: Record<string, unknown> = {
            stock: agg.runningStock,
            updatedAt: serverTimestamp(),
          };
          if (agg.hasTrackedVariants) {
            patch.variantStocksSummary = agg.runningVariantSummary;
          }
          tx.update(doc(db, 'products', prodId), patch);
        });

        if (custSnap && custSnap.exists() && billData.customerId) {
          const cData = custSnap.data() as Customer;
          tx.update(doc(db, 'customers', billData.customerId), {
            totalPurchases: Math.max(0, Math.round(((cData.totalPurchases || 0) - billData.grandTotal) * 100) / 100),
            outstandingBalance: Math.max(0, Math.round(((cData.outstandingBalance || 0) - billData.pendingBalance) * 100) / 100),
            updatedAt: serverTimestamp(),
          });
        }

        const notifId = generateSafeId('notif');
        tx.set(doc(db, 'notifications', notifId), {
          id: notifId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          title: `Bill Cancelled · ${billData.billNumber}`.slice(0, 160),
          message: `${creatorName} cancelled ${billData.billNumber}. Reason: ${reason}`.slice(0, 400),
          type: 'cancellation',
          relatedRecordType: 'bill',
          relatedRecordId: billId,
          billNumber: billData.billNumber.slice(0, 40),
          amount: billData.grandTotal,
          customerName: billData.customerName.slice(0, 160),
          creatorName: creatorName.slice(0, 120),
          isRead: false,
          createdAt: serverTimestamp(),
        });

        const audId = generateSafeId('aud');
        tx.set(doc(db, 'auditLogs', audId), {
          id: audId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          action: 'CANCEL_BILL',
          entityType: 'bill',
          entityId: billId,
          summary: `Cancelled ${billData.billNumber} (₹${billData.grandTotal.toFixed(2)}). Reason: ${reason}`.slice(0, 400),
          actorUid: auth.currentUser?.uid || actorUser.uid,
          actorEmail: (actorUser.email || '').slice(0, 160),
          actorName: creatorName.slice(0, 120),
          createdAt: serverTimestamp(),
        });
      });

      setSyncState('saved');
      setLastSyncedAt(new Date());
    },
    [actorUser, userAccount, billItems, invoices, businessId, accessContext]
  );

  const recordRefundAtomic = useCallback(
    async (params: {
      billId: string;
      amount: number;
      method: 'Cash' | 'UPI' | 'Bank Transfer' | 'Other';
      reason: string;
    }) => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      if (!isAdmin) {
        throw new Error(
          pickMsg(
            'Only business administrators can record refunds.',
            'వాపసు (రిఫండ్) ను యజమాని మాత్రమే నమోదు చేయగలరు.'
          )
        );
      }
      setSyncState('synchronizing');
      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const creatorName = (userAccount.displayName || actorUser.email || 'Admin').slice(0, 120);

      await runTransaction(db, async (tx) => {
        const billRef = doc(db, 'bills', params.billId);
        const billSnap = await tx.get(billRef);
        if (!billSnap.exists()) throw new Error(pickMsg('Bill not found.', 'బిల్ కనుగొనబడలేదు.'));
        const billData = billSnap.data() as Bill;
        const refundAmt = Math.min(billData.amountPaid, Math.round(params.amount * 100) / 100);
        if (refundAmt <= 0) throw new Error(pickMsg('No paid amount available to refund.', 'వాపసు చేయడానికి చెల్లించిన మొత్తం లేదు.'));

        const isSafeDocId = (val?: string | null): val is string =>
          typeof val === 'string' && val.length >= 1 && val.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(val);
        const inv = invoices.find((i) => i.billId === params.billId);
        const safeInvId = inv && isSafeDocId(inv.id) ? inv.id : null;
        const safePubToken = isSafeDocId(billData.publicToken) ? billData.publicToken : null;
        const [invSnap, pubSnap] = await Promise.all([
          safeInvId ? tx.get(doc(db, 'invoices', safeInvId)) : Promise.resolve(null),
          safePubToken ? tx.get(doc(db, 'publicInvoices', safePubToken)) : Promise.resolve(null),
        ]);

        const nextPaid = Math.max(0, Math.round((billData.amountPaid - refundAmt) * 100) / 100);
        const nextPending = Math.max(0, Math.round((billData.grandTotal - nextPaid) * 100) / 100);

        tx.update(billRef, {
          amountPaid: nextPaid,
          pendingBalance: nextPending,
          paymentStatus: 'refunded',
          billStatus: 'refunded',
          notes: `${billData.notes ? billData.notes + ' | ' : ''}Refunded ₹${refundAmt.toFixed(2)}: ${params.reason}`.slice(0, 400),
          updatedAt: serverTimestamp(),
        });

        if (safeInvId && invSnap && invSnap.exists()) {
          tx.update(doc(db, 'invoices', safeInvId), {
            paymentStatus: 'refunded',
            updatedAt: serverTimestamp(),
          });
        }

        if (safePubToken && pubSnap && pubSnap.exists()) {
          tx.update(doc(db, 'publicInvoices', safePubToken), {
            amountPaid: nextPaid,
            pendingBalance: nextPending,
            paymentStatus: 'refunded',
            updatedAt: serverTimestamp(),
          });
        }

        const payId = generateSafeId('ref');
        tx.set(doc(db, 'payments', payId), {
          id: payId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          billId: billData.id,
          billNumber: billData.billNumber.slice(0, 40),
          customerId: billData.customerId || '',
          customerName: billData.customerName.slice(0, 160),
          amount: refundAmt,
          method: params.method,
          referenceId: '',
          status: 'refunded',
          type: 'refund',
          recordedByUid: effectiveUid,
          recordedByName: creatorName,
          notes: params.reason.slice(0, 300),
          createdAt: serverTimestamp(),
        });

        const notifId = generateSafeId('notif');
        tx.set(doc(db, 'notifications', notifId), {
          id: notifId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          title: `Refund Recorded · ${billData.billNumber}`.slice(0, 160),
          message: `₹${refundAmt.toFixed(2)} refunded via ${params.method}. Reason: ${params.reason}`.slice(0, 400),
          type: 'refund',
          relatedRecordType: 'bill',
          relatedRecordId: billData.id,
          billNumber: billData.billNumber.slice(0, 40),
          amount: refundAmt,
          customerName: billData.customerName.slice(0, 160),
          creatorName,
          isRead: false,
          createdAt: serverTimestamp(),
        });

        const audId = generateSafeId('aud');
        tx.set(doc(db, 'auditLogs', audId), {
          id: audId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          action: 'RECORD_REFUND',
          entityType: 'bill',
          entityId: billData.id,
          summary: `Refunded ₹${refundAmt.toFixed(2)} on ${billData.billNumber}. Reason: ${params.reason}`.slice(0, 400),
          actorUid: effectiveUid,
          actorEmail: (actorUser.email || '').slice(0, 160),
          actorName: creatorName,
          createdAt: serverTimestamp(),
        });
      });

      setSyncState('saved');
      setLastSyncedAt(new Date());
    },
    [actorUser, userAccount, isAdmin, invoices, businessId, accessContext, pickMsg]
  );

  const editBillAtomic = useCallback(
    async (payload: EditBillPayload) => {
      if (!actorUser || !userAccount || !business) {
        throw new Error(pickMsg('Authentication and business profile required.', 'లాగిన్ మరియు వ్యాపార ప్రొఫైల్ అవసరం.'));
      }
      if (!isAdmin) {
        const targetBill = bills.find((b) => b.id === payload.billId);
        if (
          !targetBill ||
          targetBill.createdByUid !== actorUser.uid ||
          targetBill.editApprovedForUid !== actorUser.uid ||
          !targetBill.editApprovalRequestId
        ) {
          throw new Error(
            pickMsg(
              'Owner approval is required before editing this bill.',
              'ఈ బిల్‌ను సవరించడానికి ముందుగా యజమాని ఆమోదం అవసరం.'
            )
          );
        }
      }
      if (!payload.items.length) {
        throw new Error(pickMsg('Bill must contain at least one item.', 'బిల్‌లో కనీసం ఒక వస్తువు ఉండాలి.'));
      }
      if (!payload.customerName.trim()) {
        throw new Error(pickMsg('Customer name is required.', 'కస్టమర్ పేరు తప్పనిసరి.'));
      }

      setSyncState(navigator.onLine ? 'synchronizing' : 'offline');

      let calcData: ReturnType<typeof calculateBillTotalsLocal>;
      if (navigator.onLine) {
        try {
          const calcRes = await apiFetch('/api/bills/calculate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              items: payload.items,
              overallDiscount: payload.overallDiscount,
              taxEnabled: false,
              gstType: 'NONE',
              labourCharge: payload.labourCharge || 0,
              autoCharge: payload.autoCharge || 0,
              amountPaid: payload.amountPaid,
            }),
          });
          const json = await calcRes.json();
          if (!calcRes.ok) {
            throw new Error(json.error || pickMsg('Server financial validation failed.', 'సర్వర్ లెక్కల నిర్ధారణ విఫలమైంది.'));
          }
          calcData = json;
        } catch (fetchErr) {
          if (navigator.onLine && fetchErr instanceof Error && fetchErr.message.includes('validation')) {
            throw fetchErr;
          }
          calcData = calculateBillTotalsLocal({
            items: payload.items,
            overallDiscount: payload.overallDiscount,
            taxEnabled: false,
            gstType: 'NONE',
            labourCharge: payload.labourCharge || 0,
            autoCharge: payload.autoCharge || 0,
            amountPaid: payload.amountPaid,
          });
        }
      } else {
        calcData = calculateBillTotalsLocal({
          items: payload.items,
          overallDiscount: payload.overallDiscount,
          taxEnabled: false,
          gstType: 'NONE',
          labourCharge: payload.labourCharge || 0,
          autoCharge: payload.autoCharge || 0,
          amountPaid: payload.amountPaid,
        });
      }

      const editorName = userAccount.displayName || actorUser.email || 'Admin';
      const oldItems = billItems.filter((bi) => bi.billId === payload.billId);
      const oldQtyByProd = new Map<string, number>();
      const oldVariantQtyByProd = new Map<string, Map<string, number>>();
      oldItems.forEach((oi) => {
        oldQtyByProd.set(oi.productId, (oldQtyByProd.get(oi.productId) || 0) + Number(oi.quantity || 0));
        const vLbl = (oi.variantLabel || '').trim();
        if (vLbl) {
          const vMap = oldVariantQtyByProd.get(oi.productId) || new Map<string, number>();
          vMap.set(vLbl, (vMap.get(vLbl) || 0) + Number(oi.quantity || 0));
          oldVariantQtyByProd.set(oi.productId, vMap);
        }
      });
      const newQtyByProd = new Map<string, { qty: number; name: string }>();
      const newVariantQtyByProd = new Map<string, Map<string, number>>();
      payload.items.forEach((ni) => {
        const prev = newQtyByProd.get(ni.productId);
        newQtyByProd.set(ni.productId, {
          qty: (prev?.qty || 0) + Number(ni.quantity || 0),
          name: ni.productName,
        });
        const vLbl = (ni.variantLabel || '').trim();
        if (vLbl) {
          const vMap = newVariantQtyByProd.get(ni.productId) || new Map<string, number>();
          vMap.set(vLbl, (vMap.get(vLbl) || 0) + Number(ni.quantity || 0));
          newVariantQtyByProd.set(ni.productId, vMap);
        }
      });

      const affectedProdIds = Array.from(new Set([...oldQtyByProd.keys(), ...newQtyByProd.keys()]));
      const itemsSummary = payload.items
        .map((it) => `${it.productName}${it.variantLabel ? ` (${it.variantLabel})` : ''} x${it.quantity}`)
        .join(', ')
        .slice(0, 580);
      const mobileRaw = (payload.customerMobile || '').trim();
      const maskedMobile =
        mobileRaw.length >= 4 ? `${'*'.repeat(Math.max(0, mobileRaw.length - 4))}${mobileRaw.slice(-4)}` : '';
      const resolvedPaymentMethod: PaymentMethod = calcData.amountPaid > 0 ? payload.paymentMethod : 'Unpaid';

      const isSafeDocId = (val?: string | null): val is string =>
        typeof val === 'string' && val.length >= 1 && val.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(val);
      const sanitizeSafeDocId = (val: string | undefined | null, prefix: string): string => {
        const cleaned = String(val || '')
          .trim()
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .slice(0, 120);
        return cleaned.length >= 1 ? cleaned : generateSafeId(prefix);
      };

      const effectiveEditUid = auth.currentUser?.uid || actorUser.uid;
      const safeOwnerUid = (accessContext.ownerUid || effectiveEditUid).slice(0, 128);
      const safeAuthorizedUids = (
        accessContext.authorizedUids.length
          ? accessContext.authorizedUids
          : Array.from(new Set([safeOwnerUid, effectiveEditUid].filter(Boolean)))
      ).slice(0, 25);
      const safeAuthorizedEmails = accessContext.authorizedEmails.slice(0, 25);
      const safeCustomerName = (payload.customerName.trim() || 'Walk-in Customer').slice(0, 160);
      const safeCustomerMobile = mobileRaw.slice(0, 30);
      const safeCustomerAddress = (payload.customerAddress || '').trim().slice(0, 400);
      const safeMaskedMobile = maskedMobile.slice(0, 30);

      const applySharedUpdates = (
        applyUpdate: (ref: ReturnType<typeof doc>, data: Record<string, unknown>) => void,
        applySet: (ref: ReturnType<typeof doc>, data: Record<string, unknown>) => void,
        applyDelete: (ref: ReturnType<typeof doc>) => void,
        billData: Bill,
        productLookup: Map<string, Product>,
        customerData: Customer | null,
        existingOldItemIds: string[],
        hasInvDoc = true,
        hasPubDoc = true,
        consumeReqId = ''
      ) => {
        const safeBillNumber = String(billData.billNumber || payload.billId).slice(0, 40);
        const billUpdatePayload: Record<string, unknown> = {
          customerName: safeCustomerName,
          customerMobile: safeCustomerMobile,
          customerAddress: safeCustomerAddress,
          itemsSummary: itemsSummary.slice(0, 1500),
          itemCount: payload.items.length,
          subtotal: calcData.subtotal,
          discountAmount: calcData.discountAmount,
          taxableAmount: calcData.taxableAmount,
          gstType: calcData.gstType,
          cgstAmount: calcData.cgstAmount,
          sgstAmount: calcData.sgstAmount,
          igstAmount: calcData.igstAmount,
          totalTax: calcData.totalTax,
          labourCharge: calcData.labourCharge,
          labourRatePerPiece: Math.max(0, Math.round((Number(payload.labourRatePerPiece) || 0) * 100) / 100),
          autoCharge: calcData.autoCharge,
          grandTotal: calcData.grandTotal,
          amountPaid: calcData.amountPaid,
          pendingBalance: calcData.pendingBalance,
          paymentMethod: resolvedPaymentMethod,
          paymentStatus: calcData.paymentStatus,
          notes: (payload.notes || '').trim().slice(0, 400),
          editedByUid: effectiveEditUid,
          editedByName: editorName.slice(0, 120),
          editedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        if (!isAdmin || billData.editApprovedForUid || billData.editApprovalRequestId) {
          billUpdatePayload.editApprovedForUid = '';
          billUpdatePayload.editApprovalRequestId = '';
        }

        // Send exact editable fields only so Firestore action-based isValidBillEditUpdate always matches cleanly
        applyUpdate(doc(db, 'bills', payload.billId), billUpdatePayload);

        if (consumeReqId && isSafeDocId(consumeReqId)) {
          applyUpdate(doc(db, 'approvalRequests', consumeReqId), {
            status: 'consumed',
            consumedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        existingOldItemIds.forEach((oldId) => {
          if (isSafeDocId(oldId)) {
            applyDelete(doc(db, 'billItems', oldId));
          }
        });

        for (let i = 0; i < payload.items.length; i++) {
          const rawItem = payload.items[i];
          const calcItem = calcData.items[i];
          const itemId = generateSafeId('bi');
          const safeProductId = sanitizeSafeDocId(rawItem.productId, 'custom');
          applySet(doc(db, 'billItems', itemId), {
            id: itemId,
            billId: payload.billId,
            businessId,
            ownerUid: safeOwnerUid,
            authorizedUids: safeAuthorizedUids,
            authorizedEmails: safeAuthorizedEmails,
            productId: safeProductId,
            productCode: (rawItem.productCode || '').trim().slice(0, 40),
            productName: (rawItem.productName || 'Item').trim().slice(0, 160) || 'Item',
            variantLabel: (rawItem.variantLabel || '').trim().slice(0, 80),
            barcode: (rawItem.barcode || '').trim().slice(0, 80),
            imageUrl: rawItem.imageUrl && rawItem.imageUrl.length <= 2000 ? rawItem.imageUrl : '',
            quantity: calcItem.quantity,
            unitPrice: calcItem.unitPrice,
            discount: calcItem.discount,
            taxRate: calcItem.taxRate,
            taxAmount: calcItem.taxAmount,
            lineTotal: calcItem.lineTotal,
            createdAt: serverTimestamp(),
          });
        }

        affectedProdIds.forEach((prodId) => {
          if (!isSafeDocId(prodId)) return;
          const oldQ = oldQtyByProd.get(prodId) || 0;
          const newEntry = newQtyByProd.get(prodId);
          const newQ = newEntry?.qty || 0;
          const stockDelta = oldQ - newQ;
          const prod = productLookup.get(prodId);
          if (!prod) return;

          const oldVMap = oldVariantQtyByProd.get(prodId) || new Map<string, number>();
          const newVMap = newVariantQtyByProd.get(prodId) || new Map<string, number>();
          const allVariants = Array.from(new Set([...oldVMap.keys(), ...newVMap.keys()]));
          const variantChanges: Array<{ variantLabel: string; delta: number }> = [];
          allVariants.forEach((vLbl) => {
            const vDelta = (oldVMap.get(vLbl) || 0) - (newVMap.get(vLbl) || 0);
            if (vDelta !== 0) variantChanges.push({ variantLabel: vLbl, delta: vDelta });
          });

          if (stockDelta === 0 && variantChanges.length === 0) return;

          const prevStock = Number(prod.stock || 0);
          const nextStock = prevStock + stockDelta;
          const tracked = hasVariantStocks(prod.variantStocksSummary);
          let nextVariantSummary = prod.variantStocksSummary || '';
          const variantTxLogs: Array<{ variantLabel: string; delta: number; prev: number; next: number }> = [];

          if (tracked && variantChanges.length > 0) {
            let runningTotal = prevStock;
            for (const vc of variantChanges) {
              const vRes = computeVariantStockUpdate({
                currentVariantStocksSummary: nextVariantSummary,
                currentTotalStock: runningTotal,
                variantLabel: vc.variantLabel,
                quantity: vc.delta,
                mode: 'add',
              });
              nextVariantSummary = vRes.nextVariantStocksSummary;
              runningTotal = vRes.nextTotalStock;
              variantTxLogs.push({
                variantLabel: vc.variantLabel,
                delta: vc.delta,
                prev: vRes.prevSizeStock,
                next: vRes.nextSizeStock,
              });
            }
          }

          const prodPatch: Record<string, unknown> = {
            stock: nextStock,
            updatedAt: serverTimestamp(),
          };
          if (tracked && variantChanges.length > 0) {
            prodPatch.variantStocksSummary = nextVariantSummary.slice(0, 1500);
          }
          applyUpdate(doc(db, 'products', prodId), prodPatch);

          const safeProdName = (newEntry?.name || prod.name || 'Product').trim().slice(0, 160) || 'Product';
          if (variantTxLogs.length > 0) {
            for (const vlog of variantTxLogs) {
              const invTxId = generateSafeId('itx');
              const cleanVLbl = vlog.variantLabel.slice(0, 80);
              applySet(doc(db, 'inventoryTransactions', invTxId), {
                id: invTxId,
                businessId,
                ownerUid: safeOwnerUid,
                authorizedUids: safeAuthorizedUids,
                authorizedEmails: safeAuthorizedEmails,
                productId: prodId,
                productName: safeProdName,
                variantLabel: cleanVLbl,
                type: 'adjustment',
                quantityChange: vlog.delta,
                previousStock: vlog.prev,
                newStock: vlog.next,
                billId: payload.billId,
                billNumber: safeBillNumber,
                note: `Edited bill ${safeBillNumber} (${cleanVLbl}) by ${editorName}`.slice(0, 300),
                createdByUid: effectiveEditUid,
                createdAt: serverTimestamp(),
              });
            }
          } else if (stockDelta !== 0) {
            const invTxId = generateSafeId('itx');
            applySet(doc(db, 'inventoryTransactions', invTxId), {
              id: invTxId,
              businessId,
              ownerUid: safeOwnerUid,
              authorizedUids: safeAuthorizedUids,
              authorizedEmails: safeAuthorizedEmails,
              productId: prodId,
              productName: safeProdName,
              type: 'adjustment',
              quantityChange: stockDelta,
              previousStock: prevStock,
              newStock: nextStock,
              billId: payload.billId,
              billNumber: safeBillNumber,
              note: `Edited bill ${safeBillNumber} by ${editorName}`.slice(0, 300),
              createdByUid: effectiveEditUid,
              createdAt: serverTimestamp(),
            });
          }
        });

        if (customerData && isSafeDocId(billData.customerId)) {
          const totalDelta = calcData.grandTotal - Number(billData.grandTotal || 0);
          const pendingDelta = calcData.pendingBalance - Number(billData.pendingBalance || 0);
          applyUpdate(doc(db, 'customers', billData.customerId), {
            totalPurchases: Math.max(
              0,
              Math.round(((customerData.totalPurchases || 0) + totalDelta) * 100) / 100
            ),
            outstandingBalance: Math.max(
              0,
              Math.round(((customerData.outstandingBalance || 0) + pendingDelta) * 100) / 100
            ),
            updatedAt: serverTimestamp(),
          });
        }

        const inv = invoices.find((i) => i.billId === payload.billId);
        if (inv && isSafeDocId(inv.id) && hasInvDoc) {
          applyUpdate(doc(db, 'invoices', inv.id), {
            customerName: safeCustomerName,
            grandTotal: calcData.grandTotal,
            paymentStatus: calcData.paymentStatus,
            updatedAt: serverTimestamp(),
          });
        }

        if (isSafeDocId(billData.publicToken) && hasPubDoc) {
          applyUpdate(doc(db, 'publicInvoices', billData.publicToken), {
            customerName: safeCustomerName,
            customerPhoneMasked: safeMaskedMobile,
            customerAddress: safeCustomerAddress,
            itemsSummary: payload.items
              .map(
                (it, idx) =>
                  `${it.productName}${it.variantLabel ? ` (${it.variantLabel})` : ''} | ${it.quantity} x ₹${it.unitPrice.toFixed(2)} = ₹${calcData.items[idx].lineTotal.toFixed(2)}`
              )
              .join('\n')
              .slice(0, 1450),
            itemsJson: JSON.stringify(
              payload.items.map((it, idx) => ({
                n: it.productName.slice(0, 100),
                v: (it.variantLabel || '').slice(0, 40),
                q: it.quantity,
                p: it.unitPrice,
                t: calcData.items[idx].lineTotal,
                img: it.imageUrl && it.imageUrl.length <= 500 && !it.imageUrl.startsWith('data:') ? it.imageUrl : '',
              }))
            ).slice(0, 7900),
            subtotal: calcData.subtotal,
            discountAmount: calcData.discountAmount,
            cgstAmount: calcData.cgstAmount,
            sgstAmount: calcData.sgstAmount,
            igstAmount: calcData.igstAmount,
            totalTax: calcData.totalTax,
            labourCharge: calcData.labourCharge,
            labourRatePerPiece: Math.max(0, Math.round((Number(payload.labourRatePerPiece) || 0) * 100) / 100),
            autoCharge: calcData.autoCharge,
            grandTotal: calcData.grandTotal,
            amountPaid: calcData.amountPaid,
            pendingBalance: calcData.pendingBalance,
            paymentMethod: resolvedPaymentMethod,
            paymentStatus: calcData.paymentStatus,
            updatedAt: serverTimestamp(),
          });
        }

        if (!isAdmin) {
          const notifId = generateSafeId('notif');
          applySet(doc(db, 'notifications', notifId), {
            id: notifId,
            businessId,
            ownerUid: safeOwnerUid,
            authorizedUids: safeAuthorizedUids,
            authorizedEmails: safeAuthorizedEmails,
            title: `Staff Edited ${safeBillNumber}`.slice(0, 160),
            message: `${editorName} updated approved bill ${safeBillNumber} (₹${Number(billData.grandTotal || 0).toFixed(2)} -> ₹${calcData.grandTotal.toFixed(2)}).`.slice(0, 400),
            type: 'bill',
            relatedRecordType: 'bill',
            relatedRecordId: payload.billId,
            billNumber: safeBillNumber,
            amount: calcData.grandTotal,
            customerName: safeCustomerName,
            creatorName: editorName.slice(0, 120),
            isRead: false,
            createdAt: serverTimestamp(),
          });
        }

        const audId = generateSafeId('aud');
        applySet(doc(db, 'auditLogs', audId), {
          id: audId,
          businessId,
          ownerUid: safeOwnerUid,
          authorizedUids: safeAuthorizedUids,
          authorizedEmails: safeAuthorizedEmails,
          action: 'EDIT_BILL',
          entityType: 'bill',
          entityId: payload.billId,
          summary: `${isAdmin ? 'Admin' : 'Staff'} ${editorName} edited ${safeBillNumber}: ₹${Number(billData.grandTotal || 0).toFixed(2)} -> ₹${calcData.grandTotal.toFixed(2)}`.slice(0, 400),
          actorUid: effectiveEditUid,
          actorEmail: (actorUser.email || '').slice(0, 160),
          actorName: editorName.slice(0, 120),
          createdAt: serverTimestamp(),
        });
      };

      const runOfflineEdit = async () => {
        const cachedBill = bills.find((b) => b.id === payload.billId);
        if (!cachedBill) throw new Error(pickMsg('Bill not found.', 'బిల్ కనుగొనబడలేదు.'));
        if (cachedBill.billStatus !== 'active') {
          throw new Error(pickMsg('Only active bills can be edited.', 'సక్రియ బిల్లులను మాత్రమే సవరించగలరు.'));
        }
        if (!isAdmin) {
          if (
            cachedBill.createdByUid !== actorUser.uid ||
            cachedBill.editApprovedForUid !== actorUser.uid ||
            !cachedBill.editApprovalRequestId
          ) {
            throw new Error(
              pickMsg(
                'Owner approval is required before editing this bill.',
                'ఈ బిల్‌ను సవరించడానికి ముందుగా యజమాని ఆమోదం అవసరం.'
              )
            );
          }
        }
        const productLookup = new Map<string, Product>();
        products.forEach((p) => productLookup.set(p.id, p));
        const cachedCust = cachedBill.customerId
          ? customers.find((c) => c.id === cachedBill.customerId) || null
          : null;

        const batch = writeBatch(db);
        applySharedUpdates(
          (ref, data) => batch.update(ref, data),
          (ref, data) => batch.set(ref, data),
          (ref) => batch.delete(ref),
          cachedBill,
          productLookup,
          cachedCust,
          oldItems.map((oi) => oi.id),
          true,
          isAdmin,
          cachedBill.editApprovalRequestId || ''
        );
        await commitWithOfflineSupport(batch.commit());
        setSyncState('offline');
        showNotice(
          'offline',
          pickMsg(
            `Edited ${cachedBill.billNumber} offline · Will sync to database`,
            `${cachedBill.billNumber} ఆఫ్‌లైన్‌లో సవరించబడింది · డేటాబేస్‌కు సింక్ అవుతుంది`
          )
        );
      };

      if (!navigator.onLine) {
        await runOfflineEdit();
        return;
      }

      if (!auth.currentUser) {
        throw new Error(
          pickMsg(
            'Please sign in again with Google or your password to save bill edits online.',
            'ఆన్‌లైన్‌లో బిల్ మార్పులను సేవ్ చేయడానికి దయచేసి గూగుల్ లేదా పాస్‌వర్డ్‌తో మళ్లీ లాగిన్ అవ్వండి.'
          )
        );
      }

      try {
        await runTransaction(db, async (tx) => {
          const billRef = doc(db, 'bills', payload.billId);
          const billSnap = await tx.get(billRef);
          if (!billSnap.exists()) throw new Error(pickMsg('Bill not found.', 'బిల్ కనుగొనబడలేదు.'));
          const billData = billSnap.data() as Bill;
          if (billData.billStatus !== 'active') {
            throw new Error(pickMsg('Only active bills can be edited.', 'సక్రియ బిల్లులను మాత్రమే సవరించగలరు.'));
          }
          if (!isAdmin) {
            if (
              billData.createdByUid !== actorUser.uid ||
              billData.editApprovedForUid !== actorUser.uid ||
              !billData.editApprovalRequestId
            ) {
              throw new Error(
                pickMsg(
                  'Owner approval is required before editing this bill.',
                  'ఈ బిల్‌ను సవరించడానికి ముందుగా యజమాని ఆమోదం అవసరం.'
                )
              );
            }
          }

          const inv = invoices.find((i) => i.billId === payload.billId);
          const safeProdIds = affectedProdIds.filter((pid) => isSafeDocId(pid));
          const safeOldItemIds = oldItems.map((oi) => oi.id).filter((id) => isSafeDocId(id));
          const safeCustId = isSafeDocId(billData.customerId) ? billData.customerId : null;
          const safeInvId = inv && isSafeDocId(inv.id) ? inv.id : null;
          const safePubToken = isSafeDocId(billData.publicToken) ? billData.publicToken : null;
          const safeReqId = isSafeDocId(billData.editApprovalRequestId) ? billData.editApprovalRequestId : null;

          const [prodSnaps, oldItemSnaps, custSnap, invSnap, pubSnap, reqSnap] = await Promise.all([
            Promise.all(safeProdIds.map((pid) => tx.get(doc(db, 'products', pid)))),
            Promise.all(safeOldItemIds.map((itemId) => tx.get(doc(db, 'billItems', itemId)))),
            safeCustId ? tx.get(doc(db, 'customers', safeCustId)) : Promise.resolve(null),
            safeInvId ? tx.get(doc(db, 'invoices', safeInvId)) : Promise.resolve(null),
            safePubToken ? tx.get(doc(db, 'publicInvoices', safePubToken)) : Promise.resolve(null),
            safeReqId ? tx.get(doc(db, 'approvalRequests', safeReqId)) : Promise.resolve(null),
          ]);
          const consumeReqId =
            reqSnap && reqSnap.exists() && (reqSnap.data() as ApprovalRequest).status === 'approved'
              ? reqSnap.id
              : '';
          if (!isAdmin && !consumeReqId) {
            throw new Error(
              pickMsg(
                'This edit approval is missing or already used. Please request approval again.',
                'ఈ సవరణ ఆమోదం లేదు లేదా ఇప్పటికే ఉపయోగించబడింది. మళ్లీ ఆమోదం కోసం అభ్యర్థించండి.'
              )
            );
          }

          const productLookup = new Map<string, Product>();
          prodSnaps.forEach((snap, idx) => {
            if (snap.exists()) {
              productLookup.set(safeProdIds[idx], snap.data() as Product);
            }
          });
          const verifiedOldItemIds: string[] = [];
          oldItemSnaps.forEach((snap, idx) => {
            if (snap.exists()) {
              verifiedOldItemIds.push(safeOldItemIds[idx]);
            }
          });
          const customerData = custSnap && custSnap.exists() ? (custSnap.data() as Customer) : null;
          const canStaffUpdatePublic =
            Boolean(pubSnap && pubSnap.exists()) &&
            (isAdmin || (pubSnap?.data() as { billId?: string } | undefined)?.billId === payload.billId);

          applySharedUpdates(
            (ref, data) => tx.update(ref, data),
            (ref, data) => tx.set(ref, data),
            (ref) => tx.delete(ref),
            billData,
            productLookup,
            customerData,
            verifiedOldItemIds,
            Boolean(invSnap && invSnap.exists()),
            canStaffUpdatePublic,
            consumeReqId
          );
        });
        setSyncState('saved');
        setLastSyncedAt(new Date());
      } catch (txErr) {
        const msg = txErr instanceof Error ? txErr.message.toLowerCase() : '';
        if (!navigator.onLine || msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
          await runOfflineEdit();
        } else {
          throw txErr;
        }
      }
    },
    [actorUser, userAccount, business, isAdmin, billItems, bills, products, customers, invoices, businessId, accessContext, showNotice, pickMsg]
  );

  const updateBillNotes = useCallback(
    async (billId: string, notes: string) => {
      if (!actorUser || !userAccount) return;
      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      await commitWithOfflineSupport(
        updateDoc(doc(db, 'bills', billId), {
          notes: notes.slice(0, 400),
          updatedAt: serverTimestamp(),
        })
      );
      const audId = generateSafeId('aud');
      await commitWithOfflineSupport(
        setDoc(doc(db, 'auditLogs', audId), {
          id: audId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          action: 'EDIT_BILL_NOTES',
          entityType: 'bill',
          entityId: billId,
          summary: `Updated bill notes: ${notes.slice(0, 100)}`.slice(0, 400),
          actorUid: effectiveUid,
          actorEmail: (actorUser.email || '').slice(0, 160),
          actorName: (userAccount.displayName || actorUser.email || 'Staff').slice(0, 120),
          createdAt: serverTimestamp(),
        })
      );
    },
    [actorUser, userAccount, businessId, accessContext]
  );

  const togglePublicInvoiceRevoke = useCallback(
    async (billId: string, publicToken: string, revoked: boolean) => {
      const isSafeDocId = (val?: string | null): val is string =>
        typeof val === 'string' && val.length >= 1 && val.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(val);
      const inv = invoices.find((i) => i.billId === billId);
      const safeInvId = inv && isSafeDocId(inv.id) ? inv.id : null;
      const safePubToken = isSafeDocId(publicToken) ? publicToken : null;
      const [invExists, pubExists] = navigator.onLine
        ? await Promise.all([
            safeInvId ? getDoc(doc(db, 'invoices', safeInvId)).then((s) => s.exists()).catch(() => false) : Promise.resolve(false),
            safePubToken ? getDoc(doc(db, 'publicInvoices', safePubToken)).then((s) => s.exists()).catch(() => false) : Promise.resolve(false),
          ])
        : [Boolean(safeInvId), Boolean(safePubToken)];

      const batch = writeBatch(db);
      batch.update(doc(db, 'bills', billId), {
        publicLinkRevoked: revoked,
        updatedAt: serverTimestamp(),
      });
      if (pubExists && safePubToken) {
        batch.update(doc(db, 'publicInvoices', safePubToken), {
          revoked,
          updatedAt: serverTimestamp(),
        });
      }
      if (invExists && safeInvId) {
        batch.update(doc(db, 'invoices', safeInvId), {
          revoked,
          updatedAt: serverTimestamp(),
        });
      }
      await commitWithOfflineSupport(batch.commit());
    },
    [invoices]
  );

  const saveProduct = useCallback(
    async (
      product: Partial<Product> & {
        name: string;
        category: string;
        purchasePrice: number;
        sellingPrice: number;
        stock: number;
        taxRate: number;
      }
    ): Promise<string> => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      if (!isAdmin && !userAccount.canManageProducts) {
        throw new Error(
          pickMsg(
            'You do not have permission to edit products. Ask the Owner to enable Product Management.',
            'ఉత్పత్తులను సవరించే అనుమతి మీకు లేదు. దయచేసి యజమానిని సంప్రదించండి.'
          )
        );
      }
      if (navigator.onLine && !auth.currentUser) {
        throw new Error(
          pickMsg(
            'Please sign in again with your password or Google to save product changes online.',
            'ఉత్పత్తి మార్పులను ఆన్‌లైన్‌లో సేవ్ చేయడానికి దయచేసి మీ పాస్‌వర్డ్ లేదా గూగుల్‌తో మళ్లీ సైన్ ఇన్ చేయండి.'
          )
        );
      }

      setSyncState('synchronizing');
      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const isSafeDocId = (val?: string | null): val is string =>
        typeof val === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(val.trim());
      const isEdit = Boolean(product.id && isSafeDocId(product.id));
      const id = isEdit ? product.id!.trim() : generateSafeId('prod');

      const safeNum = (val: unknown, fallback = 0): number => {
        const n = Number(val);
        return Number.isFinite(n) ? n : fallback;
      };

      const cleanName = (product.name || '').trim().slice(0, 160);
      const cleanCategory = (product.category || '').trim().slice(0, 120) || 'General';
      if (!cleanName) {
        throw new Error(pickMsg('Product name is required.', 'ఉత్పత్తి పేరు అవసరం.'));
      }

      const cleanProductCode =
        (product.productCode || '').trim().slice(0, 40) ||
        `SLP-${String(products.length + 1).padStart(3, '0')}`;
      const cleanNameTe = (product.nameTe || '').trim().slice(0, 160);
      const cleanBarcode = ((product.barcode || '').trim() || generateUniqueMixedBarcode()).slice(0, 80);
      const cleanPurchasePrice = Math.max(0, safeNum(product.purchasePrice, 0));
      const cleanSellingPrice = Math.max(0, safeNum(product.sellingPrice, 0));
      const cleanStock = Math.max(-100000, safeNum(product.stock, 0));
      const cleanLowStock = Math.max(0, safeNum(product.lowStockThreshold, 10));
      const cleanTaxRate = Math.min(100, Math.max(0, safeNum(product.taxRate, 0)));
      const cleanUnit = (product.unit || 'Piece').trim().slice(0, 40) || 'Piece';
      const cleanVariantsSummary = (product.variantsSummary || '').trim().slice(0, 1000);
      const cleanImageUrl = (product.imageUrl || '').trim().slice(0, 350000);
      const cleanDescription = (product.description || '').trim().slice(0, 600);

      const mutableFields: Record<string, unknown> = {
        productCode: cleanProductCode,
        name: cleanName,
        nameTe: cleanNameTe,
        category: cleanCategory,
        barcode: cleanBarcode,
        purchasePrice: cleanPurchasePrice,
        sellingPrice: cleanSellingPrice,
        stock: cleanStock,
        lowStockThreshold: cleanLowStock,
        taxRate: cleanTaxRate,
        unit: cleanUnit,
        variantsSummary: cleanVariantsSummary,
        ...(product.variantStocksSummary !== undefined
          ? { variantStocksSummary: (product.variantStocksSummary || '').trim().slice(0, 1500) }
          : !isEdit
            ? { variantStocksSummary: '' }
            : {}),
        imageUrl: cleanImageUrl,
        description: cleanDescription,
        updatedAt: serverTimestamp(),
      };

      const fullNewDoc = {
        id,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        ...mutableFields,
        variantStocksSummary:
          product.variantStocksSummary !== undefined
            ? (product.variantStocksSummary || '').trim().slice(0, 1500)
            : '',
        createdAt: serverTimestamp(),
      };

      // Optimistic UI update so price & catalog changes appear instantaneously
      const prevProductsSnap = rawProducts;
      const nowIso = new Date().toISOString();
      setRawProducts((prev) => {
        const existsLocally = prev.some((p) => p.id === id);
        const optimisticItem: Product = {
          ...(existsLocally ? prev.find((p) => p.id === id)! : ({} as Product)),
          id,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          productCode: cleanProductCode,
          name: cleanName,
          nameTe: cleanNameTe,
          category: cleanCategory,
          barcode: cleanBarcode,
          purchasePrice: cleanPurchasePrice,
          sellingPrice: cleanSellingPrice,
          stock: cleanStock,
          lowStockThreshold: cleanLowStock,
          taxRate: cleanTaxRate,
          unit: cleanUnit,
          variantsSummary: cleanVariantsSummary,
          ...(product.variantStocksSummary !== undefined
            ? { variantStocksSummary: (product.variantStocksSummary || '').trim().slice(0, 1500) }
            : {}),
          imageUrl: cleanImageUrl,
          description: cleanDescription,
          createdAt: existsLocally ? prev.find((p) => p.id === id)!.createdAt : nowIso,
          updatedAt: nowIso,
        };
        const next = existsLocally
          ? prev.map((p) => (p.id === id ? optimisticItem : p))
          : [optimisticItem, ...prev];
        writeFastCollectionCache(businessId, 'products', next);
        return next;
      });

      try {
        if (isEdit) {
          try {
            await commitWithOfflineSupport(updateDoc(doc(db, 'products', id), mutableFields));
          } catch (editErr) {
            const code = (editErr as { code?: string })?.code || '';
            const msg = editErr instanceof Error ? editErr.message.toLowerCase() : '';
            if (code === 'not-found' || msg.includes('no document to update')) {
              await commitWithOfflineSupport(setDoc(doc(db, 'products', id), fullNewDoc));
            } else {
              throw editErr;
            }
          }
        } else {
          await commitWithOfflineSupport(setDoc(doc(db, 'products', id), fullNewDoc));
        }
      } catch (err) {
        setRawProducts(prevProductsSnap);
        writeFastCollectionCache(businessId, 'products', prevProductsSnap);
        setSyncState(navigator.onLine ? 'saved' : 'offline');
        throw err;
      }

      // Secondary audit log is non-blocking so it can never fail a saved product
      const audId = generateSafeId('aud');
      commitWithOfflineSupport(
        setDoc(doc(db, 'auditLogs', audId), {
          id: audId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          action: isEdit ? 'UPDATE_PRODUCT' : 'CREATE_PRODUCT',
          entityType: 'product',
          entityId: id,
          summary: `${isEdit ? 'Updated' : 'Created'} product "${cleanName}" @ ₹${cleanSellingPrice}`.slice(0, 400),
          actorUid: effectiveUid,
          actorEmail: (actorUser.email || '').slice(0, 160),
          actorName: (userAccount.displayName || actorUser.email || 'Staff').slice(0, 120),
          createdAt: serverTimestamp(),
        })
      ).catch(() => {});

      setSyncState(navigator.onLine ? 'saved' : 'offline');
      if (navigator.onLine) setLastSyncedAt(new Date());
      return id;
    },
    [actorUser, userAccount, isAdmin, businessId, accessContext, products.length, rawProducts, pickMsg]
  );

  const softDeleteBillAtomic = useCallback(
    async (billId: string) => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      if (!isAdmin) {
        throw new Error(
          pickMsg(
            'Staff cannot delete bills once created. Request owner approval instead.',
            'బిల్ సృష్టించిన తర్వాత సిబ్బంది నేరుగా తొలగించలేరు. దయచేసి యజమాని ఆమోదం అభ్యర్థించండి.'
          )
        );
      }
      if (navigator.onLine && !auth.currentUser) {
        throw new Error(
          pickMsg(
            'Please sign in again with your password or Google to sync changes online.',
            'మార్పులను ఆన్‌లైన్‌లో సేవ్ చేయడానికి దయచేసి మీ పాస్‌వర్డ్ లేదా గూగుల్‌తో మళ్లీ సైన్ ఇన్ చేయండి.'
          )
        );
      }
      if (navigator.onLine && auth.currentUser && auth.currentUser.uid !== userAccount.uid) {
        throw new Error(
          pickMsg(
            'Your signed-in session does not match this Owner account. Please sign out and sign in as Owner.',
            'మీ సైన్-ఇన్ సెషన్ ఈ యజమాని ఖాతాతో సరిపోలడం లేదు. దయచేసి సైన్ అవుట్ చేసి యజమానిగా మళ్లీ లాగిన్ అవ్వండి.'
          )
        );
      }

      const target = rawBills.find((b) => b.id === billId);
      if (!target) throw new Error(pickMsg('Bill not found.', 'బిల్ కనుగొనబడలేదు.'));

      // Check if this bill is still queued locally offline and hasn't reached Firestore yet
      const queuedCreateOp = getOfflineQueue(businessId).find(
        (op): op is OfflineCreateBillOp => op.kind === 'create_bill' && op.bill.id === billId
      );
      if (queuedCreateOp) {
        const existsInCloud =
          navigator.onLine && auth.currentUser
            ? await getDoc(doc(db, 'bills', billId)).then((s) => s.exists()).catch(() => false)
            : false;
        if (!existsInCloud) {
          removeOfflineOp(queuedCreateOp.opId);
          setPendingSyncCount(pendingColsRef.current.size + getOfflineQueueCount(businessId));
          setRawBills((prev) => {
            const next = prev.filter((b) => b.id !== billId);
            writeFastCollectionCache(businessId, 'bills', next);
            return next;
          });
          setBillItems((prev) => {
            const next = prev.filter((bi) => bi.billId !== billId);
            writeFastCollectionCache(businessId, 'billItems', next);
            return next;
          });
          return;
        }
      }

      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const nowMs = Date.now();
      const expiresAtMs = nowMs + TEN_DAYS_MS;
      const actorName = (userAccount.displayName || actorUser.email || 'Admin').slice(0, 120);
      const inv = invoices.find((i) => i.billId === billId);

      if (navigator.onLine) {
        const liveSnap = await getDoc(doc(db, 'bills', billId)).catch(() => null);
        if (liveSnap && !liveSnap.exists()) {
          setRawBills((prev) => {
            const next = prev.filter((b) => b.id !== billId);
            writeFastCollectionCache(businessId, 'bills', next);
            return next;
          });
          return;
        }
      }

      const [invExists, pubExists] = navigator.onLine
        ? await Promise.all([
            inv ? getDoc(doc(db, 'invoices', inv.id)).then((s) => s.exists()).catch(() => false) : Promise.resolve(false),
            target.publicToken
              ? getDoc(doc(db, 'publicInvoices', target.publicToken)).then((s) => s.exists()).catch(() => false)
              : Promise.resolve(false),
          ])
        : [Boolean(inv), Boolean(target.publicToken)];

      const billDeletePatch: Record<string, unknown> = {
        isDeleted: true,
        deletedAt: serverTimestamp(),
        deletedAtMs: nowMs,
        deleteExpiresAtMs: expiresAtMs,
        deletedByUid: effectiveUid,
        deletedByName: actorName,
        publicLinkRevoked: true,
        updatedAt: serverTimestamp(),
      };

      const buildAuditPayload = () => {
        const audId = generateSafeId('aud');
        return {
          audId,
          data: {
            id: audId,
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            authorizedEmails: accessContext.authorizedEmails,
            action: 'SOFT_DELETE_BILL',
            entityType: 'bill',
            entityId: billId,
            summary: `Moved bill ${target.billNumber} (${target.customerName}) to 10-day Removed Bills & Products bin`.slice(0, 400),
            actorUid: effectiveUid,
            actorEmail: (actorUser.email || '').slice(0, 160),
            actorName,
            createdAt: serverTimestamp(),
          },
        };
      };

      const buildCoreSoftDeleteBatch = (includeLinkedDocs: boolean) => {
        const batch = writeBatch(db);
        batch.update(doc(db, 'bills', billId), billDeletePatch);

        if (includeLinkedDocs) {
          if (inv && invExists) {
            batch.update(doc(db, 'invoices', inv.id), {
              revoked: true,
              updatedAt: serverTimestamp(),
            });
          }
          if (target.publicToken && pubExists) {
            batch.update(doc(db, 'publicInvoices', target.publicToken), {
              revoked: true,
              updatedAt: serverTimestamp(),
            });
          }
        }

        const aud = buildAuditPayload();
        batch.set(doc(db, 'auditLogs', aud.audId), aud.data);
        return batch;
      };

      try {
        await commitWithOfflineSupport(buildCoreSoftDeleteBatch(true).commit());
      } catch (err) {
        const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
        if (errMsg.includes('permission')) {
          // Retry updating the bill document directly so a secondary linked doc or audit doc never blocks deletion
          await commitWithOfflineSupport(updateDoc(doc(db, 'bills', billId), billDeletePatch));
          if (inv && invExists) {
            await updateDoc(doc(db, 'invoices', inv.id), { revoked: true, updatedAt: serverTimestamp() }).catch(() => {});
          }
          if (target.publicToken && pubExists) {
            await updateDoc(doc(db, 'publicInvoices', target.publicToken), { revoked: true, updatedAt: serverTimestamp() }).catch(() => {});
          }
          const aud = buildAuditPayload();
          await setDoc(doc(db, 'auditLogs', aud.audId), aud.data).catch(() => {});
        } else {
          throw err;
        }
      }

      if (!navigator.onLine) {
        setSyncState('offline');
        showNotice(
          'offline',
          pickMsg(
            `Bill ${target.billNumber} moved to Removed bin offline · Auto-syncs later`,
            `బిల్ ${target.billNumber} ఆఫ్‌లైన్‌లో తొలగించిన జాబితాకు తరలించబడింది · తర్వాత సింక్ అవుతుంది`
          )
        );
      }
    },
    [actorUser, userAccount, rawBills, isAdmin, invoices, businessId, accessContext, showNotice, pickMsg]
  );

  const softDeleteBillsBulkAtomic = useCallback(
    async (billIds: string[]): Promise<number> => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      if (!isAdmin) {
        throw new Error(
          pickMsg(
            'Staff cannot delete bills once created. Request owner approval instead.',
            'బిల్ సృష్టించిన తర్వాత సిబ్బంది నేరుగా తొలగించలేరు. దయచేసి యజమాని ఆమోదం అభ్యర్థించండి.'
          )
        );
      }
      if (navigator.onLine && !auth.currentUser) {
        throw new Error(
          pickMsg(
            'Please sign in again with your password or Google to sync changes online.',
            'మార్పులను ఆన్‌లైన్‌లో సేవ్ చేయడానికి దయచేసి మీ పాస్‌వర్డ్ లేదా గూగుల్‌తో మళ్లీ సైన్ ఇన్ చేయండి.'
          )
        );
      }
      if (navigator.onLine && auth.currentUser && auth.currentUser.uid !== userAccount.uid) {
        throw new Error(
          pickMsg(
            'Your signed-in session does not match this Owner account. Please sign out and sign in as Owner.',
            'మీ సైన్-ఇన్ సెషన్ ఈ యజమాని ఖాతాతో సరిపోలడం లేదు. దయచేసి సైన్ అవుట్ చేసి యజమానిగా మళ్లీ లాగిన్ అవ్వండి.'
          )
        );
      }
      const uniqueIds = Array.from(new Set(billIds.filter(Boolean)));
      if (uniqueIds.length === 0) return 0;

      const targets = uniqueIds
        .map((id) => rawBills.find((b) => b.id === id))
        .filter((b): b is Bill => Boolean(b && !b.isDeleted));

      if (targets.length === 0) {
        throw new Error(pickMsg('No eligible active bills found to delete.', 'తొలగించడానికి అర్హమైన సక్రియ బిల్లులు లేవు.'));
      }

      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const nowMs = Date.now();
      const expiresAtMs = nowMs + TEN_DAYS_MS;
      const actorName = (userAccount.displayName || actorUser.email || 'Admin').slice(0, 120);

      // Remove unsynced offline-queued bills cleanly using batched lookup (zero N+1 getDoc reads)
      const offlineOps = getOfflineQueue(businessId);
      const queuedCreateByBillId = new Map<string, OfflineCreateBillOp>();
      for (const op of offlineOps) {
        if (op.kind === 'create_bill') queuedCreateByBillId.set(op.bill.id, op);
      }
      const queuedTargetIds = targets.filter((t) => queuedCreateByBillId.has(t.id)).map((t) => t.id);
      const existingQueuedCloudIds = new Set<string>();
      if (queuedTargetIds.length > 0 && navigator.onLine && auth.currentUser) {
        const chunks: string[][] = [];
        for (let i = 0; i < queuedTargetIds.length; i += 30) {
          chunks.push(queuedTargetIds.slice(i, i + 30));
        }
        await Promise.all(
          chunks.map(async (chunk) => {
            try {
              const snap = await getDocs(
                query(collection(db, 'bills'), where('businessId', '==', businessId), where(documentId(), 'in', chunk))
              );
              snap.forEach((d) => existingQueuedCloudIds.add(d.id));
            } catch {
              const hits = await Promise.all(
                chunk.map((id) => getDoc(doc(db, 'bills', id)).then((s) => (s.exists() ? id : null)).catch(() => null))
              );
              hits.forEach((id) => {
                if (id) existingQueuedCloudIds.add(id);
              });
            }
          })
        );
      }

      const localRemovedIds = new Set<string>();
      const cloudTargets: Bill[] = [];
      for (const target of targets) {
        const queuedOp = queuedCreateByBillId.get(target.id);
        if (queuedOp && !existingQueuedCloudIds.has(target.id)) {
          removeOfflineOp(queuedOp.opId);
          localRemovedIds.add(target.id);
          continue;
        }
        cloudTargets.push(target);
      }

      // Optimistic UI: immediately reflect soft-deleted bills on screen before Firestore replies
      const prevRawBillsSnapshot = rawBills;
      const cloudTargetIdSet = new Set(cloudTargets.map((b) => b.id));
      if (localRemovedIds.size > 0 || cloudTargetIdSet.size > 0) {
        if (localRemovedIds.size > 0) {
          setPendingSyncCount(pendingColsRef.current.size + getOfflineQueueCount(businessId));
          setBillItems((prev) => {
            const next = prev.filter((bi) => !localRemovedIds.has(bi.billId));
            writeFastCollectionCache(businessId, 'billItems', next);
            return next;
          });
        }
        setRawBills((prev) => {
          const next = prev
            .filter((b) => !localRemovedIds.has(b.id))
            .map((b) =>
              cloudTargetIdSet.has(b.id)
                ? {
                    ...b,
                    isDeleted: true,
                    deletedAtMs: nowMs,
                    deleteExpiresAtMs: expiresAtMs,
                    deletedByUid: effectiveUid,
                    deletedByName: actorName,
                    publicLinkRevoked: true,
                  }
                : b
            );
          writeFastCollectionCache(businessId, 'bills', next);
          return next;
        });
      }

      // O(1) lookup map eliminates O(N^2) invoices.find() scan & redundant per-bill getDoc reads
      const invoiceByBillId = new Map(invoices.map((entry) => [entry.billId, entry]));

      // Each bill may enqueue up to 4 writes (bill, invoice, publicInvoice, auditLog).
      // Chunk by 100 bills (<= 400 writes) to stay safely under Firestore's 500-op batch limit.
      const CHUNK_SIZE = 100;
      try {
        for (let i = 0; i < cloudTargets.length; i += CHUNK_SIZE) {
          const chunk = cloudTargets.slice(i, i + CHUNK_SIZE);
          const linkedFlags = chunk.map((target) => {
            const inv = invoiceByBillId.get(target.id);
            return { inv, invExists: Boolean(inv), pubExists: Boolean(target.publicToken) };
          });

          const makeBillPatch = (): Record<string, unknown> => ({
            isDeleted: true,
            deletedAt: serverTimestamp(),
            deletedAtMs: nowMs,
            deleteExpiresAtMs: expiresAtMs,
            deletedByUid: effectiveUid,
            deletedByName: actorName,
            publicLinkRevoked: true,
            updatedAt: serverTimestamp(),
          });

          const buildChunkBatch = (includeLinkedDocs: boolean) => {
            const batch = writeBatch(db);
            chunk.forEach((target, idx) => {
              const { inv, invExists, pubExists } = linkedFlags[idx];
              batch.update(doc(db, 'bills', target.id), makeBillPatch());

              if (includeLinkedDocs) {
                if (inv && invExists) {
                  batch.update(doc(db, 'invoices', inv.id), {
                    revoked: true,
                    updatedAt: serverTimestamp(),
                  });
                }

                if (target.publicToken && pubExists) {
                  batch.update(doc(db, 'publicInvoices', target.publicToken), {
                    revoked: true,
                    updatedAt: serverTimestamp(),
                  });
                }
              }

              const audId = generateSafeId('aud');
              batch.set(doc(db, 'auditLogs', audId), {
                id: audId,
                businessId,
                ownerUid: accessContext.ownerUid,
                authorizedUids: accessContext.authorizedUids,
                authorizedEmails: accessContext.authorizedEmails,
                action: 'SOFT_DELETE_BILL',
                entityType: 'bill',
                entityId: target.id,
                summary: `Bulk moved bill ${target.billNumber} (${target.customerName}) to 10-day Removed Bills & Products bin`.slice(0, 400),
                actorUid: effectiveUid,
                actorEmail: (actorUser.email || '').slice(0, 160),
                actorName,
                createdAt: serverTimestamp(),
              });
            });
            return batch;
          };

          try {
            await commitWithOfflineSupport(buildChunkBatch(true).commit());
          } catch (err) {
            const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
            if (errMsg.includes('permission') || errMsg.includes('not-found') || errMsg.includes('no document')) {
              // Parallel fallback: update bill docs without failing on missing/unlinked secondary docs
              await commitWithOfflineSupport(buildChunkBatch(false).commit()).catch(async () => {
                await Promise.all(
                  chunk.map((target) =>
                    commitWithOfflineSupport(updateDoc(doc(db, 'bills', target.id), makeBillPatch()))
                  )
                );
              });
              await Promise.allSettled(
                chunk.flatMap((target, idx) => {
                  const { inv, invExists, pubExists } = linkedFlags[idx];
                  const ops: Promise<unknown>[] = [];
                  if (inv && invExists) {
                    ops.push(updateDoc(doc(db, 'invoices', inv.id), { revoked: true, updatedAt: serverTimestamp() }));
                  }
                  if (target.publicToken && pubExists) {
                    ops.push(updateDoc(doc(db, 'publicInvoices', target.publicToken), { revoked: true, updatedAt: serverTimestamp() }));
                  }
                  return ops;
                })
              );
            } else {
              throw err;
            }
          }
        }
      } catch (err) {
        // Roll back optimistic state if cloud commit failed
        setRawBills(prevRawBillsSnapshot);
        writeFastCollectionCache(businessId, 'bills', prevRawBillsSnapshot);
        throw err;
      }

      if (!navigator.onLine) {
        setSyncState('offline');
        showNotice(
          'offline',
          pickMsg(
            `${targets.length} bills moved to Removed bin offline · Auto-syncs later`,
            `${targets.length} బిల్లులు ఆఫ్‌లైన్‌లో తొలగించిన జాబితాకు తరలించబడ్డాయి · తర్వాత సింక్ అవుతాయి`
          )
        );
      }

      return targets.length;
    },
    [actorUser, userAccount, rawBills, isAdmin, invoices, businessId, accessContext, showNotice, pickMsg]
  );

  const restoreDeletedBillAtomic = useCallback(
    async (billId: string) => {
      if (!actorUser || !userAccount || !isAdmin) {
        throw new Error(pickMsg('Only business administrators can restore deleted bills.', 'తొలగించిన బిల్లులను యజమాని మాత్రమే పునరుద్ధరించగలరు.'));
      }
      const target = rawBills.find((b) => b.id === billId);
      if (!target) throw new Error(pickMsg('Removed bill not found.', 'తొలగించిన బిల్ కనుగొనబడలేదు.'));
      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const actorName = (userAccount.displayName || actorUser.email || 'Admin').slice(0, 120);
      const restorePatch: Record<string, unknown> = {
        isDeleted: false,
        updatedAt: serverTimestamp(),
      };

      const audId = generateSafeId('aud');
      const auditData = {
        id: audId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        action: 'RESTORE_BILL',
        entityType: 'bill',
        entityId: billId,
        summary: `Restored bill ${target.billNumber} (${target.customerName}) from Removed Bills & Products`.slice(0, 400),
        actorUid: effectiveUid,
        actorEmail: (actorUser.email || '').slice(0, 160),
        actorName,
        createdAt: serverTimestamp(),
      };

      // Optimistic UI: restore bill immediately before server responds
      const prevRawBillsSnap = rawBills;
      setRawBills((prev) => {
        const next = prev.map((b) => (b.id === billId ? { ...b, isDeleted: false } : b));
        writeFastCollectionCache(businessId, 'bills', next);
        return next;
      });

      const batch = writeBatch(db);
      batch.update(doc(db, 'bills', billId), restorePatch);
      batch.set(doc(db, 'auditLogs', audId), auditData);

      try {
        await commitWithOfflineSupport(batch.commit());
      } catch (err) {
        const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
        if (errMsg.includes('permission')) {
          try {
            await commitWithOfflineSupport(updateDoc(doc(db, 'bills', billId), restorePatch));
            await setDoc(doc(db, 'auditLogs', audId), auditData).catch(() => {});
          } catch (innerErr) {
            setRawBills(prevRawBillsSnap);
            writeFastCollectionCache(businessId, 'bills', prevRawBillsSnap);
            throw innerErr;
          }
        } else {
          setRawBills(prevRawBillsSnap);
          writeFastCollectionCache(businessId, 'bills', prevRawBillsSnap);
          throw err;
        }
      }
    },
    [actorUser, userAccount, isAdmin, rawBills, businessId, accessContext, pickMsg]
  );

  const permanentlyDeleteBillAtomic = useCallback(
    async (billId: string) => {
      if (!actorUser || !userAccount || !isAdmin) {
        throw new Error(pickMsg('Only business administrators can permanently delete bills.', 'బిల్లులను శాశ్వతంగా యజమాని మాత్రమే తొలగించగలరు.'));
      }
      if (navigator.onLine && !auth.currentUser) {
        throw new Error(
          pickMsg(
            'Please sign in again with your password or Google to sync changes online.',
            'మార్పులను ఆన్‌లైన్‌లో సేవ్ చేయడానికి దయచేసి మీ పాస్‌వర్డ్ లేదా గూగుల్‌తో మళ్లీ సైన్ ఇన్ చేయండి.'
          )
        );
      }
      const target = rawBills.find((b) => b.id === billId);
      if (!target) return;
      if (!target.isDeleted) {
        await updateDoc(doc(db, 'bills', billId), {
          isDeleted: true,
          updatedAt: serverTimestamp(),
        });
      }

      // Optimistic UI: immediately remove bill & items from screen before server responds
      const prevRawBillsSnap = rawBills;
      const prevBillItemsSnap = billItems;
      setRawBills((prev) => {
        const next = prev.filter((b) => b.id !== billId);
        writeFastCollectionCache(businessId, 'bills', next);
        return next;
      });
      setBillItems((prev) => {
        const next = prev.filter((bi) => bi.billId !== billId);
        writeFastCollectionCache(businessId, 'billItems', next);
        return next;
      });

      const targetItems = billItems.filter((bi) => bi.billId === billId);
      const targetInvoices = invoices.filter((inv) => inv.billId === billId);

      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const actorName = (userAccount.displayName || actorUser.email || 'Admin').slice(0, 120);
      const audId = generateSafeId('aud');
      const auditData = {
        id: audId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        action: 'PERMANENT_DELETE_BILL',
        entityType: 'bill',
        entityId: billId,
        summary: `Permanently removed bill ${target.billNumber} (${target.customerName})`.slice(0, 400),
        actorUid: effectiveUid,
        actorEmail: (actorUser.email || '').slice(0, 160),
        actorName,
        createdAt: serverTimestamp(),
      };

      // Firestore batch.delete is idempotent — eliminates N+1 getDoc reads for every billItem & invoice
      const batch = writeBatch(db);
      batch.delete(doc(db, 'bills', billId));
      targetItems.forEach((bi) => {
        batch.delete(doc(db, 'billItems', bi.id));
      });
      targetInvoices.forEach((inv) => {
        batch.delete(doc(db, 'invoices', inv.id));
      });
      if (target.publicToken) {
        batch.delete(doc(db, 'publicInvoices', target.publicToken));
      }
      batch.set(doc(db, 'auditLogs', audId), auditData);

      try {
        await commitWithOfflineSupport(batch.commit());
      } catch (err) {
        const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
        if (errMsg.includes('permission')) {
          try {
            await commitWithOfflineSupport(deleteDoc(doc(db, 'bills', billId)));
            await Promise.allSettled([
              ...targetItems.map((bi) => deleteDoc(doc(db, 'billItems', bi.id))),
              ...targetInvoices.map((inv) => deleteDoc(doc(db, 'invoices', inv.id))),
              ...(target.publicToken ? [deleteDoc(doc(db, 'publicInvoices', target.publicToken))] : []),
              setDoc(doc(db, 'auditLogs', audId), auditData),
            ]);
          } catch (innerErr) {
            setRawBills(prevRawBillsSnap);
            setBillItems(prevBillItemsSnap);
            writeFastCollectionCache(businessId, 'bills', prevRawBillsSnap);
            writeFastCollectionCache(businessId, 'billItems', prevBillItemsSnap);
            throw innerErr;
          }
        } else {
          setRawBills(prevRawBillsSnap);
          setBillItems(prevBillItemsSnap);
          writeFastCollectionCache(businessId, 'bills', prevRawBillsSnap);
          writeFastCollectionCache(businessId, 'billItems', prevBillItemsSnap);
          throw err;
        }
      }
    },
    [actorUser, userAccount, isAdmin, rawBills, billItems, invoices, businessId, accessContext, pickMsg]
  );

  const deleteProduct = useCallback(
    async (productId: string) => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      if (!isAdmin) {
        throw new Error(
          pickMsg('Only business administrators can remove products.', 'ఉత్పత్తులను యజమాని మాత్రమే తొలగించగలరు.')
        );
      }
      const target = rawProducts.find((p) => p.id === productId);
      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const nowMs = Date.now();
      const expiresAtMs = nowMs + TEN_DAYS_MS;
      const actorName = (userAccount.displayName || actorUser.email || 'Admin').slice(0, 120);
      const prodDeletePatch: Record<string, unknown> = {
        isDeleted: true,
        deletedAt: serverTimestamp(),
        deletedAtMs: nowMs,
        deleteExpiresAtMs: expiresAtMs,
        deletedByUid: effectiveUid,
        deletedByName: actorName,
        updatedAt: serverTimestamp(),
      };

      const audId = generateSafeId('aud');
      const auditData = {
        id: audId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        action: 'SOFT_DELETE_PRODUCT',
        entityType: 'product',
        entityId: productId,
        summary: `Moved product "${target?.name || productId}" to 10-day Removed Bills & Products bin`.slice(0, 400),
        actorUid: effectiveUid,
        actorEmail: (actorUser.email || '').slice(0, 160),
        actorName,
        createdAt: serverTimestamp(),
      };

      // Optimistic UI: move product to trash immediately before server responds
      const prevProductsSnap = rawProducts;
      setRawProducts((prev) => {
        const next = prev.map((p) =>
          p.id === productId
            ? { ...p, isDeleted: true, deletedAtMs: nowMs, deleteExpiresAtMs: expiresAtMs, deletedByUid: effectiveUid, deletedByName: actorName }
            : p
        );
        writeFastCollectionCache(businessId, 'products', next);
        return next;
      });

      const batch = writeBatch(db);
      batch.update(doc(db, 'products', productId), prodDeletePatch);
      batch.set(doc(db, 'auditLogs', audId), auditData);

      try {
        await commitWithOfflineSupport(batch.commit());
      } catch (err) {
        const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
        if (errMsg.includes('permission')) {
          try {
            await commitWithOfflineSupport(updateDoc(doc(db, 'products', productId), prodDeletePatch));
            await setDoc(doc(db, 'auditLogs', audId), auditData).catch(() => {});
          } catch (innerErr) {
            setRawProducts(prevProductsSnap);
            writeFastCollectionCache(businessId, 'products', prevProductsSnap);
            throw innerErr;
          }
        } else {
          setRawProducts(prevProductsSnap);
          writeFastCollectionCache(businessId, 'products', prevProductsSnap);
          throw err;
        }
      }
    },
    [actorUser, userAccount, isAdmin, rawProducts, businessId, accessContext, pickMsg]
  );

  const restoreDeletedProduct = useCallback(
    async (productId: string) => {
      if (!actorUser || !userAccount || !isAdmin) {
        throw new Error(pickMsg('Only business administrators can restore deleted products.', 'తొలగించిన ఉత్పత్తులను యజమాని మాత్రమే పునరుద్ధరించగలరు.'));
      }
      const target = rawProducts.find((p) => p.id === productId);
      if (!target) throw new Error(pickMsg('Removed product not found.', 'తొలగించిన ఉత్పత్తి కనుగొనబడలేదు.'));
      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const actorName = (userAccount.displayName || actorUser.email || 'Admin').slice(0, 120);
      const restorePatch: Record<string, unknown> = {
        isDeleted: false,
        updatedAt: serverTimestamp(),
      };

      const audId = generateSafeId('aud');
      const auditData = {
        id: audId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        action: 'RESTORE_PRODUCT',
        entityType: 'product',
        entityId: productId,
        summary: `Restored product "${target.name}" from Removed Bills & Products`.slice(0, 400),
        actorUid: effectiveUid,
        actorEmail: (actorUser.email || '').slice(0, 160),
        actorName,
        createdAt: serverTimestamp(),
      };

      // Optimistic UI: restore product immediately before server responds
      const prevProductsSnap = rawProducts;
      setRawProducts((prev) => {
        const next = prev.map((p) => (p.id === productId ? { ...p, isDeleted: false } : p));
        writeFastCollectionCache(businessId, 'products', next);
        return next;
      });

      const batch = writeBatch(db);
      batch.update(doc(db, 'products', productId), restorePatch);
      batch.set(doc(db, 'auditLogs', audId), auditData);

      try {
        await commitWithOfflineSupport(batch.commit());
      } catch (err) {
        const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
        if (errMsg.includes('permission')) {
          try {
            await commitWithOfflineSupport(updateDoc(doc(db, 'products', productId), restorePatch));
            await setDoc(doc(db, 'auditLogs', audId), auditData).catch(() => {});
          } catch (innerErr) {
            setRawProducts(prevProductsSnap);
            writeFastCollectionCache(businessId, 'products', prevProductsSnap);
            throw innerErr;
          }
        } else {
          setRawProducts(prevProductsSnap);
          writeFastCollectionCache(businessId, 'products', prevProductsSnap);
          throw err;
        }
      }
    },
    [actorUser, userAccount, isAdmin, rawProducts, businessId, accessContext, pickMsg]
  );

  const permanentlyDeleteProduct = useCallback(
    async (productId: string) => {
      if (!actorUser || !userAccount || !isAdmin) {
        throw new Error(pickMsg('Only business administrators can permanently delete products.', 'ఉత్పత్తులను శాశ్వతంగా యజమాని మాత్రమే తొలగించగలరు.'));
      }
      const target = rawProducts.find((p) => p.id === productId);
      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const actorName = (userAccount.displayName || actorUser.email || 'Admin').slice(0, 120);

      // Optimistic UI: remove product immediately before server responds
      const prevProductsSnap = rawProducts;
      setRawProducts((prev) => {
        const next = prev.filter((p) => p.id !== productId);
        writeFastCollectionCache(businessId, 'products', next);
        return next;
      });

      try {
        await commitWithOfflineSupport(deleteDoc(doc(db, 'products', productId)));
      } catch (err) {
        setRawProducts(prevProductsSnap);
        writeFastCollectionCache(businessId, 'products', prevProductsSnap);
        throw err;
      }

      const audId = generateSafeId('aud');
      await commitWithOfflineSupport(
        setDoc(doc(db, 'auditLogs', audId), {
          id: audId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          action: 'PERMANENT_DELETE_PRODUCT',
          entityType: 'product',
          entityId: productId,
          summary: `Permanently removed product "${target?.name || productId}"`.slice(0, 400),
          actorUid: effectiveUid,
          actorEmail: (actorUser.email || '').slice(0, 160),
          actorName,
          createdAt: serverTimestamp(),
        })
      ).catch(() => {});
    },
    [actorUser, userAccount, isAdmin, rawProducts, businessId, accessContext, pickMsg]
  );

  // Automatic 10-day permanent purge when admin is online
  useEffect(() => {
    if (!isAdmin || !isOnline || loadingData || purgedExpiredRef.current) return;
    const now = Date.now();
    const expiredBills = removedBills.filter(
      (b) => typeof b.deleteExpiresAtMs === 'number' && b.deleteExpiresAtMs <= now
    );
    const expiredProducts = removedProducts.filter(
      (p) => typeof p.deleteExpiresAtMs === 'number' && p.deleteExpiresAtMs <= now
    );
    if (expiredBills.length === 0 && expiredProducts.length === 0) return;

    purgedExpiredRef.current = true;
    void Promise.allSettled([
      ...expiredBills.map((eb) => permanentlyDeleteBillAtomic(eb.id)),
      ...expiredProducts.map((ep) => permanentlyDeleteProduct(ep.id)),
    ]);
  }, [
    isAdmin,
    isOnline,
    loadingData,
    removedBills,
    removedProducts,
    permanentlyDeleteBillAtomic,
    permanentlyDeleteProduct,
  ]);

  const adjustStockAtomic = useCallback(
    async (
      productId: string,
      quantityChange: number,
      type: 'restock' | 'adjustment' | 'return',
      note: string,
      options?: { variantLabel?: string; mode?: 'add' | 'set'; exactQuantity?: number }
    ) => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      setSyncState(navigator.onLine ? 'synchronizing' : 'offline');

      const cleanVariantLabel = (options?.variantLabel || '').trim().slice(0, 80);
      const mode: 'add' | 'set' = options?.mode === 'set' ? 'set' : 'add';

      const runOfflineStockAdjust = async () => {
        const cached = products.find((p) => p.id === productId);
        if (!cached) throw new Error(pickMsg('Product not found.', 'ఉత్పత్తి కనుగొనబడలేదు.'));
        const prevTotal = Number(cached.stock || 0);
        const batch = writeBatch(db);

        let txPrev = prevTotal;
        let txNext = prevTotal + quantityChange;
        let txDelta = quantityChange;
        const prodUpdate: Record<string, unknown> = { updatedAt: serverTimestamp() };

        if (cleanVariantLabel) {
          const val = mode === 'set' ? Math.max(0, Number(options?.exactQuantity ?? quantityChange)) : quantityChange;
          const vRes = computeVariantStockUpdate({
            currentVariantStocksSummary: cached.variantStocksSummary,
            currentTotalStock: prevTotal,
            variantLabel: cleanVariantLabel,
            quantity: val,
            mode,
          });
          prodUpdate.stock = vRes.nextTotalStock;
          prodUpdate.variantStocksSummary = vRes.nextVariantStocksSummary;
          txPrev = vRes.prevSizeStock;
          txNext = vRes.nextSizeStock;
          txDelta = vRes.delta;
        } else if (mode === 'set' && options?.exactQuantity !== undefined) {
          const target = Math.max(0, Number(options.exactQuantity));
          txDelta = target - prevTotal;
          txNext = target;
          prodUpdate.stock = target;
        } else {
          prodUpdate.stock = increment(quantityChange);
        }

        batch.update(doc(db, 'products', productId), prodUpdate);
        const txId = generateSafeId('itx');
        batch.set(doc(db, 'inventoryTransactions', txId), {
          id: txId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          productId,
          productName: cached.name.slice(0, 160),
          ...(cleanVariantLabel ? { variantLabel: cleanVariantLabel } : {}),
          type,
          quantityChange: txDelta,
          previousStock: txPrev,
          newStock: txNext,
          note: (note || `Offline ${type}${cleanVariantLabel ? ` (${cleanVariantLabel})` : ''}`).slice(0, 300),
          createdByUid: auth.currentUser?.uid || actorUser.uid,
          createdAt: serverTimestamp(),
        });
        await commitWithOfflineSupport(batch.commit());
        setSyncState('offline');
        showNotice(
          'offline',
          pickMsg(
            'Stock adjustment saved offline · Will sync to database',
            'స్టాక్ మార్పు ఆఫ్‌లైన్‌లో సేవ్ అయింది · డేటాబేస్‌కు సింక్ అవుతుంది'
          )
        );
      };

      // Optimistic UI: update product stock immediately on screen before Firestore answers
      const prevProductsSnap = rawProducts;
      const optProd = rawProducts.find((p) => p.id === productId);
      if (optProd) {
        const prevTotal = Number(optProd.stock || 0);
        let optStock = prevTotal + quantityChange;
        let optVariantSummary = optProd.variantStocksSummary;
        if (cleanVariantLabel) {
          const val = mode === 'set' ? Math.max(0, Number(options?.exactQuantity ?? quantityChange)) : quantityChange;
          const vRes = computeVariantStockUpdate({
            currentVariantStocksSummary: optProd.variantStocksSummary,
            currentTotalStock: prevTotal,
            variantLabel: cleanVariantLabel,
            quantity: val,
            mode,
          });
          optStock = vRes.nextTotalStock;
          optVariantSummary = vRes.nextVariantStocksSummary;
        } else if (mode === 'set' && options?.exactQuantity !== undefined) {
          optStock = Math.max(0, Number(options.exactQuantity));
        }
        setRawProducts((prev) => {
          const next = prev.map((p) =>
            p.id === productId ? { ...p, stock: optStock, variantStocksSummary: optVariantSummary } : p
          );
          writeFastCollectionCache(businessId, 'products', next);
          return next;
        });
      }

      if (!navigator.onLine) {
        try {
          await runOfflineStockAdjust();
        } catch (err) {
          setRawProducts(prevProductsSnap);
          writeFastCollectionCache(businessId, 'products', prevProductsSnap);
          throw err;
        }
        return;
      }

      try {
        await runTransaction(db, async (tx) => {
          const prodRef = doc(db, 'products', productId);
          const snap = await tx.get(prodRef);
          if (!snap.exists()) throw new Error(pickMsg('Product not found.', 'ఉత్పత్తి కనుగొనబడలేదు.'));
          const p = snap.data() as Product;
          const prevTotal = Number(p.stock || 0);

          let txPrev = prevTotal;
          let txNext = prevTotal + quantityChange;
          let txDelta = quantityChange;
          const prodUpdate: Record<string, unknown> = { updatedAt: serverTimestamp() };

          if (cleanVariantLabel) {
            const val = mode === 'set' ? Math.max(0, Number(options?.exactQuantity ?? quantityChange)) : quantityChange;
            const vRes = computeVariantStockUpdate({
              currentVariantStocksSummary: p.variantStocksSummary,
              currentTotalStock: prevTotal,
              variantLabel: cleanVariantLabel,
              quantity: val,
              mode,
            });
            prodUpdate.stock = vRes.nextTotalStock;
            prodUpdate.variantStocksSummary = vRes.nextVariantStocksSummary;
            txPrev = vRes.prevSizeStock;
            txNext = vRes.nextSizeStock;
            txDelta = vRes.delta;
          } else if (mode === 'set' && options?.exactQuantity !== undefined) {
            const target = Math.max(0, Number(options.exactQuantity));
            txDelta = target - prevTotal;
            txNext = target;
            prodUpdate.stock = target;
          } else {
            prodUpdate.stock = prevTotal + quantityChange;
          }

          tx.update(prodRef, prodUpdate);

          const txId = generateSafeId('itx');
          tx.set(doc(db, 'inventoryTransactions', txId), {
            id: txId,
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            authorizedEmails: accessContext.authorizedEmails,
            productId,
            productName: p.name.slice(0, 160),
            ...(cleanVariantLabel ? { variantLabel: cleanVariantLabel } : {}),
            type,
            quantityChange: txDelta,
            previousStock: txPrev,
            newStock: txNext,
            note: (note || `Manual ${type}${cleanVariantLabel ? ` (${cleanVariantLabel})` : ''}`).slice(0, 300),
            createdByUid: auth.currentUser?.uid || actorUser.uid,
            createdAt: serverTimestamp(),
          });
        });

        setSyncState('saved');
        setLastSyncedAt(new Date());
      } catch (txErr) {
        const msg = txErr instanceof Error ? txErr.message.toLowerCase() : '';
        if (!navigator.onLine || msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
          await runOfflineStockAdjust();
        } else {
          setRawProducts(prevProductsSnap);
          writeFastCollectionCache(businessId, 'products', prevProductsSnap);
          throw txErr;
        }
      }
    },
    [actorUser, userAccount, businessId, accessContext, products, rawProducts, showNotice, pickMsg]
  );

  const addItemSizeStockAtomic = useCallback(
    async (params: {
      existingProductId?: string;
      newItemName?: string;
      newItemCategory?: string;
      newItemUnit?: string;
      sizeLabel: string;
      sellingPrice?: number;
      purchasePrice?: number;
      lowStockThreshold?: number;
      quantity: number;
      mode: 'add' | 'set';
      note?: string;
    }): Promise<{
      productId: string;
      productName: string;
      sizeLabel: string;
      newSizeStock: number;
      newTotalStock: number;
    }> => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      if (!isAdmin && !userAccount.canManageProducts) {
        throw new Error(
          pickMsg(
            'Only the business owner can add item & size stock entries.',
            'వస్తువు మరియు సైజ్ వారీగా స్టాక్‌ను యజమాని మాత్రమే జోడించగలరు.'
          )
        );
      }

      const cleanSize = (params.sizeLabel || '').replace(/[|:]/g, ' ').trim().slice(0, 80);
      const qty = Math.max(0, Math.round(Number(params.quantity || 0)));
      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const actorName = (userAccount.displayName || actorUser.email || 'Owner').slice(0, 120);

      setSyncState(navigator.onLine ? 'synchronizing' : 'offline');

      // Case A: Add/set size stock on an existing product
      if (params.existingProductId) {
        let resultInfo = {
          productId: params.existingProductId,
          productName: '',
          sizeLabel: cleanSize,
          newSizeStock: qty,
          newTotalStock: qty,
        };

        await runTransaction(db, async (tx) => {
          const prodRef = doc(db, 'products', params.existingProductId!);
          const snap = await tx.get(prodRef);
          if (!snap.exists()) throw new Error(pickMsg('Product not found.', 'ఉత్పత్తి కనుగొనబడలేదు.'));
          const p = snap.data() as Product;
          const prevTotal = Number(p.stock || 0);

          const updatePatch: Record<string, unknown> = {
            updatedAt: serverTimestamp(),
          };
          let txPrev = prevTotal;
          let txNext = prevTotal;
          let txDelta = 0;
          let finalSizeLabel = cleanSize;

          if (cleanSize) {
            // Check if size exists in variantsSummary; if not, append it so billing shows this size too
            const existingVariants = parseVariants(p.variantsSummary);
            const matchedVar = existingVariants.find(
              (v) => v.label.trim().toLowerCase() === cleanSize.toLowerCase()
            );
            if (matchedVar) {
              finalSizeLabel = matchedVar.label;
            } else {
              const sizePrice = Math.max(
                0,
                Number(params.sellingPrice !== undefined && params.sellingPrice > 0 ? params.sellingPrice : p.sellingPrice || 0)
              );
              const nextVariants = [...existingVariants, { label: cleanSize, price: sizePrice }];
              updatePatch.variantsSummary = serializeVariants(nextVariants).slice(0, 1000);
            }

            const vRes = computeVariantStockUpdate({
              currentVariantStocksSummary: p.variantStocksSummary,
              currentTotalStock: prevTotal,
              variantLabel: finalSizeLabel,
              quantity: qty,
              mode: params.mode,
            });
            updatePatch.variantStocksSummary = vRes.nextVariantStocksSummary;
            updatePatch.stock = vRes.nextTotalStock;
            txPrev = vRes.prevSizeStock;
            txNext = vRes.nextSizeStock;
            txDelta = vRes.delta;
            resultInfo = {
              productId: p.id,
              productName: p.name,
              sizeLabel: finalSizeLabel,
              newSizeStock: vRes.nextSizeStock,
              newTotalStock: vRes.nextTotalStock,
            };
          } else {
            const nextTotal = params.mode === 'set' ? qty : prevTotal + qty;
            txDelta = nextTotal - prevTotal;
            txNext = nextTotal;
            updatePatch.stock = nextTotal;
            resultInfo = {
              productId: p.id,
              productName: p.name,
              sizeLabel: '',
              newSizeStock: nextTotal,
              newTotalStock: nextTotal,
            };
          }

          tx.update(prodRef, updatePatch);

          const txId = generateSafeId('itx');
          tx.set(doc(db, 'inventoryTransactions', txId), {
            id: txId,
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            authorizedEmails: accessContext.authorizedEmails,
            productId: p.id,
            productName: p.name.slice(0, 160),
            ...(finalSizeLabel ? { variantLabel: finalSizeLabel } : {}),
            type: params.mode === 'add' ? 'restock' : 'adjustment',
            quantityChange: txDelta,
            previousStock: txPrev,
            newStock: txNext,
            note: (
              params.note?.trim() ||
              `Owner ${params.mode === 'set' ? 'set' : 'added'} stock${finalSizeLabel ? ` (${finalSizeLabel})` : ''} by ${actorName}`
            ).slice(0, 300),
            createdByUid: effectiveUid,
            createdAt: serverTimestamp(),
          });
        });

        setSyncState('saved');
        setLastSyncedAt(new Date());
        return resultInfo;
      }

      // Case B: Create a brand-new product with initial size + quantity stock
      const cleanName = (params.newItemName || '').trim().slice(0, 160);
      if (!cleanName) {
        throw new Error(pickMsg('Item name is required.', 'వస్తువు పేరు తప్పనిసరి.'));
      }
      const sellingPrice = Math.max(0, Number(params.sellingPrice || 0));
      const purchasePrice = Math.max(0, Number(params.purchasePrice || 0));
      const category = (params.newItemCategory || 'General').trim().slice(0, 120) || 'General';
      const unit = (params.newItemUnit || 'Piece').trim().slice(0, 40) || 'Piece';
      const lowStockThreshold = Math.max(0, Number(params.lowStockThreshold ?? 5));

      const variantsSummary = cleanSize ? `${cleanSize}:${sellingPrice}`.slice(0, 1000) : '';
      const variantStocksSummary = cleanSize ? `${cleanSize}:${qty}`.slice(0, 1500) : '';

      const newProductId = await saveProduct({
        name: cleanName,
        category,
        unit,
        purchasePrice,
        sellingPrice,
        stock: qty,
        lowStockThreshold,
        taxRate: 0,
        variantsSummary,
        variantStocksSummary,
      });

      const txId = generateSafeId('itx');
      await commitWithOfflineSupport(
        setDoc(doc(db, 'inventoryTransactions', txId), {
          id: txId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          productId: newProductId,
          productName: cleanName,
          ...(cleanSize ? { variantLabel: cleanSize } : {}),
          type: 'restock',
          quantityChange: qty,
          previousStock: 0,
          newStock: qty,
          note: (
            params.note?.trim() ||
            `Owner added new item stock${cleanSize ? ` (${cleanSize})` : ''} by ${actorName}`
          ).slice(0, 300),
          createdByUid: effectiveUid,
          createdAt: serverTimestamp(),
        })
      );

      setSyncState(navigator.onLine ? 'saved' : 'offline');
      if (navigator.onLine) setLastSyncedAt(new Date());

      return {
        productId: newProductId,
        productName: cleanName,
        sizeLabel: cleanSize,
        newSizeStock: qty,
        newTotalStock: qty,
      };
    },
    [actorUser, userAccount, isAdmin, businessId, accessContext, saveProduct, pickMsg]
  );

  const saveCategory = useCallback(
    async (name: string, nameTe?: string, existingId?: string) => {
      const id = existingId || generateSafeId('cat');
      const cleanName = name.trim().slice(0, 120);
      const cleanNameTe = (nameTe || '').trim().slice(0, 120);

      // Optimistic UI: update category list immediately before Firestore responds
      const prevCats = categories;
      setCategories((prev) => {
        const next = existingId
          ? prev.map((c) => (c.id === id ? { ...c, name: cleanName, nameTe: cleanNameTe } : c))
          : [
              ...prev,
              {
                id,
                businessId,
                ownerUid: accessContext.ownerUid,
                authorizedUids: accessContext.authorizedUids,
                name: cleanName,
                nameTe: cleanNameTe,
                createdAt: new Date().toISOString(),
              },
            ];
        writeFastCollectionCache(businessId, 'categories', next);
        return next;
      });

      try {
        if (existingId) {
          await commitWithOfflineSupport(
            updateDoc(doc(db, 'categories', id), {
              name: cleanName,
              nameTe: cleanNameTe,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          await commitWithOfflineSupport(
            setDoc(doc(db, 'categories', id), {
              id,
              businessId,
              ownerUid: accessContext.ownerUid,
              authorizedUids: accessContext.authorizedUids,
              authorizedEmails: accessContext.authorizedEmails,
              name: cleanName,
              nameTe: cleanNameTe,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      } catch (err) {
        setCategories(prevCats);
        writeFastCollectionCache(businessId, 'categories', prevCats);
        throw err;
      }
    },
    [businessId, accessContext, categories]
  );

  const saveCustomer = useCallback(
    async (customer: Partial<Customer> & { name: string }): Promise<string> => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      setSyncState(navigator.onLine ? 'synchronizing' : 'offline');
      const isEdit = Boolean(customer.id);
      const id = customer.id || generateSafeId('cust');
      const cleanName = customer.name.trim().slice(0, 160);
      const cleanMobile = (customer.mobile || '').trim().slice(0, 30);
      const cleanEmail = (customer.email || '').trim().slice(0, 160);
      const cleanAddress = (customer.address || '').trim().slice(0, 400);
      const totalPurchases = Math.max(0, Math.round(Number(customer.totalPurchases || 0) * 100) / 100);
      const outstandingBalance = Math.max(0, Math.round(Number(customer.outstandingBalance || 0) * 100) / 100);
      const billCount = Math.max(0, Math.trunc(Number(customer.billCount || 0)));

      const mutableData: Record<string, unknown> = {
        name: cleanName,
        mobile: cleanMobile,
        email: cleanEmail,
        address: cleanAddress,
        totalPurchases,
        outstandingBalance,
        billCount,
        updatedAt: serverTimestamp(),
      };

      // Optimistic UI: show customer immediately before server answers
      const prevCustomersSnap = customers;
      setCustomers((prev) => {
        const next = isEdit
          ? prev.map((c) =>
              c.id === id
                ? { ...c, name: cleanName, mobile: cleanMobile, email: cleanEmail, address: cleanAddress, totalPurchases, outstandingBalance, billCount }
                : c
            )
          : [
              {
                id,
                businessId,
                ownerUid: accessContext.ownerUid,
                authorizedUids: accessContext.authorizedUids,
                name: cleanName,
                mobile: cleanMobile,
                email: cleanEmail,
                address: cleanAddress,
                totalPurchases,
                outstandingBalance,
                billCount,
                createdAt: new Date().toISOString(),
              },
              ...prev,
            ];
        writeFastCollectionCache(businessId, 'customers', next);
        return next;
      });

      try {
        if (isEdit) {
          await commitWithOfflineSupport(updateDoc(doc(db, 'customers', id), mutableData));
        } else {
          await commitWithOfflineSupport(
            setDoc(doc(db, 'customers', id), {
              id,
              businessId,
              ownerUid: accessContext.ownerUid,
              authorizedUids: accessContext.authorizedUids,
              authorizedEmails: accessContext.authorizedEmails,
              ...mutableData,
              createdAt: serverTimestamp(),
            })
          );
          const notifId = generateSafeId('notif');
          const actorName = (userAccount.displayName || actorUser.email || 'Staff').slice(0, 120);
          void commitWithOfflineSupport(
            setDoc(doc(db, 'notifications', notifId), {
              id: notifId,
              businessId,
              ownerUid: accessContext.ownerUid,
              authorizedUids: accessContext.authorizedUids,
              authorizedEmails: accessContext.authorizedEmails,
              title: `New Customer: ${cleanName}`.slice(0, 160),
              message: `${actorName} registered customer ${cleanName}.`.slice(0, 400),
              type: 'customer',
              relatedRecordType: 'customer',
              relatedRecordId: id,
              customerName: cleanName,
              creatorName: actorName,
              isRead: false,
              createdAt: serverTimestamp(),
            })
          ).catch(() => {});
        }
        setSyncState(navigator.onLine ? 'saved' : 'offline');
        if (navigator.onLine) setLastSyncedAt(new Date());
        return id;
      } catch (err) {
        setCustomers(prevCustomersSnap);
        writeFastCollectionCache(businessId, 'customers', prevCustomersSnap);
        setSyncState('error');
        throw err;
      }
    },
    [actorUser, userAccount, businessId, accessContext, customers, pickMsg]
  );

  const saveLabourWork = useCallback(
    async (entry: {
      id?: string;
      workerName: string;
      workDone: string;
      workDate: string;
      wageAmount: number;
      paymentMethod: 'Cash' | 'UPI' | 'Bank Transfer' | 'Unpaid';
      note?: string;
    }): Promise<string> => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      const cleanName = entry.workerName.trim().slice(0, 160);
      const cleanWork = entry.workDone.trim().slice(0, 300);
      const cleanDate = entry.workDate.trim().slice(0, 10);
      if (!cleanName || !cleanWork || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
        throw new Error(
          pickMsg(
            'Worker name, work done, and valid date (YYYY-MM-DD) are required.',
            'పనివారి పేరు, చేసిన పని మరియు సరైన తేదీ తప్పనిసరి.'
          )
        );
      }

      setSyncState('synchronizing');
      const isEdit = Boolean(entry.id);
      const id = entry.id || generateSafeId('lab');
      const wage = Math.max(0, Math.round(Number(entry.wageAmount || 0) * 100) / 100);
      const cleanNote = (entry.note || '').trim().slice(0, 500);
      const recorderName = (userAccount.displayName || actorUser.email || 'Staff').slice(0, 120);

      // Optimistic UI: update labour entries immediately before server answers
      const prevLabourSnap = labourWorks;
      setLabourWorks((prev) => {
        const next = isEdit
          ? prev.map((w) =>
              w.id === id
                ? { ...w, workerName: cleanName, workDone: cleanWork, workDate: cleanDate, wageAmount: wage, paymentMethod: entry.paymentMethod, note: cleanNote }
                : w
            )
          : [
              {
                id,
                businessId,
                ownerUid: accessContext.ownerUid,
                authorizedUids: accessContext.authorizedUids,
                workerName: cleanName,
                workDone: cleanWork,
                workDate: cleanDate,
                wageAmount: wage,
                paymentMethod: entry.paymentMethod,
                note: cleanNote,
                recordedByUid: auth.currentUser?.uid || actorUser.uid,
                recordedByName: recorderName,
                createdAt: new Date().toISOString(),
              },
              ...prev,
            ];
        writeFastCollectionCache(businessId, 'labourWorks', next);
        return next;
      });

      try {
        if (isEdit) {
          await commitWithOfflineSupport(
            updateDoc(doc(db, 'labourWorks', id), {
              workerName: cleanName,
              workDone: cleanWork,
              workDate: cleanDate,
              wageAmount: wage,
              paymentMethod: entry.paymentMethod,
              note: cleanNote,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          await commitWithOfflineSupport(
            setDoc(doc(db, 'labourWorks', id), {
              id,
              businessId,
              ownerUid: accessContext.ownerUid,
              authorizedUids: accessContext.authorizedUids,
              authorizedEmails: accessContext.authorizedEmails,
              workerName: cleanName,
              workDone: cleanWork,
              workDate: cleanDate,
              wageAmount: wage,
              paymentMethod: entry.paymentMethod,
              note: cleanNote,
              recordedByUid: auth.currentUser?.uid || actorUser.uid,
              recordedByName: recorderName,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
        setSyncState(navigator.onLine ? 'saved' : 'offline');
        if (navigator.onLine) setLastSyncedAt(new Date());
        return id;
      } catch (err) {
        setLabourWorks(prevLabourSnap);
        writeFastCollectionCache(businessId, 'labourWorks', prevLabourSnap);
        setSyncState('error');
        handleFirestoreError(err, isEdit ? OperationType.UPDATE : OperationType.CREATE, `labourWorks/${id}`);
        throw err;
      }
    },
    [actorUser, userAccount, businessId, accessContext, labourWorks, pickMsg]
  );

  const deleteLabourWork = useCallback(
    async (workId: string) => {
      setSyncState(navigator.onLine ? 'synchronizing' : 'offline');
      const prevLabourSnap = labourWorks;
      setLabourWorks((prev) => {
        const next = prev.filter((w) => w.id !== workId);
        writeFastCollectionCache(businessId, 'labourWorks', next);
        return next;
      });
      try {
        await commitWithOfflineSupport(deleteDoc(doc(db, 'labourWorks', workId)));
        setSyncState(navigator.onLine ? 'saved' : 'offline');
        if (navigator.onLine) setLastSyncedAt(new Date());
      } catch (err) {
        setLabourWorks(prevLabourSnap);
        writeFastCollectionCache(businessId, 'labourWorks', prevLabourSnap);
        setSyncState('error');
        handleFirestoreError(err, OperationType.DELETE, `labourWorks/${workId}`);
        throw err;
      }
    },
    [businessId, labourWorks]
  );

  const saveShopEntry = useCallback(
    async (entry: {
      id?: string;
      entryDate: string;
      type: 'income' | 'expense';
      title: string;
      category?: string;
      amount: number;
      paymentMethod: 'Cash' | 'UPI' | 'Bank Transfer' | 'Other';
      note?: string;
    }): Promise<string> => {
      if (!actorUser || !userAccount) throw new Error(pickMsg('Authentication required.', 'లాగిన్ అవసరం.'));
      const cleanTitle = entry.title.trim().slice(0, 160);
      const cleanDate = entry.entryDate.trim().slice(0, 10);
      const amount = Math.round(Number(entry.amount || 0) * 100) / 100;
      if (!cleanTitle || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) || amount <= 0) {
        throw new Error(
          pickMsg(
            'Title, valid date (YYYY-MM-DD), and amount greater than 0 are required.',
            'వివరం, సరైన తేదీ మరియు సున్నా కంటే ఎక్కువ మొత్తం తప్పనిసరి.'
          )
        );
      }

      setSyncState(navigator.onLine ? 'synchronizing' : 'offline');
      const isEdit = Boolean(entry.id);
      const id = entry.id || generateSafeId('cash');
      const cleanCategory = (entry.category || '').trim().slice(0, 80);
      const cleanNote = (entry.note || '').trim().slice(0, 500);
      const recorderName = (userAccount.displayName || actorUser.email || 'Staff').slice(0, 120);

      // Optimistic UI: show cashbook entry immediately before server answers
      const prevShopSnap = shopEntries;
      setShopEntries((prev) => {
        const next = isEdit
          ? prev.map((e) =>
              e.id === id
                ? { ...e, entryDate: cleanDate, type: entry.type, title: cleanTitle, category: cleanCategory, amount, paymentMethod: entry.paymentMethod, note: cleanNote }
                : e
            )
          : [
              {
                id,
                businessId,
                ownerUid: accessContext.ownerUid,
                authorizedUids: accessContext.authorizedUids,
                entryDate: cleanDate,
                type: entry.type,
                title: cleanTitle,
                category: cleanCategory,
                amount,
                paymentMethod: entry.paymentMethod,
                note: cleanNote,
                recordedByUid: auth.currentUser?.uid || actorUser.uid,
                recordedByName: recorderName,
                createdAt: new Date().toISOString(),
              },
              ...prev,
            ];
        writeFastCollectionCache(businessId, 'shopEntries', next);
        return next;
      });

      try {
        if (isEdit) {
          await commitWithOfflineSupport(
            updateDoc(doc(db, 'shopEntries', id), {
              entryDate: cleanDate,
              type: entry.type,
              title: cleanTitle,
              category: cleanCategory,
              amount,
              paymentMethod: entry.paymentMethod,
              note: cleanNote,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          await commitWithOfflineSupport(
            setDoc(doc(db, 'shopEntries', id), {
              id,
              businessId,
              ownerUid: accessContext.ownerUid,
              authorizedUids: accessContext.authorizedUids,
              authorizedEmails: accessContext.authorizedEmails,
              entryDate: cleanDate,
              type: entry.type,
              title: cleanTitle,
              category: cleanCategory,
              amount,
              paymentMethod: entry.paymentMethod,
              note: cleanNote,
              recordedByUid: auth.currentUser?.uid || actorUser.uid,
              recordedByName: recorderName,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
        setSyncState(navigator.onLine ? 'saved' : 'offline');
        if (navigator.onLine) setLastSyncedAt(new Date());
        return id;
      } catch (err) {
        setShopEntries(prevShopSnap);
        writeFastCollectionCache(businessId, 'shopEntries', prevShopSnap);
        setSyncState('error');
        handleFirestoreError(err, isEdit ? OperationType.UPDATE : OperationType.CREATE, `shopEntries/${id}`);
        throw err;
      }
    },
    [actorUser, userAccount, businessId, accessContext, shopEntries, pickMsg]
  );

  const deleteShopEntry = useCallback(
    async (entryId: string) => {
      setSyncState(navigator.onLine ? 'synchronizing' : 'offline');
      const prevShopSnap = shopEntries;
      setShopEntries((prev) => {
        const next = prev.filter((e) => e.id !== entryId);
        writeFastCollectionCache(businessId, 'shopEntries', next);
        return next;
      });
      try {
        await commitWithOfflineSupport(deleteDoc(doc(db, 'shopEntries', entryId)));
        setSyncState(navigator.onLine ? 'saved' : 'offline');
        if (navigator.onLine) setLastSyncedAt(new Date());
      } catch (err) {
        setShopEntries(prevShopSnap);
        writeFastCollectionCache(businessId, 'shopEntries', prevShopSnap);
        setSyncState('error');
        handleFirestoreError(err, OperationType.DELETE, `shopEntries/${entryId}`);
        throw err;
      }
    },
    [businessId, shopEntries]
  );

  const saveBusinessProfile = useCallback(
    async (updates: Partial<Business>) => {
      if (!actorUser || !userAccount) return;
      setSyncState(navigator.onLine ? 'synchronizing' : 'offline');
      const sanitized: Record<string, unknown> = { ...updates, updatedAt: serverTimestamp() };
      if (typeof updates.name === 'string') sanitized.name = updates.name.trim().slice(0, 160);
      if (typeof updates.proprietor === 'string') sanitized.proprietor = updates.proprietor.trim().slice(0, 120);
      if (typeof updates.address === 'string') sanitized.address = updates.address.trim().slice(0, 400);
      if (typeof updates.phone === 'string') sanitized.phone = updates.phone.trim().slice(0, 30);
      if (typeof updates.gstin === 'string') sanitized.gstin = updates.gstin.trim().slice(0, 20);
      if (typeof updates.billPrefix === 'string') sanitized.billPrefix = updates.billPrefix.trim().slice(0, 20);
      if (typeof updates.defaultTaxRate === 'number') {
        sanitized.defaultTaxRate = Math.min(100, Math.max(0, updates.defaultTaxRate));
      }

      // Optimistic UI: reflect business profile changes immediately
      const prevBizSnap = business;
      if (business) {
        const nextBiz: Business = { ...business, ...updates };
        setBusiness(nextBiz);
        writeFastDocCache(businessId, 'business', nextBiz);
      }

      try {
        await commitWithOfflineSupport(updateDoc(doc(db, 'businesses', businessId), sanitized));
        const notifId = generateSafeId('notif');
        const actorName = (userAccount.displayName || actorUser.email || 'Admin').slice(0, 120);
        void commitWithOfflineSupport(
          setDoc(doc(db, 'notifications', notifId), {
            id: notifId,
            businessId,
            ownerUid: accessContext.ownerUid,
            authorizedUids: accessContext.authorizedUids,
            authorizedEmails: accessContext.authorizedEmails,
            title: 'Business Profile Updated',
            message: `${actorName} updated business configuration.`.slice(0, 400),
            type: 'settings',
            creatorName: actorName,
            isRead: false,
            createdAt: serverTimestamp(),
          })
        ).catch(() => {});
        setSyncState(navigator.onLine ? 'saved' : 'offline');
        if (navigator.onLine) setLastSyncedAt(new Date());
      } catch (err) {
        if (prevBizSnap) {
          setBusiness(prevBizSnap);
          writeFastDocCache(businessId, 'business', prevBizSnap);
        }
        setSyncState('error');
        throw err;
      }
    },
    [actorUser, userAccount, businessId, accessContext, business]
  );

  const saveBusinessSettings = useCallback(
    async (updates: Partial<BusinessSettings>) => {
      setSyncState(navigator.onLine ? 'synchronizing' : 'offline');
      const sanitized: Record<string, unknown> = { ...updates, updatedAt: serverTimestamp() };
      if (typeof updates.footerMessage === 'string') sanitized.footerMessage = updates.footerMessage.slice(0, 240);
      if (typeof updates.invoiceNotes === 'string') sanitized.invoiceNotes = updates.invoiceNotes.slice(0, 400);
      if (typeof updates.smsSenderId === 'string') sanitized.smsSenderId = updates.smsSenderId.slice(0, 12);
      if (typeof updates.smsDltTemplateId === 'string') sanitized.smsDltTemplateId = updates.smsDltTemplateId.slice(0, 64);

      // Optimistic UI: apply setting toggles instantly
      const prevSettingsSnap = businessSettings;
      if (businessSettings) {
        const nextSettings: BusinessSettings = { ...businessSettings, ...updates };
        setBusinessSettings(nextSettings);
        writeFastDocCache(businessId, 'businessSettings', nextSettings);
      }

      const settingsRef = doc(db, 'businessSettings', businessId);
      try {
        await commitWithOfflineSupport(updateDoc(settingsRef, sanitized));
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('not-found') || msg.includes('no document to update')) {
          await commitWithOfflineSupport(
            setDoc(settingsRef, {
              id: businessId,
              businessId,
              ownerUid: accessContext.ownerUid,
              authorizedUids: accessContext.authorizedUids,
              authorizedEmails: accessContext.authorizedEmails,
              paperWidth: businessSettings?.paperWidth || '80mm',
              fontSize: businessSettings?.fontSize || 'md',
              showLogo: businessSettings?.showLogo ?? true,
              showThermalLogo: businessSettings?.showThermalLogo ?? true,
              showQrCode: businessSettings?.showQrCode ?? true,
              footerMessage: businessSettings?.footerMessage || '',
              invoiceNotes: businessSettings?.invoiceNotes || '',
              whatsappEnabled: businessSettings?.whatsappEnabled ?? true,
              autoWhatsAppThankYou: businessSettings?.autoWhatsAppThankYou ?? false,
              smsEnabled: businessSettings?.smsEnabled ?? false,
              enableStaffItemCounter: businessSettings?.enableStaffItemCounter ?? true,
              enableCustomerItemCounter: businessSettings?.enableCustomerItemCounter ?? true,
              ...sanitized,
            })
          );
        } else {
          if (prevSettingsSnap) {
            setBusinessSettings(prevSettingsSnap);
            writeFastDocCache(businessId, 'businessSettings', prevSettingsSnap);
          }
          setSyncState('error');
          throw err;
        }
      }
      setSyncState(navigator.onLine ? 'saved' : 'offline');
      if (navigator.onLine) setLastSyncedAt(new Date());
    },
    [businessId, accessContext, businessSettings]
  );

  const saveUpiSettings = useCallback(
    async (updates: Partial<UpiSetting>) => {
      setSyncState(navigator.onLine ? 'synchronizing' : 'offline');
      const sanitized: Record<string, unknown> = { ...updates, updatedAt: serverTimestamp() };
      if (typeof updates.upiId === 'string') sanitized.upiId = updates.upiId.trim().slice(0, 120);
      if (typeof updates.accountHolderName === 'string') sanitized.accountHolderName = updates.accountHolderName.trim().slice(0, 120);
      if (typeof updates.businessName === 'string') sanitized.businessName = updates.businessName.trim().slice(0, 160);
      if (typeof updates.paymentDescription === 'string') sanitized.paymentDescription = updates.paymentDescription.trim().slice(0, 160);

      // Optimistic UI: update UPI configuration immediately
      const prevUpiSnap = upiSetting;
      if (upiSetting) {
        const nextUpi: UpiSetting = { ...upiSetting, ...updates };
        setUpiSetting(nextUpi);
        writeFastDocCache(businessId, 'upiSetting', nextUpi);
      }

      const upiRef = doc(db, 'upiSettings', businessId);
      try {
        await commitWithOfflineSupport(updateDoc(upiRef, sanitized));
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('not-found') || msg.includes('no document to update')) {
          await commitWithOfflineSupport(
            setDoc(upiRef, {
              id: businessId,
              businessId,
              ownerUid: accessContext.ownerUid,
              authorizedUids: accessContext.authorizedUids,
              authorizedEmails: accessContext.authorizedEmails,
              upiId: upiSetting?.upiId || '',
              accountHolderName: upiSetting?.accountHolderName || business?.proprietor || 'A. Prasad',
              businessName: upiSetting?.businessName || business?.name || 'SLP Cement Work',
              paymentDescription: upiSetting?.paymentDescription || '',
              activeMode: upiSetting?.activeMode || 'generated',
              ...sanitized,
            })
          );
        } else {
          if (prevUpiSnap) {
            setUpiSetting(prevUpiSnap);
            writeFastDocCache(businessId, 'upiSetting', prevUpiSnap);
          }
          setSyncState('error');
          throw err;
        }
      }
      setSyncState(navigator.onLine ? 'saved' : 'offline');
      if (navigator.onLine) setLastSyncedAt(new Date());
    },
    [businessId, accessContext, upiSetting, business]
  );

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      setNotifications((prev) => {
        const next = prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n));
        writeFastCollectionCache(businessId, 'notifications', next);
        return next;
      });
      if (!navigator.onLine || !firebaseUid) {
        enqueueOfflineOp({
          opId: `read_notif_${notificationId}`,
          kind: 'mark_notification_read',
          businessId,
          createdAtMs: Date.now(),
          notificationId,
        });
        return;
      }
      await commitWithOfflineSupport(updateDoc(doc(db, 'notifications', notificationId), { isRead: true })).catch(() => {});
    },
    [businessId, firebaseUid]
  );

  const markAllNotificationsRead = useCallback(async () => {
    const unread = notifications.filter((n) => !n.isRead);
    if (unread.length === 0) return;
    setNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, isRead: true }));
      writeFastCollectionCache(businessId, 'notifications', next);
      return next;
    });
    if (!navigator.onLine || !firebaseUid) {
      unread.forEach((n) =>
        enqueueOfflineOp({
          opId: `read_notif_${n.id}`,
          kind: 'mark_notification_read',
          businessId,
          createdAtMs: Date.now(),
          notificationId: n.id,
        })
      );
      return;
    }
    const batch = writeBatch(db);
    unread.slice(0, 400).forEach((n) => {
      batch.update(doc(db, 'notifications', n.id), { isRead: true });
    });
    await commitWithOfflineSupport(batch.commit()).catch(() => {});
  }, [notifications, businessId, firebaseUid]);

  const deleteNotification = useCallback(
    async (notificationId: string) => {
      const target = notifications.find((n) => n.id === notificationId);
      setNotifications((prev) => {
        const next = prev.filter((n) => n.id !== notificationId);
        writeFastCollectionCache(businessId, 'notifications', next);
        return next;
      });
      if (!navigator.onLine || !firebaseUid) {
        enqueueOfflineOp({
          opId: `del_notif_${notificationId}`,
          kind: 'delete_notification',
          businessId,
          createdAtMs: Date.now(),
          notificationId,
        });
        setPendingSyncCount(pendingColsRef.current.size + getOfflineQueueCount(businessId));
        return;
      }
      try {
        if (!isAdmin && target && !target.isRead) {
          await updateDoc(doc(db, 'notifications', notificationId), { isRead: true }).catch(() => {});
        }
        await deleteDoc(doc(db, 'notifications', notificationId));
      } catch (err) {
        if (isTransientFirestoreNetworkError(err)) {
          enqueueOfflineOp({
            opId: `del_notif_${notificationId}`,
            kind: 'delete_notification',
            businessId,
            createdAtMs: Date.now(),
            notificationId,
          });
        }
      }
    },
    [notifications, businessId, firebaseUid, isAdmin]
  );

  const clearReadNotifications = useCallback(async (): Promise<number> => {
    const seen = notifications.filter((n) => n.isRead);
    if (seen.length === 0) return 0;
    const seenIds = new Set(seen.map((n) => n.id));
    setNotifications((prev) => {
      const next = prev.filter((n) => !seenIds.has(n.id));
      writeFastCollectionCache(businessId, 'notifications', next);
      return next;
    });

    if (!navigator.onLine || !firebaseUid) {
      seen.forEach((n) =>
        enqueueOfflineOp({
          opId: `del_notif_${n.id}`,
          kind: 'delete_notification',
          businessId,
          createdAtMs: Date.now(),
          notificationId: n.id,
        })
      );
      setPendingSyncCount(pendingColsRef.current.size + getOfflineQueueCount(businessId));
      return seen.length;
    }

    const CHUNK = 100;
    for (let i = 0; i < seen.length; i += CHUNK) {
      const slice = seen.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      slice.forEach((n) => batch.delete(doc(db, 'notifications', n.id)));
      await batch.commit().catch(() => {});
    }
    return seen.length;
  }, [notifications, businessId, firebaseUid]);

  const logMessageDispatch = useCallback(
    async (
      entry: Omit<
        MessageLog,
        'id' | 'businessId' | 'ownerUid' | 'authorizedUids' | 'authorizedEmails' | 'sentByUid' | 'createdAt'
      >
    ) => {
      if (!actorUser) return;
      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const id = generateSafeId('msg');
      await commitWithOfflineSupport(
        setDoc(doc(db, 'messageLogs', id), {
          ...entry,
          recipientMobile: (entry.recipientMobile || '').slice(0, 30),
          billNumber: (entry.billNumber || '').slice(0, 40),
          ...(entry.messageBody ? { messageBody: entry.messageBody.slice(0, 1000) } : {}),
          id,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          sentByUid: effectiveUid,
          createdAt: serverTimestamp(),
        })
      ).catch(() => {});
    },
    [actorUser, businessId, accessContext]
  );

  const propagateStaffAccessToBusinessDocs = useCallback(
    async (staffUid: string, staffEmail?: string) => {
      const bizRef = doc(db, 'businesses', businessId);
      const bizSnap = await getDoc(bizRef);
      const bizData = bizSnap.exists() ? (bizSnap.data() as Business) : business;
      const nextUids = [...new Set([...(bizData?.authorizedUids || accessContext.authorizedUids), staffUid])].slice(0, 25);
      const cleanEmail = (staffEmail || '').trim().toLowerCase();
      const nextEmails = cleanEmail
        ? [...new Set([...(bizData?.authorizedEmails || accessContext.authorizedEmails), cleanEmail])].slice(0, 25)
        : bizData?.authorizedEmails || accessContext.authorizedEmails;

      await updateDoc(bizRef, {
        authorizedUids: nextUids,
        authorizedEmails: nextEmails,
        updatedAt: serverTimestamp(),
      });

      // Propagate new authorizedUids to business catalog, settings, customers, bills, and invoices
      const cols = [
        'businessSettings',
        'upiSettings',
        'categories',
        'products',
        'customers',
        'bills',
        'billItems',
        'invoices',
        'devices',
      ];

      // Propagate across all 9 business collections concurrently (eliminates sequential N+1 collection loop)
      await Promise.allSettled(
        cols.map(async (colName) => {
          const snap = await getDocs(
            query(collection(db, colName), where('businessId', '==', businessId), limit(500))
          );
          const batchCommits: Promise<void>[] = [];
          let colBatch = writeBatch(db);
          let colOpCount = 0;

          for (const d of snap.docs) {
            const data = d.data() as { authorizedUids?: string[]; authorizedEmails?: string[] };
            const curUids = Array.isArray(data.authorizedUids) ? data.authorizedUids : [];
            if (curUids.includes(staffUid)) continue;
            const mergedUids = [...new Set([...curUids, staffUid])].slice(0, 25);
            const curEmails = Array.isArray(data.authorizedEmails) ? data.authorizedEmails : [];
            const mergedEmails = cleanEmail
              ? [...new Set([...curEmails, cleanEmail])].slice(0, 25)
              : curEmails;
            const payload: Record<string, unknown> = {
              authorizedUids: mergedUids,
              authorizedEmails: mergedEmails,
            };
            if (colName !== 'billItems' && colName !== 'devices') {
              payload.updatedAt = serverTimestamp();
            } else if (colName === 'devices') {
              payload.lastActiveAt = serverTimestamp();
            }
            colBatch.update(doc(db, colName, d.id), payload);
            colOpCount += 1;
            if (colOpCount >= 380) {
              batchCommits.push(colBatch.commit());
              colBatch = writeBatch(db);
              colOpCount = 0;
            }
          }
          if (colOpCount > 0) {
            batchCommits.push(colBatch.commit());
          }
          if (batchCommits.length > 0) {
            await Promise.all(batchCommits);
          }
        })
      );
    },
    [businessId, business, accessContext]
  );

  const createStaffAccountWithPassword = useCallback(
    async (params: {
      username: string;
      password: string;
      displayName: string;
      phoneNumber?: string;
      email?: string;
      role: UserRole;
      canEditBills: boolean;
      canCancelBills: boolean;
      canViewReports: boolean;
      canManageProducts: boolean;
    }) => {
      if (!actorUser || !userAccount || !isAdmin) {
        throw new Error(pickMsg('Administrator sign-in required.', 'అడ్మినిస్ట్రేటర్ సైన్-ఇన్ అవసరం.'));
      }
      if (!navigator.onLine) {
        throw new Error(pickMsg('Internet connection required to create a new staff login.', 'కొత్త సిబ్బంది లాగిన్ సృష్టించడానికి ఇంటర్నెట్ కనెక్షన్ అవసరం.'));
      }

      const username = normalizeUsername(params.username);
      if (!isValidUsername(username)) {
        throw new Error(
          pickMsg(
            'Username must be 3-40 characters (letters, numbers, dot, underscore, hyphen).',
            'యూజర్‌నేమ్ 3-40 అక్షరాలు ఉండాలి (అక్షరాలు, సంఖ్యలు, డాట్, అండర్‌స్కోర్, హైఫన్).'
          )
        );
      }
      if (!isValidSecretPassword(params.password)) {
        throw new Error(pickMsg('Password must be at least 4 characters.', 'పాస్‌వర్డ్ కనీసం 4 అక్షరాలు ఉండాలి.'));
      }
      const cleanName = params.displayName.trim().slice(0, 120);
      if (!cleanName) throw new Error(pickMsg('Staff full name is required.', 'సిబ్బంది పూర్తి పేరు తప్పనిసరి.'));

      const existingIdx = await getDoc(doc(db, 'usernameIndex', username));
      if (existingIdx.exists()) {
        throw new Error(
          pickMsg(
            `Username "@${username}" already exists. Choose a different username.`,
            `యూజర్‌నేమ్ "@${username}" ఇప్పటికే ఉంది. వేరే యూజర్‌నేమ్ ఎంచుకోండి.`
          )
        );
      }

      const rawEmail = (params.email || '').trim().toLowerCase();
      const authEmail = rawEmail || usernameToSyntheticEmail(username);

      const salt = generateMpinSalt();
      const passwordHash = await hashSecretPassword(params.password, salt);

      // Provision Firebase Auth account on secondary auth instance so Owner remains signed in
      const provisionAuth = getStaffProvisionerAuth();
      let newStaffUid = '';
      try {
        const firebasePwd = toFirebaseAuthPassword(params.password);
        const cred = await createUserWithEmailAndPassword(provisionAuth, authEmail, firebasePwd);
        newStaffUid = cred.user.uid;
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (code === 'auth/operation-not-allowed') {
          throw new Error(
            pickMsg(
              'Email/Password sign-in is disabled in Firebase Console. Open Firebase Console → Authentication → Sign-in method → enable Email/Password first.',
              'ఫైర్‌బేస్ కన్సోల్‌లో ఇమెయిల్/పాస్‌వర్డ్ సైన్-ఇన్ నిలిపివేయబడింది. ముందుగా దాన్ని ప్రారంభించండి.'
            )
          );
        }
        if (code === 'auth/email-already-in-use') {
          throw new Error(
            pickMsg(
              `The email "${authEmail}" is already registered. Use a different username or email, or ask that staff member to set their password in My Profile.`,
              `ఇమెయిల్ "${authEmail}" ఇప్పటికే నమోదైంది. వేరే యూజర్‌నేమ్ లేదా ఇమెయిల్ వాడండి.`
            )
          );
        }
        throw err;
      } finally {
        await authSignOut(provisionAuth).catch(() => {});
      }

      const nextAuthorizedUids = [...new Set([...accessContext.authorizedUids, newStaffUid])].slice(0, 25);

      await setDoc(doc(db, 'users', newStaffUid), {
        uid: newStaffUid,
        email: authEmail,
        authEmail,
        username,
        displayName: cleanName,
        phoneNumber: (params.phoneNumber || '').trim().slice(0, 30),
        role: params.role,
        status: 'active',
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: nextAuthorizedUids,
        canEditBills: params.canEditBills,
        canCancelBills: params.canCancelBills,
        canViewReports: params.canViewReports,
        canManageProducts: params.canManageProducts,
        passwordHash,
        passwordSalt: salt,
        passwordEnabled: true,
        passwordUpdatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'usernameIndex', username), {
        username,
        authEmail,
        uid: newStaffUid,
        businessId,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (params.role === 'admin') {
        await setDoc(doc(db, 'admins', newStaffUid), {
          uid: newStaffUid,
          email: authEmail,
          businessId,
          createdAt: serverTimestamp(),
        });
      }

      await propagateStaffAccessToBusinessDocs(newStaffUid, authEmail);

      const audId = generateSafeId('aud');
      await setDoc(doc(db, 'auditLogs', audId), {
        id: audId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: nextAuthorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        action: 'CREATE_STAFF_USERNAME',
        entityType: 'user',
        entityId: newStaffUid,
        summary: `Created ${params.role} login @${username} (${cleanName})`,
        actorUid: actorUser.uid,
        actorEmail: actorUser.email || '',
        actorName: userAccount.displayName,
        createdAt: serverTimestamp(),
      });

      return { uid: newStaffUid, username, authEmail };
    },
    [actorUser, userAccount, isAdmin, accessContext, businessId, propagateStaffAccessToBusinessDocs]
  );

  const adminUpdateUserCredentials = useCallback(
    async (uid: string, params: { username?: string }) => {
      if (!actorUser || !userAccount || !isAdmin) {
        throw new Error(pickMsg('Administrator sign-in required.', 'అడ్మినిస్ట్రేటర్ సైన్-ఇన్ అవసరం.'));
      }
      const target = users.find((u) => u.uid === uid);
      if (!target) throw new Error(pickMsg('User not found.', 'వినియోగదారు కనుగొనబడలేదు.'));
      if (!params.username) return;

      const nextUname = normalizeUsername(params.username);
      if (!isValidUsername(nextUname)) {
        throw new Error(
          pickMsg(
            'Username must be 3-40 characters (letters, numbers, dot, underscore, hyphen).',
            'యూజర్‌నేమ్ 3-40 అక్షరాలు ఉండాలి (అక్షరాలు, సంఖ్యలు, డాట్, అండర్‌స్కోర్, హైఫన్).'
          )
        );
      }
      const idxSnap = await getDoc(doc(db, 'usernameIndex', nextUname));
      if (idxSnap.exists() && idxSnap.data().uid !== uid) {
        throw new Error(
          pickMsg(
            `Username "@${nextUname}" is already in use.`,
            `యూజర్‌నేమ్ "@${nextUname}" ఇప్పటికే వాడుకలో ఉంది.`
          )
        );
      }
      if (target.username && target.username !== nextUname) {
        await deleteDoc(doc(db, 'usernameIndex', target.username)).catch(() => {});
      }
      const authEmail = (target.authEmail || target.email).toLowerCase();
      await setDoc(doc(db, 'usernameIndex', nextUname), {
        username: nextUname,
        authEmail,
        uid,
        businessId,
        active: target.status === 'active',
        createdAt: idxSnap.exists() ? idxSnap.data().createdAt || serverTimestamp() : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', uid), {
        username: nextUname,
        authEmail,
        updatedAt: serverTimestamp(),
      });
    },
    [actorUser, userAccount, isAdmin, users, businessId]
  );

  const inviteStaffMember = useCallback(
    async (params: {
      email: string;
      displayName: string;
      role: UserRole;
      canEditBills: boolean;
      canCancelBills: boolean;
      canViewReports: boolean;
      canManageProducts: boolean;
    }) => {
      const cleanEmail = params.email.trim().toLowerCase();
      const inviteId = emailToInviteId(cleanEmail);
      const batch = writeBatch(db);

      batch.set(doc(db, 'invites', inviteId), {
        id: inviteId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        email: cleanEmail,
        displayName: params.displayName.trim(),
        role: params.role,
        status: 'pending',
        canEditBills: params.canEditBills,
        canCancelBills: params.canCancelBills,
        canViewReports: params.canViewReports,
        canManageProducts: params.canManageProducts,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const nextEmails = [...new Set([...(business?.authorizedEmails || []), cleanEmail])];
      batch.update(doc(db, 'businesses', businessId), {
        authorizedEmails: nextEmails,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    },
    [businessId, accessContext, business]
  );

  const updateUserAccess = useCallback(
    async (uid: string, updates: Partial<UserAccount>) => {
      await updateDoc(doc(db, 'users', uid), {
        ...updates,
        updatedAt: serverTimestamp(),
      });
      const target = users.find((u) => u.uid === uid);
      if (target?.username && updates.status) {
        await updateDoc(doc(db, 'usernameIndex', target.username), {
          active: updates.status === 'active',
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      if (updates.status && updates.status !== 'active' && business && target) {
        const nextEmails = (business.authorizedEmails || []).filter((e) => e !== target.email.toLowerCase());
        await updateDoc(doc(db, 'businesses', businessId), {
          authorizedEmails: nextEmails,
          updatedAt: serverTimestamp(),
        });
      }
    },
    [business, businessId, users]
  );

  const revokeInvite = useCallback(async (inviteId: string) => {
    await updateDoc(doc(db, 'invites', inviteId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  }, []);

  const setDeviceStatus = useCallback(async (deviceId: string, status: 'authorized' | 'revoked') => {
    await updateDoc(doc(db, 'devices', deviceId), {
      status,
      lastActiveAt: serverTimestamp(),
    });
  }, []);

  const submitProfileUpdateRequest = useCallback(
    async (params: {
      displayName: string;
      phoneNumber?: string;
      photoDataUrl?: string;
      username?: string;
      email?: string;
    }): Promise<string> => {
      if (!actorUser || !userAccount) {
        throw new Error(pickMsg('Sign in required to submit profile update.', 'ప్రొఫైల్ మార్పు అభ్యర్థనకు సైన్ ఇన్ అవసరం.'));
      }
      if (!navigator.onLine) {
        throw new Error(
          pickMsg(
            'Connect to the internet to submit profile update approval request.',
            'ప్రొఫైల్ నవీకరణ ఆమోద అభ్యర్థన పంపడానికి ఇంటర్నెట్‌కు కనెక్ట్ చేయండి.'
          )
        );
      }

      const existingPending = approvalRequests.find(
        (r) => r.requestType === 'profile_update' && r.requesterUid === actorUser.uid && r.status === 'pending'
      );
      if (existingPending) {
        throw new Error(
          pickMsg(
            'You already have a pending profile update waiting for owner approval.',
            'మీ ప్రొఫైల్ మార్పు అభ్యర్థన ఇప్పటికే యజమాని ఆమోదం కోసం పెండింగ్‌లో ఉంది.'
          )
        );
      }

      const cleanName = params.displayName.trim().slice(0, 120);
      if (!cleanName) {
        throw new Error(pickMsg('Full name cannot be empty.', 'పూర్తి పేరు ఖాళీగా ఉండకూడదు.'));
      }
      const cleanPhone = (params.phoneNumber ?? userAccount.phoneNumber ?? '').trim().slice(0, 30);
      const cleanPhoto = (params.photoDataUrl ?? userAccount.photoDataUrl ?? '').slice(0, 120000);
      const cleanUsernameRaw = params.username !== undefined ? normalizeUsername(params.username) : normalizeUsername(userAccount.username || '');
      const cleanEmailRaw = (params.email ?? userAccount.email).trim().toLowerCase();

      const curName = (userAccount.displayName || '').trim();
      const curPhone = (userAccount.phoneNumber || '').trim();
      const curPhoto = userAccount.photoDataUrl || '';
      const curUsername = normalizeUsername(userAccount.username || '');
      const curEmail = (userAccount.email || '').trim().toLowerCase();

      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const changes: string[] = [];
      const reqPayload: Record<string, unknown> = {
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        requestType: 'profile_update',
        status: 'pending',
        requesterUid: effectiveUid,
        requesterName: (userAccount.displayName || actorUser.email || 'Staff').slice(0, 120),
        requesterEmail: (userAccount.email || actorUser.email || '').slice(0, 160),
      };

      if (cleanName !== curName) {
        reqPayload.currentDisplayName = curName;
        reqPayload.proposedDisplayName = cleanName;
        changes.push(`Name: ${cleanName}`);
      }
      if (cleanPhone !== curPhone) {
        reqPayload.currentPhoneNumber = curPhone;
        reqPayload.proposedPhoneNumber = cleanPhone;
        changes.push(`Phone: ${cleanPhone || '(cleared)'}`);
      }
      if (cleanPhoto !== curPhoto) {
        reqPayload.currentPhotoDataUrl = curPhoto;
        reqPayload.proposedPhotoDataUrl = cleanPhoto;
        changes.push('Profile Photo');
      }
      if (params.username !== undefined && cleanUsernameRaw !== curUsername) {
        if (!isValidUsername(cleanUsernameRaw)) {
          throw new Error(
            pickMsg(
              'Username must be 3-40 characters (letters, numbers, dot, underscore, or hyphen).',
              'యూజర్‌నేమ్ 3-40 అక్షరాలు ఉండాలి (అక్షరాలు, సంఖ్యలు, డాట్, అండర్‌స్కోర్ లేదా హైఫన్).'
            )
          );
        }
        const idxSnap = await getDoc(doc(db, 'usernameIndex', cleanUsernameRaw));
        if (idxSnap.exists()) {
          const idxData = idxSnap.data() as { uid?: string; active?: boolean };
          if (idxData.uid !== actorUser.uid && idxData.active !== false) {
            throw new Error(
              pickMsg(
                `Username "@${cleanUsernameRaw}" is already taken.`,
                `యూజర్‌నేమ్ "@${cleanUsernameRaw}" ఇప్పటికే వాడుకలో ఉంది.`
              )
            );
          }
        }
        reqPayload.currentUsername = curUsername;
        reqPayload.proposedUsername = cleanUsernameRaw;
        changes.push(`Username: @${cleanUsernameRaw}`);
      }
      if (params.email !== undefined && cleanEmailRaw !== curEmail) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmailRaw) || cleanEmailRaw.length > 160) {
          throw new Error(pickMsg('Enter a valid email address.', 'సరైన ఇమెయిల్ చిరునామా నమోదు చేయండి.'));
        }
        reqPayload.currentEmail = curEmail;
        reqPayload.proposedEmail = cleanEmailRaw;
        changes.push(`Email: ${cleanEmailRaw}`);
      }

      if (changes.length === 0) {
        throw new Error(
          pickMsg(
            'No changes detected compared to your current profile.',
            'ప్రస్తుత ప్రొఫైల్‌తో పోలిస్తే ఎలాంటి మార్పులు లేవు.'
          )
        );
      }

      const reqId = generateSafeId('apr');
      reqPayload.id = reqId;
      reqPayload.createdAt = serverTimestamp();
      reqPayload.updatedAt = serverTimestamp();

      const batch = writeBatch(db);
      batch.set(doc(db, 'approvalRequests', reqId), reqPayload);

      const notifId = generateSafeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        title: `Profile Update Request · ${userAccount.displayName}`.slice(0, 160),
        message: `${userAccount.displayName} requested profile changes (${changes.join(', ')}).`.slice(0, 400),
        type: 'approval_request',
        relatedRecordType: 'approval_request',
        relatedRecordId: reqId,
        creatorName: userAccount.displayName.slice(0, 120),
        isRead: false,
        createdAt: serverTimestamp(),
      });

      const audId = generateSafeId('aud');
      batch.set(doc(db, 'auditLogs', audId), {
        id: audId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        action: 'REQUEST_PROFILE_UPDATE',
        entityType: 'approval_request',
        entityId: reqId,
        summary: `${userAccount.displayName} requested profile update (${changes.join(', ')})`.slice(0, 400),
        actorUid: effectiveUid,
        actorEmail: actorUser.email || '',
        actorName: userAccount.displayName.slice(0, 120),
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      return reqId;
    },
    [actorUser, userAccount, approvalRequests, businessId, accessContext, pickMsg]
  );

  const requestBillEditApproval = useCallback(
    async (params: { billId: string; reason?: string }): Promise<string> => {
      if (!actorUser || !userAccount) {
        throw new Error(pickMsg('Sign in required to request bill edit approval.', 'బిల్ సవరణ ఆమోదం అభ్యర్థించడానికి సైన్ ఇన్ అవసరం.'));
      }
      if (!navigator.onLine) {
        throw new Error(
          pickMsg(
            'Connect to the internet to request owner approval for editing a bill.',
            'బిల్ సవరణకు యజమాని ఆమోదం కోరడానికి ఇంటర్నెట్‌కు కనెక్ట్ చేయండి.'
          )
        );
      }

      const targetBill = bills.find((b) => b.id === params.billId);
      if (!targetBill) {
        throw new Error(pickMsg('Bill not found.', 'బిల్ కనుగొనబడలేదు.'));
      }
      if (targetBill.createdByUid !== actorUser.uid) {
        throw new Error(pickMsg('You can only request edit approval for bills you created.', 'మీరు సృష్టించిన బిల్లులకు మాత్రమే సవరణ ఆమోదం అభ్యర్థించగలరు.'));
      }
      if (targetBill.billStatus !== 'active') {
        throw new Error(pickMsg('Only active bills can be edited.', 'సక్రియ బిల్లులను మాత్రమే సవరించగలరు.'));
      }
      if (targetBill.editApprovedForUid === actorUser.uid && targetBill.editApprovalRequestId) {
        throw new Error(pickMsg('This bill is already approved for editing.', 'ఈ బిల్ సవరణకు ఇప్పటికే ఆమోదించబడింది.'));
      }

      const alreadyPending = approvalRequests.find(
        (r) => r.requestType === 'bill_edit' && r.billId === targetBill.id && r.status === 'pending'
      );
      if (alreadyPending) {
        throw new Error(
          pickMsg(
            'An edit approval request for this bill is already pending owner review.',
            'ఈ బిల్ సవరణ అభ్యర్థన ఇప్పటికే యజమాని ఆమోదం కోసం పెండింగ్‌లో ఉంది.'
          )
        );
      }

      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const cleanReason = (params.reason || '').trim().slice(0, 400);
      const reqId = generateSafeId('apr');
      const batch = writeBatch(db);

      batch.set(doc(db, 'approvalRequests', reqId), {
        id: reqId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        requestType: 'bill_edit',
        status: 'pending',
        requesterUid: effectiveUid,
        requesterName: (userAccount.displayName || actorUser.email || 'Staff').slice(0, 120),
        requesterEmail: (userAccount.email || actorUser.email || '').slice(0, 160),
        billId: targetBill.id,
        billNumber: targetBill.billNumber.slice(0, 40),
        customerName: targetBill.customerName.slice(0, 160),
        grandTotal: Number(targetBill.grandTotal || 0),
        ...(cleanReason ? { reason: cleanReason } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const notifId = generateSafeId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        title: `Bill Edit Request · ${targetBill.billNumber}`.slice(0, 160),
        message: `${userAccount.displayName} requested permission to edit ${targetBill.billNumber} (${targetBill.customerName}).${cleanReason ? ` Reason: ${cleanReason}` : ''}`.slice(0, 400),
        type: 'approval_request',
        relatedRecordType: 'approval_request',
        relatedRecordId: reqId,
        billNumber: targetBill.billNumber,
        amount: Number(targetBill.grandTotal || 0),
        customerName: targetBill.customerName,
        creatorName: userAccount.displayName.slice(0, 120),
        isRead: false,
        createdAt: serverTimestamp(),
      });

      const audId = generateSafeId('aud');
      batch.set(doc(db, 'auditLogs', audId), {
        id: audId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        action: 'REQUEST_BILL_EDIT',
        entityType: 'bill',
        entityId: targetBill.id,
        summary: `${userAccount.displayName} requested edit approval for ${targetBill.billNumber}${cleanReason ? ` (${cleanReason})` : ''}`.slice(0, 400),
        actorUid: effectiveUid,
        actorEmail: actorUser.email || '',
        actorName: userAccount.displayName.slice(0, 120),
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      return reqId;
    },
    [actorUser, userAccount, bills, approvalRequests, businessId, accessContext, pickMsg]
  );

  const requestBillDeleteApproval = useCallback(
    async (params: { billId: string; reason?: string }): Promise<string> => {
      if (!actorUser || !userAccount) {
        throw new Error(pickMsg('Sign in required to request bill deletion.', 'బిల్ తొలగింపు అభ్యర్థన కోసం సైన్ ఇన్ అవసరం.'));
      }

      const targetBill = bills.find((b) => b.id === params.billId);
      if (!targetBill) {
        throw new Error(pickMsg('Bill not found.', 'బిల్ కనుగొనబడలేదు.'));
      }
      if (!isAdmin && targetBill.createdByUid !== actorUser.uid) {
        throw new Error(
          pickMsg('You can only request deletion for bills you created.', 'మీరు సృష్టించిన బిల్లులకు మాత్రమే తొలగింపు అభ్యర్థించగలరు.')
        );
      }
      if (targetBill.billStatus !== 'active') {
        throw new Error(pickMsg('Only active bills can be requested for deletion.', 'సక్రియ బిల్లులకు మాత్రమే తొలగింపు అభ్యర్థించగలరు.'));
      }

      const alreadyPending = approvalRequests.find(
        (r) => r.requestType === 'bill_delete' && r.billId === targetBill.id && r.status === 'pending'
      );
      if (alreadyPending) {
        throw new Error(
          pickMsg(
            'A delete approval request for this bill is already pending owner review.',
            'ఈ బిల్ తొలగింపు అభ్యర్థన ఇప్పటికే యజమాని ఆమోదం కోసం పెండింగ్‌లో ఉంది.'
          )
        );
      }

      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const cleanReason = (params.reason || '').trim().slice(0, 400);
      const reqId = generateSafeId('apr');
      const notifId = generateSafeId('notif');
      const audId = generateSafeId('aud');
      const nowDate = new Date();
      const requesterName = (userAccount.displayName || actorUser.email || 'Staff').slice(0, 120);

      const reqObj: ApprovalRequest = {
        id: reqId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        requestType: 'bill_delete',
        status: 'pending',
        requesterUid: effectiveUid,
        requesterName,
        requesterEmail: (userAccount.email || actorUser.email || '').slice(0, 160),
        billId: targetBill.id,
        billNumber: targetBill.billNumber.slice(0, 40),
        customerName: targetBill.customerName.slice(0, 160),
        grandTotal: Number(targetBill.grandTotal || 0),
        ...(cleanReason ? { reason: cleanReason } : {}),
        createdAt: nowDate,
        updatedAt: nowDate,
      };

      const notifObj: NotificationItem = {
        id: notifId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        title: `Bill Delete Request · ${targetBill.billNumber}`.slice(0, 160),
        message: `${requesterName} requested to delete ${targetBill.billNumber} (${targetBill.customerName}, ₹${Number(targetBill.grandTotal || 0).toFixed(2)}).${cleanReason ? ` Reason: ${cleanReason}` : ''}`.slice(0, 400),
        type: 'approval_request',
        relatedRecordType: 'approval_request',
        relatedRecordId: reqId,
        billNumber: targetBill.billNumber,
        amount: Number(targetBill.grandTotal || 0),
        customerName: targetBill.customerName,
        creatorName: requesterName,
        isRead: false,
        createdAt: nowDate,
      };

      const auditObj: AuditLog = {
        id: audId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        action: 'REQUEST_BILL_DELETE',
        entityType: 'bill',
        entityId: targetBill.id,
        summary: `${requesterName} requested owner approval to delete ${targetBill.billNumber}${cleanReason ? ` (${cleanReason})` : ''}`.slice(0, 400),
        actorUid: effectiveUid,
        actorEmail: actorUser.email || '',
        actorName: requesterName,
        createdAt: nowDate,
      };

      if (!navigator.onLine || !firebaseUid) {
        enqueueOfflineOp({
          opId: `delreq_${reqId}`,
          kind: 'request_bill_delete',
          businessId,
          createdAtMs: Date.now(),
          approvalRequest: reqObj,
          notification: notifObj,
          auditLog: auditObj,
        });
        setPendingSyncCount(pendingColsRef.current.size + getOfflineQueueCount(businessId));
        setApprovalRequests((prev) => {
          const next = [reqObj, ...prev];
          writeFastCollectionCache(businessId, 'approvalRequests', next);
          return next;
        });
        setNotifications((prev) => {
          const next = [notifObj, ...prev];
          writeFastCollectionCache(businessId, 'notifications', next);
          return next;
        });
        showNotice(
          'offline',
          pickMsg(
            `Delete request for ${targetBill.billNumber} queued offline · Will notify Owner when online`,
            `${targetBill.billNumber} తొలగింపు అభ్యర్థన ఆఫ్‌లైన్‌లో సేవ్ అయింది · నెట్ రాగానే యజమానికి వెళ్తుంది`
          ),
          4000
        );
        return reqId;
      }

      const batch = writeBatch(db);
      batch.set(doc(db, 'approvalRequests', reqId), {
        ...reqObj,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'notifications', notifId), {
        ...notifObj,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'auditLogs', audId), {
        ...auditObj,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return reqId;
    },
    [actorUser, userAccount, bills, isAdmin, approvalRequests, businessId, accessContext, firebaseUid, showNotice, pickMsg]
  );

  const requestStockUpdateApproval = useCallback(
    async (params: {
      productId: string;
      countedItems: number;
      mode: 'set' | 'add';
      countSummary?: string;
      reason?: string;
    }): Promise<string> => {
      if (!actorUser || !userAccount) {
        throw new Error(pickMsg('Sign in required to request stock update.', 'స్టాక్ మార్పు అభ్యర్థన కోసం సైన్ ఇన్ అవసరం.'));
      }

      const targetProd = products.find((p) => p.id === params.productId);
      if (!targetProd) {
        throw new Error(pickMsg('Selected product not found.', 'ఎంచుకున్న ఉత్పత్తి కనుగొనబడలేదు.'));
      }

      const safeCount = Math.max(0, Math.round(Number(params.countedItems) || 0));
      const currentStock = Number(targetProd.stock || 0);
      const proposedStock = params.mode === 'add' ? currentStock + safeCount : safeCount;

      const cleanSummary = (params.countSummary || '').trim().slice(0, 400);
      const cleanReason = (params.reason || '').trim().slice(0, 400);
      const reqId = generateSafeId('apr');
      const notifId = generateSafeId('notif');
      const audId = generateSafeId('aud');
      const nowDate = new Date();
      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const requesterName = (userAccount.displayName || actorUser.email || 'Staff').slice(0, 120);

      const reqObj: ApprovalRequest = {
        id: reqId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        requestType: 'stock_update',
        status: 'pending',
        requesterUid: effectiveUid,
        requesterName,
        requesterEmail: (userAccount.email || actorUser.email || '').slice(0, 160),
        productId: targetProd.id,
        productName: targetProd.name.slice(0, 160),
        productCode: (targetProd.productCode || '').slice(0, 40),
        currentStock,
        countedItems: safeCount,
        proposedStock,
        stockUpdateMode: params.mode,
        ...(cleanSummary ? { countSummary: cleanSummary } : {}),
        ...(cleanReason ? { reason: cleanReason } : {}),
        createdAt: nowDate,
        updatedAt: nowDate,
      };

      const modeDesc =
        params.mode === 'add'
          ? `add +${safeCount} (${currentStock} → ${proposedStock})`
          : `set stock to ${proposedStock} (was ${currentStock})`;

      const notifObj: NotificationItem = {
        id: notifId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        title: `Stock Update Request · ${targetProd.name}`.slice(0, 160),
        message: `${requesterName} counted ${safeCount} item(s) via scan/photo and asked to ${modeDesc}.${cleanReason ? ` Note: ${cleanReason}` : ''}`.slice(0, 400),
        type: 'approval_request',
        relatedRecordType: 'approval_request',
        relatedRecordId: reqId,
        amount: proposedStock,
        creatorName: requesterName,
        isRead: false,
        createdAt: nowDate,
      };

      const auditObj: AuditLog = {
        id: audId,
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
        action: 'REQUEST_STOCK_UPDATE',
        entityType: 'product',
        entityId: targetProd.id,
        summary: `${requesterName} requested owner approval to update stock of ${targetProd.name}: ${modeDesc}`.slice(0, 400),
        actorUid: effectiveUid,
        actorEmail: actorUser.email || '',
        actorName: requesterName,
        createdAt: nowDate,
      };

      if (!navigator.onLine || !firebaseUid) {
        enqueueOfflineOp({
          opId: `stkreq_${reqId}`,
          kind: 'request_stock_update',
          businessId,
          createdAtMs: Date.now(),
          approvalRequest: reqObj,
          notification: notifObj,
          auditLog: auditObj,
        });
        setPendingSyncCount(pendingColsRef.current.size + getOfflineQueueCount(businessId));
        setApprovalRequests((prev) => {
          const next = [reqObj, ...prev];
          writeFastCollectionCache(businessId, 'approvalRequests', next);
          return next;
        });
        setNotifications((prev) => {
          const next = [notifObj, ...prev];
          writeFastCollectionCache(businessId, 'notifications', next);
          return next;
        });
        showNotice(
          'offline',
          pickMsg(
            `Stock update request for ${targetProd.name} saved offline · Will notify Owner when online`,
            `${targetProd.name} స్టాక్ మార్పు అభ్యర్థన ఆఫ్‌లైన్‌లో సేవ్ అయింది · నెట్ రాగానే యజమానికి వెళ్తుంది`
          ),
          4000
        );
        return reqId;
      }

      const batch = writeBatch(db);
      batch.set(doc(db, 'approvalRequests', reqId), {
        ...reqObj,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'notifications', notifId), {
        ...notifObj,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'auditLogs', audId), {
        ...auditObj,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return reqId;
    },
    [actorUser, userAccount, products, businessId, accessContext, firebaseUid, showNotice, pickMsg]
  );

  const reviewApprovalRequest = useCallback(
    async (params: {
      requestId: string;
      decision: 'approved' | 'rejected';
      decisionNote?: string;
    }) => {
      if (!actorUser || !userAccount || !isAdmin) {
        throw new Error(pickMsg('Owner/Administrator permission required.', 'యజమాని/అడ్మిన్ అనుమతి అవసరం.'));
      }
      if (!navigator.onLine) {
        throw new Error(
          pickMsg(
            'Connect to the internet to approve or reject requests.',
            'అభ్యర్థనలను ఆమోదించడానికి లేదా తిరస్కరించడానికి ఇంటర్నెట్‌కు కనెక్ట్ చేయండి.'
          )
        );
      }

      const reqRef = doc(db, 'approvalRequests', params.requestId);
      const reqSnap = await getDoc(reqRef);
      if (!reqSnap.exists()) {
        throw new Error(pickMsg('Approval request not found.', 'ఆమోద అభ్యర్థన కనుగొనబడలేదు.'));
      }
      const req = reqSnap.data() as ApprovalRequest;
      if (req.status !== 'pending') {
        throw new Error(pickMsg('This request has already been processed.', 'ఈ అభ్యర్థన ఇప్పటికే ప్రాసెస్ చేయబడింది.'));
      }

      const reviewerName = (userAccount.displayName || actorUser.email || 'Owner').slice(0, 120);
      const cleanNote = (params.decisionNote || '').trim().slice(0, 400);
      const batch = writeBatch(db);

      if (params.decision === 'rejected') {
        batch.update(reqRef, {
          status: 'rejected',
          reviewedByUid: actorUser.uid,
          reviewedByName: reviewerName,
          reviewedAt: serverTimestamp(),
          ...(cleanNote ? { decisionNote: cleanNote } : {}),
          updatedAt: serverTimestamp(),
        });

        const notifId = generateSafeId('notif');
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          title:
            req.requestType === 'profile_update'
              ? 'Profile Update Rejected'
              : req.requestType === 'bill_delete'
              ? `Bill Delete Rejected · ${req.billNumber || ''}`.slice(0, 160)
              : req.requestType === 'stock_update'
              ? `Stock Update Rejected · ${req.productName || ''}`.slice(0, 160)
              : `Bill Edit Rejected · ${req.billNumber || ''}`.slice(0, 160),
          message:
            req.requestType === 'profile_update'
              ? `${reviewerName} declined profile update for ${req.requesterName}.${cleanNote ? ` Note: ${cleanNote}` : ''}`.slice(0, 400)
              : req.requestType === 'bill_delete'
              ? `${reviewerName} declined deletion of ${req.billNumber || 'bill'} (${req.requesterName}).${cleanNote ? ` Note: ${cleanNote}` : ''}`.slice(0, 400)
              : req.requestType === 'stock_update'
              ? `${reviewerName} declined stock update for ${req.productName || 'product'} (${req.requesterName}).${cleanNote ? ` Note: ${cleanNote}` : ''}`.slice(0, 400)
              : `${reviewerName} declined edit permission for ${req.billNumber || 'bill'} (${req.requesterName}).${cleanNote ? ` Note: ${cleanNote}` : ''}`.slice(0, 400),
          type: 'approval_decision',
          relatedRecordType: 'approval_request',
          relatedRecordId: req.id,
          ...(req.billNumber ? { billNumber: req.billNumber } : {}),
          creatorName: reviewerName,
          isRead: false,
          createdAt: serverTimestamp(),
        });

        const audId = generateSafeId('aud');
        batch.set(doc(db, 'auditLogs', audId), {
          id: audId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          action: 'REJECT_APPROVAL_REQUEST',
          entityType: 'approval_request',
          entityId: req.id,
          summary: `Rejected ${req.requestType} for ${req.requesterName}${req.billNumber ? ` (${req.billNumber})` : ''}`.slice(0, 400),
          actorUid: actorUser.uid,
          actorEmail: actorUser.email || '',
          actorName: reviewerName,
          createdAt: serverTimestamp(),
        });

        await batch.commit();
        return;
      }

      if (req.requestType === 'profile_update') {
        const userRef = doc(db, 'users', req.requesterUid);
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) {
          throw new Error(pickMsg('Staff user account not found.', 'సిబ్బంది ఖాతా కనుగొనబడలేదు.'));
        }
        const targetUser = userSnap.data() as UserAccount;
        const userPatch: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };

        if (req.proposedDisplayName !== undefined) {
          userPatch.displayName = req.proposedDisplayName;
        }
        if (req.proposedPhoneNumber !== undefined) {
          userPatch.phoneNumber = req.proposedPhoneNumber;
        }
        if (req.proposedPhotoDataUrl !== undefined) {
          userPatch.photoDataUrl = req.proposedPhotoDataUrl;
        }

        if (req.proposedUsername && req.proposedUsername !== targetUser.username) {
          const nextUsername = normalizeUsername(req.proposedUsername);
          const idxSnap = await getDoc(doc(db, 'usernameIndex', nextUsername));
          if (idxSnap.exists() && idxSnap.data().uid !== targetUser.uid && idxSnap.data().active !== false) {
            throw new Error(
              pickMsg(
                `Username "@${nextUsername}" is already taken.`,
                `యూజర్‌నేమ్ "@${nextUsername}" ఇప్పటికే వాడుకలో ఉంది.`
              )
            );
          }
          if (targetUser.username && targetUser.username !== nextUsername) {
            batch.delete(doc(db, 'usernameIndex', targetUser.username));
          }
          const authEmail = (targetUser.authEmail || targetUser.email).toLowerCase();
          batch.set(doc(db, 'usernameIndex', nextUsername), {
            username: nextUsername,
            authEmail,
            uid: targetUser.uid,
            businessId,
            active: targetUser.status === 'active',
            createdAt: idxSnap.exists() ? idxSnap.data().createdAt || serverTimestamp() : serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          userPatch.username = nextUsername;
          userPatch.authEmail = authEmail;
        }

        if (req.proposedEmail && req.proposedEmail !== targetUser.email.toLowerCase()) {
          const nextEmail = req.proposedEmail.trim().toLowerCase();
          userPatch.email = nextEmail;

          const bizRef = doc(db, 'businesses', businessId);
          const bizSnap = await getDoc(bizRef);
          const existingEmails: string[] = bizSnap.exists()
            ? ((bizSnap.data().authorizedEmails as string[]) || [])
            : [];
          batch.update(bizRef, {
            authorizedEmails: [...new Set([...existingEmails, nextEmail])].slice(0, 25),
            updatedAt: serverTimestamp(),
          });

          const inviteId = emailToInviteId(nextEmail);
          batch.set(doc(db, 'invites', inviteId), {
            id: inviteId,
            businessId,
            ownerUid: targetUser.ownerUid,
            authorizedUids: targetUser.authorizedUids,
            email: nextEmail,
            displayName: (req.proposedDisplayName || targetUser.displayName).slice(0, 120),
            role: targetUser.role,
            status: 'pending',
            canEditBills: Boolean(targetUser.canEditBills),
            canCancelBills: Boolean(targetUser.canCancelBills),
            canViewReports: Boolean(targetUser.canViewReports),
            canManageProducts: Boolean(targetUser.canManageProducts),
            ...(req.proposedPhoneNumber !== undefined
              ? { phoneNumber: req.proposedPhoneNumber }
              : targetUser.phoneNumber
              ? { phoneNumber: targetUser.phoneNumber }
              : {}),
            ...(req.proposedPhotoDataUrl !== undefined
              ? { photoDataUrl: req.proposedPhotoDataUrl }
              : targetUser.photoDataUrl
              ? { photoDataUrl: targetUser.photoDataUrl }
              : {}),
            ...(targetUser.mpinHash ? { mpinHash: targetUser.mpinHash } : {}),
            ...(targetUser.mpinSalt ? { mpinSalt: targetUser.mpinSalt } : {}),
            ...(targetUser.mpinEnabled !== undefined ? { mpinEnabled: Boolean(targetUser.mpinEnabled) } : {}),
            previousUid: targetUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        batch.update(userRef, userPatch);
        batch.update(reqRef, {
          status: 'approved',
          reviewedByUid: actorUser.uid,
          reviewedByName: reviewerName,
          reviewedAt: serverTimestamp(),
          ...(cleanNote ? { decisionNote: cleanNote } : {}),
          updatedAt: serverTimestamp(),
        });

        const notifId = generateSafeId('notif');
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          title: 'Profile Update Approved',
          message: `${reviewerName} approved profile changes for ${req.proposedDisplayName || req.requesterName}.`.slice(0, 400),
          type: 'approval_decision',
          relatedRecordType: 'approval_request',
          relatedRecordId: req.id,
          creatorName: reviewerName,
          isRead: false,
          createdAt: serverTimestamp(),
        });

        const audId = generateSafeId('aud');
        batch.set(doc(db, 'auditLogs', audId), {
          id: audId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          action: 'APPROVE_PROFILE_UPDATE',
          entityType: 'user',
          entityId: req.requesterUid,
          summary: `Approved profile update for ${req.requesterName}`.slice(0, 400),
          actorUid: actorUser.uid,
          actorEmail: actorUser.email || '',
          actorName: reviewerName,
          createdAt: serverTimestamp(),
        });

        await batch.commit();
        return;
      }

      if (req.requestType === 'bill_edit') {
        if (!req.billId) {
          throw new Error(pickMsg('Bill reference missing from request.', 'అభ్యర్థనలో బిల్ వివరాలు లేవు.'));
        }
        const billRef = doc(db, 'bills', req.billId);
        const billSnap = await getDoc(billRef);
        if (!billSnap.exists()) {
          throw new Error(pickMsg('Bill no longer exists.', 'బిల్ కనుగొనబడలేదు.'));
        }
        const billData = billSnap.data() as Bill;
        if (billData.billStatus !== 'active') {
          throw new Error(pickMsg('Only active bills can be approved for edit.', 'సక్రియ బిల్లులకు మాత్రమే సవరణ ఆమోదం ఇవ్వగలరు.'));
        }

        batch.update(billRef, {
          editApprovedForUid: req.requesterUid,
          editApprovalRequestId: req.id,
          editApprovedAt: serverTimestamp(),
          editApprovedByName: reviewerName,
          updatedAt: serverTimestamp(),
        });

        if (billData.publicToken) {
          const pubRef = doc(db, 'publicInvoices', billData.publicToken);
          const pubSnap = await getDoc(pubRef).catch(() => null);
          if (pubSnap && pubSnap.exists() && !(pubSnap.data() as { billId?: string }).billId) {
            batch.update(pubRef, {
              billId: billData.id,
              updatedAt: serverTimestamp(),
            });
          }
        }

        const effectiveUid = auth.currentUser?.uid || actorUser.uid;
        batch.update(reqRef, {
          status: 'approved',
          reviewedByUid: effectiveUid,
          reviewedByName: reviewerName,
          reviewedAt: serverTimestamp(),
          ...(cleanNote ? { decisionNote: cleanNote } : {}),
          updatedAt: serverTimestamp(),
        });

        const notifId = generateSafeId('notif');
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          title: `Bill Edit Approved · ${billData.billNumber}`.slice(0, 160),
          message: `${reviewerName} approved ${req.requesterName} to edit ${billData.billNumber}.`.slice(0, 400),
          type: 'approval_decision',
          relatedRecordType: 'bill',
          relatedRecordId: billData.id,
          billNumber: billData.billNumber.slice(0, 40),
          amount: Number(billData.grandTotal || 0),
          customerName: billData.customerName.slice(0, 160),
          creatorName: reviewerName,
          isRead: false,
          createdAt: serverTimestamp(),
        });

        const audId = generateSafeId('aud');
        batch.set(doc(db, 'auditLogs', audId), {
          id: audId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          action: 'APPROVE_BILL_EDIT',
          entityType: 'bill',
          entityId: billData.id,
          summary: `Approved ${req.requesterName} to edit ${billData.billNumber}`.slice(0, 400),
          actorUid: effectiveUid,
          actorEmail: (actorUser.email || '').slice(0, 160),
          actorName: reviewerName,
          createdAt: serverTimestamp(),
        });

        await batch.commit();
        return;
      }

      if (req.requestType === 'bill_delete') {
        if (!req.billId) {
          throw new Error(pickMsg('Bill reference missing from request.', 'అభ్యర్థనలో బిల్ వివరాలు లేవు.'));
        }
        const billRef = doc(db, 'bills', req.billId);
        const billSnap = await getDoc(billRef);
        const billData = billSnap.exists() ? (billSnap.data() as Bill) : null;
        const effectiveUid = auth.currentUser?.uid || actorUser.uid;
        const nowMs = Date.now();
        const expiresAtMs = nowMs + TEN_DAYS_MS;

        const billDeletePatch: Record<string, unknown> | null =
          billData && !billData.isDeleted
            ? {
                isDeleted: true,
                deletedAt: serverTimestamp(),
                deletedAtMs: nowMs,
                deleteExpiresAtMs: expiresAtMs,
                deletedByUid: effectiveUid,
                deletedByName: reviewerName,
                billStatus: 'cancelled',
                paymentStatus: 'cancelled',
                publicLinkRevoked: true,
                notes: `${billData.notes ? billData.notes + ' | ' : ''}Deleted on owner approval (${req.requesterName})${req.reason ? ': ' + req.reason : ''}`.slice(0, 400),
                updatedAt: serverTimestamp(),
              }
            : null;

        // Owner approving a bill_delete request IMMEDIATELY deletes the bill, restores stock, and revokes links
        if (billDeletePatch) {
          batch.update(billRef, billDeletePatch);
        }

        const reqApprovePatch = {
          status: 'approved',
          reviewedByUid: effectiveUid,
          reviewedByName: reviewerName,
          reviewedAt: serverTimestamp(),
          ...(cleanNote ? { decisionNote: cleanNote } : {}),
          updatedAt: serverTimestamp(),
        };
        batch.update(reqRef, reqApprovePatch);

        const notifId = generateSafeId('notif');
        const notifData = {
          id: notifId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          title: `Bill Deleted (Approved) · ${billData?.billNumber || req.billNumber || ''}`.slice(0, 160),
          message: `${reviewerName} approved deletion request from ${req.requesterName} and directly deleted ${billData?.billNumber || req.billNumber || 'bill'}.`.slice(0, 400),
          type: 'approval_decision',
          relatedRecordType: 'bill',
          relatedRecordId: req.billId,
          ...(billData?.billNumber || req.billNumber ? { billNumber: (billData?.billNumber || req.billNumber || '').slice(0, 40) } : {}),
          amount: Number(billData?.grandTotal ?? req.grandTotal ?? 0),
          customerName: (billData?.customerName || req.customerName || '').slice(0, 160),
          creatorName: reviewerName,
          isRead: false,
          createdAt: serverTimestamp(),
        };
        batch.set(doc(db, 'notifications', notifId), notifData);

        const audId = generateSafeId('aud');
        const auditData = {
          id: audId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          action: 'APPROVE_AND_DELETE_BILL',
          entityType: 'bill',
          entityId: req.billId,
          summary: `Owner approved ${req.requesterName}'s delete request and directly deleted ${billData?.billNumber || req.billNumber || req.billId}`.slice(0, 400),
          actorUid: effectiveUid,
          actorEmail: (actorUser.email || '').slice(0, 160),
          actorName: reviewerName,
          createdAt: serverTimestamp(),
        };
        batch.set(doc(db, 'auditLogs', audId), auditData);

        try {
          await batch.commit();
        } catch (err) {
          const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
          if (errMsg.includes('permission')) {
            if (billDeletePatch) {
              await updateDoc(billRef, billDeletePatch);
            }
            await updateDoc(reqRef, reqApprovePatch);
            await setDoc(doc(db, 'notifications', notifId), notifData).catch(() => {});
            await setDoc(doc(db, 'auditLogs', audId), auditData).catch(() => {});
          } else {
            throw err;
          }
        }

        // Secondary linked updates: revoke invoice/public link, restore stock & customer balance cleanly
        if (billData && !billData.isDeleted) {
          const inv = invoices.find((i) => i.billId === billData.id);
          if (inv) {
            await updateDoc(doc(db, 'invoices', inv.id), {
              revoked: true,
              paymentStatus: 'cancelled',
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
          if (billData.publicToken) {
            await updateDoc(doc(db, 'publicInvoices', billData.publicToken), {
              revoked: true,
              paymentStatus: 'cancelled',
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
          if (billData.customerId) {
            const custRef = doc(db, 'customers', billData.customerId);
            const custSnap = await getDoc(custRef).catch(() => null);
            if (custSnap && custSnap.exists()) {
              const cData = custSnap.data() as Customer;
              await updateDoc(custRef, {
                totalPurchases: Math.max(0, Math.round(((cData.totalPurchases || 0) - Number(billData.grandTotal || 0)) * 100) / 100),
                outstandingBalance: Math.max(0, Math.round(((cData.outstandingBalance || 0) - Number(billData.pendingBalance || 0)) * 100) / 100),
                billCount: Math.max(0, Math.trunc(Number(cData.billCount || 1)) - 1),
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            }
          }
          const itemsForBill = billItems.filter((bi) => bi.billId === billData.id);
          for (const bi of itemsForBill) {
            const prod = products.find((p) => p.id === bi.productId);
            if (prod) {
              const prevStock = Number(prod.stock || 0);
              const nextStock = prevStock + Number(bi.quantity || 0);
              const restockBatch = writeBatch(db);
              restockBatch.update(doc(db, 'products', bi.productId), {
                stock: increment(bi.quantity),
                updatedAt: serverTimestamp(),
              });
              const itxId = generateSafeId('itx');
              restockBatch.set(doc(db, 'inventoryTransactions', itxId), {
                id: itxId,
                businessId,
                ownerUid: accessContext.ownerUid,
                authorizedUids: accessContext.authorizedUids,
                authorizedEmails: accessContext.authorizedEmails,
                productId: bi.productId,
                productName: bi.productName,
                type: 'return',
                quantityChange: bi.quantity,
                previousStock: prevStock,
                newStock: nextStock,
                billId: billData.id,
                billNumber: billData.billNumber,
                note: `Restocked from approved deletion of ${billData.billNumber}`.slice(0, 300),
                createdByUid: actorUser.uid,
                createdAt: serverTimestamp(),
              });
              await restockBatch.commit().catch(() => {});
            }
          }
        }
        return;
      }

      if (req.requestType === 'stock_update') {
        if (!req.productId) {
          throw new Error(pickMsg('Product reference missing from request.', 'అభ్యర్థనలో ఉత్పత్తి వివరాలు లేవు.'));
        }
        const prodRef = doc(db, 'products', req.productId);
        const prodSnap = await getDoc(prodRef);
        if (!prodSnap.exists()) {
          throw new Error(pickMsg('Product no longer exists.', 'ఉత్పత్తి కనుగొనబడలేదు.'));
        }
        const prodData = prodSnap.data() as Product;
        const prevStock = Number(prodData.stock || 0);
        const counted = Math.max(0, Math.round(Number(req.countedItems ?? req.proposedStock ?? 0)));
        const nextStock =
          req.stockUpdateMode === 'add'
            ? prevStock + counted
            : Math.max(0, Math.round(Number(req.proposedStock ?? counted)));
        const qtyChange = nextStock - prevStock;
        const effectiveUid = auth.currentUser?.uid || actorUser.uid;

        batch.update(prodRef, {
          stock: nextStock,
          updatedAt: serverTimestamp(),
        });

        const txId = generateSafeId('itx');
        batch.set(doc(db, 'inventoryTransactions', txId), {
          id: txId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          productId: prodData.id,
          productName: prodData.name.slice(0, 160),
          type: req.stockUpdateMode === 'add' ? 'restock' : 'adjustment',
          quantityChange: qtyChange,
          previousStock: prevStock,
          newStock: nextStock,
          note: `AI Photo Count approved (${req.requesterName}: ${prevStock} → ${nextStock})${req.reason ? ' · ' + req.reason : ''}`.slice(0, 300),
          createdByUid: effectiveUid,
          createdAt: serverTimestamp(),
        });

        batch.update(reqRef, {
          status: 'approved',
          reviewedByUid: effectiveUid,
          reviewedByName: reviewerName,
          reviewedAt: serverTimestamp(),
          ...(cleanNote ? { decisionNote: cleanNote } : {}),
          updatedAt: serverTimestamp(),
        });

        const notifId = generateSafeId('notif');
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          title: `Stock Updated (Approved) · ${prodData.name}`.slice(0, 160),
          message: `${reviewerName} approved ${req.requesterName}'s count (${counted}) and updated ${prodData.name} stock: ${prevStock} → ${nextStock}.`.slice(0, 400),
          type: 'approval_decision',
          relatedRecordType: 'product',
          relatedRecordId: prodData.id,
          amount: nextStock,
          creatorName: reviewerName,
          isRead: false,
          createdAt: serverTimestamp(),
        });

        const audId = generateSafeId('aud');
        batch.set(doc(db, 'auditLogs', audId), {
          id: audId,
          businessId,
          ownerUid: accessContext.ownerUid,
          authorizedUids: accessContext.authorizedUids,
          authorizedEmails: accessContext.authorizedEmails,
          action: 'APPROVE_STOCK_UPDATE',
          entityType: 'product',
          entityId: prodData.id,
          summary: `Owner approved ${req.requesterName}'s stock count for ${prodData.name} (${prevStock} → ${nextStock})`.slice(0, 400),
          actorUid: effectiveUid,
          actorEmail: actorUser.email || '',
          actorName: reviewerName,
          createdAt: serverTimestamp(),
        });

        await batch.commit();
        return;
      }
    },
    [actorUser, userAccount, isAdmin, businessId, accessContext, invoices, billItems, products, pickMsg]
  );

  const restoreCloudBackupArchive = useCallback(
    async (archive: TransactionBackupArchive): Promise<RestoreBackupSummary> => {
      if (!actorUser || !isAdmin) {
        throw new Error(
          pickMsg(
            'Only the Business Owner / Admin can restore cloud backups.',
            'వ్యాపార యజమాని / అడ్మిన్ మాత్రమే క్లౌడ్ బ్యాకప్ పునరుద్ధరించగలరు.'
          )
        );
      }

      const effectiveUid = auth.currentUser?.uid || actorUser.uid;
      const actorName = (
        userAccount?.displayName ||
        actorUser.email ||
        'Owner'
      ).slice(0, 120);

      const safeId = (raw: unknown, prefix: string): string => {
        const cleaned = String(raw || '')
          .trim()
          .replace(/[^A-Za-z0-9_-]/g, '')
          .slice(0, 120);
        return cleaned.length >= 1 ? cleaned : generateSafeId(prefix);
      };

      const safeStr = (raw: unknown, maxLen: number, fallback = ''): string => {
        const s = typeof raw === 'string' ? raw.trim() : raw === null || raw === undefined ? '' : String(raw).trim();
        return (s || fallback).slice(0, maxLen);
      };

      const safeNum = (raw: unknown, min = 0, max = Number.MAX_SAFE_INTEGER, fallback = 0): number => {
        const n = Number(raw);
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
      };

      const safeYmd = (raw: unknown): string => {
        const s = typeof raw === 'string' ? raw.trim() : '';
        return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : getTodayLocalYmd();
      };

      const restored: BackupCollectionCounts = {
        categories: 0,
        products: 0,
        customers: 0,
        bills: 0,
        billItems: 0,
        payments: 0,
        labourWorks: 0,
        shopEntries: 0,
      };
      const skipped: BackupCollectionCounts = {
        categories: 0,
        products: 0,
        customers: 0,
        bills: 0,
        billItems: 0,
        payments: 0,
        labourWorks: 0,
        shopEntries: 0,
      };
      const warnings: string[] = [];

      const baseAccess = {
        businessId,
        ownerUid: accessContext.ownerUid,
        authorizedUids: accessContext.authorizedUids,
        authorizedEmails: accessContext.authorizedEmails,
      };

      const writeDocsInChunks = async (
        colName: string,
        countKey: keyof BackupCollectionCounts,
        entries: Array<{ id: string; data: Record<string, unknown> }>
      ): Promise<Set<string>> => {
        const writtenIds = new Set<string>();
        const CHUNK_SIZE = 350;
        for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
          const chunk = entries.slice(i, i + CHUNK_SIZE);
          try {
            const batch = writeBatch(db);
            for (const entry of chunk) {
              batch.set(doc(db, colName, entry.id), entry.data);
            }
            await commitWithOfflineSupport(batch.commit());
            for (const entry of chunk) {
              writtenIds.add(entry.id);
              restored[countKey] += 1;
            }
          } catch {
            // Batched conflict check (30 IDs per query) eliminates N+1 sequential getDoc reads on restore
            const existingInChunk = new Set<string>();
            const idSlices: string[][] = [];
            for (let s = 0; s < chunk.length; s += 30) {
              idSlices.push(chunk.slice(s, s + 30).map((e) => e.id));
            }
            await Promise.all(
              idSlices.map(async (ids) => {
                try {
                  const snap = await getDocs(
                    query(collection(db, colName), where('businessId', '==', businessId), where(documentId(), 'in', ids))
                  );
                  snap.forEach((d) => existingInChunk.add(d.id));
                } catch {
                  const hits = await Promise.all(
                    ids.map((id) => getDoc(doc(db, colName, id)).then((d) => (d.exists() ? id : null)).catch(() => null))
                  );
                  hits.forEach((id) => {
                    if (id) existingInChunk.add(id);
                  });
                }
              })
            );

            const toInsert = chunk.filter((entry) => {
              if (existingInChunk.has(entry.id)) {
                skipped[countKey] += 1;
                writtenIds.add(entry.id);
                return false;
              }
              return true;
            });

            if (toInsert.length > 0) {
              try {
                const retryBatch = writeBatch(db);
                for (const entry of toInsert) {
                  retryBatch.set(doc(db, colName, entry.id), entry.data);
                }
                await commitWithOfflineSupport(retryBatch.commit());
                for (const entry of toInsert) {
                  writtenIds.add(entry.id);
                  restored[countKey] += 1;
                }
              } catch {
                await Promise.all(
                  toInsert.map(async (entry) => {
                    try {
                      await setDoc(doc(db, colName, entry.id), entry.data);
                      writtenIds.add(entry.id);
                      restored[countKey] += 1;
                    } catch (docErr) {
                      skipped[countKey] += 1;
                      if (warnings.length < 6) {
                        warnings.push(
                          `${colName}/${entry.id}: ${docErr instanceof Error ? docErr.message : 'Skipped'}`
                        );
                      }
                    }
                  })
                );
              }
            }
          }
        }
        return writtenIds;
      };

      // 1. Categories
      const existingCategoryIds = new Set(categories.map((c) => c.id));
      const catQueue: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const raw of archive.categories || []) {
        const id = safeId(raw.id, 'cat');
        if (existingCategoryIds.has(id)) {
          skipped.categories += 1;
          continue;
        }
        const name = safeStr(raw.name, 120);
        if (!name) {
          skipped.categories += 1;
          continue;
        }
        const nameTe = safeStr(raw.nameTe, 120);
        catQueue.push({
          id,
          data: {
            id,
            ...baseAccess,
            name,
            ...(nameTe ? { nameTe } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        existingCategoryIds.add(id);
      }
      await writeDocsInChunks('categories', 'categories', catQueue);

      // 2. Products
      const existingProductIds = new Set([
        ...products.map((p) => p.id),
        ...removedProducts.map((p) => p.id),
      ]);
      const prodQueue: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const raw of archive.products || []) {
        const id = safeId(raw.id, 'prod');
        if (existingProductIds.has(id)) {
          skipped.products += 1;
          continue;
        }
        const name = safeStr(raw.name, 160);
        if (!name) {
          skipped.products += 1;
          continue;
        }
        const productCode = safeStr(raw.productCode, 40, `PRD-${id.slice(-6).toUpperCase()}`);
        const category = safeStr(raw.category, 120, 'General');
        const nameTe = safeStr(raw.nameTe, 160);
        const barcode = safeStr(raw.barcode, 80);
        const unit = safeStr(raw.unit, 40);
        const variantsSummary = safeStr(raw.variantsSummary, 1000);
        const imageUrl = safeStr(raw.imageUrl, 350000);
        const description = safeStr(raw.description, 600);
        prodQueue.push({
          id,
          data: {
            id,
            ...baseAccess,
            productCode,
            name,
            ...(nameTe ? { nameTe } : {}),
            category,
            ...(barcode ? { barcode } : {}),
            purchasePrice: safeNum(raw.purchasePrice, 0),
            sellingPrice: safeNum(raw.sellingPrice, 0),
            stock: safeNum(raw.stock, -100000),
            lowStockThreshold: safeNum(raw.lowStockThreshold, 0, 1000000, 5),
            taxRate: safeNum(raw.taxRate, 0, 100, 0),
            ...(unit ? { unit } : {}),
            ...(variantsSummary ? { variantsSummary } : {}),
            ...(imageUrl ? { imageUrl } : {}),
            ...(description ? { description } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        existingProductIds.add(id);
      }
      await writeDocsInChunks('products', 'products', prodQueue);

      // 3. Customers
      const existingCustomerIds = new Set(customers.map((c) => c.id));
      const custQueue: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const raw of archive.customers || []) {
        const id = safeId(raw.id, 'cust');
        if (existingCustomerIds.has(id)) {
          skipped.customers += 1;
          continue;
        }
        const name = safeStr(raw.name, 160);
        if (!name) {
          skipped.customers += 1;
          continue;
        }
        const mobile = safeStr(raw.mobile, 30);
        const email = safeStr(raw.email, 160);
        const address = safeStr(raw.address, 400);
        custQueue.push({
          id,
          data: {
            id,
            ...baseAccess,
            name,
            ...(mobile ? { mobile } : {}),
            ...(email ? { email } : {}),
            ...(address ? { address } : {}),
            totalPurchases: safeNum(raw.totalPurchases, 0),
            outstandingBalance: safeNum(raw.outstandingBalance, 0),
            billCount: Math.max(0, Math.round(safeNum(raw.billCount, 0))),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        existingCustomerIds.add(id);
      }
      await writeDocsInChunks('customers', 'customers', custQueue);

      // 4. Bills (must be written BEFORE billItems & payments so Firestore exists() rules pass)
      const existingBillIds = new Set([
        ...bills.map((b) => b.id),
        ...removedBills.map((b) => b.id),
      ]);
      const validBillIdsForChildren = new Set(existingBillIds);
      const billQueue: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const raw of archive.bills || []) {
        const id = safeId(raw.id, 'bill');
        if (existingBillIds.has(id)) {
          skipped.bills += 1;
          continue;
        }
        const billNumber = safeStr(raw.billNumber, 40, `SLP-${id.slice(-6).toUpperCase()}`);
        const customerName = safeStr(raw.customerName, 160, 'Walk-in Customer');
        const gstTypeRaw = safeStr(raw.gstType, 20, 'NONE');
        const gstType =
          gstTypeRaw === 'CGST_SGST' || gstTypeRaw === 'IGST' ? gstTypeRaw : 'NONE';
        const pmRaw = safeStr(raw.paymentMethod, 30, 'Cash');
        const paymentMethod = (
          ['Cash', 'UPI', 'Bank Transfer', 'Other', 'Unpaid'].includes(pmRaw) ? pmRaw : 'Cash'
        ) as PaymentMethod;
        const psRaw = safeStr(raw.paymentStatus, 20, 'paid');
        const paymentStatus = ['paid', 'partial', 'pending', 'cancelled', 'refunded'].includes(psRaw)
          ? psRaw
          : 'paid';
        const bsRaw = safeStr(raw.billStatus, 20, 'active');
        const billStatus = ['active', 'cancelled', 'refunded'].includes(bsRaw) ? bsRaw : 'active';
        const rawToken = safeStr(raw.publicToken, 128);
        const publicToken =
          rawToken.length >= 16 && /^[A-Za-z0-9_-]+$/.test(rawToken)
            ? rawToken
            : generateSecureToken();
        const customerId = safeStr(raw.customerId, 128);
        const customerMobile = safeStr(raw.customerMobile, 30);
        const customerAddress = safeStr(raw.customerAddress, 400);
        const itemsSummary = safeStr(raw.itemsSummary, 1500);
        const verificationBarcode = safeStr(raw.verificationBarcode, 64);
        const notes = safeStr(raw.notes, 600);

        billQueue.push({
          id,
          data: {
            id,
            ...baseAccess,
            billNumber,
            ...(customerId ? { customerId } : {}),
            customerName,
            ...(customerMobile ? { customerMobile } : {}),
            ...(customerAddress ? { customerAddress } : {}),
            ...(itemsSummary ? { itemsSummary } : {}),
            itemCount: safeNum(raw.itemCount, 0),
            subtotal: safeNum(raw.subtotal, 0),
            discountAmount: safeNum(raw.discountAmount, 0),
            taxableAmount: safeNum(raw.taxableAmount, 0),
            gstType,
            cgstAmount: safeNum(raw.cgstAmount, 0),
            sgstAmount: safeNum(raw.sgstAmount, 0),
            igstAmount: safeNum(raw.igstAmount, 0),
            totalTax: safeNum(raw.totalTax, 0),
            labourCharge: safeNum(raw.labourCharge, 0),
            labourRatePerPiece: safeNum(raw.labourRatePerPiece, 0),
            autoCharge: safeNum(raw.autoCharge, 0),
            grandTotal: safeNum(raw.grandTotal, 0),
            amountPaid: safeNum(raw.amountPaid, 0),
            pendingBalance: safeNum(raw.pendingBalance, 0),
            paymentMethod,
            paymentStatus,
            billStatus,
            publicToken,
            publicLinkRevoked: Boolean(raw.publicLinkRevoked),
            ...(verificationBarcode ? { verificationBarcode } : {}),
            createdByUid: effectiveUid,
            createdByName: safeStr(raw.createdByName, 120, actorName),
            ...(notes ? { notes } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        existingBillIds.add(id);
      }
      const writtenBillIds = await writeDocsInChunks('bills', 'bills', billQueue);
      writtenBillIds.forEach((bid) => validBillIdsForChildren.add(bid));

      // 5. Bill Items
      const existingBillItemIds = new Set(billItems.map((bi) => bi.id));
      const itemQueue: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const raw of archive.billItems || []) {
        const id = safeId(raw.id, 'bitem');
        const billId = safeStr(raw.billId, 128).replace(/[^A-Za-z0-9_-]/g, '');
        if (existingBillItemIds.has(id) || !billId || !validBillIdsForChildren.has(billId)) {
          skipped.billItems += 1;
          continue;
        }
        const productName = safeStr(raw.productName, 160, 'Restored Item');
        const productId = safeId(raw.productId, 'prod');
        const quantity = safeNum(raw.quantity, 0.01, Number.MAX_SAFE_INTEGER, 1);
        const productCode = safeStr(raw.productCode, 40);
        const variantLabel = safeStr(raw.variantLabel, 80);
        const barcode = safeStr(raw.barcode, 80);
        const imageUrl = safeStr(raw.imageUrl, 2000);
        itemQueue.push({
          id,
          data: {
            id,
            billId,
            ...baseAccess,
            productId,
            ...(productCode ? { productCode } : {}),
            productName,
            ...(variantLabel ? { variantLabel } : {}),
            ...(barcode ? { barcode } : {}),
            ...(imageUrl ? { imageUrl } : {}),
            quantity,
            unitPrice: safeNum(raw.unitPrice, 0),
            discount: safeNum(raw.discount, 0),
            taxRate: safeNum(raw.taxRate, 0, 100),
            taxAmount: safeNum(raw.taxAmount, 0),
            lineTotal: safeNum(raw.lineTotal, 0),
            createdAt: serverTimestamp(),
          },
        });
        existingBillItemIds.add(id);
      }
      await writeDocsInChunks('billItems', 'billItems', itemQueue);

      // 6. Payments
      const existingPaymentIds = new Set(payments.map((p) => p.id));
      const payQueue: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const raw of archive.payments || []) {
        const id = safeId(raw.id, 'pay');
        const billId = safeStr(raw.billId, 128).replace(/[^A-Za-z0-9_-]/g, '');
        const amount = safeNum(raw.amount, 0);
        if (
          existingPaymentIds.has(id) ||
          !billId ||
          !validBillIdsForChildren.has(billId) ||
          amount <= 0
        ) {
          skipped.payments += 1;
          continue;
        }
        const methodRaw = safeStr(raw.method, 30, 'Cash');
        const method = ['Cash', 'UPI', 'Bank Transfer', 'Other'].includes(methodRaw)
          ? methodRaw
          : 'Cash';
        const statusRaw = safeStr(raw.status, 20, 'completed');
        const status = ['completed', 'pending', 'refunded'].includes(statusRaw)
          ? statusRaw
          : 'completed';
        const typeRaw = safeStr(raw.type, 20, 'payment');
        const type = typeRaw === 'refund' ? 'refund' : 'payment';
        const customerId = safeStr(raw.customerId, 128);
        const referenceId = safeStr(raw.referenceId, 120);
        const notes = safeStr(raw.notes, 300);
        payQueue.push({
          id,
          data: {
            id,
            ...baseAccess,
            billId,
            billNumber: safeStr(raw.billNumber, 40, 'RESTORED'),
            ...(customerId ? { customerId } : {}),
            customerName: safeStr(raw.customerName, 160, 'Walk-in Customer'),
            amount,
            method,
            ...(referenceId ? { referenceId } : {}),
            status,
            type,
            recordedByUid: effectiveUid,
            recordedByName: safeStr(raw.recordedByName, 120, actorName),
            ...(notes ? { notes } : {}),
            createdAt: serverTimestamp(),
          },
        });
        existingPaymentIds.add(id);
      }
      await writeDocsInChunks('payments', 'payments', payQueue);

      // 7. Labour Works
      const existingLabourIds = new Set(labourWorks.map((w) => w.id));
      const labourQueue: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const raw of archive.labourWorks || []) {
        const id = safeId(raw.id, 'lbr');
        if (existingLabourIds.has(id)) {
          skipped.labourWorks += 1;
          continue;
        }
        const workerName = safeStr(raw.workerName, 160);
        const workDone = safeStr(raw.workDone, 300);
        if (!workerName || !workDone) {
          skipped.labourWorks += 1;
          continue;
        }
        const pmRaw = safeStr(raw.paymentMethod, 30, 'Cash');
        const paymentMethod = ['Cash', 'UPI', 'Bank Transfer', 'Unpaid'].includes(pmRaw)
          ? pmRaw
          : 'Cash';
        const note = safeStr(raw.note, 500);
        labourQueue.push({
          id,
          data: {
            id,
            ...baseAccess,
            workerName,
            workDone,
            workDate: safeYmd(raw.workDate),
            wageAmount: safeNum(raw.wageAmount, 0),
            paymentMethod,
            ...(note ? { note } : {}),
            recordedByUid: effectiveUid,
            recordedByName: safeStr(raw.recordedByName, 120, actorName),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        existingLabourIds.add(id);
      }
      await writeDocsInChunks('labourWorks', 'labourWorks', labourQueue);

      // 8. Shop Income / Expense Entries
      const existingEntryIds = new Set(shopEntries.map((e) => e.id));
      const entryQueue: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const raw of archive.shopEntries || []) {
        const id = safeId(raw.id, 'cash');
        const amount = safeNum(raw.amount, 0);
        const title = safeStr(raw.title, 160);
        if (existingEntryIds.has(id) || !title || amount <= 0) {
          skipped.shopEntries += 1;
          continue;
        }
        const type = raw.type === 'income' ? 'income' : 'expense';
        const pmRaw = safeStr(raw.paymentMethod, 30, 'Cash');
        const paymentMethod = ['Cash', 'UPI', 'Bank Transfer', 'Other'].includes(pmRaw)
          ? pmRaw
          : 'Cash';
        const category = safeStr(raw.category, 80);
        const note = safeStr(raw.note, 500);
        entryQueue.push({
          id,
          data: {
            id,
            ...baseAccess,
            entryDate: safeYmd(raw.entryDate),
            type,
            title,
            ...(category ? { category } : {}),
            amount,
            paymentMethod,
            ...(note ? { note } : {}),
            recordedByUid: effectiveUid,
            recordedByName: safeStr(raw.recordedByName, 120, actorName),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        existingEntryIds.add(id);
      }
      await writeDocsInChunks('shopEntries', 'shopEntries', entryQueue);

      const totalRestored =
        restored.categories +
        restored.products +
        restored.customers +
        restored.bills +
        restored.billItems +
        restored.payments +
        restored.labourWorks +
        restored.shopEntries;

      const totalSkipped =
        skipped.categories +
        skipped.products +
        skipped.customers +
        skipped.bills +
        skipped.billItems +
        skipped.payments +
        skipped.labourWorks +
        skipped.shopEntries;

      // Record an audit log entry for cloud restore accountability
      try {
        const audId = generateSafeId('aud');
        await setDoc(doc(db, 'auditLogs', audId), {
          id: audId,
          ...baseAccess,
          action: 'RESTORE_CLOUD_BACKUP',
          entityType: 'backup',
          entityId: safeId(archive.backupDate || 'backup', 'bkp'),
          summary: `Restored ${totalRestored} records (${restored.bills} bills, ${restored.payments} payments, ${restored.labourWorks} labour, ${restored.shopEntries} cashbook) from ${archive.scope} backup (${archive.backupDate}); skipped ${totalSkipped} existing.`.slice(
            0,
            400
          ),
          actorUid: effectiveUid,
          actorEmail: (actorUser.email || '').slice(0, 160),
          actorName,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking audit log write
      }

      return {
        restored,
        skipped,
        totalRestored,
        totalSkipped,
        warnings,
      };
    },
    [
      actorUser,
      userAccount,
      isAdmin,
      businessId,
      accessContext,
      categories,
      products,
      removedProducts,
      customers,
      bills,
      removedBills,
      billItems,
      payments,
      labourWorks,
      shopEntries,
      pickMsg,
    ]
  );

  return (
    <BillingDataContext.Provider
      value={{
        business,
        businessSettings,
        upiSetting,
        users,
        invites,
        devices,
        categories,
        products,
        removedProducts,
        customers,
        bills,
        removedBills,
        billItems,
        payments,
        invoices,
        inventoryTransactions,
        notifications,
        messageLogs,
        auditLogs,
        labourWorks,
        shopEntries,
        approvalRequests,
        syncState,
        pendingSyncCount,
        cloudNotice,
        dismissCloudNotice,
        lastSyncedAt,
        loadingData,
        createBillAtomic,
        editBillAtomic,
        recordPaymentAtomic,
        cancelBillAtomic,
        softDeleteBillAtomic,
        softDeleteBillsBulkAtomic,
        restoreDeletedBillAtomic,
        permanentlyDeleteBillAtomic,
        recordRefundAtomic,
        updateBillNotes,
        togglePublicInvoiceRevoke,
        saveProduct,
        deleteProduct,
        restoreDeletedProduct,
        permanentlyDeleteProduct,
        adjustStockAtomic,
        addItemSizeStockAtomic,
        saveCategory,
        saveCustomer,
        saveLabourWork,
        deleteLabourWork,
        saveShopEntry,
        deleteShopEntry,
        saveBusinessProfile,
        saveBusinessSettings,
        saveUpiSettings,
        markNotificationRead,
        markAllNotificationsRead,
        deleteNotification,
        clearReadNotifications,
        logMessageDispatch,
        inviteStaffMember,
        createStaffAccountWithPassword,
        adminUpdateUserCredentials,
        updateUserAccess,
        revokeInvite,
        setDeviceStatus,
        submitProfileUpdateRequest,
        requestBillEditApproval,
        requestBillDeleteApproval,
        requestStockUpdateApproval,
        reviewApprovalRequest,
        restoreCloudBackupArchive,
      }}
    >
      {children}
    </BillingDataContext.Provider>
  );
};

export function useBillingData() {
  const ctx = useContext(BillingDataContext);
  if (!ctx) throw new Error('useBillingData must be used inside BillingDataProvider');
  return ctx;
}
