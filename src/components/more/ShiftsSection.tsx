import React, { useMemo, useState } from 'react';
import { ChevronRight, Printer } from 'lucide-react';
import { calculateShiftMetrics, computeShiftDetailBreakdown } from '../../domain/calculations';
import type { DatePreset, PosUser, Shift, StoreSettings, Transaction } from '../../types/pos';
import { formatNumber, formatRupiah } from '../../utils/currency';
import type { PrintablePayload } from '../../utils/printHelper';
import { getDateRangeForPreset, isDkInRange, todayJakartaIsoDate, toComparableDateKey } from '../../utils/time';
import { TransactionDetailModal } from '../TransactionDetailModal';
import { Button, EmptyState, FilterChip, GlassCard, Input, Modal, StatusText } from '../ui/SharedUI';

export function ShiftsSection({
  adminUser,
  settings,
  shifts,
  transactions,
  onReload,
  onPrint,
  onToast,
}: {
  adminUser: PosUser;
  settings: StoreSettings;
  shifts: Shift[];
  transactions: Transaction[];
  onReload: () => Promise<void>;
  onPrint: (payload: PrintablePayload) => void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [preset, setPreset] = useState<DatePreset>('ALL');
  const [customFrom, setCustomFrom] = useState(todayJakartaIsoDate());
  const [customTo, setCustomTo] = useState(todayJakartaIsoDate());
  const [selectedShift, setSelectedShift] = useState<Shift | null>(null);
  const [selectedTrx, setSelectedTrx] = useState<Transaction | null>(null);

  const range = useMemo(
    () => getDateRangeForPreset(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  const filtered = useMemo(
    () =>
      shifts.filter((s) => {
        if (s.isDeleted === 'TRUE') return false;
        const dk = toComparableDateKey(s.openedAt || s.createdAt);
        return isDkInRange(dk, range);
      }),
    [shifts, range]
  );

  const allShiftTransactions = useMemo(() => {
    if (!selectedShift) return [];
    return transactions
      .filter((t) => t.isDeleted !== 'TRUE' && t.shiftId === selectedShift.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  }, [selectedShift, transactions]);

  const completedShiftTransactions = useMemo(
    () => allShiftTransactions.filter((t) => t.status === 'COMPLETED'),
    [allShiftTransactions]
  );

  const shiftBreakdown = useMemo(
    () => computeShiftDetailBreakdown(allShiftTransactions),
    [allShiftTransactions]
  );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-[#F3F6FC]">Riwayat Shift (Baca Saja)</h2>
        <p className="text-xs text-[#9AA5B8]">
          Pantau modal awal, penjualan tunai/non-tunai, rincian metode bayar, kas aktual, dan selisih kas per shift kasir
        </p>
      </div>

      <GlassCard className="p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          <FilterChip active={preset === 'ALL'} onClick={() => setPreset('ALL')}>
            Semua
          </FilterChip>
          <FilterChip active={preset === 'TODAY'} onClick={() => setPreset('TODAY')}>
            Hari Ini
          </FilterChip>
          <FilterChip active={preset === '7DAYS'} onClick={() => setPreset('7DAYS')}>
            7 Hari
          </FilterChip>
          <FilterChip active={preset === 'MONTH'} onClick={() => setPreset('MONTH')}>
            Bulan Ini
          </FilterChip>
          <FilterChip active={preset === 'CUSTOM'} onClick={() => setPreset('CUSTOM')}>
            Pilih Tanggal
          </FilterChip>
        </div>

        {preset === 'CUSTOM' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Dari Tanggal"
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
            />
            <Input
              label="Sampai Tanggal"
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
            />
          </div>
        )}
      </GlassCard>

      {filtered.length === 0 ? (
        <EmptyState
          title="Belum ada riwayat shift"
          subtitle="Riwayat shift dibuka dan ditutup oleh aplikasi kasir."
        />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((s) => {
            const metrics = calculateShiftMetrics(s);
            const diffColor =
              metrics.cashDifference === 0
                ? 'text-[#00FFAA]'
                : metrics.cashDifference < 0
                  ? 'text-[#FF4D6D]'
                  : 'text-[#FFB020]';

            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedShift(s)}
                className="w-full text-left rounded-xl border border-white/10 bg-[#151B26]/90 p-4 hover:border-[#00FFAA]/40 hover:bg-[#1C2433]/80 transition-colors cursor-pointer"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-[#F3F6FC]">{s.id}</span>
                      <StatusText tone={s.status === 'OPEN' ? 'info' : 'muted'}>{s.status}</StatusText>
                    </div>
                    <p className="mt-1 text-xs text-[#9AA5B8]">
                      Kasir: {s.cashierName || s.cashierUsername} · Buka: <span className="font-mono">{s.openedAt}</span>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-bold text-[#F3F6FC]">{formatRupiah(s.totalSales)}</p>
                    {s.status === 'CLOSED' && (
                      <p className={`font-mono text-xs ${diffColor}`}>
                        Selisih: {formatRupiah(metrics.cashDifference)}
                      </p>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(selectedShift)}
        onClose={() => setSelectedShift(null)}
        title={selectedShift ? `Detail Shift ${selectedShift.id}` : 'Detail Shift'}
        subtitle={
          selectedShift
            ? `${selectedShift.cashierName || selectedShift.cashierUsername} · ${selectedShift.openedAt}`
            : ''
        }
        maxWidth="max-w-xl"
      >
        {selectedShift && (
          <div className="space-y-4">
            {(() => {
              const metrics = calculateShiftMetrics(selectedShift);
              const diffColor =
                metrics.cashDifference === 0
                  ? 'text-[#00FFAA]'
                  : metrics.cashDifference < 0
                    ? 'text-[#FF4D6D]'
                    : 'text-[#FFB020]';
              return (
                <div className="rounded-xl border border-white/10 bg-[#151B26] p-4 space-y-2 text-xs">
                  <div className="flex justify-between text-[#9AA5B8]">
                    <span>Waktu Buka / Tutup</span>
                    <span className="font-mono text-[#F3F6FC]">
                      {selectedShift.openedAt} → {selectedShift.closedAt || 'Masih Buka'}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#9AA5B8]">
                    <span>Modal Awal</span>
                    <span className="font-mono text-[#F3F6FC]">{formatRupiah(selectedShift.openingCash)}</span>
                  </div>
                  <div className="flex justify-between text-[#9AA5B8]">
                    <span>Penjualan Tunai</span>
                    <span className="font-mono text-[#F3F6FC]">{formatRupiah(selectedShift.cashSales)}</span>
                  </div>
                  <div className="flex justify-between text-[#9AA5B8]">
                    <span>Penjualan Non-Tunai</span>
                    <span className="font-mono text-[#F3F6FC]">{formatRupiah(selectedShift.nonCashSales)}</span>
                  </div>

                  {shiftBreakdown.methodBreakdown.length > 0 && (
                    <div className="rounded-lg border border-white/10 bg-[#101622] p-2.5 space-y-1 my-1">
                      <p className="text-[11px] font-medium text-[#9AA5B8]">Rincian per Metode Bayar</p>
                      {shiftBreakdown.methodBreakdown.map((m) => (
                        <div key={m.method} className="flex justify-between text-[11px]">
                          <span className="text-[#38BDF8]">
                            • {m.method} ({formatNumber(m.count)})
                          </span>
                          <span className="font-mono text-[#F3F6FC]">{formatRupiah(m.total)}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-between font-semibold text-[#F3F6FC] border-t border-white/10 pt-2">
                    <span>Total Penjualan ({formatNumber(selectedShift.transactionCount)} trx)</span>
                    <span className="font-mono text-[#00FFAA]">{formatRupiah(selectedShift.totalSales)}</span>
                  </div>
                  <div className="flex justify-between text-[#9AA5B8]">
                    <span>Kas Seharusnya (Modal + Tunai)</span>
                    <span className="font-mono text-[#F3F6FC]">{formatRupiah(metrics.expectedCash)}</span>
                  </div>
                  <div className="flex justify-between text-[#9AA5B8]">
                    <span>Kas Aktual</span>
                    <span className="font-mono text-[#F3F6FC]">{formatRupiah(selectedShift.actualCash)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span className="text-[#9AA5B8]">Selisih Kas</span>
                    <span className={`font-mono ${diffColor}`}>{formatRupiah(metrics.cashDifference)}</span>
                  </div>
                  {selectedShift.notes && <p className="pt-1 text-[#9AA5B8]">Catatan: {selectedShift.notes}</p>}
                </div>
              );
            })()}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#9AA5B8]">
                  Transaksi pada Shift Ini ({allShiftTransactions.length})
                </h3>
                <div className="flex items-center gap-2 text-[11px]">
                  <StatusText tone="success">{shiftBreakdown.completedCount} COMPLETED</StatusText>
                  {shiftBreakdown.voidCount > 0 && (
                    <StatusText tone="danger">{shiftBreakdown.voidCount} VOID</StatusText>
                  )}
                </div>
              </div>
              {allShiftTransactions.length === 0 ? (
                <p className="text-xs text-[#647085]">Tidak ada transaksi tercatat untuk shift ini.</p>
              ) : (
                <div className="max-h-56 overflow-y-auto rounded-lg border border-white/10 divide-y divide-white/5">
                  {allShiftTransactions.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTrx(t)}
                      className="w-full text-left flex items-center justify-between gap-2 px-3 py-2.5 text-xs hover:bg-white/[0.04] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-[#F3F6FC]">{t.invoiceNumber}</span>
                          {t.status === 'VOID' && <StatusText tone="danger">VOID</StatusText>}
                        </div>
                        <p className="text-[11px] text-[#647085] truncate">
                          {t.createdAt} · {t.paymentMethod} · {t.customerName || 'Umum'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono font-semibold ${
                            t.status === 'VOID' ? 'line-through text-[#647085]' : 'text-[#00FFAA]'
                          }`}
                        >
                          {formatRupiah(t.grandTotal)}
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-[#647085]" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setSelectedShift(null)}>
                Tutup
              </Button>
              <Button
                onClick={() =>
                  onPrint({
                    kind: 'SHIFT',
                    shift: selectedShift,
                    shiftTransactions: completedShiftTransactions,
                  })
                }
              >
                <Printer className="h-4 w-4" />
                Cetak Laporan Shift
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <TransactionDetailModal
        transaction={selectedTrx}
        onClose={() => setSelectedTrx(null)}
        adminUser={adminUser}
        settings={settings}
        onUpdated={(updated) => setSelectedTrx(updated)}
        onReload={onReload}
        onPrint={onPrint}
        onToast={onToast}
      />
    </div>
  );
}
