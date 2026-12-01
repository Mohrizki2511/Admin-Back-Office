import type {
  BoolString,
  Customer,
  Expense,
  PaymentMethod,
  PosUser,
  Product,
  ProductUnitOption,
  Shift,
  StockLog,
  StoreSettings,
  Supplier,
  SupplierDebtPayment,
  SupplierInvoice,
  SupplierInvoiceItem,
  SupplierReturn,
  SupplierReturnItem,
  Transaction,
  TransactionItem,
  WholesaleTier,
} from '../types/pos';
import { nowJakartaCompact, todayJakartaKey, toComparableDateKey } from './time';

export function toNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : fallback;
  }
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/,/g, '');
    if (!cleaned) return fallback;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function toBoolFlag(val: unknown, fallback = false): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') {
    const upper = val.trim().toUpperCase();
    if (upper === 'TRUE' || upper === '1' || upper === 'YES') return true;
    if (upper === 'FALSE' || upper === '0' || upper === 'NO') return false;
  }
  return fallback;
}

export function fromBoolFlag(val: boolean): BoolString {
  return val ? 'TRUE' : 'FALSE';
}

export function parseJsonArray<T>(val: unknown): T[] {
  if (Array.isArray(val)) return val as T[];
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function parseItemsJson(val: unknown): TransactionItem[] {
  return parseJsonArray<Record<string, unknown>>(val).map((item) => {
    const qty = toNumber(item.qty, 0);
    const price = toNumber(item.price, 0);
    const costPrice = toNumber(item.costPrice, 0);
    const subtotal = toNumber(item.subtotal, qty * price);
    const conversionFactor = Math.max(1, Math.floor(toNumber(item.conversionFactor, 1)));
    const baseQty = toNumber(item.baseQty, 0);
    return {
      productId: String(item.productId ?? ''),
      sku: String(item.sku ?? ''),
      productName: String(item.productName ?? 'Produk'),
      unit: String(item.unit ?? 'pcs'),
      qty,
      price,
      costPrice,
      subtotal,
      conversionFactor,
      baseQty,
    };
  });
}

export function parseSupplierInvoiceItems(val: unknown): SupplierInvoiceItem[] {
  return parseJsonArray<Record<string, unknown>>(val).map((item) => {
    const qty = toNumber(item.qty, 0);
    const costPrice = toNumber(item.costPrice, 0);
    const conversionFactor = Math.max(1, Math.floor(toNumber(item.conversionFactor, 1)));
    const baseQty = toNumber(item.baseQty, 0);
    return {
      productId: String(item.productId ?? ''),
      sku: String(item.sku ?? ''),
      productName: String(item.productName ?? 'Produk'),
      unit: String(item.unit ?? 'pcs'),
      qty,
      costPrice,
      previousCostPrice: toNumber(item.previousCostPrice, 0),
      subtotal: toNumber(item.subtotal, qty * costPrice),
      conversionFactor,
      baseQty,
    };
  });
}

export function parseSupplierReturnItems(val: unknown): SupplierReturnItem[] {
  return parseJsonArray<Record<string, unknown>>(val).map((item) => {
    const qty = toNumber(item.qty, 0);
    const costPrice = toNumber(item.costPrice, 0);
    const conversionFactor = Math.max(1, Math.floor(toNumber(item.conversionFactor, 1)));
    const baseQty = toNumber(item.baseQty, 0);
    return {
      productId: String(item.productId ?? ''),
      sku: String(item.sku ?? ''),
      productName: String(item.productName ?? 'Produk'),
      unit: String(item.unit ?? 'pcs'),
      qty,
      costPrice,
      subtotal: toNumber(item.subtotal, qty * costPrice),
      conversionFactor,
      baseQty,
    };
  });
}

export function parseAdditionalUnitsJson(val: unknown): ProductUnitOption[] {
  const seen = new Set<string>();
  const out: ProductUnitOption[] = [];
  for (const item of parseJsonArray<Record<string, unknown>>(val)) {
    const unitName = String(item.unitName ?? '').trim();
    const conversionFactor = Math.floor(toNumber(item.conversionFactor, 1));
    const sellPrice = Math.max(0, toNumber(item.sellPrice, 0));
    const barcode = String(item.barcode ?? '').trim();
    if (!unitName || conversionFactor < 2) continue;
    const key = unitName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ unitName, conversionFactor, sellPrice, barcode });
  }
  return out;
}

export function encodeAdditionalUnitsToJson(units: ProductUnitOption[]): string {
  const seen = new Set<string>();
  const cleaned: ProductUnitOption[] = [];
  for (const u of units) {
    const unitName = u.unitName.trim();
    const conversionFactor = Math.floor(u.conversionFactor);
    if (!unitName || conversionFactor < 2) continue;
    const key = unitName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push({
      unitName,
      conversionFactor,
      sellPrice: Math.max(0, Number(u.sellPrice) || 0),
      barcode: (u.barcode || '').trim(),
    });
  }
  return JSON.stringify(cleaned);
}

export function parseWholesaleTiersJson(val: unknown): WholesaleTier[] {
  const byQty = new Map<number, WholesaleTier>();
  for (const item of parseJsonArray<Record<string, unknown>>(val)) {
    const minQty = Math.floor(toNumber(item.minQty, 0));
    const unitPrice = toNumber(item.unitPrice, 0);
    if (minQty < 2 || unitPrice <= 0) continue;
    byQty.set(minQty, { minQty, unitPrice });
  }
  return Array.from(byQty.values()).sort((a, b) => a.minQty - b.minQty);
}

export function encodeWholesaleTiersToJson(tiers: WholesaleTier[]): string {
  const byQty = new Map<number, WholesaleTier>();
  for (const t of tiers) {
    const minQty = Math.floor(t.minQty);
    const unitPrice = Number(t.unitPrice) || 0;
    if (minQty < 2 || unitPrice <= 0) continue;
    byQty.set(minQty, { minQty, unitPrice });
  }
  return JSON.stringify(Array.from(byQty.values()).sort((a, b) => a.minQty - b.minQty));
}

export function parseCounterValue(data: Record<string, unknown> | undefined | null): number {
  if (!data) return 0;
  for (const key of ['count', 'seq', 'value', 'current']) {
    if (data[key] !== undefined && data[key] !== null) {
      return Math.max(0, Math.floor(toNumber(data[key], 0)));
    }
  }
  return 0;
}

export function generateClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function randomDigits4(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export function randomHex6(): string {
  return Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .padStart(6, '0')
    .toUpperCase();
}

export function generateTimestampId(prefix: 'PRD' | 'CST' | 'SUP'): string {
  return `${prefix}-${nowJakartaCompact()}${randomDigits4()}`;
}

export function generateExpenseId(dk?: string, offline = false): string {
  const dateKey = dk && /^\d{8}$/.test(dk) ? dk : todayJakartaKey();
  return offline ? `EXP-OFF-${dateKey}-${randomHex6()}` : `EXP-${dateKey}-${randomDigits4()}`;
}

export function generateOfflineStockLogId(dk?: string): string {
  const dateKey = dk && /^\d{8}$/.test(dk) ? dk : todayJakartaKey();
  return `STK-OFF-${dateKey}-${randomHex6()}`;
}

export function formatSequentialId(prefix: 'TRX' | 'STK' | 'SHF' | 'FKT' | 'RTR' | 'HUT', dk: string, seq: number): string {
  return `${prefix}-${dk}-${String(seq).padStart(4, '0')}`;
}

export function mapUser(docId: string, d: Record<string, unknown>): PosUser {
  const roleStr = String(d.role ?? 'kasir').toLowerCase();
  return {
    id: String(d.id ?? docId),
    username: String(d.username ?? docId),
    fullName: String(d.fullName ?? d.username ?? docId),
    role: roleStr === 'admin' ? 'admin' : 'kasir',
    isActive: fromBoolFlag(toBoolFlag(d.isActive, false)),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt: String(d.createdAt ?? ''),
    updatedAt: String(d.updatedAt ?? ''),
  };
}

export function mapStoreSettings(docId: string, d: Record<string, unknown>): StoreSettings {
  return {
    id: String(d.id ?? docId),
    storeName: String(d.storeName ?? 'KasirPro Store'),
    storeAddress: String(d.storeAddress ?? ''),
    storePhone: String(d.storePhone ?? ''),
    receiptFooter: String(d.receiptFooter ?? 'Terima kasih atas kunjungan Anda!'),
    taxPercent: Math.min(100, Math.max(0, toNumber(d.taxPercent, 0))),
    pointsPerAmount: Math.max(0, toNumber(d.pointsPerAmount, 10000)),
    redeemPointValue: Math.max(1, toNumber(d.redeemPointValue, 100)),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt: String(d.createdAt ?? ''),
    updatedAt: String(d.updatedAt ?? ''),
  };
}

export function mapProduct(docId: string, d: Record<string, unknown>): Product {
  const additionalUnits = parseAdditionalUnitsJson(d.additionalUnitsJson ?? d.additionalUnits);
  const wholesaleTiers = parseWholesaleTiersJson(d.wholesaleTiersJson ?? d.wholesaleTiers);
  return {
    id: String(d.id ?? docId),
    clientId: String(d.clientId ?? ''),
    sku: String(d.sku ?? ''),
    name: String(d.name ?? ''),
    category: String(d.category || 'Umum'),
    unit: String(d.unit || 'pcs'),
    costPrice: Math.max(0, toNumber(d.costPrice, 0)),
    previousCostPrice: d.previousCostPrice !== undefined ? Math.max(0, toNumber(d.previousCostPrice, 0)) : undefined,
    sellPrice: Math.max(0, toNumber(d.sellPrice, 0)),
    stock: toNumber(d.stock, 0),
    minStock: Math.max(0, toNumber(d.minStock, 5)),
    additionalUnits,
    wholesaleTiers,
    additionalUnitsJson:
      typeof d.additionalUnitsJson === 'string'
        ? d.additionalUnitsJson
        : encodeAdditionalUnitsToJson(additionalUnits),
    wholesaleTiersJson:
      typeof d.wholesaleTiersJson === 'string'
        ? d.wholesaleTiersJson
        : encodeWholesaleTiersToJson(wholesaleTiers),
    isActive: fromBoolFlag(toBoolFlag(d.isActive, true)),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt: String(d.createdAt ?? ''),
    updatedAt: String(d.updatedAt ?? ''),
  };
}

export function mapStockLog(docId: string, d: Record<string, unknown>): StockLog {
  const createdAt = String(d.createdAt ?? '');
  return {
    id: String(d.id ?? docId),
    clientId: String(d.clientId ?? ''),
    productId: String(d.productId ?? ''),
    productName: String(d.productName ?? ''),
    sku: String(d.sku ?? ''),
    type: String(d.type ?? 'IN').toUpperCase(),
    qtyChange: toNumber(d.qtyChange, 0),
    stockBefore: toNumber(d.stockBefore, 0),
    stockAfter: toNumber(d.stockAfter, 0),
    referenceId: String(d.referenceId ?? ''),
    notes: String(d.notes ?? ''),
    createdBy: String(d.createdBy ?? ''),
    _dk: String(d._dk || toComparableDateKey(createdAt)),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt,
    updatedAt: String(d.updatedAt ?? ''),
  };
}

export function mapCustomer(docId: string, d: Record<string, unknown>): Customer {
  return {
    id: String(d.id ?? docId),
    clientId: String(d.clientId ?? ''),
    name: String(d.name ?? ''),
    phone: String(d.phone ?? ''),
    notes: String(d.notes ?? ''),
    points: Math.max(0, toNumber(d.points, 0)),
    totalSpent: Math.max(0, toNumber(d.totalSpent, 0)),
    transactionCount: Math.max(0, toNumber(d.transactionCount, 0)),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt: String(d.createdAt ?? ''),
    updatedAt: String(d.updatedAt ?? ''),
  };
}

export function mapTransaction(docId: string, d: Record<string, unknown>): Transaction {
  const items = parseItemsJson(d.itemsJson);
  const createdAt = String(d.createdAt ?? '');
  const trxDate = String(d.trxDate ?? '');
  const methodRaw = String(d.paymentMethod ?? 'TUNAI').toUpperCase();
  const paymentMethod: PaymentMethod =
    methodRaw === 'QRIS' || methodRaw === 'TRANSFER' || methodRaw === 'DEBIT' ? methodRaw : 'TUNAI';
  const statusRaw = String(d.status ?? 'COMPLETED').toUpperCase();
  return {
    id: String(d.id ?? docId),
    clientId: String(d.clientId ?? ''),
    invoiceNumber: String(d.invoiceNumber ?? docId),
    trxDate,
    shiftId: String(d.shiftId ?? ''),
    cashierId: String(d.cashierId ?? ''),
    cashierUsername: String(d.cashierUsername ?? ''),
    cashierName: String(d.cashierName ?? d.cashierUsername ?? ''),
    customerId: String(d.customerId ?? ''),
    customerName: String(d.customerName ?? ''),
    itemsJson: typeof d.itemsJson === 'string' ? d.itemsJson : JSON.stringify(items),
    items,
    subtotal: toNumber(d.subtotal, 0),
    discountAmount: toNumber(d.discountAmount, 0),
    manualDiscountAmount: toNumber(d.manualDiscountAmount, toNumber(d.discountAmount, 0)),
    redeemPoints: toNumber(d.redeemPoints, 0),
    redeemDiscountAmount: toNumber(d.redeemDiscountAmount, 0),
    pointValue: toNumber(d.pointValue, 0),
    pointsBefore: toNumber(d.pointsBefore, 0),
    pointsEarned: toNumber(d.pointsEarned, 0),
    pointsAfter: toNumber(d.pointsAfter, 0),
    hasPointSnapshot: fromBoolFlag(toBoolFlag(d.hasPointSnapshot, false)),
    taxAmount: toNumber(d.taxAmount, 0),
    grandTotal: toNumber(d.grandTotal, 0),
    totalCost: toNumber(d.totalCost, 0),
    paymentMethod,
    amountPaid: toNumber(d.amountPaid, 0),
    changeAmount: toNumber(d.changeAmount, 0),
    status: statusRaw === 'VOID' ? 'VOID' : 'COMPLETED',
    voidReason: String(d.voidReason ?? ''),
    voidedBy: String(d.voidedBy ?? ''),
    voidedAt: String(d.voidedAt ?? ''),
    notes: String(d.notes ?? ''),
    _dk: String(d._dk || toComparableDateKey(trxDate) || toComparableDateKey(createdAt)),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt,
    updatedAt: String(d.updatedAt ?? ''),
  };
}

export function mapShift(docId: string, d: Record<string, unknown>): Shift {
  const openingCash = toNumber(d.openingCash, 0);
  const cashSales = toNumber(d.cashSales, 0);
  const nonCashSales = toNumber(d.nonCashSales, 0);
  const expectedCash = toNumber(d.expectedCash, openingCash + cashSales);
  const actualCash = toNumber(d.actualCash, 0);
  return {
    id: String(d.id ?? docId),
    clientId: String(d.clientId ?? ''),
    userId: String(d.userId ?? ''),
    cashierUsername: String(d.cashierUsername ?? ''),
    cashierName: String(d.cashierName ?? d.cashierUsername ?? ''),
    status: String(d.status ?? 'CLOSED').toUpperCase() === 'OPEN' ? 'OPEN' : 'CLOSED',
    openedAt: String(d.openedAt ?? ''),
    closedAt: String(d.closedAt ?? ''),
    openingCash,
    cashSales,
    nonCashSales,
    totalSales: toNumber(d.totalSales, cashSales + nonCashSales),
    expectedCash,
    actualCash,
    cashDifference: toNumber(d.cashDifference, actualCash - expectedCash),
    transactionCount: toNumber(d.transactionCount, 0),
    notes: String(d.notes ?? ''),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt: String(d.createdAt ?? ''),
    updatedAt: String(d.updatedAt ?? ''),
  };
}

export function mapExpense(docId: string, d: Record<string, unknown>, pendingSync = false): Expense {
  const expenseDate = String(d.expenseDate ?? '');
  const createdAt = String(d.createdAt ?? '');
  return {
    id: String(d.id ?? docId),
    clientId: String(d.clientId ?? ''),
    expenseDate,
    category: String(d.category ?? ''),
    description: String(d.description ?? ''),
    amount: toNumber(d.amount, 0),
    notes: String(d.notes ?? ''),
    referenceId: String(d.referenceId ?? ''),
    createdBy: String(d.createdBy ?? ''),
    _dk: String(d._dk || toComparableDateKey(expenseDate) || toComparableDateKey(createdAt)),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt,
    updatedAt: String(d.updatedAt ?? ''),
    pendingSync: pendingSync || docId.startsWith('EXP-OFF-'),
  };
}

export function mapSupplier(docId: string, d: Record<string, unknown>): Supplier {
  const rawProductIds = Array.isArray(d.productIds) ? d.productIds.map(String) : [];
  return {
    id: String(d.id ?? docId),
    clientId: String(d.clientId ?? ''),
    name: String(d.name ?? ''),
    phone: String(d.phone ?? ''),
    address: String(d.address ?? ''),
    notes: String(d.notes ?? ''),
    productIds: Array.from(new Set(rawProductIds)),
    isActive: fromBoolFlag(toBoolFlag(d.isActive, true)),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt: String(d.createdAt ?? ''),
    updatedAt: String(d.updatedAt ?? ''),
  };
}

export function mapSupplierInvoice(docId: string, d: Record<string, unknown>): SupplierInvoice {
  const items = parseSupplierInvoiceItems(d.itemsJson);
  const invoiceDate = String(d.invoiceDate ?? '');
  const createdAt = String(d.createdAt ?? '');
  const totalAmount = toNumber(d.totalAmount, 0);
  const paymentStatus = String(d.paymentStatus ?? 'PAID').toUpperCase();
  const remainingDebt = d.remainingDebt !== undefined ? toNumber(d.remainingDebt, 0) : 0;
  const paidAmount =
    d.paidAmount !== undefined
      ? toNumber(d.paidAmount, 0)
      : paymentStatus === 'PAID'
        ? totalAmount
        : Math.max(0, totalAmount - remainingDebt);
  return {
    id: String(d.id ?? docId),
    clientId: String(d.clientId ?? ''),
    invoiceNumber: String(d.invoiceNumber ?? ''),
    invoiceDate,
    supplierId: String(d.supplierId ?? ''),
    supplierName: String(d.supplierName ?? ''),
    itemsJson: typeof d.itemsJson === 'string' ? d.itemsJson : JSON.stringify(items),
    items,
    totalAmount,
    totalQty: toNumber(d.totalQty, 0),
    recordAsExpense: fromBoolFlag(toBoolFlag(d.recordAsExpense, false)),
    expenseId: String(d.expenseId ?? ''),
    paymentStatus,
    paidAmount,
    remainingDebt,
    dueDate: String(d.dueDate ?? ''),
    notes: String(d.notes ?? ''),
    createdBy: String(d.createdBy ?? ''),
    _dk: String(d._dk || toComparableDateKey(invoiceDate) || toComparableDateKey(createdAt)),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt,
    updatedAt: String(d.updatedAt ?? ''),
  };
}

export function mapSupplierDebtPayment(docId: string, d: Record<string, unknown>): SupplierDebtPayment {
  const paymentDate = String(d.paymentDate ?? '');
  const createdAt = String(d.createdAt ?? '');
  return {
    id: String(d.id ?? docId),
    clientId: String(d.clientId ?? ''),
    paymentNumber: String(d.paymentNumber ?? docId),
    paymentDate,
    supplierId: String(d.supplierId ?? ''),
    supplierName: String(d.supplierName ?? ''),
    invoiceId: String(d.invoiceId ?? ''),
    invoiceNumber: String(d.invoiceNumber ?? ''),
    amount: toNumber(d.amount, 0),
    paymentMethod: String(d.paymentMethod ?? 'TUNAI'),
    recordAsExpense: fromBoolFlag(toBoolFlag(d.recordAsExpense, true)),
    expenseId: String(d.expenseId ?? ''),
    notes: String(d.notes ?? ''),
    createdBy: String(d.createdBy ?? ''),
    _dk: String(d._dk || toComparableDateKey(paymentDate) || toComparableDateKey(createdAt)),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt,
    updatedAt: String(d.updatedAt ?? ''),
  };
}

export function mapSupplierReturn(docId: string, d: Record<string, unknown>): SupplierReturn {
  const items = parseSupplierReturnItems(d.itemsJson);
  const returnDate = String(d.returnDate ?? '');
  const createdAt = String(d.createdAt ?? '');
  const recordAsExpenseRefund = fromBoolFlag(toBoolFlag(d.recordAsExpenseRefund, false));
  const debtDeductionAmount = Math.max(0, toNumber(d.debtDeductionAmount, 0));
  const rawSettlement = String(d.settlementType ?? '').trim().toUpperCase();
  const settlementType =
    rawSettlement ||
    (debtDeductionAmount > 0 && recordAsExpenseRefund === 'TRUE'
      ? 'DEBT_AND_CASH'
      : debtDeductionAmount > 0
        ? 'DEBT_DEDUCTION'
        : recordAsExpenseRefund === 'TRUE'
          ? 'CASH_REFUND'
          : 'STOCK_ONLY');
  return {
    id: String(d.id ?? docId),
    clientId: String(d.clientId ?? ''),
    returnNumber: String(d.returnNumber ?? docId),
    returnDate,
    supplierId: String(d.supplierId ?? ''),
    supplierName: String(d.supplierName ?? ''),
    invoiceId: String(d.invoiceId ?? ''),
    invoiceNumber: String(d.invoiceNumber ?? ''),
    itemsJson: typeof d.itemsJson === 'string' ? d.itemsJson : JSON.stringify(items),
    items,
    totalAmount: toNumber(d.totalAmount, 0),
    totalQty: toNumber(d.totalQty, 0),
    reason: String(d.reason ?? ''),
    recordAsExpenseRefund,
    settlementType,
    debtDeductionAmount,
    expenseId: String(d.expenseId ?? ''),
    notes: String(d.notes ?? ''),
    createdBy: String(d.createdBy ?? ''),
    _dk: String(d._dk || toComparableDateKey(returnDate) || toComparableDateKey(createdAt)),
    isDeleted: fromBoolFlag(toBoolFlag(d.isDeleted, false)),
    createdAt,
    updatedAt: String(d.updatedAt ?? ''),
  };
}
