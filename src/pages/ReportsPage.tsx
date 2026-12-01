import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Edit3, FileSpreadsheet, Plus, Trash2 } from 'lucide-react';
import {
  calculateDashboardSummary,
  calculateOpnameLossReport,
  computePaymentBreakdownShares,
  isStockCapitalCategory,
} from '../domain/calculations';
import type {
  DatePreset,
  Expense,
  PaymentMethod,
  PosUser,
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
import { addExpense, businessToIsoDate, softDeleteExpense, updateExpense } from '../services/posRepository';
import { formatNumber, formatRupiah } from '../utils/currency';
import { mapFirebaseError } from '../utils/errors';
import {
  formatRangeLabel,
  getDateRangeForPreset,
  isDkInRange,
  todayJakartaIsoDate,
  toComparableDateKey,
} from '../utils/time';
import { ExportReportModal } from '../components/ExportReportModal';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FilterChip,
  GlassCard,
  Input,
  Modal,
  StatusText,
  TableSkeleton,
  Textarea,
} from '../components/ui/SharedUI';

const EXPENSE_CATEGORIES = ['Listrik', 'Plastik', 'Transportasi', 'Gaji', 'Sewa', 'Lainnya'];

const PAYMENT_BAR_COLORS: Record<PaymentMethod, string> = {
  TUNAI: '#00FFAA',
  QRIS: '#38BDF8',
  TRANSFER: '#A78BFA',
  DEBIT: '#FFB020',
};

export function ReportsPage({
  adminUser,
  settings,
  isOnline,
  transactions,
  products,
  stockLogs,
  expenses,
  shifts,
  invoices,
  debtPayments = [],
  returns,
  loading,
  onReload,
  onToast,
}: {
  adminUser: PosUser;
  settings: StoreSettings;
  isOnline: boolean;
  transactions: Transaction[];
  products: Product[];
  stockLogs: StockLog[];
  expenses: Expense[];
  shifts: Shift[];
  invoices: SupplierInvoice[];
  debtPayments?: SupplierDebtPayment[];
  returns: SupplierReturn[];
  loading: boolean;
  onReload: () => Promise<void>;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [preset, setPreset] = useState<DatePreset>('MONTH');
  const [customOpen, setCustomOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState(todayJakartaIsoDate());
  const [draftTo, setDraftTo] = useState(todayJakartaIsoDate());
  const [appliedFrom, setAppliedFrom] = useState(todayJakartaIsoDate());
  const [appliedTo, setAppliedTo] = useState(todayJakartaIsoDate());

  const [exportOpen, setExportOpen] = useState(false);
  const [exportInitialType, setExportInitialType] = useState<ReportType>('KEUANGAN');
  const [showAllOpname, setShowAllOpname] = useState(false);

  const [expenseFormOpen, setExpenseFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [expDateIso, setExpDateIso] = useState(todayJakartaIsoDate());
  const [expCategory, setExpCategory] = useState('Listrik');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expNotes, setExpNotes] = useState('');
  const [savingExp, setSavingExp] = useState(false);
  const [deleteExpTarget, setDeleteExpTarget] = useState<Expense | null>(null);
  const [deletingExp, setDeletingExp] = useState(false);

  const range = useMemo(
    () => getDateRangeForPreset(preset, appliedFrom, appliedTo),
    [preset, appliedFrom, appliedTo]
  );

  // Query/filter using _dk and re-filter client-side using trxDate / expenseDate (fallback createdAt) per P6.10
  const scopedTransactions = useMemo(
    () =>
      transactions.filter((t) => {
        if (t.isDeleted === 'TRUE') return false;
        const dk = t._dk || toComparableDateKey(t.trxDate || t.createdAt);
        const clientDk = toComparableDateKey(t.trxDate || t.createdAt) || dk;
        return isDkInRange(dk, range) && isDkInRange(clientDk, range);
      }),
    [transactions, range]
  );

  const scopedExpenses = useMemo(
    () =>
      expenses.filter((e) => {
        if (e.isDeleted === 'TRUE') return false;
        const dk = e._dk || toComparableDateKey(e.expenseDate || e.createdAt);
        const clientDk = toComparableDateKey(e.expenseDate || e.createdAt) || dk;
        return isDkInRange(dk, range) && isDkInRange(clientDk, range);
      }),
    [expenses, range]
  );

  const scopedLogs = useMemo(
    () =>
      stockLogs.filter((l) => {
        if (l.isDeleted === 'TRUE') return false;
        const dk = l._dk || toComparableDateKey(l.createdAt);
        return isDkInRange(dk, range);
      }),
    [stockLogs, range]
  );

  const summary = useMemo(
    () => calculateDashboardSummary(scopedTransactions, scopedExpenses, products),
    [scopedTransactions, scopedExpenses, products]
  );

  const opnameReport = useMemo(
    () => calculateOpnameLossReport(scopedLogs, products),
    [scopedLogs, products]
  );

  const paymentShares = useMemo(
    () => computePaymentBreakdownShares(summary.paymentBreakdown),
    [summary.paymentBreakdown]
  );

  const visibleOpnameRecords = useMemo(
    () => (showAllOpname ? opnameReport.records : opnameReport.records.slice(0, 5)),
    [opnameReport.records, showAllOpname]
  );

  const openAddExpense = () => {
    setEditingExpense(null);
    setExpDateIso(todayJakartaIsoDate());
    setExpCategory('Listrik');
    setExpDesc('');
    setExpAmount('');
    setExpNotes('');
    setExpenseFormOpen(true);
  };

  const openEditExpense = (exp: Expense) => {
    setEditingExpense(exp);
    setExpDateIso(businessToIsoDate(exp.expenseDate) || todayJakartaIsoDate());
    setExpCategory(exp.category || 'Lainnya');
    setExpDesc(exp.description || '');
    setExpAmount(String(exp.amount));
    setExpNotes(exp.notes || '');
    setExpenseFormOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingExp(true);
    try {
      const saved = editingExpense
        ? await updateExpense(adminUser, editingExpense, {
            isoDate: expDateIso,
            category: expCategory,
            description: expDesc,
            amount: Number(expAmount),
            notes: expNotes,
          })
        : await addExpense(adminUser, {
            isoDate: expDateIso,
            category: expCategory,
            description: expDesc,
            amount: Number(expAmount),
            notes: expNotes,
          });
      await onReload();
      setExpenseFormOpen(false);
      setEditingExpense(null);
      setExpDesc('');
      setExpAmount('');
      setExpNotes('');
      if (saved.pendingSync) {
        onToast('WARNING', 'Pengeluaran disimpan offline dan ditandai menunggu sinkron.');
      } else {
        onToast(
          'SUCCESS',
          editingExpense ? 'Pengeluaran berhasil diperbarui.' : 'Pengeluaran berhasil dicatat.'
        );
      }
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setSavingExp(false);
    }
  };

  const handleDeleteExpense = async () => {
    if (!deleteExpTarget) return;
    setDeletingExp(true);
    try {
      await softDeleteExpense(adminUser, deleteExpTarget.id);
      await onReload();
      setDeleteExpTarget(null);
      onToast('SUCCESS', 'Catatan pengeluaran dihapus.');
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setDeletingExp(false);
    }
  };

  const noDataOffline =
    !isOnline && transactions.length === 0 && expenses.length === 0 && products.length === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#F3F6FC]">Laporan &amp; Dasbor Keuangan</h1>
          <p className="text-xs text-[#9AA5B8]">Periode aktif: {formatRangeLabel(range)}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={openAddExpense}>
            <Plus className="h-4 w-4" />
            Tambah Pengeluaran
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setExportInitialType('KEUANGAN');
              setExportOpen(true);
            }}
          >
            <FileSpreadsheet className="h-4 w-4" />
            Ekspor Laporan
          </Button>
        </div>
      </div>

      {/* Date Filter Bar */}
      <GlassCard className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <FilterChip active={preset === 'TODAY'} onClick={() => setPreset('TODAY')}>
            Hari Ini
          </FilterChip>
          <FilterChip active={preset === '7DAYS'} onClick={() => setPreset('7DAYS')}>
            7 Hari Terakhir
          </FilterChip>
          <FilterChip active={preset === 'MONTH'} onClick={() => setPreset('MONTH')}>
            Bulan Ini
          </FilterChip>
          <FilterChip
            active={preset === 'CUSTOM'}
            onClick={() => {
              setDraftFrom(appliedFrom);
              setDraftTo(appliedTo);
              setCustomOpen(true);
            }}
          >
            Custom
          </FilterChip>
        </div>
      </GlassCard>

      {noDataOffline ? (
        <EmptyState
          title="Ringkasan Belum Tersedia"
          subtitle="Perangkat sedang offline dan belum ada data ringkasan tersimpan. Nyalakan koneksi internet untuk memuat laporan terbaru."
        />
      ) : loading ? (
        <TableSkeleton rows={6} />
      ) : (
        <>
          {/* KPI Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <GlassCard className="p-4" highlight>
              <p className="text-xs text-[#9AA5B8]">Omzet Penjualan</p>
              <p className="mt-1.5 font-mono text-lg font-bold text-[#00FFAA] tabular-nums">
                {formatRupiah(summary.omzet)}
              </p>
              <p className="mt-1 text-[11px] text-[#647085]">{formatNumber(summary.transactionCount)} nota COMPLETED</p>
            </GlassCard>

            <GlassCard className="p-4">
              <p className="text-xs text-[#9AA5B8]">HPP (Harga Pokok)</p>
              <p className="mt-1.5 font-mono text-lg font-bold text-[#F3F6FC] tabular-nums">
                {formatRupiah(summary.hpp)}
              </p>
              <p className="mt-1 text-[11px] text-[#647085]">Rata-rata belanja: {formatRupiah(summary.avgBasket)}</p>
            </GlassCard>

            <GlassCard className="p-4">
              <p className="text-xs text-[#9AA5B8]">Laba Kotor</p>
              <p className="mt-1.5 font-mono text-lg font-bold text-[#38BDF8] tabular-nums">
                {formatRupiah(summary.grossProfit)}
              </p>
              <p className="mt-1 text-[11px] text-[#647085]">Omzet − HPP</p>
            </GlassCard>

            <GlassCard className="p-4">
              <p className="text-xs text-[#9AA5B8]">Laba Bersih</p>
              <p
                className={`mt-1.5 font-mono text-lg font-bold tabular-nums ${
                  summary.netProfit >= 0 ? 'text-[#00FFAA]' : 'text-[#FF4D6D]'
                }`}
              >
                {formatRupiah(summary.netProfit)}
              </p>
              <p className="mt-1 text-[11px] text-[#647085]">
                OPEX: {formatRupiah(summary.totalExpenses)}
              </p>
            </GlassCard>
          </div>

          {summary.totalStockSpend !== 0 && (
            <GlassCard className="p-4 border-[#38BDF8]/30 bg-[#38BDF8]/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[#38BDF8]">
                    Arus Kas Modal Stok (Non-OPEX)
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#9AA5B8]">
                    Pembelian stok &amp; bayar hutang supplier tidak mengurangi laba bersih (dihitung via HPP saat terjual).
                  </p>
                </div>
                <p className="font-mono text-base font-bold text-[#38BDF8] tabular-nums">
                  {formatRupiah(summary.totalStockSpend)}
                </p>
              </div>
            </GlassCard>
          )}

          {/* Payment Method Breakdown (always all 4 + composition bar) */}
          <GlassCard className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F3F6FC]">Rincian &amp; Komposisi Metode Pembayaran</h2>
              <span className="text-xs text-[#9AA5B8] font-mono">Total: {formatRupiah(summary.omzet)}</span>
            </div>

            {/* Segmented horizontal bar */}
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#101622] flex">
              {paymentShares.every((p) => p.sharePercent === 0) ? (
                <div className="h-full w-full bg-white/5" />
              ) : (
                paymentShares.map((pm) =>
                  pm.sharePercent > 0 ? (
                    <div
                      key={pm.method}
                      title={`${pm.method}: ${pm.sharePercent}%`}
                      style={{
                        width: `${pm.sharePercent}%`,
                        backgroundColor: PAYMENT_BAR_COLORS[pm.method],
                      }}
                      className="h-full transition-all"
                    />
                  ) : null
                )
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {paymentShares.map((pm) => (
                <div key={pm.method} className="rounded-lg border border-white/10 bg-[#101622] p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#F3F6FC]">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: PAYMENT_BAR_COLORS[pm.method] }}
                      />
                      {pm.method}
                    </span>
                    <span className="font-mono text-[#9AA5B8]">{pm.sharePercent}%</span>
                  </div>
                  <p className="mt-1.5 font-mono text-sm font-bold text-[#F3F6FC] tabular-nums">
                    {formatRupiah(pm.total)}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[#647085]">{pm.count} nota</p>
                </div>
              ))}
            </div>
          </GlassCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Top 10 Produk */}
            <GlassCard className="p-4 space-y-3">
              <h2 className="text-sm font-semibold text-[#F3F6FC]">Top 10 Produk Terlaris</h2>
              {summary.topProducts.length === 0 ? (
                <p className="text-xs text-[#647085] py-4">Belum ada penjualan pada periode ini.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-[#9AA5B8]">
                        <th className="py-2 text-left font-medium">#</th>
                        <th className="py-2 text-left font-medium">Produk</th>
                        <th className="py-2 text-right font-medium">Qty</th>
                        <th className="py-2 text-right font-medium">Omzet</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {summary.topProducts.map((tp, i) => (
                        <tr key={tp.productId}>
                          <td className="py-2 pr-2 font-mono text-[#647085]">{i + 1}</td>
                          <td className="py-2 pr-2 text-[#F3F6FC]">{tp.productName}</td>
                          <td className="py-2 text-right font-mono text-[#00FFAA]">{formatNumber(tp.qtySold)}</td>
                          <td className="py-2 text-right font-mono text-[#F3F6FC]">{formatRupiah(tp.omzet)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>

            {/* Stok Menipis */}
            <GlassCard className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#F3F6FC]">Daftar Stok Menipis</h2>
                <span className="font-mono text-xs text-[#FF4D6D]">{summary.lowStockProducts.length} item</span>
              </div>
              {summary.lowStockProducts.length === 0 ? (
                <p className="text-xs text-[#00FFAA] py-4">Semua stok produk aktif berada di atas batas minimum.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-[#9AA5B8]">
                        <th className="py-2 text-left font-medium">Produk</th>
                        <th className="py-2 text-right font-medium">Stok</th>
                        <th className="py-2 text-right font-medium">Min</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {summary.lowStockProducts.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2 pr-2">
                            <p className="text-[#F3F6FC] font-medium">{p.name}</p>
                            <p className="font-mono text-[11px] text-[#647085]">{p.sku || p.category}</p>
                          </td>
                          <td className="py-2 text-right font-mono font-bold text-[#FF4D6D]">
                            {formatNumber(p.stock)} {p.unit}
                          </td>
                          <td className="py-2 text-right font-mono text-[#9AA5B8]">{formatNumber(p.minStock)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>
          </div>

          {/* Opname & Potensi Kerugian (P5 & P6.10) */}
          <GlassCard className="p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#F3F6FC]">Opname &amp; Potensi Kerugian</h2>
                <p className="text-xs text-[#9AA5B8]">
                  {opnameReport.totalRecords} catatan opname ({opnameReport.shortageCount} kurang · {opnameReport.surplusCount} lebih)
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="text-[11px] text-[#9AA5B8]">Dampak Bersih (Surplus − Rugi HPP)</p>
                  <p
                    className={`font-mono text-base font-bold ${
                      opnameReport.dampakBersih >= 0 ? 'text-[#00FFAA]' : 'text-[#FF4D6D]'
                    }`}
                  >
                    {formatRupiah(opnameReport.dampakBersih)}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setExportInitialType('OPNAME_KERUGIAN');
                    setExportOpen(true);
                  }}
                >
                  <FileSpreadsheet className="h-4 w-4 text-[#00FFAA]" />
                  Ekspor
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg border border-white/10 bg-[#101622] p-3">
                <p className="text-[#9AA5B8]">Unit Kurang / Lebih</p>
                <p className="mt-1 font-mono font-semibold text-[#F3F6FC]">
                  <span className="text-[#FF4D6D]">{formatNumber(opnameReport.totalUnitKurang)}</span> /{' '}
                  <span className="text-[#00FFAA]">{formatNumber(opnameReport.totalUnitLebih)}</span>
                </p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#101622] p-3">
                <p className="text-[#9AA5B8]">Total Rugi HPP</p>
                <p className="mt-1 font-mono font-semibold text-[#FF4D6D]">{formatRupiah(opnameReport.totalRugiHPP)}</p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#101622] p-3">
                <p className="text-[#9AA5B8]">Total Rugi Omzet</p>
                <p className="mt-1 font-mono font-semibold text-[#FFB020]">{formatRupiah(opnameReport.totalRugiOmzet)}</p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#101622] p-3">
                <p className="text-[#9AA5B8]">Total Surplus HPP</p>
                <p className="mt-1 font-mono font-semibold text-[#00FFAA]">{formatRupiah(opnameReport.totalSurplusHPP)}</p>
              </div>
            </div>

            {opnameReport.records.length > 0 && (
              <div className="space-y-2">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-[#9AA5B8]">
                        <th className="py-2 text-left font-medium">Waktu</th>
                        <th className="py-2 text-left font-medium">Produk</th>
                        <th className="py-2 text-right font-medium">Selisih</th>
                        <th className="py-2 text-right font-medium">Rugi HPP</th>
                        <th className="py-2 text-right font-medium">Rugi Omzet</th>
                        <th className="py-2 text-right font-medium">Nilai Surplus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {visibleOpnameRecords.map((rec) => (
                        <tr key={rec.log.id}>
                          <td className="py-2 pr-2 font-mono text-[#9AA5B8]">{rec.log.createdAt}</td>
                          <td className="py-2 pr-2 text-[#F3F6FC]">{rec.log.productName}</td>
                          <td
                            className={`py-2 text-right font-mono font-semibold ${
                              rec.log.qtyChange < 0 ? 'text-[#FF4D6D]' : 'text-[#00FFAA]'
                            }`}
                          >
                            {rec.log.qtyChange > 0 ? `+${rec.log.qtyChange}` : rec.log.qtyChange}
                          </td>
                          <td className="py-2 text-right font-mono text-[#FF4D6D]">{formatRupiah(rec.potensiRugiHPP)}</td>
                          <td className="py-2 text-right font-mono text-[#FFB020]">{formatRupiah(rec.potensiRugiOmzet)}</td>
                          <td className="py-2 text-right font-mono text-[#00FFAA]">{formatRupiah(rec.nilaiSurplusHPP)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {opnameReport.records.length > 5 && (
                  <div className="flex justify-center pt-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowAllOpname((v) => !v)}
                    >
                      {showAllOpname ? (
                        <>
                          <ChevronUp className="h-4 w-4" />
                          Tampilkan Lebih Sedikit
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-4 w-4" />
                          Lihat Semua ({opnameReport.records.length} Catatan)
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </GlassCard>

          {/* Pengeluaran (P6.8) */}
          <GlassCard className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#F3F6FC]">Daftar Pengeluaran</h2>
                <p className="text-xs text-[#9AA5B8]">
                  Total periode ini: <span className="font-mono font-semibold text-[#F3F6FC]">{formatRupiah(summary.totalExpenses)}</span>
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={openAddExpense}>
                <Plus className="h-4 w-4" />
                Catat Pengeluaran
              </Button>
            </div>

            {scopedExpenses.length === 0 ? (
              <p className="text-xs text-[#647085] py-4">Belum ada pengeluaran pada rentang tanggal ini.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-[#9AA5B8]">
                      <th className="py-2 text-left font-medium">Tanggal</th>
                      <th className="py-2 text-left font-medium">Kategori &amp; Deskripsi</th>
                      <th className="py-2 text-right font-medium">Nominal</th>
                      <th className="py-2 text-right font-medium">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {scopedExpenses.map((exp) => {
                      const isRefund = exp.amount < 0;
                      const isStockCap = isStockCapitalCategory(exp.category);
                      const canEdit = !isRefund && !exp.pendingSync && !isStockCap;
                      return (
                        <tr key={exp.id}>
                          <td className="py-2.5 pr-2 font-mono text-[#9AA5B8]">
                            <p>{exp.expenseDate}</p>
                            {exp.pendingSync && (
                              <StatusText tone="warning">Menunggu sinkron</StatusText>
                            )}
                          </td>
                          <td className="py-2.5 pr-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-medium text-[#F3F6FC]">{exp.category}</p>
                              {isStockCap && (
                                <span className="inline-flex items-center rounded border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#38BDF8]">
                                  Modal Stok (Non-OPEX)
                                </span>
                              )}
                            </div>
                            <p className="text-[#9AA5B8]">{exp.description || exp.notes || '-'}</p>
                          </td>
                          <td
                            className={`py-2.5 text-right font-mono font-semibold ${
                              isRefund ? 'text-[#00FFAA]' : isStockCap ? 'text-[#38BDF8]' : 'text-[#F3F6FC]'
                            }`}
                          >
                            {formatRupiah(exp.amount)}
                            {isRefund && <span className="block text-[10px] text-[#00FFAA]">Refund Retur</span>}
                          </td>
                          <td className="py-2.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              {canEdit && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Ubah pengeluaran ${exp.id}`}
                                  onClick={() => openEditExpense(exp)}
                                >
                                  <Edit3 className="h-4 w-4" />
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Hapus pengeluaran ${exp.id}`}
                                onClick={() => setDeleteExpTarget(exp)}
                              >
                                <Trash2 className="h-4 w-4 text-[#FF4D6D]" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </>
      )}

      {/* Custom Date Modal (Terapkan / Batal per P6.10) */}
      <Modal
        open={customOpen}
        onClose={() => setCustomOpen(false)}
        title="Pilih Rentang Tanggal Custom"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <Input
            label="Dari Tanggal"
            type="date"
            value={draftFrom}
            onChange={(e) => setDraftFrom(e.target.value)}
          />
          <Input
            label="Sampai Tanggal"
            type="date"
            value={draftTo}
            onChange={(e) => setDraftTo(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCustomOpen(false)}>
              Batal
            </Button>
            <Button
              onClick={() => {
                setAppliedFrom(draftFrom);
                setAppliedTo(draftTo);
                setPreset('CUSTOM');
                setCustomOpen(false);
              }}
            >
              Terapkan
            </Button>
          </div>
        </div>
      </Modal>

      {/* Tambah/Ubah Pengeluaran Modal */}
      <Modal
        open={expenseFormOpen}
        onClose={() => {
          setExpenseFormOpen(false);
          setEditingExpense(null);
        }}
        title={editingExpense ? 'Ubah Pengeluaran' : 'Catat Pengeluaran'}
        subtitle={
          editingExpense
            ? `ID: ${editingExpense.id}`
            : 'Bisa dicatat saat offline dan akan sinkron otomatis saat online'
        }
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
          <Input
            label="Tanggal Pengeluaran"
            type="date"
            value={expDateIso}
            onChange={(e) => setExpDateIso(e.target.value)}
            required
          />
          <div className="space-y-1.5">
            <Input
              label="Kategori (Wajib)"
              placeholder="Contoh: Listrik"
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value)}
              required
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {EXPENSE_CATEGORIES.map((cat) => (
                <FilterChip key={cat} active={expCategory === cat} onClick={() => setExpCategory(cat)}>
                  {cat}
                </FilterChip>
              ))}
            </div>
          </div>
          <Input
            label="Deskripsi"
            placeholder="Contoh: Token listrik toko"
            value={expDesc}
            onChange={(e) => setExpDesc(e.target.value)}
          />
          <Input
            label="Nominal (Rp, wajib > 0)"
            type="number"
            min={1}
            value={expAmount}
            onChange={(e) => setExpAmount(e.target.value)}
            required
          />
          <Textarea
            label="Catatan (Opsional)"
            rows={2}
            value={expNotes}
            onChange={(e) => setExpNotes(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              onClick={() => {
                setExpenseFormOpen(false);
                setEditingExpense(null);
              }}
              disabled={savingExp}
            >
              Batal
            </Button>
            <Button type="submit" disabled={savingExp}>
              {savingExp ? 'Menyimpan...' : editingExpense ? 'Perbarui Pengeluaran' : 'Simpan Pengeluaran'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteExpTarget)}
        title="Hapus Pengeluaran"
        message={
          deleteExpTarget
            ? `Hapus catatan pengeluaran "${deleteExpTarget.category} - ${formatRupiah(deleteExpTarget.amount)}"?`
            : ''
        }
        confirmLabel="Hapus"
        danger
        loading={deletingExp}
        onConfirm={handleDeleteExpense}
        onCancel={() => setDeleteExpTarget(null)}
      />

      <ExportReportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        initialReportType={exportInitialType}
        adminUser={adminUser}
        settings={settings}
        transactions={transactions}
        products={products}
        stockLogs={stockLogs}
        expenses={expenses}
        shifts={shifts}
        invoices={invoices}
        debtPayments={debtPayments}
        returns={returns}
        onToast={onToast}
      />
    </div>
  );
}
