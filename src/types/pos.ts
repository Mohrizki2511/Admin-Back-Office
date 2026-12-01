export type BoolString = 'TRUE' | 'FALSE';

export type UserRole = 'admin' | 'kasir';

export interface PosUser {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  isActive: BoolString;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
}

export interface StoreSettings {
  id: string;
  storeName: string;
  storeAddress: string;
  storePhone: string;
  receiptFooter: string;
  taxPercent: number;
  pointsPerAmount: number;
  redeemPointValue: number;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
}

export interface ProductUnitOption {
  unitName: string;
  conversionFactor: number;
  sellPrice: number;
  barcode: string;
}

export interface WholesaleTier {
  minQty: number;
  unitPrice: number;
}

export interface Product {
  id: string;
  clientId: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  costPrice: number;
  previousCostPrice?: number;
  sellPrice: number;
  stock: number;
  minStock: number;
  additionalUnits?: ProductUnitOption[];
  wholesaleTiers?: WholesaleTier[];
  additionalUnitsJson?: string;
  wholesaleTiersJson?: string;
  isActive: BoolString;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
}

export type StockLogType = 'IN' | 'OUT' | 'OPNAME' | 'SALE' | 'VOID' | string;

export interface StockLog {
  id: string;
  clientId: string;
  productId: string;
  productName: string;
  sku: string;
  type: StockLogType;
  qtyChange: number;
  stockBefore: number;
  stockAfter: number;
  referenceId: string;
  notes: string;
  createdBy: string;
  _dk: string;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  clientId: string;
  name: string;
  phone: string;
  notes: string;
  points: number;
  totalSpent: number;
  transactionCount: number;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionItem {
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  qty: number;
  price: number;
  costPrice: number;
  subtotal: number;
  conversionFactor?: number;
  baseQty?: number;
}

export type PaymentMethod = 'TUNAI' | 'QRIS' | 'TRANSFER' | 'DEBIT';
export type TransactionStatus = 'COMPLETED' | 'VOID';

export interface Transaction {
  id: string;
  clientId: string;
  invoiceNumber: string;
  trxDate: string; // dd/MM/yyyy
  shiftId: string;
  cashierId: string;
  cashierUsername: string;
  cashierName: string;
  customerId: string;
  customerName: string;
  itemsJson: string;
  items: TransactionItem[];
  subtotal: number;
  discountAmount: number;
  manualDiscountAmount: number;
  redeemPoints: number;
  redeemDiscountAmount: number;
  pointValue: number;
  pointsBefore: number;
  pointsEarned: number;
  pointsAfter: number;
  hasPointSnapshot: BoolString;
  taxAmount: number;
  grandTotal: number;
  totalCost: number;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  changeAmount: number;
  status: TransactionStatus;
  voidReason: string;
  voidedBy: string;
  voidedAt: string;
  notes: string;
  _dk: string;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
}

export interface Shift {
  id: string;
  clientId: string;
  userId: string;
  cashierUsername: string;
  cashierName: string;
  status: 'OPEN' | 'CLOSED';
  openedAt: string;
  closedAt: string;
  openingCash: number;
  cashSales: number;
  nonCashSales: number;
  totalSales: number;
  expectedCash: number;
  actualCash: number;
  cashDifference: number;
  transactionCount: number;
  notes: string;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
}

export interface Expense {
  id: string;
  clientId: string;
  expenseDate: string; // dd/MM/yyyy
  category: string;
  description: string;
  amount: number;
  notes: string;
  referenceId: string;
  createdBy: string;
  _dk: string;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
  pendingSync?: boolean;
}

export interface Supplier {
  id: string;
  clientId: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
  productIds: string[];
  isActive: BoolString;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierInvoiceItem {
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  qty: number;
  costPrice: number;
  previousCostPrice: number;
  subtotal: number;
  conversionFactor?: number;
  baseQty?: number;
}

export interface SupplierInvoice {
  id: string;
  clientId: string;
  invoiceNumber: string;
  invoiceDate: string; // yyyy-MM-dd
  supplierId: string;
  supplierName: string;
  itemsJson: string;
  items: SupplierInvoiceItem[];
  totalAmount: number;
  totalQty: number;
  recordAsExpense: BoolString;
  expenseId: string;
  paymentStatus?: string; // PAID | PARTIAL | UNPAID
  paidAmount?: number;
  remainingDebt?: number;
  dueDate?: string;
  notes: string;
  createdBy: string;
  _dk: string;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierDebtPayment {
  id: string;
  clientId: string;
  paymentNumber: string;
  paymentDate: string;
  supplierId: string;
  supplierName: string;
  invoiceId: string;
  invoiceNumber: string;
  amount: number;
  paymentMethod: string;
  recordAsExpense: BoolString;
  expenseId: string;
  notes: string;
  createdBy: string;
  _dk: string;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierReturnItem {
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  qty: number;
  costPrice: number;
  subtotal: number;
  conversionFactor?: number;
  baseQty?: number;
}

export interface SupplierReturn {
  id: string;
  clientId: string;
  returnNumber: string;
  returnDate: string; // yyyy-MM-dd
  supplierId: string;
  supplierName: string;
  invoiceId: string;
  invoiceNumber: string;
  itemsJson: string;
  items: SupplierReturnItem[];
  totalAmount: number;
  totalQty: number;
  reason: string;
  recordAsExpenseRefund: BoolString;
  settlementType?: string; // DEBT_DEDUCTION | DEBT_AND_CASH | CASH_REFUND | STOCK_ONLY
  debtDeductionAmount?: number;
  expenseId: string;
  notes: string;
  createdBy: string;
  _dk: string;
  isDeleted: BoolString;
  createdAt: string;
  updatedAt: string;
}

export type DatePreset = 'ALL' | 'TODAY' | '7DAYS' | 'MONTH' | 'CUSTOM';

export interface DateRange {
  preset: DatePreset;
  fromDk: string; // yyyyMMdd
  toDk: string;   // yyyyMMdd
}

export type ToastType = 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';

export interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
}

export interface PrintSettings {
  paperWidthMm: 58 | 80;
}

export type ReportType =
  | 'DETAIL_PENJUALAN'
  | 'KEUANGAN'
  | 'GROSS_MARGIN'
  | 'DAILY_PERFORMANCE'
  | 'TAX_DISCOUNT_EROSION'
  | 'TRANSAKSI'
  | 'PENJUALAN_KASIR'
  | 'MUTASI_STOK'
  | 'OPNAME_KERUGIAN'
  | 'STOK_ASET'
  | 'PENGELUARAN'
  | 'PEMBELIAN_SUPPLIER'
  | 'HUTANG_SUPPLIER'
  | 'RETUR_SUPPLIER'
  | 'TARIK_DATABASE';

export type ExportFormat = 'XLSX' | 'PDF' | 'CSV' | 'PNG';
