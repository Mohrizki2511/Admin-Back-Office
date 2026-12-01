import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReturnableCandidateRows,
  calculateDailyStockMutations,
  calculateDashboardSummary,
  calculateOpnameLossReport,
  calculateReceiptTotals,
  calculateReturnedQtyByProduct,
  calculateShiftMetrics,
  calculateStockAssetValue,
  calculateVoidCustomerCorrection,
  computePaymentBreakdownShares,
  computeShiftDetailBreakdown,
  filterSupplierInvoices,
  filterSupplierReturns,
  filterSuppliers,
  getProductUnitOptions,
  isLowStock,
  isStockCapitalCategory,
  isSupplierInvoiceOverdue,
  isSupplierInvoicePaid,
  matchesProductBarcode,
  mergeSupplierInvoiceItems,
} from './calculations';
import type { Customer, Expense, Product, StockLog, Supplier, SupplierInvoice, SupplierReturn, Transaction } from '../types/pos';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'PRD-1',
    clientId: 'c1',
    sku: 'SKU-001',
    name: 'Kopi Arabika',
    category: 'Minuman',
    unit: 'pcs',
    costPrice: 10000,
    sellPrice: 18000,
    stock: 20,
    minStock: 5,
    isActive: 'TRUE',
    isDeleted: 'FALSE',
    createdAt: '2026-11-30 09:00:00',
    updatedAt: '2026-11-30 09:00:00',
    ...overrides,
  };
}

function makeTrx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'TRX-20261130-0001',
    clientId: 'c-trx',
    invoiceNumber: 'TRX-20261130-0001',
    trxDate: '30/11/2026',
    shiftId: 'SHF-20261130-0001',
    cashierId: 'kasir1',
    cashierUsername: 'kasir1',
    cashierName: 'Kasir Satu',
    customerId: '',
    customerName: '',
    itemsJson: '[]',
    items: [
      {
        productId: 'PRD-1',
        sku: 'SKU-001',
        productName: 'Kopi Arabika',
        unit: 'pcs',
        qty: 2,
        price: 18000,
        costPrice: 10000,
        subtotal: 36000,
      },
    ],
    subtotal: 36000,
    discountAmount: 0,
    manualDiscountAmount: 0,
    redeemPoints: 0,
    redeemDiscountAmount: 0,
    pointValue: 100,
    pointsBefore: 0,
    pointsEarned: 3,
    pointsAfter: 3,
    hasPointSnapshot: 'TRUE',
    taxAmount: 0,
    grandTotal: 36000,
    totalCost: 20000,
    paymentMethod: 'TUNAI',
    amountPaid: 50000,
    changeAmount: 14000,
    status: 'COMPLETED',
    voidReason: '',
    voidedBy: '',
    voidedAt: '',
    notes: '',
    _dk: '20261130',
    isDeleted: 'FALSE',
    createdAt: '2026-11-30 10:00:00',
    updatedAt: '2026-11-30 10:00:00',
    ...overrides,
  };
}

test('isLowStock detects stock <= minStock only when active and not deleted', () => {
  assert.equal(isLowStock(makeProduct({ stock: 5, minStock: 5 })), true);
  assert.equal(isLowStock(makeProduct({ stock: 6, minStock: 5 })), false);
  assert.equal(isLowStock(makeProduct({ stock: 2, minStock: 5, isActive: 'FALSE' })), false);
  assert.equal(isLowStock(makeProduct({ stock: 2, minStock: 5, isDeleted: 'TRUE' })), false);
});

test('calculateReceiptTotals applies tax, caps point discount, and calculates earned points', () => {
  const res = calculateReceiptTotals({
    subtotal: 100000,
    manualDiscount: 10000,
    taxPercent: 10,
    redeemPoints: 50,
    redeemPointValue: 100,
    pointsPerAmount: 10000,
    pointsBefore: 120,
  });
  // taxable = 90000, tax = 9000, beforePoints = 99000, pointDiscount = 5000, grandTotal = 94000
  assert.equal(res.taxAmount, 9000);
  assert.equal(res.totalBeforePoints, 99000);
  assert.equal(res.pointDiscount, 5000);
  assert.equal(res.grandTotal, 94000);
  assert.equal(res.pointsEarned, 9);
  assert.equal(res.pointsAfter, 79);
});

test('calculateVoidCustomerCorrection restores redeemed points and subtracts earned points & totals', () => {
  const customer: Customer = {
    id: 'CST-1',
    clientId: 'c',
    name: 'Budi',
    phone: '0812',
    notes: '',
    points: 25,
    totalSpent: 150000,
    transactionCount: 3,
    isDeleted: 'FALSE',
    createdAt: '',
    updatedAt: '',
  };
  const trx = makeTrx({ grandTotal: 50000, pointsEarned: 5, redeemPoints: 10 });
  const corrected = calculateVoidCustomerCorrection(customer, trx, 10000);
  assert.equal(corrected.points, 30); // max(0, 25 - 5 + 10)
  assert.equal(corrected.totalSpent, 100000);
  assert.equal(corrected.transactionCount, 2);
});

test('calculateDashboardSummary computes omzet, HPP fallback, gross/net profit, payment methods & top 10', () => {
  const trxs: Transaction[] = [
    makeTrx({ id: 'T1', grandTotal: 36000, totalCost: 20000, paymentMethod: 'TUNAI' }),
    makeTrx({
      id: 'T2',
      grandTotal: 54000,
      totalCost: 0, // fallback to item.costPrice * qty
      paymentMethod: 'QRIS',
      items: [
        {
          productId: 'PRD-2',
          sku: 'SKU-002',
          productName: 'Teh Matcha',
          unit: 'pcs',
          qty: 3,
          price: 18000,
          costPrice: 11000,
          subtotal: 54000,
        },
      ],
    }),
    makeTrx({ id: 'T3', status: 'VOID', grandTotal: 100000, totalCost: 50000 }), // excluded
  ];
  const expenses: Expense[] = [
    {
      id: 'EXP-1',
      clientId: '',
      expenseDate: '30/11/2026',
      category: 'Listrik',
      description: 'Token',
      amount: 15000,
      notes: '',
      referenceId: '',
      createdBy: 'admin',
      _dk: '20261130',
      isDeleted: 'FALSE',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'EXP-2',
      clientId: '',
      expenseDate: '30/11/2026',
      category: 'Retur Pembelian Stok',
      description: 'Refund',
      amount: -5000, // stock capital flow (non-OPEX)
      notes: '',
      referenceId: 'RTR-1',
      createdBy: 'admin',
      _dk: '20261130',
      isDeleted: 'FALSE',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'EXP-3',
      clientId: '',
      expenseDate: '30/11/2026',
      category: 'Pembayaran Hutang Supplier',
      description: 'Cicilan Faktur',
      amount: 25000, // stock capital flow (non-OPEX)
      notes: '',
      referenceId: 'HUT-1',
      createdBy: 'admin',
      _dk: '20261130',
      isDeleted: 'FALSE',
      createdAt: '',
      updatedAt: '',
    },
  ];
  const summary = calculateDashboardSummary(trxs, expenses, [makeProduct({ stock: 3, minStock: 5 })]);

  assert.equal(summary.omzet, 90000);
  assert.equal(summary.hpp, 53000); // 20000 + 3*11000
  assert.equal(summary.grossProfit, 37000);
  assert.equal(summary.totalExpenses, 15000); // OPEX only (Listrik)
  assert.equal(summary.totalStockSpend, 20000); // 25000 - 5000
  assert.equal(summary.netProfit, 22000); // 37000 - 15000
  assert.equal(summary.transactionCount, 2);
  assert.equal(summary.avgBasket, 45000);
  assert.equal(summary.paymentBreakdown.length, 4);
  assert.equal(summary.topProducts[0].productId, 'PRD-2');
  assert.equal(summary.lowStockProducts.length, 1);
});

test('calculateShiftMetrics computes expected cash and difference', () => {
  const m = calculateShiftMetrics({ openingCash: 200000, cashSales: 350000, actualCash: 545000 });
  assert.equal(m.expectedCash, 550000);
  assert.equal(m.cashDifference, -5000);
});

test('calculateDailyStockMutations aggregates daily logs accurately', () => {
  const logs: StockLog[] = [
    {
      id: 'STK-20261130-0001',
      clientId: '',
      productId: 'PRD-1',
      productName: 'Kopi Arabika',
      sku: 'SKU-001',
      type: 'IN',
      qtyChange: 10,
      stockBefore: 20,
      stockAfter: 30,
      referenceId: '',
      notes: '',
      createdBy: 'admin',
      _dk: '20261130',
      isDeleted: 'FALSE',
      createdAt: '2026-11-30 08:00:00',
      updatedAt: '',
    },
    {
      id: 'STK-20261130-0002',
      clientId: '',
      productId: 'PRD-1',
      productName: 'Kopi Arabika',
      sku: 'SKU-001',
      type: 'SALE',
      qtyChange: -4,
      stockBefore: 30,
      stockAfter: 26,
      referenceId: 'TRX-1',
      notes: '',
      createdBy: 'kasir1',
      _dk: '20261130',
      isDeleted: 'FALSE',
      createdAt: '2026-11-30 09:00:00',
      updatedAt: '',
    },
    {
      id: 'STK-20261130-0003',
      clientId: '',
      productId: 'PRD-1',
      productName: 'Kopi Arabika',
      sku: 'SKU-001',
      type: 'OPNAME',
      qtyChange: -1,
      stockBefore: 26,
      stockAfter: 25,
      referenceId: '',
      notes: 'Rusak',
      createdBy: 'admin',
      _dk: '20261130',
      isDeleted: 'FALSE',
      createdAt: '2026-11-30 18:00:00',
      updatedAt: '',
    },
  ];

  const rows = calculateDailyStockMutations(logs);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].stokAwal, 20);
  assert.equal(rows[0].masuk, 10);
  assert.equal(rows[0].penjualan, 4);
  assert.equal(rows[0].opname, -1);
  assert.equal(rows[0].stokAkhir, 25);
});

test('calculateOpnameLossReport computes HPP loss, omzet loss, surplus, and net impact', () => {
  const products = [makeProduct({ id: 'PRD-1', costPrice: 10000, sellPrice: 18000 })];
  const logs: StockLog[] = [
    {
      id: 'STK-1',
      clientId: '',
      productId: 'PRD-1',
      productName: 'Kopi Arabika',
      sku: 'SKU-001',
      type: 'OPNAME',
      qtyChange: -3,
      stockBefore: 10,
      stockAfter: 7,
      referenceId: '',
      notes: 'Hilang',
      createdBy: 'admin',
      _dk: '20261130',
      isDeleted: 'FALSE',
      createdAt: '2026-11-30 12:00:00',
      updatedAt: '',
    },
    {
      id: 'STK-2',
      clientId: '',
      productId: 'PRD-1',
      productName: 'Kopi Arabika',
      sku: 'SKU-001',
      type: 'OPNAME',
      qtyChange: 1,
      stockBefore: 7,
      stockAfter: 8,
      referenceId: '',
      notes: 'Ketemu',
      createdBy: 'admin',
      _dk: '20261130',
      isDeleted: 'FALSE',
      createdAt: '2026-11-30 13:00:00',
      updatedAt: '',
    },
  ];
  const report = calculateOpnameLossReport(logs, products);
  assert.equal(report.totalRecords, 2);
  assert.equal(report.totalUnitKurang, 3);
  assert.equal(report.totalUnitLebih, 1);
  assert.equal(report.totalRugiHPP, 30000);
  assert.equal(report.totalRugiOmzet, 54000);
  assert.equal(report.totalSurplusHPP, 10000);
  assert.equal(report.dampakBersih, -20000);
});

test('mergeSupplierInvoiceItems merges duplicate products using latest price and sums qty', () => {
  const p = makeProduct({ id: 'PRD-1', costPrice: 10000 });
  const merged = mergeSupplierInvoiceItems([
    { product: p, qty: 5, costPrice: 11000 },
    { product: p, qty: 3, costPrice: 12000 },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].qty, 8);
  assert.equal(merged[0].costPrice, 12000);
  assert.equal(merged[0].previousCostPrice, 10000);
  assert.equal(merged[0].subtotal, 96000);
});

test('calculateStockAssetValue and calculateReturnedQtyByProduct work as specified', () => {
  const asset = calculateStockAssetValue(makeProduct({ stock: 10, costPrice: 12000, sellPrice: 20000 }));
  assert.equal(asset.assetValue, 120000);
  assert.equal(asset.potentialRevenue, 200000);

  const returns: SupplierReturn[] = [
    {
      id: 'RTR-1',
      clientId: '',
      returnNumber: 'RTR-1',
      returnDate: '2026-11-30',
      supplierId: 'SUP-1',
      supplierName: 'PT Kopi',
      invoiceId: 'FKT-1',
      invoiceNumber: 'INV-1',
      itemsJson: '[]',
      items: [{ productId: 'PRD-1', sku: 'S1', productName: 'Kopi', unit: 'pcs', qty: 2, costPrice: 10000, subtotal: 20000 }],
      totalAmount: 20000,
      totalQty: 2,
      reason: 'Rusak',
      recordAsExpenseRefund: 'FALSE',
      expenseId: '',
      notes: '',
      createdBy: 'admin',
      _dk: '20261130',
      isDeleted: 'FALSE',
      createdAt: '',
      updatedAt: '',
    },
  ];
  const map = calculateReturnedQtyByProduct(returns);
  assert.equal(map.get('PRD-1'), 2);
});

test('supplier search filters match name, phone, invoiceNumber, reason, and exclude deleted', () => {
  const sups: Supplier[] = [
    { id: 'SUP-1', clientId: '', name: 'PT Kopi Jaya', phone: '081234', address: 'Jakarta', notes: 'Senin', productIds: [], isActive: 'TRUE', isDeleted: 'FALSE', createdAt: '', updatedAt: '' },
    { id: 'SUP-2', clientId: '', name: 'CV Deleted', phone: '089999', address: 'Bandung', notes: '', productIds: [], isActive: 'FALSE', isDeleted: 'TRUE', createdAt: '', updatedAt: '' },
  ];
  assert.equal(filterSuppliers(sups, '0812').length, 1);
  assert.equal(filterSuppliers(sups, 'bandung').length, 0);

  const invs: SupplierInvoice[] = [
    { id: 'FKT-1', clientId: '', invoiceNumber: 'INV-99', invoiceDate: '2026-11-30', supplierId: 'SUP-1', supplierName: 'PT Kopi Jaya', itemsJson: '[]', items: [], totalAmount: 10000, totalQty: 1, recordAsExpense: 'FALSE', expenseId: '', notes: 'Batch A', createdBy: 'admin', _dk: '20261130', isDeleted: 'FALSE', createdAt: '', updatedAt: '' },
  ];
  assert.equal(filterSupplierInvoices(invs, 'inv-99').length, 1);
  assert.equal(filterSupplierInvoices(invs, 'batch a').length, 1);

  const rets: SupplierReturn[] = [
    { id: 'RTR-1', clientId: '', returnNumber: 'RTR-1', returnDate: '2026-11-30', supplierId: 'SUP-1', supplierName: 'PT Kopi Jaya', invoiceId: 'FKT-1', invoiceNumber: 'INV-99', itemsJson: '[]', items: [], totalAmount: 5000, totalQty: 1, reason: 'Barang Rusak', recordAsExpenseRefund: 'FALSE', expenseId: '', notes: '', createdBy: 'admin', _dk: '20261130', isDeleted: 'FALSE', createdAt: '', updatedAt: '' },
  ];
  assert.equal(filterSupplierReturns(rets, 'rusak').length, 1);
  assert.equal(filterSupplierReturns(rets, 'tidakada').length, 0);
});

test('buildReturnableCandidateRows caps maxReturnQty by min(remainingInvoiceQty, currentStock) and supports SUPPLIER_SKU mode', () => {
  const prods = [
    makeProduct({ id: 'PRD-1', name: 'Kopi Arabika', stock: 4, costPrice: 12000 }),
    makeProduct({ id: 'PRD-2', name: 'Gula Aren', stock: 15, costPrice: 9000 }),
  ];
  const priorReturns: SupplierReturn[] = [
    {
      id: 'RTR-1',
      clientId: '',
      returnNumber: 'RTR-1',
      returnDate: '2026-11-30',
      supplierId: 'SUP-1',
      supplierName: 'PT Kopi',
      invoiceId: 'FKT-1',
      invoiceNumber: 'INV-1',
      itemsJson: '[]',
      items: [{ productId: 'PRD-1', sku: 'SKU-001', productName: 'Kopi Arabika', unit: 'pcs', qty: 3, costPrice: 11000, subtotal: 33000 }],
      totalAmount: 33000,
      totalQty: 3,
      reason: 'Rusak',
      recordAsExpenseRefund: 'FALSE',
      expenseId: '',
      notes: '',
      createdBy: 'admin',
      _dk: '20261130',
      isDeleted: 'FALSE',
      createdAt: '',
      updatedAt: '',
    },
  ];

  // Invoice had 10, already returned 3 -> remaining 7, but currentStock is 4 -> maxReturnQty = 4
  const invRows = buildReturnableCandidateRows({
    sourceMode: 'INVOICE',
    invoiceItems: [{ productId: 'PRD-1', sku: 'SKU-001', productName: 'Kopi Arabika', unit: 'pcs', qty: 10, costPrice: 11500, previousCostPrice: 10000, subtotal: 115000 }],
    priorReturnsForInvoice: priorReturns,
    products: prods,
  });
  assert.equal(invRows.length, 1);
  assert.equal(invRows[0].remainingInvoiceQty, 7);
  assert.equal(invRows[0].maxReturnQty, 4);
  assert.equal(invRows[0].defaultCostPrice, 11500);

  // Without invoice: sorted alphabetically by product name, maxReturnQty = stock
  const skuRows = buildReturnableCandidateRows({
    sourceMode: 'SUPPLIER_SKU',
    supplierProductIds: ['PRD-1', 'PRD-2'],
    products: prods,
  });
  assert.equal(skuRows.length, 2);
  assert.equal(skuRows[0].productId, 'PRD-2'); // Gula Aren before Kopi Arabika
  assert.equal(skuRows[0].maxReturnQty, 15);
  assert.equal(skuRows[1].maxReturnQty, 4);
});

test('computePaymentBreakdownShares and computeShiftDetailBreakdown calculate shares and method totals', () => {
  const shares = computePaymentBreakdownShares([
    { method: 'TUNAI', count: 2, total: 75000 },
    { method: 'QRIS', count: 1, total: 25000 },
    { method: 'TRANSFER', count: 0, total: 0 },
    { method: 'DEBIT', count: 0, total: 0 },
  ]);
  assert.equal(shares[0].sharePercent, 75);
  assert.equal(shares[1].sharePercent, 25);

  const shiftBreakdown = computeShiftDetailBreakdown([
    makeTrx({ id: 'T1', paymentMethod: 'TUNAI', grandTotal: 50000, status: 'COMPLETED' }),
    makeTrx({ id: 'T2', paymentMethod: 'QRIS', grandTotal: 30000, status: 'COMPLETED' }),
    makeTrx({ id: 'T3', paymentMethod: 'TUNAI', grandTotal: 20000, status: 'VOID' }),
  ]);
  assert.equal(shiftBreakdown.completedCount, 2);
  assert.equal(shiftBreakdown.voidCount, 1);
  assert.equal(shiftBreakdown.methodBreakdown.length, 2);
  assert.equal(shiftBreakdown.methodBreakdown[0].method, 'TUNAI');
  assert.equal(shiftBreakdown.methodBreakdown[0].total, 50000);
});

test('matchesProductBarcode, getProductUnitOptions, and isStockCapitalCategory handle multi-unit barcodes and OPEX exclusion', () => {
  const prod = makeProduct({
    unit: 'pcs',
    sku: '899100',
    sellPrice: 20000,
    additionalUnits: [
      { unitName: 'Dus', conversionFactor: 12, sellPrice: 220000, barcode: '899100-DUS' },
      { unitName: 'pcs', conversionFactor: 5, sellPrice: 90000, barcode: 'DUP' }, // duplicate base unit name skipped
      { unitName: 'Invalid', conversionFactor: 1, sellPrice: 20000, barcode: 'BAD' }, // factor < 2 skipped
    ],
  });

  assert.equal(matchesProductBarcode(prod, '899100'), true);
  assert.equal(matchesProductBarcode(prod, '899100-dus'), true);
  assert.equal(matchesProductBarcode(prod, '999999'), false);

  const opts = getProductUnitOptions(prod);
  assert.equal(opts.length, 2);
  assert.equal(opts[0].unitName, 'pcs');
  assert.equal(opts[0].conversionFactor, 1);
  assert.equal(opts[1].unitName, 'Dus');
  assert.equal(opts[1].conversionFactor, 12);

  assert.equal(isStockCapitalCategory('Pembelian Stok'), true);
  assert.equal(isStockCapitalCategory('Pembayaran Hutang Supplier'), true);
  assert.equal(isStockCapitalCategory('Retur Pembelian Stok'), true);
  assert.equal(isStockCapitalCategory('Listrik'), false);
});

test('isSupplierInvoicePaid and isSupplierInvoiceOverdue detect paid, partial, unpaid, and overdue invoices', () => {
  assert.equal(isSupplierInvoicePaid({ paymentStatus: 'PAID', remainingDebt: 0 }), true);
  assert.equal(isSupplierInvoicePaid({ paymentStatus: 'PARTIAL', remainingDebt: 50000 }), false);
  assert.equal(isSupplierInvoicePaid({ paymentStatus: 'UNPAID', remainingDebt: 0 }), true);

  assert.equal(
    isSupplierInvoiceOverdue({ paymentStatus: 'PARTIAL', remainingDebt: 50000, dueDate: '2026-11-20' }, '2026-12-01'),
    true
  );
  assert.equal(
    isSupplierInvoiceOverdue({ paymentStatus: 'UNPAID', remainingDebt: 50000, dueDate: '2026-12-15' }, '2026-12-01'),
    false
  );
  assert.equal(
    isSupplierInvoiceOverdue({ paymentStatus: 'PAID', remainingDebt: 0, dueDate: '2026-11-20' }, '2026-12-01'),
    false
  );
});

test('mergeSupplierInvoiceItems and buildReturnableCandidateRows convert multi-unit purchases/returns to base unit', () => {
  const prod = makeProduct({ id: 'PRD-1', unit: 'pcs', costPrice: 10000, stock: 30 });
  const merged = mergeSupplierInvoiceItems([
    { product: prod, qty: 2, costPrice: 114000, unitName: 'Dus', conversionFactor: 12 },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].qty, 2);
  assert.equal(merged[0].conversionFactor, 12);
  assert.equal(merged[0].baseQty, 24);
  assert.equal(merged[0].previousCostPrice, 120000);
  assert.equal(merged[0].subtotal, 228000);

  const priorReturns: SupplierReturn[] = [
    {
      id: 'RTR-2',
      clientId: '',
      returnNumber: 'RTR-2',
      returnDate: '2026-11-30',
      supplierId: 'SUP-1',
      supplierName: 'PT Kopi',
      invoiceId: 'FKT-2',
      invoiceNumber: 'INV-2',
      itemsJson: '[]',
      items: [
        {
          productId: 'PRD-1',
          sku: 'SKU-001',
          productName: 'Kopi Arabika',
          unit: 'pcs',
          qty: 4,
          conversionFactor: 1,
          baseQty: 4,
          costPrice: 9500,
          subtotal: 38000,
        },
      ],
      totalAmount: 38000,
      totalQty: 4,
      reason: 'Rusak',
      recordAsExpenseRefund: 'FALSE',
      expenseId: '',
      notes: '',
      createdBy: 'admin',
      _dk: '20261130',
      isDeleted: 'FALSE',
      createdAt: '',
      updatedAt: '',
    },
  ];

  const candidates = buildReturnableCandidateRows({
    sourceMode: 'INVOICE',
    invoiceItems: merged,
    priorReturnsForInvoice: priorReturns,
    products: [prod],
  });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].baseUnitName, 'pcs');
  assert.equal(candidates[0].invoiceQty, 24);
  assert.equal(candidates[0].alreadyReturnedQty, 4);
  assert.equal(candidates[0].remainingInvoiceQty, 20);
  assert.equal(candidates[0].maxReturnQty, 20);
  assert.equal(candidates[0].defaultCostPrice, 9500);
});


