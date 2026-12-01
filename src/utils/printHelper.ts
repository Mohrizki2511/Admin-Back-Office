import type {
  Customer,
  PrintSettings,
  Shift,
  StoreSettings,
  SupplierInvoice,
  SupplierReturn,
  Transaction,
} from '../types/pos';
import { formatNumber, formatRupiah } from './currency';

const PRINT_SETTINGS_KEY = 'kasirpro_print_settings';

export function getPrintSettings(): PrintSettings {
  try {
    const raw = localStorage.getItem(PRINT_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PrintSettings>;
      if (parsed.paperWidthMm === 58 || parsed.paperWidthMm === 80) {
        return { paperWidthMm: parsed.paperWidthMm };
      }
    }
  } catch {
    // ignore
  }
  return { paperWidthMm: 80 };
}

export function savePrintSettings(settings: PrintSettings): void {
  try {
    localStorage.setItem(PRINT_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function buildWhatsAppReceiptText(trx: Transaction, settings: StoreSettings): string {
  const lines: string[] = [
    `*${settings.storeName}*`,
    settings.storeAddress ? settings.storeAddress : '',
    settings.storePhone ? `Telp: ${settings.storePhone}` : '',
    '--------------------------------',
    `No. Nota : ${trx.invoiceNumber}`,
    `Tanggal  : ${trx.createdAt || trx.trxDate}`,
    `Kasir    : ${trx.cashierName || trx.cashierUsername}`,
    `Pelanggan: ${trx.customerName || 'Umum'}`,
    `Status   : ${trx.status}`,
    '--------------------------------',
  ].filter(Boolean);

  for (const it of trx.items) {
    lines.push(`${it.productName}`);
    lines.push(`  ${formatNumber(it.qty)} ${it.unit} x ${formatRupiah(it.price)} = ${formatRupiah(it.subtotal)}`);
  }

  lines.push('--------------------------------');
  lines.push(`Subtotal     : ${formatRupiah(trx.subtotal)}`);
  if (trx.manualDiscountAmount > 0) {
    lines.push(`Diskon       : -${formatRupiah(trx.manualDiscountAmount)}`);
  }
  if (trx.redeemDiscountAmount > 0) {
    lines.push(`Diskon Poin  : -${formatRupiah(trx.redeemDiscountAmount)} (${trx.redeemPoints} poin)`);
  }
  if (trx.taxAmount > 0) {
    lines.push(`Pajak        : ${formatRupiah(trx.taxAmount)}`);
  }
  lines.push(`*TOTAL       : ${formatRupiah(trx.grandTotal)}*`);
  lines.push(`Metode       : ${trx.paymentMethod}`);
  lines.push(`Dibayar      : ${formatRupiah(trx.amountPaid)}`);
  if (trx.changeAmount > 0) {
    lines.push(`Kembalian    : ${formatRupiah(trx.changeAmount)}`);
  }
  if (trx.status === 'VOID' && trx.voidReason) {
    lines.push(`*VOID*       : ${trx.voidReason}`);
  }
  if (trx.hasPointSnapshot === 'TRUE') {
    lines.push('--------------------------------');
    lines.push(
      `Poin: ${trx.pointsBefore} -> ${trx.pointsAfter} (+${trx.pointsEarned} / -${trx.redeemPoints})`
    );
  }
  lines.push('--------------------------------');
  lines.push(settings.receiptFooter || 'Terima kasih atas kunjungan Anda!');

  return lines.join('\n');
}

export type PrintablePayload =
  | { kind: 'RECEIPT'; transaction: Transaction }
  | { kind: 'SHIFT'; shift: Shift; shiftTransactions: Transaction[] }
  | { kind: 'SUPPLIER_INVOICE'; invoice: SupplierInvoice; supplierPhone?: string; supplierAddress?: string }
  | { kind: 'SUPPLIER_RETURN'; supplierReturn: SupplierReturn; supplierPhone?: string; supplierAddress?: string }
  | { kind: 'SUPPLIER_INVOICE_A4'; invoice: SupplierInvoice; supplierPhone?: string; supplierAddress?: string }
  | { kind: 'SUPPLIER_RETURN_A4'; supplierReturn: SupplierReturn; supplierPhone?: string; supplierAddress?: string }
  | { kind: 'CUSTOMER_BARCODE'; customer: Customer; barcodeDataUrl: string }
  | { kind: 'TEST_PRINT' };
