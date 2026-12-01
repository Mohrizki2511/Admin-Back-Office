import React, { useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import type { DatePreset, PosUser, StoreSettings, Transaction } from '../types/pos';
import { formatRupiah } from '../utils/currency';
import type { PrintablePayload } from '../utils/printHelper';
import { getDateRangeForPreset, isDkInRange, todayJakartaIsoDate, toComparableDateKey } from '../utils/time';
import { TransactionDetailModal } from '../components/TransactionDetailModal';
import {
  Button,
  EmptyState,
  FilterChip,
  GlassCard,
  Input,
  StatusText,
  TableSkeleton,
} from '../components/ui/SharedUI';

const PAGE_SIZE = 50;

export function TransactionsPage({
  adminUser,
  settings,
  transactions,
  loading,
  onReload,
  onPrint,
  onToast,
}: {
  adminUser: PosUser;
  settings: StoreSettings;
  transactions: Transaction[];
  loading: boolean;
  onReload: () => Promise<void>;
  onPrint: (payload: PrintablePayload) => void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'COMPLETED' | 'VOID'>('ALL');
  const [datePreset, setDatePreset] = useState<DatePreset>('7DAYS');
  const [customFrom, setCustomFrom] = useState(todayJakartaIsoDate());
  const [customTo, setCustomTo] = useState(todayJakartaIsoDate());
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedTrx, setSelectedTrx] = useState<Transaction | null>(null);

  const dateRange = useMemo(
    () => getDateRangeForPreset(datePreset, customFrom, customTo),
    [datePreset, customFrom, customTo]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (t.isDeleted === 'TRUE') return false;
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      const dk = t._dk || toComparableDateKey(t.trxDate || t.createdAt);
      if (!isDkInRange(dk, dateRange)) return false;
      if (!q) return true;
      return (
        t.invoiceNumber.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        (t.customerName || 'umum').toLowerCase().includes(q) ||
        t.cashierName.toLowerCase().includes(q) ||
        t.cashierUsername.toLowerCase().includes(q)
      );
    });
  }, [transactions, statusFilter, dateRange, search]);

  const visibleList = filtered.slice(0, visibleCount);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onReload();
      onToast('INFO', 'Riwayat transaksi diperbarui.');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#F3F6FC]">Riwayat Transaksi</h1>
          <p className="text-xs text-[#9AA5B8]">
            Daftar nota penjualan dari aplikasi kasir (baca &amp; pembatalan VOID khusus admin)
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={handleRefresh} disabled={refreshing}>
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          Segarkan
        </Button>
      </div>

      <GlassCard className="p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#647085]" />
            <input
              type="search"
              aria-label="Cari transaksi"
              placeholder="Cari nomor nota, pelanggan, atau kasir..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              className="min-h-[42px] w-full rounded-lg border border-white/10 bg-[#101622] pl-9 pr-3.5 py-2 text-sm text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <FilterChip active={statusFilter === 'ALL'} onClick={() => setStatusFilter('ALL')}>
              Semua Status
            </FilterChip>
            <FilterChip active={statusFilter === 'COMPLETED'} onClick={() => setStatusFilter('COMPLETED')}>
              COMPLETED
            </FilterChip>
            <FilterChip active={statusFilter === 'VOID'} onClick={() => setStatusFilter('VOID')}>
              VOID
            </FilterChip>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <FilterChip active={datePreset === 'TODAY'} onClick={() => setDatePreset('TODAY')}>
            Hari Ini
          </FilterChip>
          <FilterChip active={datePreset === '7DAYS'} onClick={() => setDatePreset('7DAYS')}>
            7 Hari Terakhir
          </FilterChip>
          <FilterChip active={datePreset === 'MONTH'} onClick={() => setDatePreset('MONTH')}>
            Bulan Ini
          </FilterChip>
          <FilterChip active={datePreset === 'ALL'} onClick={() => setDatePreset('ALL')}>
            Semua
          </FilterChip>
          <FilterChip active={datePreset === 'CUSTOM'} onClick={() => setDatePreset('CUSTOM')}>
            Custom
          </FilterChip>
        </div>

        {datePreset === 'CUSTOM' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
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

      {loading ? (
        <TableSkeleton rows={6} />
      ) : visibleList.length === 0 ? (
        <EmptyState
          title="Tidak ada transaksi ditemukan"
          subtitle="Ubah rentang tanggal, status, atau kata kunci pencarian untuk melihat riwayat transaksi."
        />
      ) : (
        <div className="space-y-2.5">
          {visibleList.map((trx) => (
            <button
              key={trx.id}
              type="button"
              onClick={() => setSelectedTrx(trx)}
              className="w-full text-left rounded-xl border border-white/10 bg-[#151B26]/90 px-4 py-3.5 hover:border-[#00FFAA]/40 hover:bg-[#1C2433]/80 transition-colors cursor-pointer"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-[#F3F6FC]">
                      {trx.invoiceNumber}
                    </span>
                    <StatusText tone={trx.status === 'VOID' ? 'danger' : 'success'}>
                      {trx.status}
                    </StatusText>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#9AA5B8]">
                    <span className="font-mono">{trx.createdAt || trx.trxDate}</span>
                    <span aria-hidden="true">·</span>
                    <span>Kasir: {trx.cashierName || trx.cashierUsername}</span>
                    <span aria-hidden="true">·</span>
                    <span>Pelanggan: {trx.customerName || 'Umum'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#38BDF8]">{trx.paymentMethod}</span>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p
                    className={`font-mono text-sm font-bold tabular-nums ${
                      trx.status === 'VOID' ? 'line-through text-[#647085]' : 'text-[#F3F6FC]'
                    }`}
                  >
                    {formatRupiah(trx.grandTotal)}
                  </p>
                  <p className="text-[11px] text-[#647085]">{trx.items.length} item</p>
                </div>
              </div>
            </button>
          ))}

          {visibleList.length < filtered.length && (
            <div className="flex justify-center pt-2">
              <Button variant="secondary" onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}>
                Muat Lagi ({filtered.length - visibleList.length} tersisa)
              </Button>
            </div>
          )}
        </div>
      )}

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
