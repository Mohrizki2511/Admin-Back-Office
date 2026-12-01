import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  Banknote,
  Edit3,
  ListChecks,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  filterSupplierInvoices,
  filterSupplierReturns,
  filterSuppliers,
  isSupplierInvoiceOverdue,
  isSupplierInvoicePaid,
} from '../../domain/calculations';
import type {
  PosUser,
  Product,
  StoreSettings,
  Supplier,
  SupplierDebtPayment,
  SupplierInvoice,
  SupplierReturn,
} from '../../types/pos';
import { softDeleteSupplier } from '../../services/posRepository';
import { formatNumber, formatRupiah } from '../../utils/currency';
import { mapFirebaseError } from '../../utils/errors';
import type { PrintablePayload } from '../../utils/printHelper';
import {
  CreateSupplierReturnModal,
  PaySupplierDebtModal,
  ReceiveSupplierInvoiceModal,
  SupplierFormModal,
  SupplierInvoiceDetailModal,
  SupplierInvoiceStatusBadge,
  SupplierProductsModal,
  SupplierReturnDetailModal,
} from './SupplierModals';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FilterChip,
  GlassCard,
  StatusText,
} from '../ui/SharedUI';

export function SuppliersSection({
  adminUser,
  settings,
  suppliers,
  products,
  invoices,
  debtPayments = [],
  returns,
  onReload,
  onPrint,
  onToast,
}: {
  adminUser: PosUser;
  settings: StoreSettings;
  suppliers: Supplier[];
  products: Product[];
  invoices: SupplierInvoice[];
  debtPayments?: SupplierDebtPayment[];
  returns: SupplierReturn[];
  onReload: () => Promise<void>;
  onPrint: (payload: PrintablePayload) => void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [subTab, setSubTab] = useState<'SUPPLIERS' | 'INVOICES' | 'RETURNS'>('SUPPLIERS');
  const [invoiceFilter, setInvoiceFilter] = useState<'ALL' | 'UNPAID' | 'OVERDUE' | 'PAID'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Supplier CRUD & SKU management
  const [supFormOpen, setSupFormOpen] = useState(false);
  const [editingSup, setEditingSup] = useState<Supplier | null>(null);
  const [skuModalSupplier, setSkuModalSupplier] = useState<Supplier | null>(null);
  const [deleteSup, setDeleteSup] = useState<Supplier | null>(null);
  const [deletingSup, setDeletingSup] = useState(false);

  // Invoice & Return modals
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [invPreselectedSupplierId, setInvPreselectedSupplierId] = useState<string | undefined>(undefined);
  const [retModalOpen, setRetModalOpen] = useState(false);
  const [retPreselectedSupplierId, setRetPreselectedSupplierId] = useState<string | undefined>(undefined);
  const [retPreselectedInvoiceId, setRetPreselectedInvoiceId] = useState<string | undefined>(undefined);

  // Detail & debt payment views
  const [selectedInvoice, setSelectedInvoice] = useState<SupplierInvoice | null>(null);
  const [selectedReturn, setSelectedReturn] = useState<SupplierReturn | null>(null);
  const [payDebtInvoice, setPayDebtInvoice] = useState<SupplierInvoice | null>(null);

  const activeProducts = useMemo(
    () => products.filter((p) => p.isDeleted !== 'TRUE'),
    [products]
  );

  const activeSuppliers = useMemo(
    () => suppliers.filter((s) => s.isDeleted !== 'TRUE' && s.isActive === 'TRUE'),
    [suppliers]
  );

  const filteredSuppliers = useMemo(
    () => filterSuppliers(suppliers, searchQuery),
    [suppliers, searchQuery]
  );

  const filteredInvoices = useMemo(
    () => filterSupplierInvoices(invoices, searchQuery),
    [invoices, searchQuery]
  );

  const debtStats = useMemo(() => {
    const active = invoices.filter((inv) => inv.isDeleted !== 'TRUE');
    let unpaidCount = 0;
    let overdueCount = 0;
    let paidCount = 0;
    let totalOutstandingDebt = 0;
    for (const inv of active) {
      if (isSupplierInvoicePaid(inv)) {
        paidCount += 1;
      } else {
        unpaidCount += 1;
        totalOutstandingDebt += Math.max(0, inv.remainingDebt ?? 0);
        if (isSupplierInvoiceOverdue(inv)) overdueCount += 1;
      }
    }
    return {
      totalCount: active.length,
      unpaidCount,
      overdueCount,
      paidCount,
      totalOutstandingDebt,
    };
  }, [invoices]);

  const displayedInvoices = useMemo(() => {
    return filteredInvoices.filter((inv) => {
      if (invoiceFilter === 'UNPAID') return !isSupplierInvoicePaid(inv);
      if (invoiceFilter === 'OVERDUE') return isSupplierInvoiceOverdue(inv);
      if (invoiceFilter === 'PAID') return isSupplierInvoicePaid(inv);
      return true;
    });
  }, [filteredInvoices, invoiceFilter]);

  const filteredReturns = useMemo(
    () => filterSupplierReturns(returns, searchQuery),
    [returns, searchQuery]
  );

  const resolvedSelectedInvoice = useMemo(
    () => (selectedInvoice ? invoices.find((i) => i.id === selectedInvoice.id) || selectedInvoice : null),
    [selectedInvoice, invoices]
  );

  const resolvedPayDebtInvoice = useMemo(
    () => (payDebtInvoice ? invoices.find((i) => i.id === payDebtInvoice.id) || payDebtInvoice : null),
    [payDebtInvoice, invoices]
  );

  const supplierPhoneById = useMemo(
    () => new Map(suppliers.map((s) => [s.id, s.phone])),
    [suppliers]
  );

  const supplierAddressById = useMemo(
    () => new Map(suppliers.map((s) => [s.id, s.address])),
    [suppliers]
  );

  const handleDeleteSupplier = async () => {
    if (!deleteSup) return;
    setDeletingSup(true);
    try {
      await softDeleteSupplier(adminUser, deleteSup.id);
      await onReload();
      setDeleteSup(null);
      onToast('SUCCESS', 'Supplier dihapus.');
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setDeletingSup(false);
    }
  };

  const openReceiveInvoice = (supplierId?: string) => {
    setInvPreselectedSupplierId(supplierId);
    setInvModalOpen(true);
  };

  const openCreateReturn = (supplierId?: string, invoiceId?: string) => {
    setRetPreselectedSupplierId(supplierId);
    setRetPreselectedInvoiceId(invoiceId);
    setRetModalOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#F3F6FC]">Supplier, Faktur Masuk &amp; Retur</h2>
          <p className="text-xs text-[#9AA5B8]">
            Kelola pemasok &amp; SKU, penerimaan faktur barang masuk (sinkron stok &amp; HPP), serta retur ke supplier
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => openCreateReturn()}>
            <RotateCcw className="h-4 w-4 text-[#FFB020]" />
            Retur Supplier
          </Button>
          <Button size="sm" variant="secondary" onClick={() => openReceiveInvoice()}>
            <ArrowDownLeft className="h-4 w-4 text-[#00FFAA]" />
            Terima Faktur
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setEditingSup(null);
              setSupFormOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Tambah Supplier
          </Button>
        </div>
      </div>

      <GlassCard className="p-4 space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#647085]" />
          <input
            type="search"
            aria-label="Cari supplier, faktur, atau retur"
            placeholder="Cari nama supplier, nomor faktur, nomor retur, atau alasan..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="min-h-[42px] w-full rounded-lg border border-white/10 bg-[#101622] pl-9 pr-3.5 py-2 text-sm text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <FilterChip active={subTab === 'SUPPLIERS'} onClick={() => setSubTab('SUPPLIERS')}>
            Daftar Supplier ({filteredSuppliers.length})
          </FilterChip>
          <FilterChip active={subTab === 'INVOICES'} onClick={() => setSubTab('INVOICES')}>
            Riwayat Faktur ({filteredInvoices.length})
          </FilterChip>
          <FilterChip active={subTab === 'RETURNS'} onClick={() => setSubTab('RETURNS')}>
            Riwayat Retur ({filteredReturns.length})
          </FilterChip>
        </div>
      </GlassCard>

      {subTab === 'SUPPLIERS' && (
        filteredSuppliers.length === 0 ? (
          <EmptyState
            title={searchQuery.trim() ? 'Supplier tidak ditemukan' : 'Belum ada supplier'}
            subtitle={
              searchQuery.trim()
                ? 'Ubah kata kunci pencarian untuk menemukan supplier.'
                : 'Tambahkan supplier untuk mencatat faktur barang masuk dan retur stok.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredSuppliers.map((s) => (
              <GlassCard key={s.id} className="p-4 flex flex-col justify-between gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#F3F6FC]">{s.name}</h3>
                      <StatusText tone={s.isActive === 'TRUE' ? 'success' : 'muted'}>
                        {s.isActive === 'TRUE' ? 'Aktif' : 'Nonaktif'}
                      </StatusText>
                    </div>
                    <p className="mt-1 text-xs text-[#9AA5B8]">
                      {s.phone || 'Tanpa telepon'} · {s.address || '-'}
                    </p>
                    {s.notes && <p className="mt-1 text-xs text-[#647085]">{s.notes}</p>}
                    <p className="mt-1.5 text-xs text-[#38BDF8]">{s.productIds.length} SKU produk dipasok</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {s.isActive === 'TRUE' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openReceiveInvoice(s.id)}
                      >
                        <ArrowDownLeft className="h-3.5 w-3.5 text-[#00FFAA]" />
                        Terima Faktur
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setSkuModalSupplier(s)}
                    >
                      <ListChecks className="h-3.5 w-3.5 text-[#38BDF8]" />
                      Atur SKU
                    </Button>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingSup(s);
                        setSupFormOpen(true);
                      }}
                      aria-label={`Ubah ${s.name}`}
                    >
                      <Edit3 className="h-4 w-4" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDeleteSup(s)}
                      aria-label={`Hapus ${s.name}`}
                    >
                      <Trash2 className="h-4 w-4 text-[#FF4D6D]" />
                    </Button>
                  </div>
                </div>
              </GlassCard>
            ))}
          </div>
        )
      )}

      {subTab === 'INVOICES' && (
        <div className="space-y-3">
          {debtStats.totalOutstandingDebt > 0.01 && (
            <div className="rounded-xl border border-[#FFB020]/35 bg-[#FFB020]/10 p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2.5 text-xs">
                <AlertTriangle className="h-4 w-4 text-[#FFB020] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[#F3F6FC]">
                    Total Hutang Supplier Aktif ({debtStats.unpaidCount} faktur)
                  </p>
                  {debtStats.overdueCount > 0 && (
                    <p className="text-[11px] text-[#FF4D6D] font-medium">
                      {debtStats.overdueCount} faktur sudah melewati jatuh tempo!
                    </p>
                  )}
                </div>
              </div>
              <span className="font-mono text-base font-bold text-[#FFB020]">
                {formatRupiah(debtStats.totalOutstandingDebt)}
              </span>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <FilterChip active={invoiceFilter === 'ALL'} onClick={() => setInvoiceFilter('ALL')}>
              Semua ({filteredInvoices.length})
            </FilterChip>
            <FilterChip active={invoiceFilter === 'UNPAID'} onClick={() => setInvoiceFilter('UNPAID')}>
              Belum Lunas ({debtStats.unpaidCount})
            </FilterChip>
            <FilterChip active={invoiceFilter === 'OVERDUE'} onClick={() => setInvoiceFilter('OVERDUE')}>
              Jatuh Tempo ({debtStats.overdueCount})
            </FilterChip>
            <FilterChip active={invoiceFilter === 'PAID'} onClick={() => setInvoiceFilter('PAID')}>
              Lunas ({debtStats.paidCount})
            </FilterChip>
          </div>

          {displayedInvoices.length === 0 ? (
            <EmptyState
              title={searchQuery.trim() || invoiceFilter !== 'ALL' ? 'Faktur tidak ditemukan' : 'Belum ada faktur masuk'}
              subtitle="Klik Terima Faktur untuk mencatat pembelian stok atau ubah filter status faktur."
            />
          ) : (
            <div className="space-y-2.5">
              {displayedInvoices.map((inv) => {
                const paid = isSupplierInvoicePaid(inv);
                const overdue = isSupplierInvoiceOverdue(inv);
                return (
                  <div
                    key={inv.id}
                    className={`rounded-xl border bg-[#151B26]/90 p-4 transition-colors ${
                      overdue
                        ? 'border-[#FF4D6D]/40 hover:border-[#FF4D6D]'
                        : 'border-white/10 hover:border-[#00FFAA]/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedInvoice(inv)}
                        className="flex-1 text-left cursor-pointer min-w-[200px]"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-mono text-sm font-semibold text-[#F3F6FC]">
                            {inv.id} · <span className="text-[#00FFAA]">{inv.invoiceNumber}</span>
                          </p>
                          <SupplierInvoiceStatusBadge invoice={inv} />
                        </div>
                        <p className="mt-1 text-xs text-[#9AA5B8]">
                          {inv.supplierName} · Tanggal: <span className="font-mono">{inv.invoiceDate}</span> ·{' '}
                          {formatNumber(inv.totalQty)} unit
                          {inv.dueDate && !paid && (
                            <span className={`ml-2 font-mono ${overdue ? 'text-[#FF4D6D] font-semibold' : 'text-[#FFB020]'}`}>
                              · Jatuh Tempo: {inv.dueDate}
                            </span>
                          )}
                        </p>
                      </button>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <p className="font-mono text-sm font-bold text-[#F3F6FC]">
                            {formatRupiah(inv.totalAmount)}
                          </p>
                          {!paid ? (
                            <p className="text-[11px] font-mono font-semibold text-[#FFB020]">
                              Sisa Hutang: {formatRupiah(inv.remainingDebt ?? 0)}
                            </p>
                          ) : inv.recordAsExpense === 'TRUE' ? (
                            <p className="text-[11px] text-[#38BDF8]">Arus Kas Modal Stok</p>
                          ) : null}
                        </div>
                        {!paid && (
                          <Button
                            size="sm"
                            type="button"
                            onClick={() => setPayDebtInvoice(inv)}
                          >
                            <Banknote className="h-3.5 w-3.5" />
                            Bayar
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'RETURNS' && (
        filteredReturns.length === 0 ? (
          <EmptyState
            title={searchQuery.trim() ? 'Retur tidak ditemukan' : 'Belum ada retur supplier'}
            subtitle="Klik Retur Supplier apabila terdapat pengembalian barang ke pemasok."
          />
        ) : (
          <div className="space-y-2.5">
            {filteredReturns.map((ret) => {
              const badge =
                ret.settlementType === 'DEBT_DEDUCTION'
                  ? { label: `Potong Hutang (${formatRupiah(ret.debtDeductionAmount ?? ret.totalAmount)})`, cls: 'text-[#38BDF8]' }
                  : ret.settlementType === 'DEBT_AND_CASH'
                    ? { label: `Potong Hutang (${formatRupiah(ret.debtDeductionAmount ?? 0)}) + Refund`, cls: 'text-[#00FFAA]' }
                    : ret.recordAsExpenseRefund === 'TRUE'
                      ? { label: 'Refund Arus Kas Modal Stok', cls: 'text-[#00FFAA]' }
                      : null;

              return (
                <button
                  key={ret.id}
                  type="button"
                  onClick={() => setSelectedReturn(ret)}
                  className="w-full text-left rounded-xl border border-white/10 bg-[#151B26]/90 p-4 hover:border-[#00FFAA]/40 transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-sm font-semibold text-[#F3F6FC]">
                        {ret.id}
                        {ret.invoiceNumber && (
                          <span className="ml-2 text-xs text-[#38BDF8]">({ret.invoiceNumber})</span>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-[#9AA5B8]">
                        {ret.supplierName} · Tanggal: <span className="font-mono">{ret.returnDate}</span> · Alasan:{' '}
                        {ret.reason}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-sm font-bold text-[#FFB020]">{formatRupiah(ret.totalAmount)}</p>
                      {badge && <p className={`text-[11px] font-medium ${badge.cls}`}>{badge.label}</p>}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )
      )}

      <SupplierFormModal
        open={supFormOpen}
        onClose={() => setSupFormOpen(false)}
        editingSupplier={editingSup}
        activeProducts={activeProducts}
        adminUser={adminUser}
        onReload={onReload}
        onToast={onToast}
      />

      <SupplierProductsModal
        open={Boolean(skuModalSupplier)}
        onClose={() => setSkuModalSupplier(null)}
        supplier={skuModalSupplier}
        activeProducts={activeProducts}
        adminUser={adminUser}
        onReload={onReload}
        onToast={onToast}
      />

      <ReceiveSupplierInvoiceModal
        open={invModalOpen}
        onClose={() => setInvModalOpen(false)}
        preselectedSupplierId={invPreselectedSupplierId}
        activeSuppliers={activeSuppliers}
        activeProducts={activeProducts}
        adminUser={adminUser}
        onOpenManageProducts={(sup) => {
          setInvModalOpen(false);
          setSkuModalSupplier(sup);
        }}
        onReload={onReload}
        onToast={onToast}
      />

      <CreateSupplierReturnModal
        open={retModalOpen}
        onClose={() => setRetModalOpen(false)}
        preselectedSupplierId={retPreselectedSupplierId}
        preselectedInvoiceId={retPreselectedInvoiceId}
        suppliers={suppliers}
        activeProducts={activeProducts}
        invoices={invoices}
        returns={returns}
        adminUser={adminUser}
        onReload={onReload}
        onToast={onToast}
      />

      <SupplierInvoiceDetailModal
        invoice={resolvedSelectedInvoice}
        onClose={() => setSelectedInvoice(null)}
        supplierPhone={
          resolvedSelectedInvoice ? supplierPhoneById.get(resolvedSelectedInvoice.supplierId) : undefined
        }
        supplierAddress={
          resolvedSelectedInvoice ? supplierAddressById.get(resolvedSelectedInvoice.supplierId) : undefined
        }
        settings={settings}
        debtPayments={debtPayments}
        onStartReturnFromInvoice={(inv) => openCreateReturn(inv.supplierId, inv.id)}
        onOpenPayDebt={(inv) => setPayDebtInvoice(inv)}
        onPrint={onPrint}
        onToast={onToast}
      />

      <PaySupplierDebtModal
        open={Boolean(resolvedPayDebtInvoice)}
        onClose={() => setPayDebtInvoice(null)}
        invoice={resolvedPayDebtInvoice}
        adminUser={adminUser}
        onReload={onReload}
        onToast={onToast}
      />

      <SupplierReturnDetailModal
        supplierReturn={selectedReturn}
        onClose={() => setSelectedReturn(null)}
        supplierPhone={selectedReturn ? supplierPhoneById.get(selectedReturn.supplierId) : undefined}
        supplierAddress={selectedReturn ? supplierAddressById.get(selectedReturn.supplierId) : undefined}
        settings={settings}
        onPrint={onPrint}
        onToast={onToast}
      />

      <ConfirmDialog
        open={Boolean(deleteSup)}
        title="Hapus Supplier"
        message={deleteSup ? `Hapus supplier "${deleteSup.name}"?` : ''}
        confirmLabel="Hapus"
        danger
        loading={deletingSup}
        onConfirm={handleDeleteSupplier}
        onCancel={() => setDeleteSup(null)}
      />
    </div>
  );
}
