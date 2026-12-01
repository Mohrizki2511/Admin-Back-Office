import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import Papa from 'papaparse';
import {
  calculateDailyStockMutations,
  calculateOpnameLossReport,
} from '../domain/calculations';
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
import { formatRupiah } from './currency';
import {
  formatDateDisplay,
  formatDateTimeDisplay,
  formatRangeLabel,
  isDkInRange,
  nowJakartaTimestamp,
  toApiDateKey,
  toComparableDateKey,
  todayJakartaIsoDate,
} from './time';

export interface ExportCell {
  text: string;
  numericValue?: number | null;
  isBold?: boolean;
}

export interface ExportTableSection {
  title: string;
  headers: string[];
  columnWeights: number[];
  rightAlignedCols: number[];
  rows: ExportCell[][];
}

export interface BuiltReportDocument {
  fileNamePrefix: string;
  title: string;
  storeName: string;
  periodLabel: string;
  generatedAt: string;
  summaryRows: Array<{ label: string; value: string }>;
  sections: ExportTableSection[];
}

export const REPORT_OPTIONS: Array<{
  type: ReportType;
  label: string;
  subtitle: string;
  needsDateRange: boolean;
  excelOnly?: boolean;
}> = [
  {
    type: 'DETAIL_PENJUALAN',
    label: '1. Laporan Detail Penjualan',
    subtitle: 'Rincian item produk terjual, qty, HPP & laba per nota',
    needsDateRange: true,
  },
  {
    type: 'KEUANGAN',
    label: '2. Laporan Keuangan',
    subtitle: 'Omzet, HPP, laba kotor/bersih, metode bayar & pengeluaran',
    needsDateRange: true,
  },
  {
    type: 'GROSS_MARGIN',
    label: '3. Laporan Gross Margin',
    subtitle: 'Omzet, HPP, laba kotor (Rp) & margin (%) per produk & kategori',
    needsDateRange: true,
  },
  {
    type: 'DAILY_PERFORMANCE',
    label: '4. Laporan Daily Performance',
    subtitle: 'Sales harian (Qty x Jual), jml struk, rata-rata belanja, HPP & margin',
    needsDateRange: true,
  },
  {
    type: 'TAX_DISCOUNT_EROSION',
    label: '5. Laporan Pajak, Diskon & Erosi Margin',
    subtitle: 'Rekap PPN, diskon struk, potongan poin & persentase margin tergerus',
    needsDateRange: true,
  },
  {
    type: 'TRANSAKSI',
    label: '6. Laporan Transaksi',
    subtitle: 'Daftar nota transaksi, diskon, pajak, metode bayar & status',
    needsDateRange: true,
  },
  {
    type: 'PENJUALAN_KASIR',
    label: '7. Laporan Penjualan Kasir',
    subtitle: 'Rekap omzet per kasir dan rincian shift kasir',
    needsDateRange: true,
  },
  {
    type: 'MUTASI_STOK',
    label: '8. Laporan Mutasi Stok Harian',
    subtitle: 'Saldo awal, penjualan, masuk, keluar, opname & saldo akhir',
    needsDateRange: true,
  },
  {
    type: 'OPNAME_KERUGIAN',
    label: '9. Laporan Opname & Potensi Kerugian',
    subtitle: 'Riwayat stok opname, selisih unit & potensi kerugian HPP/omzet',
    needsDateRange: true,
  },
  {
    type: 'STOK_ASET',
    label: '10. Laporan Stok & Aset Produk',
    subtitle: 'Daftar produk, harga modal/jual, stok & nilai aset',
    needsDateRange: false,
  },
  {
    type: 'PENGELUARAN',
    label: '11. Laporan Pengeluaran',
    subtitle: 'Daftar biaya operasional dan total pengeluaran',
    needsDateRange: true,
  },
  {
    type: 'PEMBELIAN_SUPPLIER',
    label: '12. Laporan Pembelian Supplier',
    subtitle: 'Riwayat faktur masuk, status lunas/tempo, HPP beli & rekap supplier',
    needsDateRange: true,
  },
  {
    type: 'HUTANG_SUPPLIER',
    label: '13. Laporan Hutang Tempo Supplier',
    subtitle: 'Daftar faktur tempo, jatuh tempo, sisa hutang & riwayat cicilan',
    needsDateRange: true,
  },
  {
    type: 'RETUR_SUPPLIER',
    label: '14. Laporan Retur Supplier',
    subtitle: 'Riwayat retur barang ke supplier, nilai refund & rekap per supplier',
    needsDateRange: true,
  },
  {
    type: 'TARIK_DATABASE',
    label: '15. Tarik Data Database (Excel Multi-Sheet)',
    subtitle:
      'Tarik seluruh data database Firestore, dipisah per sheet sesuai nama tabel untuk analisa Microsoft Excel',
    needsDateRange: false,
    excelOnly: true,
  },
];

const STOCK_CAPITAL_CATEGORIES = new Set([
  'pembelian stok',
  'pembayaran hutang supplier',
  'retur pembelian stok',
]);

function isStockCapitalFlow(category: string): boolean {
  return STOCK_CAPITAL_CATEGORIES.has(category.trim().toLowerCase());
}

function fmtPct(pct: number): string {
  const safe = Number.isFinite(pct) ? pct : 0;
  return `${safe.toFixed(2).replace('.', ',')}%`;
}

function cell(text: string, numericValue?: number | null, isBold = false): ExportCell {
  return { text, numericValue: numericValue ?? null, isBold };
}

function boldCell(text: string, numericValue?: number | null): ExportCell {
  return { text, numericValue: numericValue ?? null, isBold: true };
}

function resolveItemBaseQty(item: {
  qty: number;
  conversionFactor?: number;
  baseQty?: number;
}): number {
  if (typeof item.baseQty === 'number' && item.baseQty > 0) return item.baseQty;
  const factor =
    typeof item.conversionFactor === 'number' && item.conversionFactor > 0
      ? item.conversionFactor
      : 1;
  return item.qty * factor;
}

function resolveInvoicePaymentFields(inv: SupplierInvoice): {
  totalPaid: number;
  remainingDebt: number;
  isPaid: boolean;
  paymentStatus: string;
  dueDate: string;
} {
  const paidAmount = typeof inv.paidAmount === 'number' ? inv.paidAmount : undefined;
  const remainingRaw = typeof inv.remainingDebt === 'number' ? inv.remainingDebt : undefined;
  const rawStatus = (inv.paymentStatus || '').toUpperCase();
  const dueDate = inv.dueDate?.trim() || '';

  // Legacy/web invoices without debt tracking default to paid when no debt/dueDate is set
  const inferredPaid =
    paidAmount !== undefined
      ? paidAmount
      : rawStatus === 'PAID' || (!dueDate && remainingRaw === undefined)
        ? inv.totalAmount
        : 0;

  const inferredRemaining =
    remainingRaw !== undefined
      ? remainingRaw
      : rawStatus === 'PAID'
        ? 0
        : Math.max(0, inv.totalAmount - inferredPaid);

  const isPaid = rawStatus === 'PAID' || inferredRemaining <= 0.01;
  const paymentStatus = rawStatus || (isPaid ? 'PAID' : inferredPaid > 0.01 ? 'PARTIAL' : 'UNPAID');

  return {
    totalPaid: inferredPaid,
    remainingDebt: inferredRemaining,
    isPaid,
    paymentStatus,
    dueDate,
  };
}

function monthDisplay(ym: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(ym);
  return match ? `${match[2]}/${match[1]}` : ym;
}

function sortByDateDesc<T>(
  items: T[],
  getDate: (item: T) => string
): T[] {
  return [...items].sort((a, b) => getDate(b).localeCompare(getDate(a)));
}

export function buildReportDocument(params: {
  type: ReportType;
  range: DateRange;
  settings: StoreSettings;
  transactions: Transaction[];
  products: Product[];
  stockLogs: StockLog[];
  expenses: Expense[];
  shifts: Shift[];
  invoices: SupplierInvoice[];
  returns: SupplierReturn[];
  debtPayments?: SupplierDebtPayment[];
}): BuiltReportDocument {
  const { type, range, settings } = params;
  const storeName = settings.storeName?.trim() || 'KasirPro POS';
  const generatedAt = formatDateTimeDisplay(nowJakartaTimestamp());
  const meta = REPORT_OPTIONS.find((o) => o.type === type) ?? REPORT_OPTIONS[0];
  const reportTitle = meta.label.replace(/^\d+\.\s*/, '');
  const periodLabel =
    type === 'STOK_ASET' || type === 'TARIK_DATABASE'
      ? 'Semua Data Saat Ini'
      : formatRangeLabel(range);

  const trxInRange = sortByDateDesc(
    params.transactions.filter(
      (t) => t.isDeleted !== 'TRUE' && isDkInRange(t._dk || toComparableDateKey(t.trxDate || t.createdAt), range)
    ),
    (t) => t.createdAt || t.trxDate
  );
  const expInRange = sortByDateDesc(
    params.expenses.filter(
      (e) => e.isDeleted !== 'TRUE' && isDkInRange(e._dk || toComparableDateKey(e.expenseDate || e.createdAt), range)
    ),
    (e) => e.expenseDate || e.createdAt
  );
  const logsInRange = sortByDateDesc(
    params.stockLogs.filter(
      (l) => l.isDeleted !== 'TRUE' && isDkInRange(l._dk || toComparableDateKey(l.createdAt), range)
    ),
    (l) => l.createdAt
  );
  const shiftsInRange = sortByDateDesc(
    params.shifts.filter(
      (s) => s.isDeleted !== 'TRUE' && isDkInRange(toComparableDateKey(s.openedAt || s.createdAt), range)
    ),
    (s) => s.openedAt || s.createdAt
  );
  const invInRange = sortByDateDesc(
    params.invoices.filter(
      (i) => i.isDeleted !== 'TRUE' && isDkInRange(i._dk || toComparableDateKey(i.invoiceDate || i.createdAt), range)
    ),
    (i) => i.invoiceDate || i.createdAt
  );
  const retInRange = sortByDateDesc(
    params.returns.filter(
      (r) => r.isDeleted !== 'TRUE' && isDkInRange(r._dk || toComparableDateKey(r.returnDate || r.createdAt), range)
    ),
    (r) => r.returnDate || r.createdAt
  );
  const payInRange = sortByDateDesc(
    (params.debtPayments ?? []).filter(
      (p) => p.isDeleted !== 'TRUE' && isDkInRange(p._dk || toComparableDateKey(p.paymentDate || p.createdAt), range)
    ),
    (p) => p.paymentDate || p.createdAt
  );

  const activeProducts = params.products.filter((p) => p.isDeleted !== 'TRUE');
  const prodById = new Map(params.products.map((p) => [p.id, p]));

  switch (type) {
    case 'DETAIL_PENJUALAN': {
      const completed = trxInRange.filter((t) => t.status !== 'VOID');
      const rows: ExportCell[][] = [];
      let totalQty = 0;
      let totalSales = 0;
      let totalHpp = 0;
      let totalProfit = 0;

      for (const tx of completed) {
        const dtLabel = formatDateTimeDisplay(tx.createdAt || tx.trxDate);
        const nota = tx.invoiceNumber?.trim() || tx.id;
        const kasir = tx.cashierName?.trim() || tx.cashierUsername || '-';
        for (const item of tx.items) {
          const fallbackCost = prodById.get(item.productId)?.costPrice ?? 0;
          const unitCost = item.costPrice > 0 ? item.costPrice : fallbackCost;
          const baseQty = resolveItemBaseQty(item);
          const itemHpp = unitCost * baseQty;
          const itemSales = item.subtotal > 0 || item.price <= 0 ? item.subtotal : item.qty * item.price;
          const itemProfit = itemSales - itemHpp;

          totalQty += item.qty;
          totalSales += itemSales;
          totalHpp += itemHpp;
          totalProfit += itemProfit;

          rows.push([
            cell(dtLabel),
            cell(nota),
            cell(kasir),
            cell(item.productName || '-'),
            cell(String(item.qty), item.qty),
            cell(formatRupiah(item.price), item.price),
            cell(formatRupiah(itemSales), itemSales),
            cell(formatRupiah(itemHpp), itemHpp),
            cell(formatRupiah(itemProfit), itemProfit),
            cell(tx.paymentMethod),
          ]);
        }
      }

      if (rows.length > 0) {
        rows.push([
          boldCell('TOTAL'),
          boldCell(''),
          boldCell(''),
          boldCell(`${rows.length} baris`),
          boldCell(String(totalQty), totalQty),
          boldCell(''),
          boldCell(formatRupiah(totalSales), totalSales),
          boldCell(formatRupiah(totalHpp), totalHpp),
          boldCell(formatRupiah(totalProfit), totalProfit),
          boldCell(''),
        ]);
      }

      return {
        fileNamePrefix: 'Laporan_Detail_Penjualan',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Jumlah Transaksi Selesai', value: String(completed.length) },
          { label: 'Total Qty Terjual', value: String(totalQty) },
          { label: 'Total Penjualan Item', value: formatRupiah(totalSales) },
          { label: 'Total HPP', value: formatRupiah(totalHpp) },
          { label: 'Estimasi Laba Item', value: formatRupiah(totalProfit) },
        ],
        sections: [
          {
            title: 'Rincian Penjualan Item',
            headers: ['Waktu', 'No. Nota', 'Kasir', 'Produk', 'Qty', 'Harga', 'Subtotal', 'HPP', 'Laba', 'Metode'],
            columnWeights: [1.4, 1.4, 1.1, 2.0, 0.7, 1.1, 1.2, 1.1, 1.1, 0.9],
            rightAlignedCols: [4, 5, 6, 7, 8],
            rows,
          },
        ],
      };
    }

    case 'KEUANGAN': {
      const completed = trxInRange.filter((t) => t.status !== 'VOID');
      const totalRevenue = completed.reduce((acc, t) => acc + t.grandTotal, 0);
      const txCount = completed.length;
      const avgBasket = txCount > 0 ? Math.round(totalRevenue / txCount) : 0;

      let totalCost = 0;
      const paymentTotals = new Map<string, { count: number; amount: number }>();
      ['TUNAI', 'QRIS', 'TRANSFER', 'DEBIT'].forEach((m) =>
        paymentTotals.set(m, { count: 0, amount: 0 })
      );

      const topAgg = new Map<
        string,
        { name: string; qtySold: number; txIds: Set<string>; revenue: number }
      >();

      for (const tx of completed) {
        let txCost = tx.totalCost;
        if (txCost === 0 && tx.items.length > 0) {
          txCost = tx.items.reduce((sum, it) => {
            const unitCost = it.costPrice > 0 ? it.costPrice : prodById.get(it.productId)?.costPrice ?? 0;
            return sum + unitCost * resolveItemBaseQty(it);
          }, 0);
        }
        totalCost += txCost;

        const method = tx.paymentMethod || 'TUNAI';
        const pm = paymentTotals.get(method) ?? { count: 0, amount: 0 };
        pm.count += 1;
        pm.amount += tx.grandTotal;
        paymentTotals.set(method, pm);

        for (const item of tx.items) {
          const key = item.productId || item.productName;
          if (!key) continue;
          const agg = topAgg.get(key) ?? {
            name: item.productName || 'Produk',
            qtySold: 0,
            txIds: new Set<string>(),
            revenue: 0,
          };
          agg.qtySold += item.qty;
          agg.revenue += item.subtotal;
          agg.txIds.add(tx.id);
          topAgg.set(key, agg);
        }
      }

      const grossProfit = totalRevenue - totalCost;
      const grossMarginPct = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;
      const opexExpenses = expInRange.filter((e) => !isStockCapitalFlow(e.category));
      const stockCashFlows = expInRange.filter((e) => isStockCapitalFlow(e.category));
      const opexTotal = opexExpenses.reduce((acc, e) => acc + e.amount, 0);
      const stockSpendTotal = stockCashFlows.reduce((acc, e) => acc + e.amount, 0);
      const netProfit = grossProfit - opexTotal;

      const paymentRows: ExportCell[][] = Array.from(paymentTotals.entries())
        .filter(([m, v]) => v.amount > 0 || ['TUNAI', 'QRIS', 'TRANSFER', 'DEBIT'].includes(m))
        .map(([method, v]) => [
          cell(method),
          cell(String(v.count), v.count),
          cell(formatRupiah(v.amount), v.amount),
        ]);

      const topProducts = Array.from(topAgg.values())
        .sort((a, b) => b.qtySold - a.qtySold || b.revenue - a.revenue)
        .slice(0, 10);

      const topProductRows: ExportCell[][] = topProducts.map((tp, idx) => [
        cell(String(idx + 1), idx + 1),
        cell(tp.name),
        cell(String(tp.qtySold), tp.qtySold),
        cell(String(tp.txIds.size), tp.txIds.size),
        cell(formatRupiah(tp.revenue), tp.revenue),
      ]);

      const expenseRows: ExportCell[][] = opexExpenses.map((exp) => [
        cell(formatDateDisplay(exp.expenseDate || exp.createdAt)),
        cell(exp.category),
        cell(exp.description?.trim() || exp.notes?.trim() || '-'),
        cell(formatRupiah(exp.amount), exp.amount),
      ]);
      if (opexExpenses.length > 0) {
        expenseRows.push([
          boldCell('TOTAL BIAYA OPERASIONAL'),
          boldCell(''),
          boldCell(`${opexExpenses.length} item`),
          boldCell(formatRupiah(opexTotal), opexTotal),
        ]);
      }

      const stockFlowRows: ExportCell[][] = stockCashFlows.map((exp) => [
        cell(formatDateDisplay(exp.expenseDate || exp.createdAt)),
        cell(exp.category),
        cell(exp.description?.trim() || exp.notes?.trim() || '-'),
        cell(formatRupiah(exp.amount), exp.amount),
      ]);
      if (stockCashFlows.length > 0) {
        stockFlowRows.push([
          boldCell('TOTAL ARUS KAS MODAL STOK (NON-OPEX)'),
          boldCell(''),
          boldCell(`${stockCashFlows.length} item`),
          boldCell(formatRupiah(stockSpendTotal), stockSpendTotal),
        ]);
      }

      const sections: ExportTableSection[] = [
        {
          title: 'Ringkasan Keuangan (Laba Rugi Akuntansi)',
          headers: ['Komponen Keuangan', 'Nilai'],
          columnWeights: [2.2, 1.5],
          rightAlignedCols: [1],
          rows: [
            [cell('Omzet Penjualan'), cell(formatRupiah(totalRevenue), totalRevenue)],
            [cell('Jumlah Transaksi Selesai'), cell(String(txCount), txCount)],
            [cell('Rata-rata Belanja per Nota'), cell(formatRupiah(avgBasket), avgBasket)],
            [cell('Harga Pokok Penjualan (HPP)'), cell(formatRupiah(totalCost), totalCost)],
            [cell('Laba Kotor (Gross Profit)'), cell(formatRupiah(grossProfit), grossProfit)],
            [cell('Gross Margin (%)'), cell(fmtPct(grossMarginPct))],
            [cell('Biaya Operasional Toko (OPEX)'), cell(formatRupiah(opexTotal), opexTotal)],
            [
              boldCell('Laba Bersih (Laba Kotor - OPEX)'),
              boldCell(formatRupiah(netProfit), netProfit),
            ],
            [
              cell('Arus Kas Modal Stok (Info Non-OPEX)'),
              cell(formatRupiah(stockSpendTotal), stockSpendTotal),
            ],
          ],
        },
      ];

      if (paymentRows.length > 0) {
        sections.push({
          title: 'Rincian Metode Pembayaran',
          headers: ['Metode', 'Transaksi', 'Nominal'],
          columnWeights: [1.5, 1.0, 1.5],
          rightAlignedCols: [1, 2],
          rows: paymentRows,
        });
      }
      if (topProductRows.length > 0) {
        sections.push({
          title: 'Top 10 Produk Terlaris',
          headers: ['No', 'Produk', 'Qty Terjual', 'Jml Struk', 'Total Rupiah'],
          columnWeights: [0.5, 2.2, 1.0, 1.0, 1.4],
          rightAlignedCols: [0, 2, 3, 4],
          rows: topProductRows,
        });
      }
      if (expenseRows.length > 0) {
        sections.push({
          title: 'Rincian Biaya Operasional (OPEX)',
          headers: ['Tanggal', 'Kategori', 'Deskripsi', 'Nominal'],
          columnWeights: [1.1, 1.2, 2.2, 1.2],
          rightAlignedCols: [3],
          rows: expenseRows,
        });
      }
      if (stockFlowRows.length > 0) {
        sections.push({
          title: 'Rincian Arus Kas Modal Stok & Supplier (Non-OPEX)',
          headers: ['Tanggal', 'Kategori', 'Deskripsi', 'Nominal'],
          columnWeights: [1.1, 1.2, 2.2, 1.2],
          rightAlignedCols: [3],
          rows: stockFlowRows,
        });
      }

      return {
        fileNamePrefix: 'Laporan_Keuangan',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Total Omzet', value: formatRupiah(totalRevenue) },
          { label: 'Jumlah Transaksi', value: String(txCount) },
          { label: 'Rata-rata Belanja', value: formatRupiah(avgBasket) },
          { label: 'Total HPP (Barang Terjual)', value: formatRupiah(totalCost) },
          { label: 'Laba Kotor', value: formatRupiah(grossProfit) },
          { label: 'Gross Margin (%)', value: fmtPct(grossMarginPct) },
          { label: 'Biaya Operasional (OPEX)', value: formatRupiah(opexTotal) },
          { label: 'Laba Bersih (Laba Kotor - OPEX)', value: formatRupiah(netProfit) },
          { label: 'Arus Kas Modal Stok (Non-OPEX)', value: formatRupiah(stockSpendTotal) },
        ],
        sections,
      };
    }

    case 'GROSS_MARGIN': {
      const completed = trxInRange.filter((t) => t.status !== 'VOID');
      const prodMap = new Map<
        string,
        { sku: string; name: string; category: string; baseQty: number; revenue: number; hpp: number }
      >();
      const catMap = new Map<
        string,
        { category: string; skuKeys: Set<string>; baseQty: number; revenue: number; hpp: number }
      >();

      for (const tx of completed) {
        for (const item of tx.items) {
          const prod = prodById.get(item.productId);
          const key = item.productId || item.sku || item.productName || 'UNKNOWN';
          const resolvedSku = item.sku?.trim() || prod?.sku?.trim() || '';
          const resolvedName = item.productName?.trim() || prod?.name || key;
          const resolvedCat = prod?.category?.trim() || 'Umum';
          const baseQty = resolveItemBaseQty(item);
          const lineSales = item.subtotal > 0 || item.price <= 0 ? item.subtotal : item.qty * item.price;
          const unitCost = item.costPrice > 0 ? item.costPrice : prod?.costPrice ?? 0;
          const lineHpp = unitCost * baseQty;

          const pAgg = prodMap.get(key) ?? {
            sku: resolvedSku,
            name: resolvedName,
            category: resolvedCat,
            baseQty: 0,
            revenue: 0,
            hpp: 0,
          };
          pAgg.baseQty += baseQty;
          pAgg.revenue += lineSales;
          pAgg.hpp += lineHpp;
          prodMap.set(key, pAgg);

          const cAgg = catMap.get(resolvedCat) ?? {
            category: resolvedCat,
            skuKeys: new Set<string>(),
            baseQty: 0,
            revenue: 0,
            hpp: 0,
          };
          cAgg.skuKeys.add(key);
          cAgg.baseQty += baseQty;
          cAgg.revenue += lineSales;
          cAgg.hpp += lineHpp;
          catMap.set(resolvedCat, cAgg);
        }
      }

      const sortedProducts = Array.from(prodMap.values()).sort(
        (a, b) => b.revenue - b.hpp - (a.revenue - a.hpp)
      );
      const sortedCategories = Array.from(catMap.values()).sort(
        (a, b) => b.revenue - b.hpp - (a.revenue - a.hpp)
      );

      const totalQty = sortedProducts.reduce((acc, a) => acc + a.baseQty, 0);
      const totalSales = sortedProducts.reduce((acc, a) => acc + a.revenue, 0);
      const totalHpp = sortedProducts.reduce((acc, a) => acc + a.hpp, 0);
      const totalGrossProfit = totalSales - totalHpp;
      const overallMarginPct = totalSales > 0 ? (totalGrossProfit / totalSales) * 100 : 0;
      const totalNotaDiscount = completed.reduce(
        (acc, t) => acc + (t.manualDiscountAmount || 0) + (t.redeemDiscountAmount || 0),
        0
      );
      const totalTax = completed.reduce((acc, t) => acc + (t.taxAmount || 0), 0);

      const productRows: ExportCell[][] = sortedProducts.map((agg) => {
        const profit = agg.revenue - agg.hpp;
        const marginPct = agg.revenue > 0 ? (profit / agg.revenue) * 100 : 0;
        return [
          cell(agg.sku || '-'),
          cell(agg.name),
          cell(agg.category),
          cell(String(agg.baseQty), agg.baseQty),
          cell(formatRupiah(agg.revenue), agg.revenue),
          cell(formatRupiah(agg.hpp), agg.hpp),
          cell(formatRupiah(profit), profit),
          cell(fmtPct(marginPct)),
        ];
      });
      if (productRows.length > 0) {
        productRows.push([
          boldCell('TOTAL'),
          boldCell(`${sortedProducts.length} SKU`),
          boldCell(''),
          boldCell(String(totalQty), totalQty),
          boldCell(formatRupiah(totalSales), totalSales),
          boldCell(formatRupiah(totalHpp), totalHpp),
          boldCell(formatRupiah(totalGrossProfit), totalGrossProfit),
          boldCell(fmtPct(overallMarginPct)),
        ]);
      }

      const categoryRows: ExportCell[][] = sortedCategories.map((agg) => {
        const profit = agg.revenue - agg.hpp;
        const marginPct = agg.revenue > 0 ? (profit / agg.revenue) * 100 : 0;
        return [
          cell(agg.category),
          cell(String(agg.skuKeys.size), agg.skuKeys.size),
          cell(String(agg.baseQty), agg.baseQty),
          cell(formatRupiah(agg.revenue), agg.revenue),
          cell(formatRupiah(agg.hpp), agg.hpp),
          cell(formatRupiah(profit), profit),
          cell(fmtPct(marginPct)),
        ];
      });
      if (categoryRows.length > 0) {
        categoryRows.push([
          boldCell('TOTAL'),
          boldCell(String(sortedProducts.length), sortedProducts.length),
          boldCell(String(totalQty), totalQty),
          boldCell(formatRupiah(totalSales), totalSales),
          boldCell(formatRupiah(totalHpp), totalHpp),
          boldCell(formatRupiah(totalGrossProfit), totalGrossProfit),
          boldCell(fmtPct(overallMarginPct)),
        ]);
      }

      const summaryRows: Array<{ label: string; value: string }> = [
        { label: 'Transaksi Selesai', value: `${completed.length} struk` },
        { label: 'Jumlah SKU Terjual', value: `${sortedProducts.length} SKU (${totalQty} unit dasar)` },
        { label: 'Total Omzet Item', value: formatRupiah(totalSales) },
        { label: 'Total HPP', value: formatRupiah(totalHpp) },
        { label: 'Laba Kotor', value: formatRupiah(totalGrossProfit) },
        { label: 'Gross Margin (%)', value: fmtPct(overallMarginPct) },
      ];
      if (totalNotaDiscount > 0) {
        summaryRows.push({ label: 'Info Diskon & Poin Nota', value: formatRupiah(totalNotaDiscount) });
      }
      if (totalTax > 0) {
        summaryRows.push({ label: 'Info PPN Terkumpul', value: formatRupiah(totalTax) });
      }

      return {
        fileNamePrefix: 'Laporan_Gross_Margin',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows,
        sections: [
          {
            title: 'Gross Margin per Produk',
            headers: ['SKU', 'Produk', 'Kategori', 'Qty Dasar', 'Omzet (Rp)', 'HPP (Rp)', 'Laba Kotor', 'Margin (%)'],
            columnWeights: [1.1, 2.0, 1.2, 0.9, 1.3, 1.3, 1.3, 0.9],
            rightAlignedCols: [3, 4, 5, 6, 7],
            rows: productRows,
          },
          {
            title: 'Gross Margin per Kategori',
            headers: ['Kategori', 'Jml SKU', 'Qty Dasar', 'Omzet (Rp)', 'HPP (Rp)', 'Laba Kotor', 'Margin (%)'],
            columnWeights: [1.6, 0.8, 0.9, 1.3, 1.3, 1.3, 0.9],
            rightAlignedCols: [1, 2, 3, 4, 5, 6],
            rows: categoryRows,
          },
        ],
      };
    }

    case 'DAILY_PERFORMANCE': {
      const completed = trxInRange.filter((t) => t.status !== 'VOID');
      const dailyMap = new Map<
        string,
        { dateKey: string; receiptCount: number; sales: number; hpp: number }
      >();

      for (const tx of completed) {
        const apiDate = toApiDateKey(tx.trxDate || tx.createdAt);
        const dateKey = apiDate.length === 10 ? apiDate : 'Tanpa Tanggal';
        const agg = dailyMap.get(dateKey) ?? { dateKey, receiptCount: 0, sales: 0, hpp: 0 };
        agg.receiptCount += 1;
        for (const item of tx.items) {
          const itemSales = item.subtotal > 0 || item.price <= 0 ? item.subtotal : item.qty * item.price;
          const unitCost = item.costPrice > 0 ? item.costPrice : prodById.get(item.productId)?.costPrice ?? 0;
          agg.sales += itemSales;
          agg.hpp += unitCost * resolveItemBaseQty(item);
        }
        dailyMap.set(dateKey, agg);
      }

      const sortedDays = Array.from(dailyMap.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
      const dailyRows: ExportCell[][] = sortedDays.map((agg) => {
        const avgBasket = agg.receiptCount > 0 ? agg.sales / agg.receiptCount : 0;
        const grossProfit = agg.sales - agg.hpp;
        const marginPct = agg.sales > 0 ? (grossProfit / agg.sales) * 100 : 0;
        const dateDisp = agg.dateKey.length === 10 ? formatDateDisplay(agg.dateKey) : agg.dateKey;
        return [
          cell(dateDisp),
          cell(formatRupiah(agg.sales), agg.sales),
          cell(String(agg.receiptCount), agg.receiptCount),
          cell(formatRupiah(avgBasket), avgBasket),
          cell(formatRupiah(agg.hpp), agg.hpp),
          cell(formatRupiah(grossProfit), grossProfit),
          cell(fmtPct(marginPct)),
        ];
      });

      const totalSales = sortedDays.reduce((acc, d) => acc + d.sales, 0);
      const totalReceipts = sortedDays.reduce((acc, d) => acc + d.receiptCount, 0);
      const overallAvgBasket = totalReceipts > 0 ? totalSales / totalReceipts : 0;
      const totalHpp = sortedDays.reduce((acc, d) => acc + d.hpp, 0);
      const totalGrossProfit = totalSales - totalHpp;
      const overallMarginPct = totalSales > 0 ? (totalGrossProfit / totalSales) * 100 : 0;

      if (dailyRows.length > 0) {
        dailyRows.push([
          boldCell('TOTAL / RATA-RATA'),
          boldCell(formatRupiah(totalSales), totalSales),
          boldCell(String(totalReceipts), totalReceipts),
          boldCell(formatRupiah(overallAvgBasket), overallAvgBasket),
          boldCell(formatRupiah(totalHpp), totalHpp),
          boldCell(formatRupiah(totalGrossProfit), totalGrossProfit),
          boldCell(fmtPct(overallMarginPct)),
        ]);
      }

      return {
        fileNamePrefix: 'Laporan_Daily_Performance',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Jumlah Hari Aktif', value: `${sortedDays.length} hari` },
          { label: 'Total Sales (Qty x Jual)', value: formatRupiah(totalSales) },
          { label: 'Total Struk Keluar', value: `${totalReceipts} struk` },
          { label: 'Rata-rata Belanja', value: formatRupiah(overallAvgBasket) },
          { label: 'Total HPP', value: formatRupiah(totalHpp) },
          { label: 'Total Laba Kotor', value: formatRupiah(totalGrossProfit) },
          { label: 'Gross Margin (%)', value: fmtPct(overallMarginPct) },
        ],
        sections: [
          {
            title: 'Kinerja Penjualan Harian (Sales = Total Qty x Harga Jual)',
            headers: ['Tanggal', 'Sales Harian', 'Jml Struk', 'Rata-rata Belanja', 'HPP Harian', 'Laba Kotor', 'Margin (%)'],
            columnWeights: [1.1, 1.3, 0.9, 1.3, 1.3, 1.3, 0.9],
            rightAlignedCols: [1, 2, 3, 4, 5, 6],
            rows: dailyRows,
          },
        ],
      };
    }

    case 'TAX_DISCOUNT_EROSION': {
      const completed = trxInRange.filter((t) => t.status !== 'VOID');
      interface Bucket {
        key: string;
        receiptCount: number;
        grossSales: number;
        hpp: number;
        promoDiscount: number;
        pointDiscount: number;
        pointsRedeemed: number;
        taxAmount: number;
      }
      const dailyBuckets = new Map<string, Bucket>();
      const monthlyBuckets = new Map<string, Bucket>();
      const discountedReceipts: Transaction[] = [];

      const getOrPut = (map: Map<string, Bucket>, key: string): Bucket => {
        const existing = map.get(key);
        if (existing) return existing;
        const created: Bucket = {
          key,
          receiptCount: 0,
          grossSales: 0,
          hpp: 0,
          promoDiscount: 0,
          pointDiscount: 0,
          pointsRedeemed: 0,
          taxAmount: 0,
        };
        map.set(key, created);
        return created;
      };

      for (const tx of completed) {
        const rawKey = toApiDateKey(tx.trxDate || tx.createdAt);
        const dateKey = rawKey.length === 10 ? rawKey : 'Tanpa Tanggal';
        const monthKey = rawKey.length >= 7 ? rawKey.slice(0, 7) : dateKey;
        const txGross =
          tx.items.length > 0
            ? tx.items.reduce(
                (acc, it) => acc + (it.subtotal > 0 || it.price <= 0 ? it.subtotal : it.qty * it.price),
                0
              )
            : tx.subtotal;
        const txHpp = tx.items.reduce((acc, it) => {
          const unitCost = it.costPrice > 0 ? it.costPrice : prodById.get(it.productId)?.costPrice ?? 0;
          return acc + unitCost * resolveItemBaseQty(it);
        }, 0);
        const promoDisc = Math.max(0, tx.manualDiscountAmount || tx.discountAmount || 0);
        const pointDisc = Math.max(0, tx.redeemDiscountAmount || 0);
        const ptsRedeemed = Math.max(0, tx.redeemPoints || 0);
        const tax = Math.max(0, tx.taxAmount || 0);

        for (const b of [getOrPut(dailyBuckets, dateKey), getOrPut(monthlyBuckets, monthKey)]) {
          b.receiptCount += 1;
          b.grossSales += txGross;
          b.hpp += txHpp;
          b.promoDiscount += promoDisc;
          b.pointDiscount += pointDisc;
          b.pointsRedeemed += ptsRedeemed;
          b.taxAmount += tax;
        }

        if (promoDisc > 0 || pointDisc > 0 || tax > 0) {
          discountedReceipts.push(tx);
        }
      }

      const bucketToRow = (label: string, b: Bucket, isBoldRow = false): ExportCell[] => {
        const totalPromo = b.promoDiscount + b.pointDiscount;
        const netSales = Math.max(0, b.grossSales - totalPromo);
        const profitBefore = b.grossSales - b.hpp;
        const profitAfter = netSales - b.hpp;
        const marginBefore = b.grossSales > 0 ? (profitBefore / b.grossSales) * 100 : 0;
        const marginAfter = netSales > 0 ? (profitAfter / netSales) * 100 : 0;
        const erosionPct = profitBefore > 0 ? (totalPromo / profitBefore) * 100 : 0;
        return [
          cell(label, null, isBoldRow),
          cell(String(b.receiptCount), b.receiptCount, isBoldRow),
          cell(formatRupiah(b.grossSales), b.grossSales, isBoldRow),
          cell(formatRupiah(b.promoDiscount), b.promoDiscount, isBoldRow),
          cell(formatRupiah(b.pointDiscount), b.pointDiscount, isBoldRow),
          cell(formatRupiah(b.taxAmount), b.taxAmount, isBoldRow),
          cell(formatRupiah(b.hpp), b.hpp, isBoldRow),
          cell(formatRupiah(profitBefore), profitBefore, isBoldRow),
          cell(formatRupiah(profitAfter), profitAfter, isBoldRow),
          cell(fmtPct(marginBefore), null, isBoldRow),
          cell(fmtPct(marginAfter), null, isBoldRow),
          cell(fmtPct(erosionPct), null, isBoldRow),
        ];
      };

      const totalBucket: Bucket = {
        key: 'TOTAL',
        receiptCount: 0,
        grossSales: 0,
        hpp: 0,
        promoDiscount: 0,
        pointDiscount: 0,
        pointsRedeemed: 0,
        taxAmount: 0,
      };
      for (const b of dailyBuckets.values()) {
        totalBucket.receiptCount += b.receiptCount;
        totalBucket.grossSales += b.grossSales;
        totalBucket.hpp += b.hpp;
        totalBucket.promoDiscount += b.promoDiscount;
        totalBucket.pointDiscount += b.pointDiscount;
        totalBucket.pointsRedeemed += b.pointsRedeemed;
        totalBucket.taxAmount += b.taxAmount;
      }

      const monthlyRows: ExportCell[][] = Array.from(monthlyBuckets.values())
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((b) => bucketToRow(monthDisplay(b.key), b));
      if (monthlyRows.length > 0) {
        monthlyRows.push(bucketToRow('TOTAL PERIODE', totalBucket, true));
      }

      const dailyRows: ExportCell[][] = Array.from(dailyBuckets.values())
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((b) => bucketToRow(b.key.length === 10 ? formatDateDisplay(b.key) : b.key, b));
      if (dailyRows.length > 0) {
        dailyRows.push(bucketToRow('TOTAL PERIODE', totalBucket, true));
      }

      const auditRows: ExportCell[][] = discountedReceipts.map((tx) => {
        const promoDisc = Math.max(0, tx.manualDiscountAmount || tx.discountAmount || 0);
        return [
          cell(formatDateTimeDisplay(tx.createdAt || tx.trxDate)),
          cell(tx.invoiceNumber?.trim() || tx.id),
          cell(tx.cashierName?.trim() || tx.cashierUsername || '-'),
          cell(tx.customerName?.trim() || 'Umum'),
          cell(formatRupiah(tx.subtotal), tx.subtotal),
          cell(formatRupiah(promoDisc), promoDisc),
          cell(formatRupiah(tx.redeemDiscountAmount), tx.redeemDiscountAmount),
          cell(formatRupiah(tx.taxAmount), tx.taxAmount),
          cell(formatRupiah(tx.grandTotal), tx.grandTotal),
        ];
      });

      const totalPromoAll = totalBucket.promoDiscount + totalBucket.pointDiscount;
      const totalNetSales = Math.max(0, totalBucket.grossSales - totalPromoAll);
      const profitBeforeAll = totalBucket.grossSales - totalBucket.hpp;
      const profitAfterAll = totalNetSales - totalBucket.hpp;
      const marginBeforeAll =
        totalBucket.grossSales > 0 ? (profitBeforeAll / totalBucket.grossSales) * 100 : 0;
      const marginAfterAll = totalNetSales > 0 ? (profitAfterAll / totalNetSales) * 100 : 0;
      const marginDropPts = marginBeforeAll - marginAfterAll;
      const erosionTotalPct = profitBeforeAll > 0 ? (totalPromoAll / profitBeforeAll) * 100 : 0;
      const erosionPromoPct =
        profitBeforeAll > 0 ? (totalBucket.promoDiscount / profitBeforeAll) * 100 : 0;
      const erosionPointPct =
        profitBeforeAll > 0 ? (totalBucket.pointDiscount / profitBeforeAll) * 100 : 0;

      const erosionWeights = [1.1, 0.65, 1.2, 1.1, 1.05, 1.0, 1.15, 1.15, 1.15, 0.9, 0.9, 0.95];
      const headersMonthly = [
        'Bulan',
        'Struk',
        'Jual Kotor',
        'Diskon Struk',
        'Pot. Poin',
        'PPN',
        'HPP',
        'Laba Awal',
        'Laba Akhir',
        'Margin Awal',
        'Margin Akhir',
        'Laba Tergerus',
      ];
      const headersDaily = [
        'Tanggal',
        'Struk',
        'Jual Kotor',
        'Diskon Struk',
        'Pot. Poin',
        'PPN',
        'HPP',
        'Laba Awal',
        'Laba Akhir',
        'Margin Awal',
        'Margin Akhir',
        'Laba Tergerus',
      ];

      const sections: ExportTableSection[] = [
        {
          title: 'Rekap Bulanan (Pajak PPN, Diskon, Poin & Erosi Margin)',
          headers: headersMonthly,
          columnWeights: erosionWeights,
          rightAlignedCols: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
          rows: monthlyRows,
        },
        {
          title: 'Rekap Harian (Pajak PPN, Diskon, Poin & Erosi Margin)',
          headers: headersDaily,
          columnWeights: erosionWeights,
          rightAlignedCols: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
          rows: dailyRows,
        },
      ];

      if (auditRows.length > 0) {
        sections.push({
          title: 'Rincian Struk dengan Diskon / Potongan Poin / PPN',
          headers: ['Waktu', 'No. Nota', 'Kasir', 'Pelanggan', 'Subtotal', 'Diskon Struk', 'Pot. Poin', 'PPN', 'Total Nota'],
          columnWeights: [1.3, 1.3, 1.0, 1.2, 1.15, 1.1, 1.05, 1.0, 1.2],
          rightAlignedCols: [4, 5, 6, 7, 8],
          rows: auditRows,
        });
      }

      return {
        fileNamePrefix: 'Laporan_Pajak_Diskon_Margin',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Transaksi Selesai', value: `${totalBucket.receiptCount} struk` },
          { label: 'Penjualan Kotor (Sebelum Diskon)', value: formatRupiah(totalBucket.grossSales) },
          { label: 'Total HPP', value: formatRupiah(totalBucket.hpp) },
          { label: 'Laba Kotor Awal', value: `${formatRupiah(profitBeforeAll)} (${fmtPct(marginBeforeAll)})` },
          { label: 'Total Diskon / Promo Struk', value: formatRupiah(totalBucket.promoDiscount) },
          {
            label: 'Total Potongan Poin',
            value: `${formatRupiah(totalBucket.pointDiscount)} (${totalBucket.pointsRedeemed} poin)`,
          },
          { label: 'Total Beban Diskon & Poin', value: formatRupiah(totalPromoAll) },
          { label: 'Penjualan Bersih (Tanpa PPN)', value: formatRupiah(totalNetSales) },
          { label: 'Laba Kotor Akhir', value: `${formatRupiah(profitAfterAll)} (${fmtPct(marginAfterAll)})` },
          {
            label: 'Penurunan Margin (% Poin)',
            value: `${fmtPct(marginDropPts)} (${fmtPct(marginBeforeAll)} -> ${fmtPct(marginAfterAll)})`,
          },
          {
            label: 'Laba Kotor Tergerus (%)',
            value: `${fmtPct(erosionTotalPct)} (Diskon ${fmtPct(erosionPromoPct)} + Poin ${fmtPct(erosionPointPct)})`,
          },
          { label: 'Total Pajak (PPN Terkumpul)', value: formatRupiah(totalBucket.taxAmount) },
        ],
        sections,
      };
    }

    case 'TRANSAKSI': {
      const completed = trxInRange.filter((t) => t.status !== 'VOID');
      const totalOmzet = completed.reduce((a, t) => a + t.grandTotal, 0);
      const totalDiscount = completed.reduce(
        (a, t) => a + (t.manualDiscountAmount || t.discountAmount || 0) + (t.redeemDiscountAmount || 0),
        0
      );
      const totalTax = completed.reduce((a, t) => a + (t.taxAmount || 0), 0);
      const totalQtyCompleted = completed.reduce(
        (a, t) => a + t.items.reduce((s, i) => s + i.qty, 0),
        0
      );
      const totalSubtotalCompleted = completed.reduce((a, t) => a + t.subtotal, 0);

      const rows: ExportCell[][] = trxInRange.map((tx) => {
        const txQty = tx.items.reduce((s, i) => s + i.qty, 0);
        const txDisc = (tx.manualDiscountAmount || tx.discountAmount || 0) + (tx.redeemDiscountAmount || 0);
        return [
          cell(formatDateTimeDisplay(tx.createdAt || tx.trxDate)),
          cell(tx.invoiceNumber?.trim() || tx.id),
          cell(tx.cashierName?.trim() || tx.cashierUsername || '-'),
          cell(tx.customerName?.trim() || 'Umum'),
          cell(String(txQty), txQty),
          cell(formatRupiah(tx.subtotal), tx.subtotal),
          cell(formatRupiah(txDisc), txDisc),
          cell(formatRupiah(tx.taxAmount), tx.taxAmount),
          cell(formatRupiah(tx.grandTotal), tx.grandTotal),
          cell(tx.paymentMethod),
          cell(tx.status),
        ];
      });

      if (rows.length > 0) {
        rows.push([
          boldCell('TOTAL (COMPLETED)'),
          boldCell(''),
          boldCell(''),
          boldCell(`${completed.length} nota`),
          boldCell(String(totalQtyCompleted), totalQtyCompleted),
          boldCell(formatRupiah(totalSubtotalCompleted), totalSubtotalCompleted),
          boldCell(formatRupiah(totalDiscount), totalDiscount),
          boldCell(formatRupiah(totalTax), totalTax),
          boldCell(formatRupiah(totalOmzet), totalOmzet),
          boldCell(''),
          boldCell(''),
        ]);
      }

      return {
        fileNamePrefix: 'Laporan_Transaksi',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Total Nota (Semua Status)', value: String(trxInRange.length) },
          { label: 'Nota Selesai (COMPLETED)', value: String(completed.length) },
          { label: 'Nota VOID', value: String(trxInRange.length - completed.length) },
          { label: 'Total Diskon', value: formatRupiah(totalDiscount) },
          { label: 'Total Pajak', value: formatRupiah(totalTax) },
          { label: 'Total Omzet Bersih', value: formatRupiah(totalOmzet) },
        ],
        sections: [
          {
            title: 'Daftar Transaksi',
            headers: ['Waktu', 'No. Nota', 'Kasir', 'Pelanggan', 'Qty', 'Subtotal', 'Diskon', 'Pajak', 'Total', 'Metode', 'Status'],
            columnWeights: [1.3, 1.3, 1.0, 1.1, 0.6, 1.0, 0.9, 0.9, 1.1, 0.9, 0.9],
            rightAlignedCols: [4, 5, 6, 7, 8],
            rows,
          },
        ],
      };
    }

    case 'PENJUALAN_KASIR': {
      const aggMap = new Map<
        string,
        {
          cashier: string;
          completedCount: number;
          voidCount: number;
          cashSales: number;
          nonCashSales: number;
          totalSales: number;
        }
      >();
      for (const tx of trxInRange) {
        const name = tx.cashierName?.trim() || tx.cashierUsername || 'Kasir';
        const agg = aggMap.get(name) ?? {
          cashier: name,
          completedCount: 0,
          voidCount: 0,
          cashSales: 0,
          nonCashSales: 0,
          totalSales: 0,
        };
        if (tx.status === 'VOID') {
          agg.voidCount += 1;
        } else {
          agg.completedCount += 1;
          agg.totalSales += tx.grandTotal;
          if (tx.paymentMethod === 'TUNAI') agg.cashSales += tx.grandTotal;
          else agg.nonCashSales += tx.grandTotal;
        }
        aggMap.set(name, agg);
      }

      const shiftCountByCashier = new Map<string, number>();
      for (const s of shiftsInRange) {
        const name = s.cashierName?.trim() || s.cashierUsername || 'Kasir';
        shiftCountByCashier.set(name, (shiftCountByCashier.get(name) ?? 0) + 1);
        if (!aggMap.has(name)) {
          aggMap.set(name, {
            cashier: name,
            completedCount: 0,
            voidCount: 0,
            cashSales: 0,
            nonCashSales: 0,
            totalSales: 0,
          });
        }
      }

      const sortedAggs = Array.from(aggMap.values()).sort((a, b) => b.totalSales - a.totalSales);
      const cashierRows: ExportCell[][] = sortedAggs.map((agg) => {
        const sCount = shiftCountByCashier.get(agg.cashier) ?? 0;
        return [
          cell(agg.cashier),
          cell(String(sCount), sCount),
          cell(String(agg.completedCount), agg.completedCount),
          cell(String(agg.voidCount), agg.voidCount),
          cell(formatRupiah(agg.cashSales), agg.cashSales),
          cell(formatRupiah(agg.nonCashSales), agg.nonCashSales),
          cell(formatRupiah(agg.totalSales), agg.totalSales),
        ];
      });

      const grandCash = sortedAggs.reduce((a, b) => a + b.cashSales, 0);
      const grandNonCash = sortedAggs.reduce((a, b) => a + b.nonCashSales, 0);
      const grandTotal = sortedAggs.reduce((a, b) => a + b.totalSales, 0);
      const grandTrx = sortedAggs.reduce((a, b) => a + b.completedCount, 0);
      const grandVoid = sortedAggs.reduce((a, b) => a + b.voidCount, 0);

      if (cashierRows.length > 0) {
        cashierRows.push([
          boldCell('TOTAL'),
          boldCell(String(shiftsInRange.length), shiftsInRange.length),
          boldCell(String(grandTrx), grandTrx),
          boldCell(String(grandVoid), grandVoid),
          boldCell(formatRupiah(grandCash), grandCash),
          boldCell(formatRupiah(grandNonCash), grandNonCash),
          boldCell(formatRupiah(grandTotal), grandTotal),
        ]);
      }

      const shiftRows: ExportCell[][] = shiftsInRange.map((s) => [
        cell(s.cashierName?.trim() || s.cashierUsername || 'Kasir'),
        cell(formatDateTimeDisplay(s.openedAt)),
        cell(s.closedAt ? formatDateTimeDisplay(s.closedAt) : '-'),
        cell(s.status),
        cell(formatRupiah(s.openingCash), s.openingCash),
        cell(String(s.transactionCount), s.transactionCount),
        cell(formatRupiah(s.cashSales), s.cashSales),
        cell(formatRupiah(s.nonCashSales), s.nonCashSales),
        cell(formatRupiah(s.totalSales), s.totalSales),
        cell(formatRupiah(s.actualCash), s.actualCash),
        cell(formatRupiah(s.cashDifference), s.cashDifference),
      ]);

      const sections: ExportTableSection[] = [
        {
          title: 'Rekap Penjualan per Kasir',
          headers: ['Kasir', 'Shift', 'Trx Selesai', 'Void', 'Tunai', 'Non-Tunai', 'Total Omzet'],
          columnWeights: [1.6, 0.7, 0.9, 0.7, 1.3, 1.3, 1.4],
          rightAlignedCols: [1, 2, 3, 4, 5, 6],
          rows: cashierRows,
        },
      ];
      if (shiftRows.length > 0) {
        sections.push({
          title: 'Rincian Shift Kasir',
          headers: ['Kasir', 'Dibuka', 'Ditutup', 'Status', 'Modal', 'Trx', 'Tunai', 'Non-Tunai', 'Omzet', 'Fisik', 'Selisih'],
          columnWeights: [1.1, 1.2, 1.2, 0.8, 1.0, 0.6, 1.0, 1.0, 1.1, 1.0, 1.0],
          rightAlignedCols: [4, 5, 6, 7, 8, 9, 10],
          rows: shiftRows,
        });
      }

      return {
        fileNamePrefix: 'Laporan_Penjualan_Kasir',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Jumlah Kasir Aktif', value: String(aggMap.size) },
          { label: 'Total Transaksi Selesai', value: String(grandTrx) },
          { label: 'Penjualan Tunai', value: formatRupiah(grandCash) },
          { label: 'Penjualan Non-Tunai', value: formatRupiah(grandNonCash) },
          { label: 'Total Omzet Kasir', value: formatRupiah(grandTotal) },
        ],
        sections,
      };
    }

    case 'MUTASI_STOK': {
      const mutRows = calculateDailyStockMutations(logsInRange);
      const rows: ExportCell[][] = mutRows.map((r) => {
        const skuResolved = r.sku?.trim() || prodById.get(r.productId)?.sku?.trim() || r.productId;
        const isoDate =
          r.dateKey.length === 8
            ? `${r.dateKey.slice(0, 4)}-${r.dateKey.slice(4, 6)}-${r.dateKey.slice(6, 8)}`
            : r.dateKey;
        return [
          cell(isoDate),
          cell(skuResolved),
          cell(r.productName),
          cell(String(r.stokAwal), r.stokAwal),
          cell(String(r.penjualan), r.penjualan),
          cell(String(r.masuk), r.masuk),
          cell(String(r.keluar), r.keluar),
          cell(String(r.opname), r.opname),
          cell(String(r.voidQty), r.voidQty),
          boldCell(String(r.stokAkhir), r.stokAkhir),
        ];
      });

      return {
        fileNamePrefix: 'Laporan_Mutasi_Stok',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Jumlah Baris Mutasi Harian', value: String(mutRows.length) },
          { label: 'Total Penjualan (Sale)', value: String(mutRows.reduce((a, r) => a + r.penjualan, 0)) },
          { label: 'Total Stok Masuk (In)', value: String(mutRows.reduce((a, r) => a + r.masuk, 0)) },
          { label: 'Total Stok Keluar (Out)', value: String(mutRows.reduce((a, r) => a + r.keluar, 0)) },
          { label: 'Total Selisih Opname', value: String(mutRows.reduce((a, r) => a + r.opname, 0)) },
          { label: 'Total Void (Batal Transaksi)', value: String(mutRows.reduce((a, r) => a + r.voidQty, 0)) },
        ],
        sections: [
          {
            title: 'Tabel Mutasi Stok Harian',
            headers: ['Tanggal', 'SKU / ID', 'Produk', 'Awal', 'Sale', 'In', 'Out', 'Opname', 'Void', 'Akhir'],
            columnWeights: [1.1, 1.3, 2.2, 0.8, 0.7, 0.7, 0.7, 0.8, 0.7, 0.8],
            rightAlignedCols: [3, 4, 5, 6, 7, 8, 9],
            rows,
          },
        ],
      };
    }

    case 'OPNAME_KERUGIAN': {
      const op = calculateOpnameLossReport(logsInRange, params.products);
      const rows: ExportCell[][] = op.records.map((rec) => {
        const l = rec.log;
        const sign = l.qtyChange > 0 ? '+' : '';
        const statusLabel = l.qtyChange < 0 ? 'KURANG' : l.qtyChange > 0 ? 'LEBIH' : 'SESUAI';
        const resolvedSku = l.sku?.trim() || prodById.get(l.productId)?.sku?.trim() || l.productId;
        return [
          cell(formatDateTimeDisplay(l.createdAt)),
          cell(resolvedSku),
          cell(l.productName?.trim() || l.productId),
          cell(String(l.stockBefore), l.stockBefore),
          cell(String(l.stockAfter), l.stockAfter),
          cell(`${sign}${l.qtyChange}`, l.qtyChange),
          cell(statusLabel),
          cell(formatRupiah(rec.costPrice), rec.costPrice),
          cell(formatRupiah(rec.potensiRugiHPP), rec.potensiRugiHPP),
          cell(formatRupiah(rec.potensiRugiOmzet), rec.potensiRugiOmzet),
          cell(l.createdBy?.trim() || '-'),
          cell(l.notes?.trim() || '-'),
        ];
      });

      if (rows.length > 0) {
        const netUnit = op.totalUnitLebih - op.totalUnitKurang;
        const netSign = netUnit > 0 ? '+' : '';
        rows.push([
          boldCell('TOTAL'),
          boldCell(''),
          boldCell(`${op.totalRecords} catatan`),
          boldCell(''),
          boldCell(''),
          boldCell(`${netSign}${netUnit}`, netUnit),
          boldCell(`-${op.totalUnitKurang} / +${op.totalUnitLebih}`),
          boldCell(''),
          boldCell(formatRupiah(op.totalRugiHPP), op.totalRugiHPP),
          boldCell(formatRupiah(op.totalRugiOmzet), op.totalRugiOmzet),
          boldCell(''),
          boldCell(''),
        ]);
      }

      return {
        fileNamePrefix: 'Laporan_Opname_Kerugian',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          {
            label: 'Total Catatan Opname',
            value: `${op.totalRecords} (${op.shortageCount} kurang, ${op.surplusCount} lebih)`,
          },
          { label: 'Total Unit Kurang (Minus)', value: `-${op.totalUnitKurang} unit` },
          { label: 'Total Unit Lebih (Plus)', value: `+${op.totalUnitLebih} unit` },
          { label: 'Potensi Kerugian (Modal/HPP)', value: formatRupiah(op.totalRugiHPP) },
          { label: 'Potensi Kehilangan Omzet (Jual)', value: formatRupiah(op.totalRugiOmzet) },
          { label: 'Nilai Kelebihan Stok (HPP)', value: formatRupiah(op.totalSurplusHPP) },
          { label: 'Dampak Bersih Nilai Opname (HPP)', value: formatRupiah(op.dampakBersih) },
        ],
        sections: [
          {
            title: 'Rincian Opname & Potensi Kerugian Barang',
            headers: [
              'Waktu',
              'SKU',
              'Produk',
              'Sblm',
              'Ssdh',
              'Selisih',
              'Status',
              'HPP/Unit',
              'Potensi Rugi (HPP)',
              'Potensi Rugi (Jual)',
              'Oleh',
              'Catatan',
            ],
            columnWeights: [1.2, 1.1, 1.8, 0.6, 0.6, 0.7, 0.8, 1.0, 1.2, 1.2, 1.0, 1.4],
            rightAlignedCols: [3, 4, 5, 7, 8, 9],
            rows,
          },
        ],
      };
    }

    case 'STOK_ASET': {
      const sortedProds = [...activeProducts].sort((a, b) => a.name.localeCompare(b.name, 'id'));
      const totalUnits = sortedProds.reduce((acc, p) => acc + p.stock, 0);
      const totalAssetHpp = sortedProds.reduce((acc, p) => acc + p.stock * p.costPrice, 0);
      const totalSellValue = sortedProds.reduce((acc, p) => acc + p.stock * p.sellPrice, 0);
      const lowCount = sortedProds.filter((p) => p.stock <= p.minStock).length;

      const rows: ExportCell[][] = sortedProds.map((p) => {
        const assetHpp = p.stock * p.costPrice;
        const status = p.stock <= p.minStock ? 'MENIPIS' : 'AMAN';
        return [
          cell(p.sku?.trim() || p.id),
          cell(p.name),
          cell(p.category?.trim() || 'Umum'),
          cell(p.unit?.trim() || 'pcs'),
          cell(formatRupiah(p.costPrice), p.costPrice),
          cell(formatRupiah(p.sellPrice), p.sellPrice),
          cell(String(p.stock), p.stock),
          cell(String(p.minStock), p.minStock),
          cell(formatRupiah(assetHpp), assetHpp),
          cell(status),
        ];
      });

      if (rows.length > 0) {
        rows.push([
          boldCell('TOTAL'),
          boldCell(`${sortedProds.length} produk`),
          boldCell(''),
          boldCell(''),
          boldCell(''),
          boldCell(''),
          boldCell(String(totalUnits), totalUnits),
          boldCell(''),
          boldCell(formatRupiah(totalAssetHpp), totalAssetHpp),
          boldCell(`${lowCount} menipis`),
        ]);
      }

      return {
        fileNamePrefix: 'Laporan_Stok_Produk',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Total Produk', value: String(sortedProds.length) },
          { label: 'Produk Stok Menipis', value: String(lowCount) },
          { label: 'Total Unit Tersedia', value: String(totalUnits) },
          { label: 'Total Nilai Aset (HPP)', value: formatRupiah(totalAssetHpp) },
          { label: 'Potensi Nilai Jual', value: formatRupiah(totalSellValue) },
        ],
        sections: [
          {
            title: 'Daftar Stok & Nilai Aset Produk',
            headers: ['SKU / ID', 'Nama Produk', 'Kategori', 'Satuan', 'HPP', 'Harga Jual', 'Stok', 'Min', 'Nilai HPP', 'Status'],
            columnWeights: [1.2, 2.0, 1.0, 0.7, 1.0, 1.0, 0.7, 0.6, 1.2, 0.9],
            rightAlignedCols: [4, 5, 6, 7, 8],
            rows,
          },
        ],
      };
    }

    case 'PENGELUARAN': {
      const opexTotal = expInRange
        .filter((e) => !isStockCapitalFlow(e.category))
        .reduce((acc, e) => acc + e.amount, 0);
      const stockFlowTotal = expInRange
        .filter((e) => isStockCapitalFlow(e.category))
        .reduce((acc, e) => acc + e.amount, 0);
      const totalExp = expInRange.reduce((acc, e) => acc + e.amount, 0);

      const rows: ExportCell[][] = expInRange.map((e) => {
        const typeTag = isStockCapitalFlow(e.category) ? 'Modal Stok' : 'OPEX';
        return [
          cell(formatDateDisplay(e.expenseDate || e.createdAt)),
          cell(`${e.category} [${typeTag}]`),
          cell(e.description?.trim() || e.notes?.trim() || '-'),
          cell(e.createdBy?.trim() || '-'),
          cell(formatRupiah(e.amount), e.amount),
        ];
      });

      if (rows.length > 0) {
        rows.push([
          boldCell('TOTAL ARUS KAS KELUAR'),
          boldCell(''),
          boldCell(`${expInRange.length} catatan`),
          boldCell(''),
          boldCell(formatRupiah(totalExp), totalExp),
        ]);
      }

      return {
        fileNamePrefix: 'Laporan_Pengeluaran',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Jumlah Catatan', value: String(expInRange.length) },
          { label: 'Biaya Operasional (OPEX)', value: formatRupiah(opexTotal) },
          { label: 'Arus Kas Modal Stok (Non-OPEX)', value: formatRupiah(stockFlowTotal) },
          { label: 'Total Arus Kas Keluar', value: formatRupiah(totalExp) },
        ],
        sections: [
          {
            title: 'Daftar Pengeluaran & Arus Kas Keluar',
            headers: ['Tanggal', 'Kategori', 'Deskripsi', 'Oleh', 'Nominal'],
            columnWeights: [1.1, 1.4, 2.2, 1.0, 1.3],
            rightAlignedCols: [4],
            rows,
          },
        ],
      };
    }

    case 'PEMBELIAN_SUPPLIER': {
      const totalPurchase = invInRange.reduce((acc, i) => acc + i.totalAmount, 0);
      const totalQty = invInRange.reduce((acc, i) => acc + i.totalQty, 0);
      const expenseInvoices = invInRange.filter((i) => i.recordAsExpense === 'TRUE');

      let totalPaid = 0;
      let totalDebt = 0;

      const bySupplier = new Map<
        string,
        { name: string; invoiceCount: number; qty: number; paid: number; debt: number; total: number }
      >();

      const invoiceRows: ExportCell[][] = [];
      const itemRows: ExportCell[][] = [];

      for (const inv of invInRange) {
        const pf = resolveInvoicePaymentFields(inv);
        totalPaid += pf.totalPaid;
        totalDebt += pf.remainingDebt;

        const supName = inv.supplierName?.trim() || inv.supplierId || 'Supplier';
        const agg = bySupplier.get(supName) ?? {
          name: supName,
          invoiceCount: 0,
          qty: 0,
          paid: 0,
          debt: 0,
          total: 0,
        };
        agg.invoiceCount += 1;
        agg.qty += inv.totalQty;
        agg.paid += pf.totalPaid;
        agg.debt += pf.remainingDebt;
        agg.total += inv.totalAmount;
        bySupplier.set(supName, agg);

        const statusLabel = pf.isPaid ? 'LUNAS' : pf.totalPaid > 0.01 ? 'CICIL' : 'TEMPO';
        const invDateDisplay = formatDateDisplay(inv.invoiceDate || inv.createdAt);
        const invNo = inv.invoiceNumber?.trim() || inv.id;

        invoiceRows.push([
          cell(invDateDisplay),
          cell(invNo),
          cell(supName),
          cell(statusLabel),
          cell(pf.dueDate ? formatDateDisplay(pf.dueDate) : '-'),
          cell(String(inv.totalQty), inv.totalQty),
          cell(formatRupiah(inv.totalAmount), inv.totalAmount),
          cell(formatRupiah(pf.totalPaid), pf.totalPaid),
          cell(formatRupiah(pf.remainingDebt), pf.remainingDebt),
          cell(inv.notes?.trim() || '-'),
        ]);

        for (const item of inv.items) {
          itemRows.push([
            cell(invDateDisplay),
            cell(invNo),
            cell(supName),
            cell(item.sku?.trim() || item.productId),
            cell(item.productName),
            cell(String(item.qty), item.qty),
            cell(item.unit?.trim() || 'pcs'),
            cell(formatRupiah(item.previousCostPrice), item.previousCostPrice),
            cell(formatRupiah(item.costPrice), item.costPrice),
            cell(formatRupiah(item.subtotal), item.subtotal),
          ]);
        }
      }

      const supplierRows: ExportCell[][] = Array.from(bySupplier.values())
        .sort((a, b) => b.total - a.total)
        .map((agg) => [
          cell(agg.name),
          cell(String(agg.invoiceCount), agg.invoiceCount),
          cell(String(agg.qty), agg.qty),
          cell(formatRupiah(agg.paid), agg.paid),
          cell(formatRupiah(agg.debt), agg.debt),
          cell(formatRupiah(agg.total), agg.total),
        ]);
      if (supplierRows.length > 0) {
        supplierRows.push([
          boldCell('TOTAL'),
          boldCell(String(invInRange.length), invInRange.length),
          boldCell(String(totalQty), totalQty),
          boldCell(formatRupiah(totalPaid), totalPaid),
          boldCell(formatRupiah(totalDebt), totalDebt),
          boldCell(formatRupiah(totalPurchase), totalPurchase),
        ]);
      }

      if (invoiceRows.length > 0) {
        invoiceRows.push([
          boldCell('TOTAL'),
          boldCell(`${invInRange.length} faktur`),
          boldCell(''),
          boldCell(''),
          boldCell(''),
          boldCell(String(totalQty), totalQty),
          boldCell(formatRupiah(totalPurchase), totalPurchase),
          boldCell(formatRupiah(totalPaid), totalPaid),
          boldCell(formatRupiah(totalDebt), totalDebt),
          boldCell(''),
        ]);
      }

      if (itemRows.length > 0) {
        itemRows.push([
          boldCell('TOTAL'),
          boldCell(''),
          boldCell(''),
          boldCell(''),
          boldCell(`${itemRows.length} baris`),
          boldCell(String(totalQty), totalQty),
          boldCell(''),
          boldCell(''),
          boldCell(''),
          boldCell(formatRupiah(totalPurchase), totalPurchase),
        ]);
      }

      return {
        fileNamePrefix: 'Laporan_Pembelian_Supplier',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Jumlah Faktur Masuk', value: String(invInRange.length) },
          { label: 'Jumlah Supplier', value: String(bySupplier.size) },
          { label: 'Total Unit Masuk', value: `+${totalQty}` },
          { label: 'Total Nilai Pembelian', value: formatRupiah(totalPurchase) },
          { label: 'Total Sudah Dibayar', value: formatRupiah(totalPaid) },
          { label: 'Total Sisa Hutang Tempo', value: formatRupiah(totalDebt) },
          { label: 'Faktur Tercatat ke Arus Kas', value: `${expenseInvoices.length} faktur` },
        ],
        sections: [
          {
            title: 'Rekap Pembelian per Supplier',
            headers: ['Supplier', 'Jml Faktur', 'Total Qty', 'Dibayar', 'Sisa Hutang', 'Total Pembelian'],
            columnWeights: [1.8, 0.8, 0.8, 1.2, 1.2, 1.3],
            rightAlignedCols: [1, 2, 3, 4, 5],
            rows: supplierRows,
          },
          {
            title: 'Daftar Faktur Pembelian Supplier',
            headers: ['Tgl Faktur', 'No. Faktur', 'Supplier', 'Status', 'Jatuh Tempo', 'Qty', 'Total', 'Dibayar', 'Sisa Hutang', 'Catatan'],
            columnWeights: [0.95, 1.1, 1.4, 0.75, 0.95, 0.65, 1.15, 1.15, 1.15, 1.1],
            rightAlignedCols: [5, 6, 7, 8],
            rows: invoiceRows,
          },
          {
            title: 'Rincian Barang per Faktur',
            headers: ['Tgl Faktur', 'No. Faktur', 'Supplier', 'SKU', 'Nama Produk', 'Qty', 'Sat', 'HPP Sblm', 'HPP Beli', 'Subtotal'],
            columnWeights: [1.0, 1.1, 1.4, 1.0, 1.8, 0.6, 0.6, 1.0, 1.0, 1.2],
            rightAlignedCols: [5, 7, 8, 9],
            rows: itemRows,
          },
        ],
      };
    }

    case 'HUTANG_SUPPLIER': {
      const todayApi = todayJakartaIsoDate();
      const allActiveInvoices = sortByDateDesc(
        params.invoices.filter((i) => i.isDeleted !== 'TRUE'),
        (i) => i.invoiceDate || i.createdAt
      );
      const enriched = allActiveInvoices.map((inv) => ({
        inv,
        pf: resolveInvoicePaymentFields(inv),
      }));
      const tempoInvoices = enriched.filter(
        ({ pf }) => !pf.isPaid || Boolean(pf.dueDate) || pf.paymentStatus !== 'PAID'
      );
      const unpaidInvoices = tempoInvoices.filter(({ pf }) => !pf.isPaid);
      const isOverdue = (pf: ReturnType<typeof resolveInvoicePaymentFields>) =>
        !pf.isPaid && Boolean(pf.dueDate) && pf.dueDate < todayApi;
      const overdueInvoices = unpaidInvoices.filter(({ pf }) => isOverdue(pf));

      const totalTempoAmount = tempoInvoices.reduce((a, x) => a + x.inv.totalAmount, 0);
      const totalPaidAll = tempoInvoices.reduce((a, x) => a + x.pf.totalPaid, 0);
      const totalOutstanding = unpaidInvoices.reduce((a, x) => a + x.pf.remainingDebt, 0);
      const totalPaymentsInRange = payInRange.reduce((a, p) => a + p.amount, 0);

      const bySupplier = new Map<
        string,
        { name: string; openInvoices: number; overdueCount: number; totalAmount: number; paidAmount: number; remainingDebt: number }
      >();
      for (const { inv, pf } of unpaidInvoices) {
        const sName = inv.supplierName?.trim() || inv.supplierId || 'Supplier';
        const agg = bySupplier.get(sName) ?? {
          name: sName,
          openInvoices: 0,
          overdueCount: 0,
          totalAmount: 0,
          paidAmount: 0,
          remainingDebt: 0,
        };
        agg.openInvoices += 1;
        if (isOverdue(pf)) agg.overdueCount += 1;
        agg.totalAmount += inv.totalAmount;
        agg.paidAmount += pf.totalPaid;
        agg.remainingDebt += pf.remainingDebt;
        bySupplier.set(sName, agg);
      }

      const supplierDebtRows: ExportCell[][] = Array.from(bySupplier.values())
        .sort((a, b) => b.remainingDebt - a.remainingDebt)
        .map((agg) => [
          cell(agg.name),
          cell(String(agg.openInvoices), agg.openInvoices),
          cell(String(agg.overdueCount), agg.overdueCount),
          cell(formatRupiah(agg.totalAmount), agg.totalAmount),
          cell(formatRupiah(agg.paidAmount), agg.paidAmount),
          boldCell(formatRupiah(agg.remainingDebt), agg.remainingDebt),
        ]);
      if (supplierDebtRows.length > 0) {
        const sumUnpaidTotal = unpaidInvoices.reduce((a, x) => a + x.inv.totalAmount, 0);
        const sumUnpaidPaid = unpaidInvoices.reduce((a, x) => a + x.pf.totalPaid, 0);
        supplierDebtRows.push([
          boldCell('TOTAL HUTANG AKTIF'),
          boldCell(String(unpaidInvoices.length), unpaidInvoices.length),
          boldCell(String(overdueInvoices.length), overdueInvoices.length),
          boldCell(formatRupiah(sumUnpaidTotal), sumUnpaidTotal),
          boldCell(formatRupiah(sumUnpaidPaid), sumUnpaidPaid),
          boldCell(formatRupiah(totalOutstanding), totalOutstanding),
        ]);
      }

      const invoiceRows: ExportCell[][] = tempoInvoices.map(({ inv, pf }) => {
        const statusLabel = pf.isPaid
          ? 'LUNAS'
          : isOverdue(pf)
            ? 'JATUH TEMPO'
            : pf.totalPaid > 0.01
              ? 'CICIL'
              : 'BELUM LUNAS';
        return [
          cell(formatDateDisplay(inv.invoiceDate || inv.createdAt)),
          cell(inv.invoiceNumber?.trim() || inv.id),
          cell(inv.supplierName?.trim() || inv.supplierId),
          cell(pf.dueDate ? formatDateDisplay(pf.dueDate) : '-'),
          cell(statusLabel),
          cell(formatRupiah(inv.totalAmount), inv.totalAmount),
          cell(formatRupiah(pf.totalPaid), pf.totalPaid),
          cell(formatRupiah(pf.remainingDebt), pf.remainingDebt),
        ];
      });
      if (invoiceRows.length > 0) {
        invoiceRows.push([
          boldCell('TOTAL'),
          boldCell(`${tempoInvoices.length} faktur`),
          boldCell(''),
          boldCell(''),
          boldCell(''),
          boldCell(formatRupiah(totalTempoAmount), totalTempoAmount),
          boldCell(formatRupiah(totalPaidAll), totalPaidAll),
          boldCell(formatRupiah(totalOutstanding), totalOutstanding),
        ]);
      }

      const paymentRows: ExportCell[][] = payInRange.map((pay) => [
        cell(formatDateDisplay(pay.paymentDate || pay.createdAt)),
        cell(pay.paymentNumber?.trim() || pay.id),
        cell(pay.invoiceNumber?.trim() || pay.invoiceId),
        cell(pay.supplierName?.trim() || pay.supplierId),
        cell(pay.paymentMethod),
        cell(formatRupiah(pay.amount), pay.amount),
        cell(pay.notes?.trim() || '-'),
      ]);
      if (paymentRows.length > 0) {
        paymentRows.push([
          boldCell('TOTAL CICILAN PERIODE'),
          boldCell(`${payInRange.length} bayar`),
          boldCell(''),
          boldCell(''),
          boldCell(''),
          boldCell(formatRupiah(totalPaymentsInRange), totalPaymentsInRange),
          boldCell(''),
        ]);
      }

      const sections: ExportTableSection[] = [
        {
          title: 'Rekap Sisa Hutang per Supplier',
          headers: ['Supplier', 'Faktur Aktif', 'Jatuh Tempo', 'Total Faktur', 'Dibayar', 'Sisa Hutang'],
          columnWeights: [1.8, 0.85, 0.85, 1.2, 1.2, 1.3],
          rightAlignedCols: [1, 2, 3, 4, 5],
          rows: supplierDebtRows,
        },
        {
          title: 'Daftar Faktur Tempo Supplier',
          headers: ['Tgl Faktur', 'No. Faktur', 'Supplier', 'Jatuh Tempo', 'Status', 'Total', 'Dibayar', 'Sisa Hutang'],
          columnWeights: [0.95, 1.15, 1.4, 0.95, 0.95, 1.15, 1.15, 1.15],
          rightAlignedCols: [5, 6, 7],
          rows: invoiceRows,
        },
      ];
      if (paymentRows.length > 0) {
        sections.push({
          title: 'Riwayat Pembayaran & Cicilan Hutang (Periode Dipilih)',
          headers: ['Tgl Bayar', 'No. Bayar', 'No. Faktur', 'Supplier', 'Metode', 'Nominal', 'Catatan'],
          columnWeights: [0.95, 1.15, 1.1, 1.35, 0.8, 1.2, 1.3],
          rightAlignedCols: [5],
          rows: paymentRows,
        });
      }

      return {
        fileNamePrefix: 'Laporan_Hutang_Supplier',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Faktur Belum Lunas', value: `${unpaidInvoices.length} faktur` },
          { label: 'Faktur Jatuh Tempo', value: `${overdueInvoices.length} faktur` },
          { label: 'Total Sisa Hutang Aktif', value: formatRupiah(totalOutstanding) },
          {
            label: 'Pembayaran Hutang (Periode)',
            value: `${payInRange.length} transaksi (${formatRupiah(totalPaymentsInRange)})`,
          },
        ],
        sections,
      };
    }

    case 'RETUR_SUPPLIER':
    default: {
      const totalReturnAmount = retInRange.reduce((acc, r) => acc + r.totalAmount, 0);
      const totalQty = retInRange.reduce((acc, r) => acc + r.totalQty, 0);
      const refundReturns = retInRange.filter((r) => r.recordAsExpenseRefund === 'TRUE');
      const refundTotal = refundReturns.reduce((acc, r) => acc + r.totalAmount, 0);

      const bySupplier = new Map<
        string,
        { name: string; returnCount: number; qty: number; refundCount: number; total: number }
      >();
      const itemRows: ExportCell[][] = [];

      const returnRows: ExportCell[][] = retInRange.map((ret) => {
        const sName = ret.supplierName?.trim() || ret.supplierId || 'Supplier';
        const agg = bySupplier.get(sName) ?? {
          name: sName,
          returnCount: 0,
          qty: 0,
          refundCount: 0,
          total: 0,
        };
        agg.returnCount += 1;
        agg.qty += ret.totalQty;
        if (ret.recordAsExpenseRefund === 'TRUE') agg.refundCount += 1;
        agg.total += ret.totalAmount;
        bySupplier.set(sName, agg);

        const retDateDisplay = formatDateDisplay(ret.returnDate || ret.createdAt);
        const retNo = ret.returnNumber?.trim() || ret.id;
        const invNo = ret.invoiceNumber?.trim() || '-';

        for (const item of ret.items) {
          itemRows.push([
            cell(retDateDisplay),
            cell(retNo),
            cell(invNo),
            cell(sName),
            cell(item.sku?.trim() || item.productId),
            cell(item.productName),
            cell(String(item.qty), item.qty),
            cell(item.unit?.trim() || 'pcs'),
            cell(formatRupiah(item.costPrice), item.costPrice),
            cell(formatRupiah(item.subtotal), item.subtotal),
          ]);
        }

        return [
          cell(retDateDisplay),
          cell(retNo),
          cell(ret.invoiceNumber?.trim() || 'Tanpa Faktur'),
          cell(sName),
          cell(String(ret.items.length), ret.items.length),
          cell(String(ret.totalQty), ret.totalQty),
          cell(formatRupiah(ret.totalAmount), ret.totalAmount),
          cell(ret.recordAsExpenseRefund === 'TRUE' ? `Ya (${ret.expenseId})` : 'Tidak'),
          cell(ret.reason?.trim() || '-'),
          cell(ret.createdBy?.trim() || '-'),
        ];
      });

      const supplierRows: ExportCell[][] = Array.from(bySupplier.values())
        .sort((a, b) => b.total - a.total)
        .map((agg) => [
          cell(agg.name),
          cell(String(agg.returnCount), agg.returnCount),
          cell(String(agg.qty), agg.qty),
          cell(`${agg.refundCount} nota`, agg.refundCount),
          cell(formatRupiah(agg.total), agg.total),
        ]);
      if (supplierRows.length > 0) {
        supplierRows.push([
          boldCell('TOTAL'),
          boldCell(String(retInRange.length), retInRange.length),
          boldCell(String(totalQty), totalQty),
          boldCell(`${refundReturns.length} nota`, refundReturns.length),
          boldCell(formatRupiah(totalReturnAmount), totalReturnAmount),
        ]);
      }

      if (returnRows.length > 0) {
        const totalSkuCount = retInRange.reduce((a, r) => a + r.items.length, 0);
        returnRows.push([
          boldCell('TOTAL'),
          boldCell(`${retInRange.length} nota`),
          boldCell(''),
          boldCell(''),
          boldCell(String(totalSkuCount), totalSkuCount),
          boldCell(String(totalQty), totalQty),
          boldCell(formatRupiah(totalReturnAmount), totalReturnAmount),
          boldCell(''),
          boldCell(''),
          boldCell(''),
        ]);
      }

      if (itemRows.length > 0) {
        itemRows.push([
          boldCell('TOTAL'),
          boldCell(''),
          boldCell(''),
          boldCell(''),
          boldCell(''),
          boldCell(`${itemRows.length} baris`),
          boldCell(String(totalQty), totalQty),
          boldCell(''),
          boldCell(''),
          boldCell(formatRupiah(totalReturnAmount), totalReturnAmount),
        ]);
      }

      return {
        fileNamePrefix: 'Laporan_Retur_Supplier',
        title: reportTitle,
        storeName,
        periodLabel,
        generatedAt,
        summaryRows: [
          { label: 'Jumlah Nota Retur', value: String(retInRange.length) },
          { label: 'Jumlah Supplier', value: String(bySupplier.size) },
          { label: 'Total Unit Diretur', value: `-${totalQty}` },
          { label: 'Total Nilai Retur', value: formatRupiah(totalReturnAmount) },
          {
            label: 'Tercatat Refund Pengeluaran',
            value: `${refundReturns.length} nota (${formatRupiah(refundTotal)})`,
          },
        ],
        sections: [
          {
            title: 'Rekap Retur per Supplier',
            headers: ['Supplier', 'Jml Retur', 'Total Qty', 'Refund Biaya', 'Total Nilai Retur'],
            columnWeights: [2.0, 0.9, 0.9, 1.1, 1.4],
            rightAlignedCols: [1, 2, 3, 4],
            rows: supplierRows,
          },
          {
            title: 'Daftar Nota Retur Supplier',
            headers: ['Tgl Retur', 'No. Retur', 'Ref Faktur', 'Supplier', 'SKU', 'Qty', 'Nilai Retur', 'Refund', 'Alasan', 'Oleh'],
            columnWeights: [1.0, 1.1, 1.1, 1.4, 0.6, 0.7, 1.2, 1.0, 1.3, 0.9],
            rightAlignedCols: [4, 5, 6],
            rows: returnRows,
          },
          {
            title: 'Rincian Barang Retur',
            headers: ['Tgl Retur', 'No. Retur', 'Ref Faktur', 'Supplier', 'SKU', 'Nama Produk', 'Qty', 'Sat', 'HPP Satuan', 'Subtotal'],
            columnWeights: [1.0, 1.1, 1.0, 1.3, 1.0, 1.8, 0.6, 0.6, 1.0, 1.2],
            rightAlignedCols: [6, 8, 9],
            rows: itemRows,
          },
        ],
      };
    }
  }
}

export function buildReportFilename(prefix: string): string {
  const safePrefix = prefix.replace(/[^A-Za-z0-9._-]/g, '_');
  const safeSuffix = todayJakartaIsoDate().replace(/[^A-Za-z0-9._-]/g, '_');
  return `${safePrefix}_${safeSuffix}`;
}

function triggerDownloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================================
// EXCEL (.xlsx) — MATCHING ANDROID ReportExporter.kt 1:1
// ============================================================================

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

export async function exportReportAsExcel(
  docReport: BuiltReportDocument,
  fileBase = buildReportFilename(docReport.fileNamePrefix)
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'KasirPro POS';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Laporan');
  const maxCols = Math.max(
    2,
    ...docReport.sections.map((s) => s.headers.length)
  );
  const colWidths = Array.from({ length: maxCols }, () => 12);
  const trackWidth = (idx: number, text: string) => {
    if (idx < colWidths.length) {
      colWidths[idx] = Math.min(44, Math.max(colWidths[idx], (text?.length || 0) + 4));
    }
  };

  const titleRow = sheet.addRow([docReport.title]);
  titleRow.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF065F46' } };

  const addMetaRow = (label: string, value: string, bordered = false) => {
    trackWidth(0, label);
    trackWidth(1, value);
    const row = sheet.addRow([label, value]);
    row.font = { name: 'Calibri', size: 11, color: { argb: 'FF0F172A' } };
    if (bordered) {
      row.getCell(1).border = THIN_BORDER;
      row.getCell(2).border = THIN_BORDER;
    }
  };

  addMetaRow('Toko', docReport.storeName);
  addMetaRow('Periode', docReport.periodLabel);
  addMetaRow('Dicetak', docReport.generatedAt);
  sheet.addRow([]);

  if (docReport.summaryRows.length > 0) {
    const rTitle = sheet.addRow(['RINGKASAN']);
    rTitle.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
    rTitle.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    for (const pair of docReport.summaryRows) {
      addMetaRow(pair.label, pair.value, true);
    }
    sheet.addRow([]);
  }

  for (const section of docReport.sections) {
    if (section.title.trim()) {
      const sTitle = sheet.addRow([section.title]);
      sTitle.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
      sTitle.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    }
    if (section.headers.length > 0) {
      section.headers.forEach((h, idx) => trackWidth(idx, h));
      const hRow = sheet.addRow(section.headers);
      hRow.eachCell((cellItem, colIdx) => {
        cellItem.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
        cellItem.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF065F46' } };
        cellItem.border = THIN_BORDER;
        if (section.rightAlignedCols.includes(colIdx - 1)) {
          cellItem.alignment = { horizontal: 'right' };
        }
      });
    }

    for (const rowCells of section.rows) {
      const values = section.headers.map((_, idx) => {
        const c = rowCells[idx];
        if (!c) return '';
        trackWidth(idx, c.text);
        if (c.numericValue !== null && c.numericValue !== undefined && Number.isFinite(c.numericValue)) {
          return c.numericValue;
        }
        return c.text;
      });
      const r = sheet.addRow(values);
      section.headers.forEach((_, idx) => {
        const c = rowCells[idx];
        const cellItem = r.getCell(idx + 1);
        const isBold = Boolean(c?.isBold);
        const hasNum =
          c?.numericValue !== null && c?.numericValue !== undefined && Number.isFinite(c.numericValue);

        cellItem.border = THIN_BORDER;
        cellItem.font = {
          name: 'Calibri',
          size: 11,
          bold: isBold,
          color: { argb: isBold ? 'FF0F172A' : 'FF000000' },
        };
        if (isBold) {
          cellItem.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        }
        if (hasNum) {
          cellItem.numFmt = Number.isInteger(c!.numericValue) ? '#,##0' : '#,##0.##';
        }
        if (section.rightAlignedCols.includes(idx) || hasNum) {
          cellItem.alignment = { horizontal: 'right' };
        }
      });
    }
    sheet.addRow([]);
  }

  colWidths.forEach((w, idx) => {
    sheet.getColumn(idx + 1).width = w;
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownloadBlob(blob, `${fileBase}.xlsx`);
}

// Android PosRepository.kt 13-sheet exact table & column order
const DATABASE_TABLE_SPECS: Array<{ name: string; columns: string[] }> = [
  {
    name: 'transactions',
    columns: [
      '_docId', 'id', 'invoiceNumber', 'trxDate', 'createdAt', 'status',
      'shiftId', 'cashierId', 'cashierUsername', 'cashierName',
      'customerId', 'customerName', 'itemsSummary', 'subtotal',
      'manualDiscountAmount', 'redeemPoints', 'redeemDiscountAmount',
      'discountAmount', 'taxAmount', 'grandTotal', 'totalCost',
      'paymentMethod', 'amountPaid', 'changeAmount',
      'pointsBefore', 'pointsEarned', 'pointsAfter', 'pointValue',
      'hasPointSnapshot', 'voidReason', 'voidedBy', 'voidedAt',
      'notes', 'itemsJson', 'clientId', 'updatedAt', 'isDeleted', '_dk',
    ],
  },
  {
    name: 'products',
    columns: [
      '_docId', 'id', 'sku', 'name', 'category', 'unit',
      'costPrice', 'sellPrice', 'stock', 'minStock',
      'additionalUnitsJson', 'wholesaleTiersJson', 'isActive',
      'clientId', 'createdAt', 'updatedAt', 'isDeleted',
    ],
  },
  {
    name: 'stock_logs',
    columns: [
      '_docId', 'id', 'productId', 'productName', 'sku', 'type',
      'qtyChange', 'stockBefore', 'stockAfter', 'referenceId',
      'notes', 'createdBy', 'createdAt', 'updatedAt', 'clientId',
      'isDeleted', '_dk',
    ],
  },
  {
    name: 'customers',
    columns: [
      '_docId', 'id', 'name', 'phone', 'points', 'totalSpent',
      'transactionCount', 'notes', 'clientId', 'createdAt', 'updatedAt', 'isDeleted',
    ],
  },
  {
    name: 'shifts',
    columns: [
      '_docId', 'id', 'cashierUsername', 'cashierName', 'userId', 'status',
      'openedAt', 'closedAt', 'openingCash', 'cashSales', 'nonCashSales',
      'totalSales', 'expectedCash', 'actualCash', 'cashDifference',
      'transactionCount', 'notes', 'clientId', 'updatedAt', 'isDeleted',
    ],
  },
  {
    name: 'expenses',
    columns: [
      '_docId', 'id', 'expenseDate', 'category', 'description', 'amount',
      'notes', 'createdBy', 'createdAt', 'updatedAt', 'clientId',
      'isDeleted', '_dk',
    ],
  },
  {
    name: 'suppliers',
    columns: [
      '_docId', 'id', 'name', 'phone', 'address', 'productIds',
      'isActive', 'notes', 'clientId', 'createdAt', 'updatedAt', 'isDeleted',
    ],
  },
  {
    name: 'supplier_invoices',
    columns: [
      '_docId', 'id', 'invoiceNumber', 'invoiceDate', 'supplierId', 'supplierName',
      'itemsSummary', 'totalQty', 'totalAmount', 'paymentStatus', 'paidAmount',
      'remainingDebt', 'dueDate', 'recordAsExpense', 'expenseId',
      'notes', 'itemsJson', 'createdBy', 'createdAt', 'updatedAt', 'clientId',
      'isDeleted', '_dk',
    ],
  },
  {
    name: 'supplier_debt_payments',
    columns: [
      '_docId', 'id', 'paymentNumber', 'paymentDate', 'supplierId', 'supplierName',
      'invoiceId', 'invoiceNumber', 'amount', 'paymentMethod',
      'recordAsExpense', 'expenseId', 'notes', 'createdBy', 'createdAt',
      'updatedAt', 'clientId', 'isDeleted', '_dk',
    ],
  },
  {
    name: 'supplier_returns',
    columns: [
      '_docId', 'id', 'returnNumber', 'returnDate', 'supplierId', 'supplierName',
      'invoiceId', 'invoiceNumber', 'itemsSummary', 'totalQty', 'totalAmount',
      'reason', 'settlementType', 'debtDeductionAmount', 'recordAsExpenseRefund',
      'expenseId', 'notes', 'itemsJson',
      'createdBy', 'createdAt', 'updatedAt', 'clientId', 'isDeleted', '_dk',
    ],
  },
  {
    name: 'users',
    columns: [
      '_docId', 'id', 'username', 'fullName', 'role', 'isActive',
      'createdAt', 'updatedAt', 'isDeleted',
    ],
  },
  {
    name: 'store_settings',
    columns: [
      '_docId', 'storeName', 'storeAddress', 'storePhone', 'receiptFooter',
      'taxPercent', 'pointsPerAmount', 'redeemPointValue',
      'updatedAt', 'isDeleted',
    ],
  },
  {
    name: '_counters',
    columns: ['_docId', 'count', 'seq', 'updatedAt'],
  },
];

export async function exportDatabaseMultiSheetExcel(
  collections: Record<string, Array<Record<string, unknown>>>,
  fileBase = buildReportFilename('Database_KasirPro')
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'KasirPro POS';
  wb.created = new Date();

  for (const spec of DATABASE_TABLE_SPECS) {
    const rawRows = collections[spec.name] ?? [];
    const sheet = wb.addWorksheet(spec.name.slice(0, 31));

    const headerSet = new Set<string>(spec.columns);
    for (const r of rawRows) {
      Object.keys(r).forEach((k) => {
        if (k !== 'pin') headerSet.add(k);
      });
    }
    const headers = Array.from(headerSet);

    const colWidths = headers.map((h) => Math.min(48, Math.max(12, h.length + 4)));
    const headerRow = sheet.addRow(headers);
    headerRow.eachCell((cellItem) => {
      cellItem.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cellItem.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF065F46' } };
      cellItem.border = THIN_BORDER;
    });

    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    if (headers.length > 0 && rawRows.length > 0) {
      sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: rawRows.length + 1, column: headers.length },
      };
    }

    for (const rowObj of rawRows) {
      const rowValues = headers.map((h, idx) => {
        const val = rowObj[h];
        let out: string | number = '';
        if (val === undefined || val === null) {
          out = '';
        } else if (typeof val === 'number' && Number.isFinite(val)) {
          out = val;
        } else if (typeof val === 'boolean') {
          out = val ? 'TRUE' : 'FALSE';
        } else if (typeof val === 'object') {
          out = JSON.stringify(val);
        } else {
          out = String(val);
        }
        const dispLen = typeof out === 'number' ? String(out).length : out.length;
        colWidths[idx] = Math.min(48, Math.max(colWidths[idx], Math.min(dispLen, 42) + 4));
        return out;
      });
      const r = sheet.addRow(rowValues);
      headers.forEach((_, idx) => {
        const cellItem = r.getCell(idx + 1);
        cellItem.border = THIN_BORDER;
        cellItem.font = { name: 'Calibri', size: 11 };
        const v = rowValues[idx];
        if (typeof v === 'number') {
          cellItem.numFmt = Number.isInteger(v) ? '#,##0' : '#,##0.##';
          cellItem.alignment = { horizontal: 'right' };
        }
      });
    }

    colWidths.forEach((w, idx) => {
      sheet.getColumn(idx + 1).width = w;
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownloadBlob(blob, `${fileBase}.xlsx`);
}

// ============================================================================
// PDF (.pdf) — MATCHING ANDROID ReportExporter.kt 1:1
// ============================================================================

function computeColumnWidths(section: ExportTableSection, totalWidth: number): number[] {
  const count = section.headers.length;
  if (count === 0) return [];
  const weights =
    section.columnWeights.length === count
      ? section.columnWeights
      : Array.from({ length: count }, () => 1);
  const sum = Math.max(1, weights.reduce((a, b) => a + b, 0));
  return weights.map((w) => (w / sum) * totalWidth);
}

export function exportReportAsPdf(
  docReport: BuiltReportDocument,
  fileBase = buildReportFilename(docReport.fileNamePrefix)
): void {
  const maxCols = Math.max(0, ...docReport.sections.map((s) => s.headers.length));
  const isLandscape = maxCols >= 6;
  const pageWidth = isLandscape ? 842 : 595;
  const pageHeight = isLandscape ? 595 : 842;
  const margin = 28;
  const footerSpace = 24;
  const contentWidth = pageWidth - margin * 2;

  const pdf = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  let pageNum = 0;
  let y = margin;

  const drawFooter = (num: number) => {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139); // #64748B
    pdf.text(`${docReport.storeName} • Halaman ${num}`, margin, pageHeight - 12);
  };

  const startNewPage = (drawMainHeader: boolean) => {
    if (pageNum > 0) {
      drawFooter(pageNum);
      pdf.addPage();
    }
    pageNum += 1;
    y = margin;
    if (drawMainHeader) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(15);
      pdf.setTextColor(6, 95, 70); // #065F46
      pdf.text(docReport.title, margin, y + 14);
      y += 20;

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.setTextColor(71, 85, 105); // #475569
      const subText = `${docReport.storeName}  |  Periode: ${docReport.periodLabel}  |  Dicetak: ${docReport.generatedAt}`;
      const subLines = pdf.splitTextToSize(subText, contentWidth) as string[];
      pdf.text(subLines, margin, y + 9);
      y += Math.max(18, subLines.length * 11 + 7);

      pdf.setDrawColor(203, 213, 225); // #CBD5E1
      pdf.setLineWidth(0.7);
      pdf.line(margin, y, pageWidth - margin, y);
      y += 10;
    }
  };

  const ensureSpace = (needed: number) => {
    if (pageNum === 0) {
      startNewPage(true);
    } else if (y + needed > pageHeight - margin - footerSpace) {
      startNewPage(false);
    }
  };

  startNewPage(true);

  // Summary box (#F1F5F9 rounded rect)
  if (docReport.summaryRows.length > 0) {
    const rowH = 15;
    const boxH = docReport.summaryRows.length * rowH + 12;
    ensureSpace(boxH + 8);
    pdf.setFillColor(241, 245, 249); // #F1F5F9
    pdf.setDrawColor(203, 213, 225); // #CBD5E1
    pdf.setLineWidth(0.7);
    pdf.roundedRect(margin, y, contentWidth, boxH, 6, 6, 'FD');

    let sy = y + 16;
    for (const pair of docReport.summaryRows) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.2);
      pdf.setTextColor(30, 41, 59); // #1E293B
      pdf.text(pair.label, margin + 10, sy);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.4);
      pdf.setTextColor(15, 23, 42); // #0F172A
      pdf.text(pair.value, pageWidth - margin - 10, sy, { align: 'right' });
      sy += rowH;
    }
    y += boxH + 12;
  }

  for (const section of docReport.sections) {
    if (section.title.trim()) {
      ensureSpace(36);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.setTextColor(15, 23, 42); // #0F172A
      pdf.text(section.title, margin, y + 11);
      y += 18;
    }
    if (section.headers.length === 0) continue;

    const colWidths = computeColumnWidths(section, contentWidth);
    const cellPadX = 4;

    const drawTableHeader = () => {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      const wrappedHeaders = section.headers.map((h, idx) =>
        pdf.splitTextToSize(h, Math.max(16, colWidths[idx] - cellPadX * 2)) as string[]
      );
      const maxLines = Math.max(1, ...wrappedHeaders.map((l) => l.length));
      const rowH = maxLines * 10 + 10;
      ensureSpace(rowH);

      pdf.setFillColor(6, 95, 70); // #065F46
      pdf.rect(margin, y, contentWidth, rowH, 'F');
      pdf.setTextColor(255, 255, 255);

      let x = margin;
      wrappedHeaders.forEach((lines, idx) => {
        const rightAlign = section.rightAlignedCols.includes(idx);
        const tx = rightAlign ? x + colWidths[idx] - cellPadX : x + cellPadX;
        lines.forEach((ln, li) => {
          pdf.text(ln, tx, y + 12 + li * 10, rightAlign ? { align: 'right' } : undefined);
        });
        x += colWidths[idx];
      });
      y += rowH;
    };

    drawTableHeader();

    section.rows.forEach((row, rowIdx) => {
      const isBoldRow = row.some((c) => c.isBold);
      pdf.setFont('helvetica', isBoldRow ? 'bold' : 'normal');
      pdf.setFontSize(isBoldRow ? 8.4 : 8.2);

      const wrappedCells = section.headers.map((_, idx) => {
        const txt = row[idx]?.text ?? '';
        return pdf.splitTextToSize(txt, Math.max(16, colWidths[idx] - cellPadX * 2)) as string[];
      });
      const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
      const rowH = maxLines * 10 + 8;

      if (y + rowH > pageHeight - margin - footerSpace) {
        startNewPage(false);
        drawTableHeader();
      }

      if (isBoldRow) {
        pdf.setFillColor(236, 253, 245); // #ECFDF5
        pdf.rect(margin, y, contentWidth, rowH, 'F');
      } else if (rowIdx % 2 === 1) {
        pdf.setFillColor(248, 250, 252); // #F8FAFC
        pdf.rect(margin, y, contentWidth, rowH, 'F');
      }

      pdf.setFont('helvetica', isBoldRow ? 'bold' : 'normal');
      pdf.setFontSize(isBoldRow ? 8.4 : 8.2);
      if (isBoldRow) pdf.setTextColor(15, 23, 42);
      else pdf.setTextColor(30, 41, 59);

      let x = margin;
      wrappedCells.forEach((lines, idx) => {
        const rightAlign = section.rightAlignedCols.includes(idx);
        const tx = rightAlign ? x + colWidths[idx] - cellPadX : x + cellPadX;
        lines.forEach((ln, li) => {
          pdf.text(ln, tx, y + 11 + li * 10, rightAlign ? { align: 'right' } : undefined);
        });
        x += colWidths[idx];
      });

      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.7);
      pdf.line(margin, y + rowH, pageWidth - margin, y + rowH);
      y += rowH;
    });

    y += 14;
  }

  drawFooter(pageNum);
  pdf.save(`${fileBase}.pdf`);
}

// ============================================================================
// CSV (.csv) — MATCHING ANDROID ReportExporter.kt 1:1
// ============================================================================

export function exportReportAsCsv(
  docReport: BuiltReportDocument,
  fileBase = buildReportFilename(docReport.fileNamePrefix)
): void {
  const rows: string[][] = [
    [docReport.title],
    ['Toko', docReport.storeName],
    ['Periode', docReport.periodLabel],
    ['Dicetak', docReport.generatedAt],
    [],
  ];

  if (docReport.summaryRows.length > 0) {
    rows.push(['RINGKASAN']);
    for (const pair of docReport.summaryRows) {
      rows.push([pair.label, pair.value]);
    }
    rows.push([]);
  }

  for (const section of docReport.sections) {
    if (section.title.trim()) {
      rows.push([section.title]);
    }
    if (section.headers.length > 0) {
      rows.push(section.headers);
    }
    for (const r of section.rows) {
      rows.push(section.headers.map((_, idx) => r[idx]?.text ?? ''));
    }
    rows.push([]);
  }

  const csv = Papa.unparse(rows, { newline: '\r\n' });
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownloadBlob(blob, `${fileBase}.csv`);
}

// ============================================================================
// IMAGE (.png) — MATCHING ANDROID ReportExporter.kt writeImagePng 1:1
// ============================================================================

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text) return [''];
  const paragraphs = text.split(/\r?\n/);
  const out: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!word) continue;
      const cand = current ? `${current} ${word}` : word;
      if (ctx.measureText(cand).width <= maxWidth) {
        current = cand;
      } else {
        if (current) out.push(current);
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) out.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) out.push(current);
  }
  return out.length > 0 ? out : [''];
}

export async function exportReportAsPng(
  docReport: BuiltReportDocument,
  fileBase = buildReportFilename(docReport.fileNamePrefix)
): Promise<void> {
  const maxCols = Math.max(0, ...docReport.sections.map((s) => s.headers.length));
  const width = maxCols >= 6 ? 1600 : 1140;
  const margin = 44;
  const contentWidth = width - margin * 2;
  const maxBitmapHeight = 14000;

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas 2D context tidak tersedia.');

  const fontTitle = 'bold 32px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontSub = '20px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontSection = 'bold 24px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontHeader = 'bold 18px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontCell = '17.5px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontCellBold = 'bold 18px "Plus Jakarta Sans", system-ui, Arial, sans-serif';

  const drawOps: Array<(ctx: CanvasRenderingContext2D) => void> = [];
  let y = margin;
  let wasTruncated = false;

  // Main Header
  const headerTop = y;
  drawOps.push((ctx) => {
    ctx.font = fontTitle;
    ctx.fillStyle = '#065F46';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(docReport.title, margin, headerTop);
  });
  y += 42;

  const subText = `${docReport.storeName}  |  Periode: ${docReport.periodLabel}  |  Dicetak: ${docReport.generatedAt}`;
  mctx.font = fontSub;
  const subLines = wrapCanvasLines(mctx, subText, contentWidth);
  const subLineH = 26;
  const subTop = y;
  const subH = subLines.length * subLineH;
  drawOps.push((ctx) => {
    ctx.font = fontSub;
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    subLines.forEach((ln, idx) => ctx.fillText(ln, margin, subTop + idx * subLineH));
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(margin, subTop + subH + 12);
    ctx.lineTo(width - margin, subTop + subH + 12);
    ctx.stroke();
  });
  y += subH + 28;

  // Summary Box
  if (docReport.summaryRows.length > 0) {
    const rowH = 34;
    const boxTop = y;
    const boxH = docReport.summaryRows.length * rowH + 24;
    drawOps.push((ctx) => {
      ctx.save();
      ctx.fillStyle = '#F1F5F9';
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(margin, boxTop, contentWidth, boxH, 12);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      let sy = boxTop + 16;
      for (const pair of docReport.summaryRows) {
        ctx.font = fontCell;
        ctx.fillStyle = '#1E293B';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(pair.label, margin + 20, sy);

        ctx.font = fontCellBold;
        ctx.fillStyle = '#0F172A';
        ctx.textAlign = 'right';
        ctx.fillText(pair.value, width - margin - 20, sy);
        sy += rowH;
      }
    });
    y += boxH + 26;
  }

  // Sections
  outer: for (const section of docReport.sections) {
    if (y > maxBitmapHeight - 160) {
      wasTruncated = true;
      break;
    }
    if (section.title.trim()) {
      const stTop = y;
      drawOps.push((ctx) => {
        ctx.font = fontSection;
        ctx.fillStyle = '#0F172A';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(section.title, margin, stTop);
      });
      y += 38;
    }
    if (section.headers.length === 0) continue;

    const colWidths = computeColumnWidths(section, contentWidth);
    const cellPadX = 10;
    const headerLineH = 22;
    mctx.font = fontHeader;
    const headerWrapped = section.headers.map((h, idx) =>
      wrapCanvasLines(mctx, h, Math.max(30, colWidths[idx] - cellPadX * 2))
    );
    const headerRowH = Math.max(1, ...headerWrapped.map((l) => l.length)) * headerLineH + 20;
    const hdrTop = y;

    drawOps.push((ctx) => {
      ctx.fillStyle = '#065F46';
      ctx.fillRect(margin, hdrTop, contentWidth, headerRowH);
      ctx.font = fontHeader;
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'top';
      let x = margin;
      headerWrapped.forEach((lines, idx) => {
        const rightAlign = section.rightAlignedCols.includes(idx);
        ctx.textAlign = rightAlign ? 'right' : 'left';
        const tx = rightAlign ? x + colWidths[idx] - cellPadX : x + cellPadX;
        lines.forEach((ln, li) => ctx.fillText(ln, tx, hdrTop + 10 + li * headerLineH));
        x += colWidths[idx];
      });
    });
    y += headerRowH;

    const cellLineH = 22;
    for (let rowIdx = 0; rowIdx < section.rows.length; rowIdx++) {
      const row = section.rows[rowIdx];
      const isBoldRow = row.some((c) => c.isBold);
      mctx.font = isBoldRow ? fontCellBold : fontCell;
      const wrappedCells = section.headers.map((_, idx) =>
        wrapCanvasLines(mctx, row[idx]?.text ?? '', Math.max(30, colWidths[idx] - cellPadX * 2))
      );
      const rowH = Math.max(1, ...wrappedCells.map((l) => l.length)) * cellLineH + 18;
      if (y + rowH > maxBitmapHeight - 70) {
        wasTruncated = true;
        break outer;
      }

      const rowTop = y;
      drawOps.push((ctx) => {
        if (isBoldRow) {
          ctx.fillStyle = '#ECFDF5';
          ctx.fillRect(margin, rowTop, contentWidth, rowH);
        } else if (rowIdx % 2 === 1) {
          ctx.fillStyle = '#F8FAFC';
          ctx.fillRect(margin, rowTop, contentWidth, rowH);
        }

        ctx.font = isBoldRow ? fontCellBold : fontCell;
        ctx.fillStyle = isBoldRow ? '#0F172A' : '#1E293B';
        ctx.textBaseline = 'top';

        let x = margin;
        wrappedCells.forEach((lines, idx) => {
          const rightAlign = section.rightAlignedCols.includes(idx);
          ctx.textAlign = rightAlign ? 'right' : 'left';
          const tx = rightAlign ? x + colWidths[idx] - cellPadX : x + cellPadX;
          lines.forEach((ln, li) => ctx.fillText(ln, tx, rowTop + 9 + li * cellLineH));
          x += colWidths[idx];
        });

        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(margin, rowTop + rowH);
        ctx.lineTo(width - margin, rowTop + rowH);
        ctx.stroke();
      });
      y += rowH;
    }

    y += 28;
  }

  if (wasTruncated) {
    const noteTop = y + 8;
    drawOps.push((ctx) => {
      ctx.font = fontSub;
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(
        '* Sebagian data terpotong karena batas ukuran gambar. Gunakan PDF/Excel/CSV untuk seluruh baris.',
        margin,
        noteTop
      );
    });
    y += 40;
  }

  const totalHeight = Math.min(maxBitmapHeight, Math.max(360, Math.ceil(y + margin)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context tidak tersedia.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalHeight);
  drawOps.forEach((op) => op(ctx));

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Gagal membuat file gambar PNG.'));
    }, 'image/png');
  });

  triggerDownloadBlob(blob, `${fileBase}.png`);
}
