import type {
  Customer,
  Expense,
  PaymentMethod,
  Product,
  ProductUnitOption,
  Shift,
  StockLog,
  SupplierInvoice,
  SupplierInvoiceItem,
  SupplierReturn,
  Transaction,
} from '../types/pos';
import { toComparableDateKey, todayJakartaIsoDate } from '../utils/time';

export const STOCK_CAPITAL_CATEGORIES = [
  'Pembelian Stok',
  'Pembayaran Hutang Supplier',
  'Retur Pembelian Stok',
] as const;

export function isStockCapitalCategory(category: string): boolean {
  const clean = category.trim().toLowerCase();
  return STOCK_CAPITAL_CATEGORIES.some((c) => c.toLowerCase() === clean);
}

export function isLowStock(product: Product): boolean {
  return product.isDeleted !== 'TRUE' && product.isActive === 'TRUE' && product.stock <= product.minStock;
}

export function matchesProductBarcode(product: Product, rawCode: string): boolean {
  const code = rawCode.trim().toLowerCase();
  if (!code) return false;
  if (product.sku.trim().toLowerCase() === code) return true;
  return (product.additionalUnits ?? []).some(
    (u) => u.barcode.trim().toLowerCase() === code
  );
}

export function getProductUnitOptions(product: Product): ProductUnitOption[] {
  const base: ProductUnitOption = {
    unitName: product.unit?.trim() || 'pcs',
    conversionFactor: 1,
    sellPrice: product.sellPrice,
    barcode: product.sku || '',
  };
  const seen = new Set<string>([base.unitName.toLowerCase()]);
  const extras: ProductUnitOption[] = [];
  for (const u of product.additionalUnits ?? []) {
    const name = u.unitName.trim();
    if (!name || u.conversionFactor < 2) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    extras.push({
      unitName: name,
      conversionFactor: Math.floor(u.conversionFactor),
      sellPrice: u.sellPrice,
      barcode: u.barcode || '',
    });
  }
  return [base, ...extras];
}

export function isSupplierInvoicePaid(invoice: Pick<SupplierInvoice, 'paymentStatus' | 'remainingDebt'>): boolean {
  const status = String(invoice.paymentStatus ?? 'PAID').toUpperCase();
  if (status === 'PAID') return true;
  return (invoice.remainingDebt ?? 0) <= 0.01;
}

export function isSupplierInvoiceOverdue(
  invoice: Pick<SupplierInvoice, 'paymentStatus' | 'remainingDebt' | 'dueDate'>,
  todayIso = todayJakartaIsoDate()
): boolean {
  if (isSupplierInvoicePaid(invoice)) return false;
  const due = (invoice.dueDate ?? '').trim();
  if (!due) return false;
  const dueDk = toComparableDateKey(due);
  const todayDk = toComparableDateKey(todayIso);
  if (!dueDk || !todayDk) return false;
  return dueDk < todayDk;
}

export interface ReceiptCalculationResult {
  taxAmount: number;
  totalBeforePoints: number;
  pointDiscount: number;
  grandTotal: number;
  pointsEarned: number;
  pointsAfter: number;
}

export function calculateReceiptTotals(params: {
  subtotal: number;
  manualDiscount: number;
  taxPercent: number;
  redeemPoints: number;
  redeemPointValue: number;
  pointsPerAmount: number;
  pointsBefore: number;
}): ReceiptCalculationResult {
  const taxableBase = Math.max(0, params.subtotal - params.manualDiscount);
  const taxAmount = (taxableBase * Math.max(0, params.taxPercent)) / 100;
  const totalBeforePoints = taxableBase + taxAmount;
  const rawPointDiscount = Math.max(0, params.redeemPoints) * Math.max(0, params.redeemPointValue);
  const pointDiscount = Math.min(rawPointDiscount, totalBeforePoints);
  const grandTotal = Math.max(0, totalBeforePoints - pointDiscount);
  const pointsEarned =
    params.pointsPerAmount > 0 ? Math.floor(grandTotal / params.pointsPerAmount) : 0;
  const pointsAfter = Math.max(0, params.pointsBefore - params.redeemPoints) + pointsEarned;

  return {
    taxAmount,
    totalBeforePoints,
    pointDiscount,
    grandTotal,
    pointsEarned,
    pointsAfter,
  };
}

export function calculateVoidCustomerCorrection(
  customer: Customer,
  trx: Transaction,
  pointsPerAmount: number
): { points: number; totalSpent: number; transactionCount: number } {
  const earned =
    trx.pointsEarned > 0
      ? trx.pointsEarned
      : pointsPerAmount > 0
        ? Math.floor(trx.grandTotal / pointsPerAmount)
        : 0;
  const newPoints = Math.max(0, customer.points - earned + trx.redeemPoints);
  const newTotalSpent = Math.max(0, customer.totalSpent - trx.grandTotal);
  const newTransactionCount = Math.max(0, customer.transactionCount - 1);
  return {
    points: newPoints,
    totalSpent: newTotalSpent,
    transactionCount: newTransactionCount,
  };
}

export interface PaymentBreakdownRow {
  method: PaymentMethod;
  count: number;
  total: number;
}

export interface TopProductRow {
  productId: string;
  productName: string;
  qtySold: number;
  omzet: number;
  transactionCount: number;
}

export interface DashboardSummary {
  omzet: number;
  transactionCount: number;
  avgBasket: number;
  hpp: number;
  grossProfit: number;
  totalExpenses: number;
  totalStockSpend: number;
  netProfit: number;
  paymentBreakdown: PaymentBreakdownRow[];
  topProducts: TopProductRow[];
  lowStockProducts: Product[];
}

const ALL_PAYMENT_METHODS: PaymentMethod[] = ['TUNAI', 'QRIS', 'TRANSFER', 'DEBIT'];

export function calculateDashboardSummary(
  transactions: Transaction[],
  expenses: Expense[],
  products: Product[]
): DashboardSummary {
  const activeCompleted = transactions.filter(
    (t) => t.isDeleted !== 'TRUE' && t.status === 'COMPLETED'
  );

  let omzet = 0;
  let hpp = 0;

  const payMap = new Map<PaymentMethod, { count: number; total: number }>();
  for (const m of ALL_PAYMENT_METHODS) {
    payMap.set(m, { count: 0, total: 0 });
  }

  const productAgg = new Map<
    string,
    { productId: string; productName: string; qtySold: number; omzet: number; txIds: Set<string> }
  >();

  for (const trx of activeCompleted) {
    omzet += trx.grandTotal;

    let trxCost = trx.totalCost;
    if (trxCost === 0 && trx.items.length > 0) {
      trxCost = trx.items.reduce((acc, it) => acc + it.costPrice * it.qty, 0);
    }
    hpp += trxCost;

    const method = ALL_PAYMENT_METHODS.includes(trx.paymentMethod) ? trx.paymentMethod : 'TUNAI';
    const pm = payMap.get(method)!;
    pm.count += 1;
    pm.total += trx.grandTotal;

    for (const item of trx.items) {
      const key = item.productId || item.productName;
      if (!key) continue;
      let agg = productAgg.get(key);
      if (!agg) {
        agg = {
          productId: item.productId || item.productName,
          productName: item.productName || 'Produk',
          qtySold: 0,
          omzet: 0,
          txIds: new Set<string>(),
        };
        productAgg.set(key, agg);
      }
      agg.qtySold += item.qty;
      agg.omzet += item.subtotal;
      agg.txIds.add(trx.id);
    }
  }

  const activeExpenses = expenses.filter((e) => e.isDeleted !== 'TRUE');
  const operatingExpenses = activeExpenses.filter((e) => !isStockCapitalCategory(e.category));
  const stockCapitalFlows = activeExpenses.filter((e) => isStockCapitalCategory(e.category));
  const totalExpenses = operatingExpenses.reduce((acc, e) => acc + e.amount, 0);
  const totalStockSpend = stockCapitalFlows.reduce((acc, e) => acc + e.amount, 0);

  const transactionCount = activeCompleted.length;
  const grossProfit = omzet - hpp;
  const netProfit = grossProfit - totalExpenses;
  const avgBasket = transactionCount > 0 ? Math.round(omzet / transactionCount) : 0;

  const paymentBreakdown: PaymentBreakdownRow[] = ALL_PAYMENT_METHODS.map((method) => {
    const entry = payMap.get(method)!;
    return { method, count: entry.count, total: entry.total };
  });

  const topProducts: TopProductRow[] = Array.from(productAgg.values())
    .map((agg) => ({
      productId: agg.productId,
      productName: agg.productName,
      qtySold: agg.qtySold,
      omzet: agg.omzet,
      transactionCount: agg.txIds.size,
    }))
    .sort((a, b) => {
      if (b.qtySold !== a.qtySold) return b.qtySold - a.qtySold;
      return b.omzet - a.omzet;
    })
    .slice(0, 10);

  const lowStockProducts = products
    .filter((p) => isLowStock(p))
    .sort((a, b) => a.stock - b.stock);

  return {
    omzet,
    transactionCount,
    avgBasket,
    hpp,
    grossProfit,
    totalExpenses,
    totalStockSpend,
    netProfit,
    paymentBreakdown,
    topProducts,
    lowStockProducts,
  };
}

export function calculateShiftMetrics(shift: Pick<Shift, 'openingCash' | 'cashSales' | 'actualCash'>): {
  expectedCash: number;
  cashDifference: number;
} {
  const expectedCash = shift.openingCash + shift.cashSales;
  const cashDifference = shift.actualCash - expectedCash;
  return { expectedCash, cashDifference };
}

export interface DailyStockMutationRow {
  dateKey: string;
  productId: string;
  productName: string;
  sku: string;
  stokAwal: number;
  penjualan: number;
  masuk: number;
  keluar: number;
  opname: number;
  voidQty: number;
  stokAkhir: number;
}

export function calculateDailyStockMutations(stockLogs: StockLog[]): DailyStockMutationRow[] {
  const activeLogs = stockLogs.filter((l) => l.isDeleted !== 'TRUE');
  const groups = new Map<string, StockLog[]>();

  for (const log of activeLogs) {
    const dk = log._dk || toComparableDateKey(log.createdAt);
    if (!dk) continue;
    const key = `${dk}|${log.productId}`;
    const list = groups.get(key);
    if (list) {
      list.push(log);
    } else {
      groups.set(key, [log]);
    }
  }

  const rows: DailyStockMutationRow[] = [];

  for (const [key, logs] of groups.entries()) {
    const [dateKey, productId] = key.split('|');
    const sorted = [...logs].sort((a, b) => {
      const cmpTime = a.createdAt.localeCompare(b.createdAt);
      if (cmpTime !== 0) return cmpTime;
      return a.id.localeCompare(b.id);
    });

    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const stokAwal = first.stockBefore;

    let penjualan = 0;
    let masuk = 0;
    let keluar = 0;
    let opname = 0;
    let voidQty = 0;

    for (const l of sorted) {
      const t = l.type.toUpperCase();
      if (t === 'SALE') {
        penjualan += -l.qtyChange;
      } else if (t === 'IN') {
        masuk += l.qtyChange;
      } else if (t === 'OUT') {
        keluar += -l.qtyChange;
      } else if (t.startsWith('OPNA')) {
        opname += l.qtyChange;
      } else if (t === 'VOID') {
        voidQty += l.qtyChange;
      }
    }

    const formulaEnd = stokAwal - penjualan + masuk - keluar + opname + voidQty;
    const stokAkhir = formulaEnd !== last.stockAfter ? last.stockAfter : formulaEnd;

    rows.push({
      dateKey,
      productId,
      productName: last.productName || first.productName,
      sku: last.sku || first.sku,
      stokAwal,
      penjualan,
      masuk,
      keluar,
      opname,
      voidQty,
      stokAkhir,
    });
  }

  return rows.sort((a, b) => {
    const cmpDate = b.dateKey.localeCompare(a.dateKey);
    if (cmpDate !== 0) return cmpDate;
    return a.productName.localeCompare(b.productName, 'id');
  });
}

export interface OpnameLossRecord {
  log: StockLog;
  unitKurang: number;
  unitLebih: number;
  costPrice: number;
  sellPrice: number;
  potensiRugiHPP: number;
  potensiRugiOmzet: number;
  nilaiSurplusHPP: number;
}

export interface OpnameLossSummary {
  records: OpnameLossRecord[];
  totalRecords: number;
  shortageCount: number;
  surplusCount: number;
  totalUnitKurang: number;
  totalUnitLebih: number;
  totalRugiHPP: number;
  totalRugiOmzet: number;
  totalSurplusHPP: number;
  dampakBersih: number;
}

export function findProductForLog(log: StockLog, products: Product[]): Product | undefined {
  if (log.productId) {
    const byId = products.find((p) => p.id === log.productId);
    if (byId) return byId;
  }
  if (log.sku) {
    const skuLower = log.sku.trim().toLowerCase();
    const bySku = products.find((p) => p.sku.trim().toLowerCase() === skuLower);
    if (bySku) return bySku;
  }
  if (log.productName) {
    const nameLower = log.productName.trim().toLowerCase();
    const byName = products.find((p) => p.name.trim().toLowerCase() === nameLower);
    if (byName) return byName;
  }
  return undefined;
}

export function calculateOpnameLossReport(stockLogs: StockLog[], products: Product[]): OpnameLossSummary {
  const opnameLogs = stockLogs
    .filter((l) => l.isDeleted !== 'TRUE' && l.type.toUpperCase().startsWith('OPNA'))
    .sort((a, b) => {
      const cmp = b.createdAt.localeCompare(a.createdAt);
      return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
    });

  let shortageCount = 0;
  let surplusCount = 0;
  let totalUnitKurang = 0;
  let totalUnitLebih = 0;
  let totalRugiHPP = 0;
  let totalRugiOmzet = 0;
  let totalSurplusHPP = 0;

  const records: OpnameLossRecord[] = opnameLogs.map((log) => {
    const prod = findProductForLog(log, products);
    const costPrice = prod ? prod.costPrice : 0;
    const sellPrice = prod ? prod.sellPrice : 0;

    const unitKurang = log.qtyChange < 0 ? -log.qtyChange : 0;
    const unitLebih = log.qtyChange > 0 ? log.qtyChange : 0;
    const potensiRugiHPP = unitKurang * costPrice;
    const potensiRugiOmzet = unitKurang * sellPrice;
    const nilaiSurplusHPP = unitLebih * costPrice;

    if (unitKurang > 0) shortageCount += 1;
    if (unitLebih > 0) surplusCount += 1;

    totalUnitKurang += unitKurang;
    totalUnitLebih += unitLebih;
    totalRugiHPP += potensiRugiHPP;
    totalRugiOmzet += potensiRugiOmzet;
    totalSurplusHPP += nilaiSurplusHPP;

    return {
      log,
      unitKurang,
      unitLebih,
      costPrice,
      sellPrice,
      potensiRugiHPP,
      potensiRugiOmzet,
      nilaiSurplusHPP,
    };
  });

  return {
    records,
    totalRecords: records.length,
    shortageCount,
    surplusCount,
    totalUnitKurang,
    totalUnitLebih,
    totalRugiHPP,
    totalRugiOmzet,
    totalSurplusHPP,
    dampakBersih: totalSurplusHPP - totalRugiHPP,
  };
}

export function calculateStockAssetValue(product: Product): {
  assetValue: number;
  potentialRevenue: number;
} {
  return {
    assetValue: product.stock * product.costPrice,
    potentialRevenue: product.stock * product.sellPrice,
  };
}

export function mergeSupplierInvoiceItems(
  rawItems: Array<{
    product: Product;
    qty: number;
    costPrice: number;
    unitName?: string;
    conversionFactor?: number;
  }>
): SupplierInvoiceItem[] {
  const map = new Map<string, SupplierInvoiceItem>();
  for (const entry of rawItems) {
    if (entry.qty <= 0) continue;
    const factor = Math.max(1, Math.floor(entry.conversionFactor ?? 1));
    const unit = (entry.unitName ?? '').trim() || entry.product.unit || 'pcs';
    const baseQty = entry.qty * factor;
    const key = `${entry.product.id}|${unit.toLowerCase()}|${factor}`;
    const existing = map.get(key);
    if (existing) {
      const nextQty = existing.qty + entry.qty;
      existing.qty = nextQty;
      existing.baseQty = nextQty * factor;
      existing.costPrice = entry.costPrice; // last price used per P6.5
      existing.subtotal = nextQty * entry.costPrice;
    } else {
      map.set(key, {
        productId: entry.product.id,
        sku: entry.product.sku,
        productName: entry.product.name,
        unit,
        qty: entry.qty,
        costPrice: entry.costPrice,
        previousCostPrice: entry.product.costPrice * factor,
        subtotal: entry.qty * entry.costPrice,
        conversionFactor: factor,
        baseQty,
      });
    }
  }
  return Array.from(map.values()).map((it) => ({
    ...it,
    subtotal: it.qty * it.costPrice,
  }));
}

export function calculateReturnedQtyByProduct(
  returnsForInvoice: SupplierReturn[]
): Map<string, number> {
  const map = new Map<string, number>();
  for (const ret of returnsForInvoice) {
    if (ret.isDeleted === 'TRUE') continue;
    for (const item of ret.items) {
      const factor = Math.max(1, Math.floor(item.conversionFactor ?? 1));
      const baseQty =
        item.baseQty !== undefined && item.baseQty > 0 ? item.baseQty : item.qty * factor;
      map.set(item.productId, (map.get(item.productId) ?? 0) + baseQty);
    }
  }
  return map;
}

export function filterSuppliers<T extends { id: string; name: string; phone: string; address: string; notes: string; isDeleted: string }>(
  suppliers: T[],
  queryText: string
): T[] {
  const q = queryText.trim().toLowerCase();
  return suppliers.filter((s) => {
    if (s.isDeleted === 'TRUE') return false;
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      s.phone.toLowerCase().includes(q) ||
      s.address.toLowerCase().includes(q) ||
      s.notes.toLowerCase().includes(q) ||
      s.id.toLowerCase().includes(q)
    );
  });
}

export function filterSupplierInvoices<T extends { id: string; invoiceNumber: string; supplierName: string; notes: string; isDeleted: string }>(
  invoices: T[],
  queryText: string
): T[] {
  const q = queryText.trim().toLowerCase();
  return invoices.filter((inv) => {
    if (inv.isDeleted === 'TRUE') return false;
    if (!q) return true;
    return (
      inv.invoiceNumber.toLowerCase().includes(q) ||
      inv.id.toLowerCase().includes(q) ||
      inv.supplierName.toLowerCase().includes(q) ||
      inv.notes.toLowerCase().includes(q)
    );
  });
}

export function filterSupplierReturns<T extends { id: string; returnNumber: string; invoiceNumber: string; supplierName: string; reason: string; notes: string; isDeleted: string }>(
  returns: T[],
  queryText: string
): T[] {
  const q = queryText.trim().toLowerCase();
  return returns.filter((ret) => {
    if (ret.isDeleted === 'TRUE') return false;
    if (!q) return true;
    return (
      ret.returnNumber.toLowerCase().includes(q) ||
      ret.id.toLowerCase().includes(q) ||
      ret.invoiceNumber.toLowerCase().includes(q) ||
      ret.supplierName.toLowerCase().includes(q) ||
      ret.reason.toLowerCase().includes(q) ||
      ret.notes.toLowerCase().includes(q)
    );
  });
}

export interface ReturnableCandidateRow {
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  baseUnitName: string;
  currentStock: number;
  invoiceQty: number | null;
  alreadyReturnedQty: number;
  remainingInvoiceQty: number | null;
  maxReturnQty: number; // always in base unit
  defaultCostPrice: number; // cost price per base unit
}

export function buildReturnableCandidateRows(params: {
  sourceMode: 'INVOICE' | 'SUPPLIER_SKU';
  invoiceItems?: SupplierInvoiceItem[];
  priorReturnsForInvoice?: SupplierReturn[];
  supplierProductIds?: string[];
  products: Product[];
}): ReturnableCandidateRow[] {
  const productById = new Map(params.products.filter((p) => p.isDeleted !== 'TRUE').map((p) => [p.id, p]));

  if (params.sourceMode === 'INVOICE' && params.invoiceItems) {
    const returnedMap = calculateReturnedQtyByProduct(params.priorReturnsForInvoice ?? []);
    const aggregatedByProd = new Map<
      string,
      {
        productId: string;
        sku: string;
        productName: string;
        unit: string;
        invBaseQty: number;
        baseUnitCost: number;
      }
    >();
    for (const item of params.invoiceItems) {
      const factor = Math.max(1, Math.floor(item.conversionFactor ?? 1));
      const baseQty = item.baseQty !== undefined && item.baseQty > 0 ? item.baseQty : item.qty * factor;
      const baseUnitCost = factor > 1 ? item.costPrice / factor : item.costPrice;
      const prev = aggregatedByProd.get(item.productId);
      if (prev) {
        prev.invBaseQty += baseQty;
        prev.baseUnitCost = baseUnitCost;
      } else {
        aggregatedByProd.set(item.productId, {
          productId: item.productId,
          sku: item.sku,
          productName: item.productName,
          unit: item.unit,
          invBaseQty: baseQty,
          baseUnitCost,
        });
      }
    }
    return Array.from(aggregatedByProd.values()).map((agg) => {
      const prod = productById.get(agg.productId);
      const currentStock = prod ? prod.stock : 0;
      const alreadyReturnedQty = returnedMap.get(agg.productId) ?? 0;
      const remainingInvoiceQty = Math.max(0, agg.invBaseQty - alreadyReturnedQty);
      const maxReturnQty = Math.max(0, Math.min(remainingInvoiceQty, currentStock));
      const baseUnitName = prod?.unit?.trim() || agg.unit || 'pcs';
      return {
        productId: agg.productId,
        sku: agg.sku || prod?.sku || '',
        productName: agg.productName || prod?.name || agg.productId,
        unit: agg.unit || baseUnitName,
        baseUnitName,
        currentStock,
        invoiceQty: agg.invBaseQty,
        alreadyReturnedQty,
        remainingInvoiceQty,
        maxReturnQty,
        defaultCostPrice: agg.baseUnitCost,
      };
    });
  }

  const ids = params.supplierProductIds ?? [];
  return ids
    .map((pid) => productById.get(pid))
    .filter((p): p is Product => Boolean(p))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'))
    .map((prod) => ({
      productId: prod.id,
      sku: prod.sku,
      productName: prod.name,
      unit: prod.unit,
      baseUnitName: prod.unit || 'pcs',
      currentStock: prod.stock,
      invoiceQty: null,
      alreadyReturnedQty: 0,
      remainingInvoiceQty: null,
      maxReturnQty: Math.max(0, prod.stock),
      defaultCostPrice: prod.costPrice,
    }));
}

export interface PaymentBreakdownShareRow extends PaymentBreakdownRow {
  sharePercent: number;
}

export function computePaymentBreakdownShares(
  breakdown: PaymentBreakdownRow[]
): PaymentBreakdownShareRow[] {
  const totalAmount = breakdown.reduce((sum, item) => sum + Math.max(0, item.total), 0);
  return breakdown.map((item) => ({
    ...item,
    sharePercent: totalAmount > 0 ? Math.round((Math.max(0, item.total) / totalAmount) * 1000) / 10 : 0,
  }));
}

export interface ShiftDetailBreakdown {
  completedCount: number;
  voidCount: number;
  methodBreakdown: Array<{ method: PaymentMethod; count: number; total: number }>;
}

export function computeShiftDetailBreakdown(shiftTransactions: Transaction[]): ShiftDetailBreakdown {
  let completedCount = 0;
  let voidCount = 0;
  const methodMap = new Map<PaymentMethod, { count: number; total: number }>();

  for (const trx of shiftTransactions) {
    if (trx.isDeleted === 'TRUE') continue;
    if (trx.status === 'VOID') {
      voidCount += 1;
      continue;
    }
    completedCount += 1;
    const method: PaymentMethod = ALL_PAYMENT_METHODS.includes(trx.paymentMethod) ? trx.paymentMethod : 'TUNAI';
    const cur = methodMap.get(method) ?? { count: 0, total: 0 };
    cur.count += 1;
    cur.total += trx.grandTotal;
    methodMap.set(method, cur);
  }

  const methodBreakdown = ALL_PAYMENT_METHODS
    .map((method) => {
      const entry = methodMap.get(method);
      return entry && entry.count > 0 ? { method, count: entry.count, total: entry.total } : null;
    })
    .filter((x): x is { method: PaymentMethod; count: number; total: number } => Boolean(x));

  return { completedCount, voidCount, methodBreakdown };
}

