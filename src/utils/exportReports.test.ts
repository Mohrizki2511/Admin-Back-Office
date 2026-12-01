import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REPORT_OPTIONS,
  buildReportDocument,
  buildReportFilename,
} from './exportReports';
import type {
  DateRange,
  Expense,
  Product,
  ReportType,
  Shift,
  StockLog,
  StoreSettings,
  SupplierDebtPayment,
  SupplierInvoice,
  SupplierReturn,
  Transaction,
} from '../types/pos';

const SETTINGS: StoreSettings = {
  id: 'default',
  storeName: 'Toko Contoh',
  storeAddress: 'Jl. Merdeka No. 1',
  storePhone: '08123456789',
  receiptFooter: 'Terima kasih',
  taxPercent: 11,
  pointsPerAmount: 10000,
  redeemPointValue: 500,
  isDeleted: 'FALSE',
  createdAt: '2026-11-01 08:00:00',
  updatedAt: '2026-11-01 08:00:00',
};

const ALL_RANGE: DateRange = {
  preset: 'ALL',
  fromDk: '20260101',
  toDk: '20261231',
};

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'PRD-1',
    clientId: 'c1',
    sku: 'SKU-01',
    name: 'Kopi Susu',
    category: 'Minuman',
    unit: 'pcs',
    costPrice: 10000,
    sellPrice: 18000,
    stock: 25,
    minStock: 5,
    isActive: 'TRUE',
    isDeleted: 'FALSE',
    createdAt: '2026-11-01 08:00:00',
    updatedAt: '2026-11-01 08:00:00',
  },
];

const SAMPLE_TRANSACTIONS: Transaction[] = [
  {
    id: 'TRX-1',
    clientId: 'c-t1',
    invoiceNumber: 'INV-001',
    trxDate: '15/11/2026',
    shiftId: 'SHF-1',
    cashierId: 'u1',
    cashierUsername: 'kasir1',
    cashierName: 'Rina',
    customerId: '',
    customerName: 'Umum',
    itemsJson: '[]',
    items: [
      {
        productId: 'PRD-1',
        sku: 'SKU-01',
        productName: 'Kopi Susu',
        qty: 2,
        unit: 'pcs',
        costPrice: 10000,
        price: 18000,
        subtotal: 36000,
        conversionFactor: 1,
        baseQty: 2,
      },
    ],
    subtotal: 36000,
    discountAmount: 2000,
    manualDiscountAmount: 2000,
    redeemPoints: 0,
    redeemDiscountAmount: 0,
    pointValue: 500,
    pointsBefore: 0,
    pointsEarned: 3,
    pointsAfter: 3,
    hasPointSnapshot: 'TRUE',
    taxAmount: 3740,
    grandTotal: 37740,
    totalCost: 20000,
    paymentMethod: 'TUNAI',
    amountPaid: 40000,
    changeAmount: 2260,
    status: 'COMPLETED',
    voidReason: '',
    voidedBy: '',
    voidedAt: '',
    notes: '',
    createdAt: '2026-11-15 10:00:00',
    updatedAt: '2026-11-15 10:00:00',
    isDeleted: 'FALSE',
    _dk: '20261115',
  },
];

const SAMPLE_SHIFTS: Shift[] = [
  {
    id: 'SHF-1',
    clientId: 'c-s1',
    userId: 'u1',
    cashierUsername: 'kasir1',
    cashierName: 'Rina',
    status: 'CLOSED',
    openedAt: '2026-11-15 08:00:00',
    closedAt: '2026-11-15 16:00:00',
    openingCash: 200000,
    cashSales: 37740,
    nonCashSales: 0,
    totalSales: 37740,
    expectedCash: 237740,
    actualCash: 237740,
    cashDifference: 0,
    transactionCount: 1,
    notes: '',
    createdAt: '2026-11-15 08:00:00',
    updatedAt: '2026-11-15 16:00:00',
    isDeleted: 'FALSE',
  },
];

const SAMPLE_EXPENSES: Expense[] = [
  {
    id: 'EXP-1',
    clientId: 'c-e1',
    expenseDate: '15/11/2026',
    category: 'Listrik',
    description: 'Token PLN',
    amount: 50000,
    notes: '',
    referenceId: '',
    createdBy: 'admin',
    createdAt: '2026-11-15 09:00:00',
    updatedAt: '2026-11-15 09:00:00',
    isDeleted: 'FALSE',
    _dk: '20261115',
  },
];

const SAMPLE_LOGS: StockLog[] = [
  {
    id: 'LOG-1',
    clientId: 'c-l1',
    productId: 'PRD-1',
    productName: 'Kopi Susu',
    sku: 'SKU-01',
    type: 'OPNAME',
    qtyChange: -1,
    stockBefore: 26,
    stockAfter: 25,
    referenceId: 'OPN-1',
    notes: 'Tumpah',
    createdBy: 'admin',
    createdAt: '2026-11-15 12:00:00',
    updatedAt: '2026-11-15 12:00:00',
    isDeleted: 'FALSE',
    _dk: '20261115',
  },
];

const SAMPLE_INVOICES: SupplierInvoice[] = [
  {
    id: 'SINV-1',
    clientId: 'c-si1',
    invoiceNumber: 'FKT-2026-01',
    invoiceDate: '2026-11-10',
    supplierId: 'SUP-1',
    supplierName: 'PT Kopi Nusantara',
    itemsJson: '[]',
    items: [
      {
        productId: 'PRD-1',
        sku: 'SKU-01',
        productName: 'Kopi Susu',
        qty: 10,
        unit: 'pcs',
        costPrice: 10000,
        previousCostPrice: 9500,
        subtotal: 100000,
        conversionFactor: 1,
        baseQty: 10,
      },
    ],
    totalQty: 10,
    totalAmount: 100000,
    paymentStatus: 'PARTIAL',
    paidAmount: 40000,
    remainingDebt: 60000,
    dueDate: '2026-11-25',
    recordAsExpense: 'FALSE',
    expenseId: '',
    notes: 'Tempo 15 hari',
    createdBy: 'admin',
    createdAt: '2026-11-10 10:00:00',
    updatedAt: '2026-11-10 10:00:00',
    isDeleted: 'FALSE',
    _dk: '20261110',
  },
];

const SAMPLE_DEBT_PAYMENTS: SupplierDebtPayment[] = [
  {
    id: 'SDP-1',
    clientId: 'c-dp1',
    paymentNumber: 'BYR-01',
    paymentDate: '2026-11-12',
    supplierId: 'SUP-1',
    supplierName: 'PT Kopi Nusantara',
    invoiceId: 'SINV-1',
    invoiceNumber: 'FKT-2026-01',
    amount: 40000,
    paymentMethod: 'TRANSFER',
    recordAsExpense: 'TRUE',
    expenseId: 'EXP-2',
    notes: 'DP faktur',
    createdBy: 'admin',
    createdAt: '2026-11-12 11:00:00',
    updatedAt: '2026-11-12 11:00:00',
    isDeleted: 'FALSE',
    _dk: '20261112',
  },
];

const SAMPLE_RETURNS: SupplierReturn[] = [
  {
    id: 'SRET-1',
    clientId: 'c-sr1',
    returnNumber: 'RTR-01',
    returnDate: '2026-11-14',
    supplierId: 'SUP-1',
    supplierName: 'PT Kopi Nusantara',
    invoiceId: 'SINV-1',
    invoiceNumber: 'FKT-2026-01',
    itemsJson: '[]',
    items: [
      {
        productId: 'PRD-1',
        sku: 'SKU-01',
        productName: 'Kopi Susu',
        qty: 2,
        unit: 'pcs',
        costPrice: 10000,
        subtotal: 20000,
        conversionFactor: 1,
        baseQty: 2,
      },
    ],
    totalQty: 2,
    totalAmount: 20000,
    reason: 'Kemasan penyok',
    recordAsExpenseRefund: 'TRUE',
    expenseId: 'EXP-3',
    notes: '',
    createdBy: 'admin',
    createdAt: '2026-11-14 14:00:00',
    updatedAt: '2026-11-14 14:00:00',
    isDeleted: 'FALSE',
    _dk: '20261114',
  },
];

test('REPORT_OPTIONS covers all 15 Android report types', () => {
  assert.equal(REPORT_OPTIONS.length, 15);
  const dbOpt = REPORT_OPTIONS.find((o) => o.type === 'TARIK_DATABASE');
  assert.ok(dbOpt);
  assert.equal(dbOpt.excelOnly, true);
});

test('buildReportFilename formats safely with current date', () => {
  const filename = buildReportFilename('Laporan Pembelian/Supplier');
  assert.match(filename, /^Laporan_Pembelian_Supplier_\d{4}-\d{2}-\d{2}$/);
});

test('all 14 printable report types build valid Android sections and columnWeights', () => {
  const printableTypes = REPORT_OPTIONS.filter((o) => o.type !== 'TARIK_DATABASE').map(
    (o) => o.type
  ) as Array<Exclude<ReportType, 'TARIK_DATABASE'>>;

  for (const type of printableTypes) {
    const doc = buildReportDocument({
      type,
      range: ALL_RANGE,
      settings: SETTINGS,
      transactions: SAMPLE_TRANSACTIONS,
      products: SAMPLE_PRODUCTS,
      stockLogs: SAMPLE_LOGS,
      expenses: SAMPLE_EXPENSES,
      shifts: SAMPLE_SHIFTS,
      invoices: SAMPLE_INVOICES,
      debtPayments: SAMPLE_DEBT_PAYMENTS,
      returns: SAMPLE_RETURNS,
    });

    assert.equal(doc.storeName, 'Toko Contoh');
    assert.ok(doc.fileNamePrefix.length > 0, `${type} missing fileNamePrefix`);
    assert.ok(doc.summaryRows.length > 0, `${type} missing summaryRows`);
    assert.ok(doc.sections.length > 0, `${type} missing sections`);

    for (const sec of doc.sections) {
      assert.equal(
        sec.columnWeights.length,
        sec.headers.length,
        `${type} -> ${sec.title}: columnWeights length mismatch`
      );
      for (const row of sec.rows) {
        assert.equal(
          row.length,
          sec.headers.length,
          `${type} -> ${sec.title}: row cell count mismatch`
        );
      }
    }
  }
});

test('PEMBELIAN_SUPPLIER matches Android columns and sections', () => {
  const doc = buildReportDocument({
    type: 'PEMBELIAN_SUPPLIER',
    range: ALL_RANGE,
    settings: SETTINGS,
    transactions: SAMPLE_TRANSACTIONS,
    products: SAMPLE_PRODUCTS,
    stockLogs: SAMPLE_LOGS,
    expenses: SAMPLE_EXPENSES,
    shifts: SAMPLE_SHIFTS,
    invoices: SAMPLE_INVOICES,
    debtPayments: SAMPLE_DEBT_PAYMENTS,
    returns: SAMPLE_RETURNS,
  });

  assert.equal(doc.fileNamePrefix, 'Laporan_Pembelian_Supplier');
  assert.equal(doc.sections.length, 3);
  assert.equal(doc.sections[0].title, 'Rekap Pembelian per Supplier');
  assert.equal(doc.sections[1].title, 'Daftar Faktur Pembelian Supplier');
  assert.deepEqual(doc.sections[2].headers, [
    'Tgl Faktur',
    'No. Faktur',
    'Supplier',
    'SKU',
    'Nama Produk',
    'Qty',
    'Sat',
    'HPP Sblm',
    'HPP Beli',
    'Subtotal',
  ]);
  const lastRow = doc.sections[1].rows.at(-1);
  assert.ok(lastRow?.some((c) => c.isBold));
});

test('HUTANG_SUPPLIER includes debt payments section and remaining debt totals', () => {
  const doc = buildReportDocument({
    type: 'HUTANG_SUPPLIER',
    range: ALL_RANGE,
    settings: SETTINGS,
    transactions: SAMPLE_TRANSACTIONS,
    products: SAMPLE_PRODUCTS,
    stockLogs: SAMPLE_LOGS,
    expenses: SAMPLE_EXPENSES,
    shifts: SAMPLE_SHIFTS,
    invoices: SAMPLE_INVOICES,
    debtPayments: SAMPLE_DEBT_PAYMENTS,
    returns: SAMPLE_RETURNS,
  });

  assert.equal(doc.fileNamePrefix, 'Laporan_Hutang_Supplier');
  assert.equal(doc.sections.length, 3);
  assert.equal(doc.sections[2].title, 'Riwayat Pembayaran & Cicilan Hutang (Periode Dipilih)');
  assert.ok(
    doc.summaryRows.some((r) => r.label === 'Total Sisa Hutang Aktif' && r.value.includes('60.000'))
  );
});
