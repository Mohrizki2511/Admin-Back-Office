import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  FileDown,
  Image as ImageIcon,
  ListChecks,
  PackagePlus,
  Printer,
  QrCode,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  buildReturnableCandidateRows,
  getProductUnitOptions,
  isSupplierInvoiceOverdue,
  isSupplierInvoicePaid,
} from '../../domain/calculations';
import type {
  PosUser,
  Product,
  ProductUnitOption,
  StoreSettings,
  Supplier,
  SupplierDebtPayment,
  SupplierInvoice,
  SupplierReturn,
} from '../../types/pos';
import {
  createSupplierReturn,
  paySupplierInvoiceDebt,
  receiveSupplierInvoice,
  saveSupplier,
} from '../../services/posRepository';
import { formatNumber, formatRupiah } from '../../utils/currency';
import { mapFirebaseError } from '../../utils/errors';
import type { PrintablePayload } from '../../utils/printHelper';
import {
  exportSupplierInvoiceA4Pdf,
  exportSupplierInvoiceImage,
  exportSupplierReturnA4Pdf,
  exportSupplierReturnImage,
} from '../../utils/supplierDocuments';
import { addDaysJakartaKey, dkToIsoDate, todayJakartaIsoDate } from '../../utils/time';
import { BarcodeScannerModal } from '../BarcodeScannerModal';
import {
  Button,
  FilterChip,
  Input,
  Modal,
  Select,
  StatusText,
  Textarea,
} from '../ui/SharedUI';

export function SupplierInvoiceStatusBadge({ invoice }: { invoice: SupplierInvoice }) {
  const paid = isSupplierInvoicePaid(invoice);
  const overdue = isSupplierInvoiceOverdue(invoice);
  const isPartial =
    !paid && ((invoice.paidAmount ?? 0) > 0.01 || String(invoice.paymentStatus ?? '').toUpperCase() === 'PARTIAL');

  const label = paid ? 'Lunas' : overdue ? 'Jatuh Tempo' : isPartial ? 'Cicilan' : 'Tempo';
  const cls = paid
    ? 'border-[#00FFAA]/35 bg-[#00FFAA]/10 text-[#00FFAA]'
    : overdue
      ? 'border-[#FF4D6D]/40 bg-[#FF4D6D]/15 text-[#FF4D6D]'
      : isPartial
        ? 'border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#38BDF8]'
        : 'border-[#FFB020]/35 bg-[#FFB020]/10 text-[#FFB020]';

  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${cls}`}>
      {label}
    </span>
  );
}

const RETURN_REASON_PRESETS = [
  'Barang Rusak',
  'Kadaluarsa',
  'Salah Kirim',
  'Stok Berlebih',
];

export function SupplierFormModal({
  open,
  onClose,
  editingSupplier,
  activeProducts,
  adminUser,
  onReload,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  editingSupplier: Supplier | null;
  activeProducts: Product[];
  adminUser: PosUser;
  onReload: () => Promise<void>;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [productIds, setProductIds] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(true);
  const [skuSearch, setSkuSearch] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(editingSupplier?.name ?? '');
    setPhone(editingSupplier?.phone ?? '');
    setAddress(editingSupplier?.address ?? '');
    setNotes(editingSupplier?.notes ?? '');
    setProductIds(editingSupplier?.productIds ?? []);
    setIsActive(editingSupplier ? editingSupplier.isActive === 'TRUE' : true);
    setSkuSearch('');
  }, [open, editingSupplier]);

  const visibleProducts = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    return activeProducts
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [activeProducts, skuSearch]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveSupplier(adminUser, {
        id: editingSupplier?.id,
        name,
        phone,
        address,
        notes,
        productIds,
        isActive,
      });
      await onReload();
      onClose();
      onToast('SUCCESS', editingSupplier ? 'Supplier diperbarui.' : 'Supplier baru ditambahkan.');
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingSupplier ? 'Ubah Supplier' : 'Tambah Supplier'}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Nama Supplier (Wajib, maks 120)"
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <Input label="Telepon" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Input label="Alamat" value={address} onChange={(e) => setAddress(e.target.value)} />
        <Textarea label="Catatan" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#9AA5B8]">
              Produk Supplier ({productIds.length} dipilih)
            </span>
            <input
              type="search"
              placeholder="Filter produk..."
              value={skuSearch}
              onChange={(e) => setSkuSearch(e.target.value)}
              className="rounded-md border border-white/10 bg-[#101622] px-2.5 py-1 text-xs text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none"
            />
          </div>
          <div className="max-h-40 overflow-y-auto rounded-lg border border-white/10 bg-[#101622] p-2 space-y-1">
            {visibleProducts.map((p) => {
              const checked = productIds.includes(p.id);
              return (
                <label
                  key={p.id}
                  className="flex items-center gap-2 text-xs text-[#F3F6FC] py-1 px-1.5 rounded hover:bg-white/5 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setProductIds((prev) => Array.from(new Set([...prev, p.id])));
                      } else {
                        setProductIds((prev) => prev.filter((id) => id !== p.id));
                      }
                    }}
                    className="h-3.5 w-3.5 accent-[#00FFAA]"
                  />
                  <span className="truncate flex-1">{p.name}</span>
                  <span className="font-mono text-[11px] text-[#647085]">{p.sku || p.category}</span>
                </label>
              );
            })}
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#F3F6FC] cursor-pointer">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="h-4 w-4 accent-[#00FFAA]"
          />
          Supplier Aktif
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan Supplier'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function SupplierProductsModal({
  open,
  onClose,
  supplier,
  activeProducts,
  adminUser,
  onReload,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  supplier: Supplier | null;
  activeProducts: Product[];
  adminUser: PosUser;
  onReload: () => Promise<void>;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'ALL' | 'SELECTED'>('ALL');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && supplier) {
      setSelectedIds(supplier.productIds);
      setSearch('');
      setFilterMode('ALL');
    }
  }, [open, supplier]);

  const sortedProducts = useMemo(
    () => [...activeProducts].sort((a, b) => a.name.localeCompare(b.name, 'id')),
    [activeProducts]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedProducts.filter((p) => {
      if (filterMode === 'SELECTED' && !selectedIds.includes(p.id)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
  }, [sortedProducts, filterMode, selectedIds, search]);

  const handleBarcodeDetected = (code: string) => {
    const normalized = code.trim().toLowerCase();
    const matched = sortedProducts.find(
      (p) => p.sku.trim().toLowerCase() === normalized || p.id.toLowerCase() === normalized
    );
    if (matched) {
      setSelectedIds((prev) => Array.from(new Set([...prev, matched.id])));
      setSearch(matched.sku || matched.name);
      onToast('SUCCESS', `"${matched.name}" ditandai sebagai SKU supplier.`);
    } else {
      setSearch(code.trim());
      onToast('WARNING', `Kode "${code}" tidak cocok langsung dengan SKU produk; ditampilkan sebagai filter.`);
    }
  };

  const handleSave = async () => {
    if (!supplier) return;
    setSaving(true);
    try {
      await saveSupplier(adminUser, {
        id: supplier.id,
        name: supplier.name,
        phone: supplier.phone,
        address: supplier.address,
        notes: supplier.notes,
        productIds: selectedIds,
        isActive: supplier.isActive === 'TRUE',
      });
      await onReload();
      onClose();
      onToast('SUCCESS', `Daftar SKU supplier "${supplier.name}" diperbarui (${selectedIds.length} produk).`);
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={supplier ? `Atur SKU: ${supplier.name}` : 'Atur SKU Supplier'}
        subtitle="Pilih produk/SKU yang dipasok agar muncul otomatis saat menerima faktur & retur"
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#647085]" />
              <input
                type="search"
                placeholder="Cari nama produk, SKU, atau kategori..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-white/10 bg-[#101622] pl-9 pr-3 py-1.5 text-xs text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none"
              />
            </div>
            <Button size="sm" variant="secondary" type="button" onClick={() => setScannerOpen(true)}>
              <QrCode className="h-4 w-4 text-[#00FFAA]" />
              Scan SKU
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <FilterChip active={filterMode === 'ALL'} onClick={() => setFilterMode('ALL')}>
                Semua ({sortedProducts.length})
              </FilterChip>
              <FilterChip active={filterMode === 'SELECTED'} onClick={() => setFilterMode('SELECTED')}>
                Terpilih ({selectedIds.length})
              </FilterChip>
            </div>
            <div className="flex gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  setSelectedIds((prev) => Array.from(new Set([...prev, ...filtered.map((p) => p.id)])))
                }
                className="text-[#00FFAA] hover:underline cursor-pointer"
              >
                Pilih Terlihat
              </button>
              <span className="text-[#647085]">·</span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-[#FF4D6D] hover:underline cursor-pointer"
              >
                Kosongkan
              </button>
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-[#101622] divide-y divide-white/5">
            {filtered.length === 0 ? (
              <p className="p-4 text-center text-xs text-[#647085]">Tidak ada produk yang cocok.</p>
            ) : (
              filtered.map((p) => {
                const checked = selectedIds.includes(p.id);
                return (
                  <label
                    key={p.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-white/[0.03] cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds((prev) => Array.from(new Set([...prev, p.id])));
                          } else {
                            setSelectedIds((prev) => prev.filter((id) => id !== p.id));
                          }
                        }}
                        className="h-4 w-4 accent-[#00FFAA] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-medium text-[#F3F6FC] truncate">{p.name}</p>
                        <p className="font-mono text-[11px] text-[#647085]">
                          {p.sku || 'Tanpa SKU'} · {p.category || 'Umum'}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono text-[11px] text-[#9AA5B8]">
                      <p>HPP {formatRupiah(p.costPrice)}</p>
                      <p>Stok {formatNumber(p.stock)} {p.unit}</p>
                    </div>
                  </label>
                );
              })
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Batal
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? 'Menyimpan...' : `Simpan SKU (${selectedIds.length})`}
            </Button>
          </div>
        </div>
      </Modal>

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title="Scan SKU Produk Supplier"
        onDetected={handleBarcodeDetected}
      />
    </>
  );
}

export function ReceiveSupplierInvoiceModal({
  open,
  onClose,
  preselectedSupplierId,
  activeSuppliers,
  activeProducts,
  adminUser,
  onOpenManageProducts,
  onReload,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  preselectedSupplierId?: string;
  activeSuppliers: Supplier[];
  activeProducts: Product[];
  adminUser: PosUser;
  onOpenManageProducts: (supplier: Supplier) => void;
  onReload: () => Promise<void>;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayJakartaIsoDate());
  const [notes, setNotes] = useState('');
  const [isTempo, setIsTempo] = useState(false);
  const [dpAmount, setDpAmount] = useState('');
  const [dueDate, setDueDate] = useState(dkToIsoDate(addDaysJakartaKey(14)));
  const [recordAsExpense, setRecordAsExpense] = useState(false);
  const [skuFilter, setSkuFilter] = useState('');
  const [qtyByProduct, setQtyByProduct] = useState<Record<string, string>>({});
  const [costByProduct, setCostByProduct] = useState<Record<string, string>>({});
  const [selectedUnitByProduct, setSelectedUnitByProduct] = useState<Record<string, ProductUnitOption>>({});
  const [extraProductIds, setExtraProductIds] = useState<string[]>([]);
  const [extraSelectId, setExtraSelectId] = useState('');
  const [saving, setSaving] = useState(false);

  const selectedSupplier = useMemo(
    () => activeSuppliers.find((s) => s.id === supplierId) || null,
    [activeSuppliers, supplierId]
  );

  useEffect(() => {
    if (!open) return;
    const initialSup =
      (preselectedSupplierId && activeSuppliers.find((s) => s.id === preselectedSupplierId)) ||
      activeSuppliers[0];
    setSupplierId(initialSup?.id || '');
    setInvoiceNumber('');
    setInvoiceDate(todayJakartaIsoDate());
    setNotes('');
    setIsTempo(false);
    setDpAmount('');
    setDueDate(dkToIsoDate(addDaysJakartaKey(14)));
    setRecordAsExpense(false);
    setSkuFilter('');
    setQtyByProduct({});
    setSelectedUnitByProduct({});
    setExtraProductIds([]);
    setExtraSelectId('');
    const initialCosts: Record<string, string> = {};
    for (const p of activeProducts) {
      initialCosts[p.id] = String(p.costPrice);
    }
    setCostByProduct(initialCosts);
  }, [open, preselectedSupplierId, activeSuppliers, activeProducts]);

  const linkedProducts = useMemo(() => {
    if (!selectedSupplier) return [];
    const ids = new Set([...selectedSupplier.productIds, ...extraProductIds]);
    return activeProducts
      .filter((p) => ids.has(p.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [selectedSupplier, extraProductIds, activeProducts]);

  const unlinkedProducts = useMemo(() => {
    if (!selectedSupplier) return activeProducts;
    const ids = new Set([...selectedSupplier.productIds, ...extraProductIds]);
    return activeProducts
      .filter((p) => !ids.has(p.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [selectedSupplier, extraProductIds, activeProducts]);

  const filteredSkuProducts = useMemo(() => {
    const q = skuFilter.trim().toLowerCase();
    return linkedProducts.filter(
      (p) => !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
    );
  }, [linkedProducts, skuFilter]);

  const summary = useMemo(() => {
    let selectedCount = 0;
    let totalQty = 0;
    let totalAmount = 0;
    for (const p of linkedProducts) {
      const q = Number(qtyByProduct[p.id] || 0);
      const c = Number(costByProduct[p.id] ?? p.costPrice);
      if (Number.isFinite(q) && q > 0) {
        selectedCount += 1;
        totalQty += q;
        totalAmount += q * (Number.isFinite(c) ? c : 0);
      }
    }
    return { selectedCount, totalQty, totalAmount };
  }, [linkedProducts, qtyByProduct, costByProduct]);

  const dpNum = Math.min(summary.totalAmount, Math.max(0, Number(dpAmount || 0) || 0));
  const previewRemainingDebt = isTempo ? Math.max(0, summary.totalAmount - dpNum) : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const items = linkedProducts
        .map((p) => {
          const unitOpts = getProductUnitOptions(p);
          const chosenUnit = selectedUnitByProduct[p.id] || unitOpts[0];
          return {
            product: p,
            qty: Number(qtyByProduct[p.id] || 0),
            costPrice: Number(costByProduct[p.id] ?? p.costPrice),
            unitName: chosenUnit.unitName,
            conversionFactor: chosenUnit.conversionFactor,
          };
        })
        .filter((x) => x.qty > 0);

      const created = await receiveSupplierInvoice(adminUser, {
        supplierId,
        invoiceNumber,
        invoiceDate,
        notes,
        recordAsExpense,
        isTempo,
        paidAmount: isTempo ? dpNum : summary.totalAmount,
        dueDate: isTempo ? dueDate : '',
        items,
      });
      await onReload();
      onClose();
      onToast('SUCCESS', `Faktur ${created.id} berhasil diterima. Stok dan HPP produk diperbarui.`);
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Terima Faktur Supplier"
      subtitle="Wajib online · Stok bertambah, konversi multi-satuan otomatis & dukung pembayaran Tempo/DP"
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label="Supplier Aktif"
            value={supplierId}
            onChange={(e) => {
              setSupplierId(e.target.value);
              setQtyByProduct({});
              setSelectedUnitByProduct({});
              setExtraProductIds([]);
            }}
            required
          >
            {activeSuppliers.length === 0 && <option value="">Tidak ada supplier aktif</option>}
            {activeSuppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.productIds.length} SKU)
              </option>
            ))}
          </Select>
          <Input
            label="Nomor Faktur (Wajib, maks 80)"
            maxLength={80}
            placeholder="Contoh: INV-2026-001"
            value={invoiceNumber}
            onChange={(e) => setInvoiceNumber(e.target.value)}
            required
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Tanggal Faktur"
            type="date"
            value={invoiceDate}
            onChange={(e) => setInvoiceDate(e.target.value)}
            required
          />
          <Input
            label="Catatan Faktur (Opsional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#9AA5B8]">
              Daftar SKU Supplier ({linkedProducts.length} produk)
            </span>
            {linkedProducts.length > 0 && (
              <input
                type="search"
                placeholder="Cari SKU / nama produk..."
                value={skuFilter}
                onChange={(e) => setSkuFilter(e.target.value)}
                className="rounded-lg border border-white/10 bg-[#101622] px-3 py-1.5 text-xs text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none"
              />
            )}
          </div>

          {linkedProducts.length === 0 && selectedSupplier ? (
            <div className="rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <p className="text-[#9AA5B8]">
                Supplier <span className="text-[#F3F6FC] font-medium">{selectedSupplier.name}</span> belum
                memiliki daftar SKU terhubung.
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => onOpenManageProducts(selectedSupplier)}
              >
                <ListChecks className="h-3.5 w-3.5 text-[#00FFAA]" />
                Atur SKU Supplier Ini
              </Button>
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
              {filteredSkuProducts.map((p) => {
                const unitOpts = getProductUnitOptions(p);
                const chosenUnit = selectedUnitByProduct[p.id] || unitOpts[0];
                const qtyRaw = qtyByProduct[p.id] ?? '';
                const qtyNum = Number(qtyRaw || 0);
                const baseQty = qtyNum * chosenUnit.conversionFactor;
                const costRaw = costByProduct[p.id] ?? String(p.costPrice * chosenUnit.conversionFactor);
                const costNum = Number(costRaw || 0);
                const nextBaseCost =
                  chosenUnit.conversionFactor > 0 ? costNum / chosenUnit.conversionFactor : costNum;
                const hasQty = Number.isFinite(qtyNum) && qtyNum > 0;

                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-3 transition-colors space-y-2 ${
                      hasQty
                        ? 'border-[#00FFAA]/45 bg-[#00FFAA]/[0.04]'
                        : 'border-white/10 bg-[#151B26]'
                    }`}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                      <div className="sm:col-span-6 min-w-0">
                        <p className="text-xs font-semibold text-[#F3F6FC] truncate">{p.name}</p>
                        <p className="font-mono text-[11px] text-[#9AA5B8]">
                          {p.sku || 'Tanpa SKU'} · Stok: {formatNumber(p.stock)} {p.unit} · HPP dasar:{' '}
                          {formatRupiah(p.costPrice)}
                        </p>
                        {unitOpts.length > 1 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {unitOpts.map((opt) => {
                              const activeOpt = opt.unitName === chosenUnit.unitName;
                              return (
                                <FilterChip
                                  key={opt.unitName}
                                  active={activeOpt}
                                  onClick={() => {
                                    setSelectedUnitByProduct((prev) => ({ ...prev, [p.id]: opt }));
                                    setCostByProduct((prev) => ({
                                      ...prev,
                                      [p.id]: String(Math.round(p.costPrice * opt.conversionFactor)),
                                    }));
                                  }}
                                >
                                  {opt.conversionFactor > 1
                                    ? `${opt.unitName} (${opt.conversionFactor} ${p.unit})`
                                    : opt.unitName}
                                </FilterChip>
                              );
                            })}
                          </div>
                        )}
                        {hasQty && (
                          <div className="mt-1.5 flex flex-wrap gap-2 text-[11px]">
                            <span className="rounded border border-[#00FFAA]/30 bg-[#00FFAA]/10 px-1.5 py-0.5 text-[#00FFAA] font-mono">
                              +{formatNumber(baseQty)} {p.unit} → {formatNumber(p.stock + baseQty)} {p.unit}
                            </span>
                            <span className="text-[#38BDF8] font-mono">
                              HPP/{p.unit}: {formatRupiah(nextBaseCost)}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          label={`Qty (${chosenUnit.unitName})`}
                          type="number"
                          min={0}
                          step="any"
                          placeholder="0"
                          value={qtyRaw}
                          onChange={(e) =>
                            setQtyByProduct((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          label={`Harga Beli/${chosenUnit.unitName}`}
                          type="number"
                          min={0}
                          value={costRaw}
                          onChange={(e) =>
                            setCostByProduct((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {unlinkedProducts.length > 0 && (
            <div className="flex flex-wrap items-end gap-2 rounded-lg border border-white/10 bg-[#101622] p-2.5">
              <div className="flex-1 min-w-[200px]">
                <Select
                  label="Tambah Produk Lain (di luar daftar SKU)"
                  value={extraSelectId}
                  onChange={(e) => setExtraSelectId(e.target.value)}
                >
                  <option value="">-- Pilih produk tambahan --</option>
                  {unlinkedProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Stok: {formatNumber(p.stock)})
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={!extraSelectId}
                onClick={() => {
                  if (!extraSelectId) return;
                  setExtraProductIds((prev) => Array.from(new Set([...prev, extraSelectId])));
                  setQtyByProduct((prev) => ({ ...prev, [extraSelectId]: prev[extraSelectId] || '1' }));
                  setExtraSelectId('');
                }}
              >
                <PackagePlus className="h-3.5 w-3.5" />
                Tambahkan
              </Button>
            </div>
          )}
        </div>

        {/* 3. Metode & Status Pembayaran Faktur */}
        <div className="rounded-xl border border-white/10 bg-[#151B26] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#F3F6FC]">3. Metode &amp; Status Pembayaran Faktur</span>
            <div className="flex gap-2">
              <FilterChip active={!isTempo} onClick={() => setIsTempo(false)}>
                Lunas (Tunai)
              </FilterChip>
              <FilterChip active={isTempo} onClick={() => setIsTempo(true)}>
                Tempo / Hutang
              </FilterChip>
            </div>
          </div>

          {isTempo && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-[#FFB020]/30 bg-[#FFB020]/5 p-3">
              <Input
                label="Nominal DP / Bayar Awal (Rp)"
                type="number"
                min={0}
                max={Math.max(0, summary.totalAmount)}
                placeholder="0"
                value={dpAmount}
                onChange={(e) => setDpAmount(e.target.value)}
              />
              <Input
                label="Jatuh Tempo"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                required={isTempo}
              />
              <div className="sm:col-span-2 flex items-center justify-between text-xs pt-1 border-t border-white/10">
                <span className="text-[#9AA5B8]">Sisa Hutang Faktur Tercatat:</span>
                <span className="font-mono font-bold text-[#FFB020]">{formatRupiah(previewRemainingDebt)}</span>
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs font-semibold text-[#F3F6FC] cursor-pointer">
            <input
              type="checkbox"
              checked={recordAsExpense}
              onChange={(e) => setRecordAsExpense(e.target.checked)}
              className="h-4 w-4 accent-[#00FFAA]"
            />
            Catat pembayaran DP / total faktur ke Arus Kas Modal Stok
          </label>
          <div className="flex items-start gap-2 text-[11px] text-[#38BDF8]">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <p>
              Pembelian stok &amp; bayar hutang supplier dicatat sebagai Arus Kas Modal Stok (Non-OPEX), sehingga tidak memotong laba bersih secara ganda (HPP dihitung saat penjualan).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
          <div className="text-xs">
            <span className="text-[#9AA5B8]">
              {summary.selectedCount} item · {formatNumber(summary.totalQty)} baris qty · Total:{' '}
            </span>
            <span className="font-mono text-sm font-bold text-[#00FFAA]">
              {formatRupiah(summary.totalAmount)}
            </span>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Batal
            </Button>
            <Button
              type="submit"
              disabled={saving || activeSuppliers.length === 0 || summary.selectedCount === 0}
            >
              {saving ? 'Memproses...' : 'Simpan Faktur'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

export function PaySupplierDebtModal({
  open,
  onClose,
  invoice,
  adminUser,
  onReload,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  invoice: SupplierInvoice | null;
  adminUser: PosUser;
  onReload: () => Promise<void>;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayJakartaIsoDate());
  const [paymentMethod, setPaymentMethod] = useState<'TUNAI' | 'TRANSFER' | 'QRIS' | 'DEBIT'>('TRANSFER');
  const [notes, setNotes] = useState('');
  const [recordAsExpense, setRecordAsExpense] = useState(true);
  const [saving, setSaving] = useState(false);

  const remaining = invoice?.remainingDebt ?? 0;

  useEffect(() => {
    if (!open || !invoice) return;
    setAmount(String(Math.max(0, Math.round(invoice.remainingDebt ?? 0))));
    setPaymentDate(todayJakartaIsoDate());
    setPaymentMethod('TRANSFER');
    setNotes('');
    setRecordAsExpense(true);
  }, [open, invoice]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    setSaving(true);
    try {
      const payment = await paySupplierInvoiceDebt(adminUser, {
        invoiceId: invoice.id,
        amount: Number(amount),
        paymentDate,
        paymentMethod,
        notes,
        recordAsExpense,
      });
      await onReload();
      onClose();
      onToast('SUCCESS', `Pembayaran hutang ${payment.id} (${formatRupiah(payment.amount)}) berhasil disimpan.`);
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open && Boolean(invoice)}
      onClose={onClose}
      title={invoice ? `Bayar Hutang Faktur ${invoice.invoiceNumber}` : 'Bayar Hutang Faktur'}
      subtitle={invoice ? `${invoice.id} · ${invoice.supplierName}` : ''}
      maxWidth="max-w-lg"
    >
      {invoice && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-[#151B26] p-3.5 grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <p className="text-[#9AA5B8]">Total Faktur</p>
              <p className="font-mono font-semibold text-[#F3F6FC]">{formatRupiah(invoice.totalAmount)}</p>
            </div>
            <div>
              <p className="text-[#9AA5B8]">Sudah Dibayar / Retur</p>
              <p className="font-mono font-semibold text-[#00FFAA]">{formatRupiah(invoice.paidAmount ?? 0)}</p>
            </div>
            <div>
              <p className="text-[#9AA5B8]">Jatuh Tempo</p>
              <p className="font-mono text-[#F3F6FC]">{invoice.dueDate || '-'}</p>
            </div>
            <div>
              <p className="text-[#9AA5B8]">Sisa Hutang</p>
              <p className="font-mono font-bold text-[#FFB020]">{formatRupiah(remaining)}</p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#9AA5B8]">Pilih Nominal Cepat</span>
              <div className="flex flex-wrap gap-1.5">
                <FilterChip
                  active={Number(amount) === Math.round(remaining)}
                  onClick={() => setAmount(String(Math.round(remaining)))}
                >
                  Lunas Penuh
                </FilterChip>
                <FilterChip
                  active={Number(amount) === Math.round(remaining * 0.5)}
                  onClick={() => setAmount(String(Math.max(1, Math.round(remaining * 0.5))))}
                >
                  50%
                </FilterChip>
                <FilterChip
                  active={Number(amount) === Math.round(remaining * 0.25)}
                  onClick={() => setAmount(String(Math.max(1, Math.round(remaining * 0.25))))}
                >
                  25%
                </FilterChip>
              </div>
            </div>
            <Input
              label="Nominal Bayar (Rp)"
              type="number"
              min={1}
              max={Math.ceil(remaining)}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Tanggal Bayar"
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              required
            />
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[#9AA5B8]">Metode Bayar</span>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {(['TUNAI', 'TRANSFER', 'QRIS', 'DEBIT'] as const).map((m) => (
                  <FilterChip key={m} active={paymentMethod === m} onClick={() => setPaymentMethod(m)}>
                    {m}
                  </FilterChip>
                ))}
              </div>
            </div>
          </div>

          <Input
            label="Catatan Pembayaran (Opsional)"
            placeholder="Contoh: Transfer BCA tahap 1"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <label className="flex items-center gap-2 text-xs text-[#F3F6FC] cursor-pointer">
            <input
              type="checkbox"
              checked={recordAsExpense}
              onChange={(e) => setRecordAsExpense(e.target.checked)}
              className="h-4 w-4 accent-[#00FFAA]"
            />
            Catat ke Arus Kas Modal Stok (Kategori: Pembayaran Hutang Supplier)
          </label>

          <div className="flex justify-end gap-2 border-t border-white/10 pt-3">
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Batal
            </Button>
            <Button type="submit" disabled={saving || Number(amount) <= 0 || Number(amount) > remaining + 1}>
              {saving ? 'Memproses...' : 'Simpan Pembayaran'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function CreateSupplierReturnModal({
  open,
  onClose,
  preselectedSupplierId,
  preselectedInvoiceId,
  suppliers,
  activeProducts,
  invoices,
  returns,
  adminUser,
  onReload,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  preselectedSupplierId?: string;
  preselectedInvoiceId?: string;
  suppliers: Supplier[];
  activeProducts: Product[];
  invoices: SupplierInvoice[];
  returns: SupplierReturn[];
  adminUser: PosUser;
  onReload: () => Promise<void>;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [supplierId, setSupplierId] = useState('');
  const [sourceMode, setSourceMode] = useState<'INVOICE' | 'SUPPLIER_SKU'>('INVOICE');
  const [invoiceId, setInvoiceId] = useState('');
  const [returnDate, setReturnDate] = useState(todayJakartaIsoDate());
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [reduceInvoiceDebt, setReduceInvoiceDebt] = useState(false);
  const [recordRefund, setRecordRefund] = useState(false);
  const [skuSearch, setSkuSearch] = useState('');
  const [qtyByProduct, setQtyByProduct] = useState<Record<string, string>>({});
  const [costByProduct, setCostByProduct] = useState<Record<string, string>>({});
  const [selectedUnitByProduct, setSelectedUnitByProduct] = useState<Record<string, ProductUnitOption>>({});
  const [saving, setSaving] = useState(false);

  const nonDeletedSuppliers = useMemo(
    () => suppliers.filter((s) => s.isDeleted !== 'TRUE'),
    [suppliers]
  );

  const prodMap = useMemo(
    () => new Map(activeProducts.map((p) => [p.id, p])),
    [activeProducts]
  );

  useEffect(() => {
    if (!open) return;
    const preInv = preselectedInvoiceId
      ? invoices.find((i) => i.id === preselectedInvoiceId && i.isDeleted !== 'TRUE')
      : undefined;
    const initialSupId =
      preInv?.supplierId || preselectedSupplierId || nonDeletedSuppliers[0]?.id || '';
    setSupplierId(initialSupId);
    const invsForSup = invoices.filter((i) => i.isDeleted !== 'TRUE' && i.supplierId === initialSupId);
    const chosenInv = preInv || invsForSup[0] || null;
    if (chosenInv) {
      setSourceMode('INVOICE');
      setInvoiceId(chosenInv.id);
      const hasDebt = (chosenInv.remainingDebt ?? 0) > 0.01;
      setReduceInvoiceDebt(hasDebt);
      setRecordRefund(!hasDebt && chosenInv.recordAsExpense === 'TRUE');
    } else {
      setSourceMode('SUPPLIER_SKU');
      setInvoiceId('');
      setReduceInvoiceDebt(false);
      setRecordRefund(false);
    }
    setReturnDate(todayJakartaIsoDate());
    setReason('');
    setNotes('');
    setSkuSearch('');
    setQtyByProduct({});
    setSelectedUnitByProduct({});
    const costDefaults: Record<string, string> = {};
    for (const p of activeProducts) costDefaults[p.id] = String(p.costPrice);
    if (chosenInv) {
      for (const it of chosenInv.items) {
        const factor = Math.max(1, Math.floor(it.conversionFactor ?? 1));
        costDefaults[it.productId] = String(factor > 1 ? Math.round(it.costPrice / factor) : it.costPrice);
      }
    }
    setCostByProduct(costDefaults);
  }, [open, preselectedSupplierId, preselectedInvoiceId, nonDeletedSuppliers, invoices, activeProducts]);

  const selectedSupplier = useMemo(
    () => nonDeletedSuppliers.find((s) => s.id === supplierId) || null,
    [nonDeletedSuppliers, supplierId]
  );

  const supplierInvoices = useMemo(
    () => invoices.filter((i) => i.isDeleted !== 'TRUE' && i.supplierId === supplierId),
    [invoices, supplierId]
  );

  const selectedInvoice = useMemo(
    () => (sourceMode === 'INVOICE' ? supplierInvoices.find((i) => i.id === invoiceId) || null : null),
    [sourceMode, supplierInvoices, invoiceId]
  );

  const priorReturnsForInvoice = useMemo(
    () =>
      selectedInvoice
        ? returns.filter((r) => r.isDeleted !== 'TRUE' && r.invoiceId === selectedInvoice.id)
        : [],
    [selectedInvoice, returns]
  );

  const candidateRows = useMemo(
    () =>
      buildReturnableCandidateRows({
        sourceMode,
        invoiceItems: selectedInvoice?.items,
        priorReturnsForInvoice,
        supplierProductIds: selectedSupplier?.productIds,
        products: activeProducts,
      }),
    [sourceMode, selectedInvoice, priorReturnsForInvoice, selectedSupplier, activeProducts]
  );

  const filteredRows = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    return candidateRows.filter(
      (r) => !q || r.productName.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q)
    );
  }, [candidateRows, skuSearch]);

  const { selectedCount, totalQty, totalAmount, hasExceedingQty } = useMemo(() => {
    let count = 0;
    let tQty = 0;
    let tAmount = 0;
    let exceeding = false;
    for (const row of candidateRows) {
      const prod = prodMap.get(row.productId);
      const unitOpts = prod
        ? getProductUnitOptions(prod)
        : [{ unitName: row.baseUnitName, conversionFactor: 1, sellPrice: 0, barcode: '' }];
      const chosenUnit = selectedUnitByProduct[row.productId] || unitOpts[0];
      const q = Number(qtyByProduct[row.productId] || 0);
      const baseQty = q * chosenUnit.conversionFactor;
      const c = Number(costByProduct[row.productId] ?? row.defaultCostPrice * chosenUnit.conversionFactor);
      if (Number.isFinite(q) && q > 0) {
        count += 1;
        tQty += q;
        tAmount += q * (Number.isFinite(c) ? c : 0);
        if (baseQty > row.maxReturnQty) {
          exceeding = true;
        }
      }
    }
    return { selectedCount: count, totalQty: tQty, totalAmount: tAmount, hasExceedingQty: exceeding };
  }, [candidateRows, qtyByProduct, costByProduct, selectedUnitByProduct, prodMap]);

  const invoiceRemainingDebt = selectedInvoice?.remainingDebt ?? 0;
  const canDeductDebt = sourceMode === 'INVOICE' && invoiceRemainingDebt > 0.01;
  const previewDebtCut = canDeductDebt && reduceInvoiceDebt ? Math.min(totalAmount, invoiceRemainingDebt) : 0;
  const previewExcessRefund = Math.max(0, totalAmount - previewDebtCut);

  const handleSelectSupplier = (nextId: string) => {
    setSupplierId(nextId);
    setQtyByProduct({});
    setSelectedUnitByProduct({});
    const nextInvs = invoices.filter((i) => i.isDeleted !== 'TRUE' && i.supplierId === nextId);
    if (sourceMode === 'INVOICE' && nextInvs[0]) {
      setInvoiceId(nextInvs[0].id);
      const hasDebt = (nextInvs[0].remainingDebt ?? 0) > 0.01;
      setReduceInvoiceDebt(hasDebt);
      setRecordRefund(!hasDebt && nextInvs[0].recordAsExpense === 'TRUE');
      const nextCosts: Record<string, string> = {};
      for (const p of activeProducts) nextCosts[p.id] = String(p.costPrice);
      for (const it of nextInvs[0].items) {
        const factor = Math.max(1, Math.floor(it.conversionFactor ?? 1));
        nextCosts[it.productId] = String(factor > 1 ? Math.round(it.costPrice / factor) : it.costPrice);
      }
      setCostByProduct(nextCosts);
    } else {
      setInvoiceId('');
      setReduceInvoiceDebt(false);
      setRecordRefund(false);
    }
  };

  const handleSelectInvoice = (nextInvId: string) => {
    setInvoiceId(nextInvId);
    setQtyByProduct({});
    setSelectedUnitByProduct({});
    const inv = supplierInvoices.find((i) => i.id === nextInvId) || null;
    if (inv) {
      const hasDebt = (inv.remainingDebt ?? 0) > 0.01;
      setReduceInvoiceDebt(hasDebt);
      setRecordRefund(!hasDebt && inv.recordAsExpense === 'TRUE');
      setCostByProduct((prev) => {
        const next = { ...prev };
        for (const it of inv.items) {
          const factor = Math.max(1, Math.floor(it.conversionFactor ?? 1));
          next[it.productId] = String(factor > 1 ? Math.round(it.costPrice / factor) : it.costPrice);
        }
        return next;
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasExceedingQty) return;
    setSaving(true);
    try {
      const items = candidateRows
        .map((row) => {
          const prod = prodMap.get(row.productId);
          if (!prod) return null;
          const unitOpts = getProductUnitOptions(prod);
          const chosenUnit = selectedUnitByProduct[row.productId] || unitOpts[0];
          const qty = Number(qtyByProduct[row.productId] || 0);
          const costPrice = Number(costByProduct[row.productId] ?? row.defaultCostPrice * chosenUnit.conversionFactor);
          return qty > 0
            ? {
                product: prod,
                qty,
                costPrice,
                unitName: chosenUnit.unitName,
                conversionFactor: chosenUnit.conversionFactor,
              }
            : null;
        })
        .filter(
          (
            x
          ): x is {
            product: Product;
            qty: number;
            costPrice: number;
            unitName: string;
            conversionFactor: number;
          } => Boolean(x)
        );

      const created = await createSupplierReturn(adminUser, {
        supplierId,
        invoiceId: sourceMode === 'INVOICE' && invoiceId ? invoiceId : undefined,
        returnDate,
        reason,
        notes,
        recordAsExpenseRefund: recordRefund,
        reduceInvoiceDebt: canDeductDebt && reduceInvoiceDebt,
        items,
      });
      await onReload();
      onClose();
      onToast('SUCCESS', `Retur supplier ${created.id} berhasil diproses.`);
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Retur Barang ke Supplier"
      subtitle="Wajib online · Stok gudang dipotong, dukung multi-satuan & potong sisa hutang faktur"
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label="Supplier"
            value={supplierId}
            onChange={(e) => handleSelectSupplier(e.target.value)}
            required
          >
            {nonDeletedSuppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>

          <Input
            label="Tanggal Retur"
            type="date"
            value={returnDate}
            onChange={(e) => setReturnDate(e.target.value)}
            required
          />
        </div>

        <div className="space-y-2">
          <span className="text-xs font-medium text-[#9AA5B8]">Sumber Retur</span>
          <div className="flex flex-wrap gap-2">
            <FilterChip
              active={sourceMode === 'INVOICE'}
              onClick={() => {
                setSourceMode('INVOICE');
                setQtyByProduct({});
                setSelectedUnitByProduct({});
                if (supplierInvoices[0]) {
                  handleSelectInvoice(supplierInvoices[0].id);
                }
              }}
            >
              Dari Faktur ({supplierInvoices.length})
            </FilterChip>
            <FilterChip
              active={sourceMode === 'SUPPLIER_SKU'}
              onClick={() => {
                setSourceMode('SUPPLIER_SKU');
                setInvoiceId('');
                setQtyByProduct({});
                setSelectedUnitByProduct({});
                setReduceInvoiceDebt(false);
                setRecordRefund(false);
              }}
            >
              Tanpa Faktur (SKU Supplier)
            </FilterChip>
          </div>
        </div>

        {sourceMode === 'INVOICE' && (
          <Select
            label="Pilih Faktur Referensi"
            value={invoiceId}
            onChange={(e) => handleSelectInvoice(e.target.value)}
            required
          >
            {supplierInvoices.length === 0 && <option value="">Supplier ini belum memiliki faktur</option>}
            {supplierInvoices.map((inv) => (
              <option key={inv.id} value={inv.id}>
                {inv.id} ({inv.invoiceNumber}) · {inv.invoiceDate} · {formatRupiah(inv.totalAmount)}
                {(inv.remainingDebt ?? 0) > 0.01 ? ` · Hutang: ${formatRupiah(inv.remainingDebt ?? 0)}` : ''}
              </option>
            ))}
          </Select>
        )}

        <div className="space-y-2">
          <Input
            label="Alasan Retur (Wajib, maks 120)"
            maxLength={120}
            placeholder="Contoh: Barang rusak / kadaluarsa"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />
          <div className="flex flex-wrap gap-1.5">
            {RETURN_REASON_PRESETS.map((preset) => (
              <FilterChip key={preset} active={reason === preset} onClick={() => setReason(preset)}>
                {preset}
              </FilterChip>
            ))}
          </div>
        </div>

        <Input label="Catatan (Opsional)" value={notes} onChange={(e) => setNotes(e.target.value)} />

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#9AA5B8]">
              Barang Retur ({candidateRows.length} SKU tersedia)
            </span>
            {candidateRows.length > 4 && (
              <input
                type="search"
                placeholder="Filter SKU / nama barang..."
                value={skuSearch}
                onChange={(e) => setSkuSearch(e.target.value)}
                className="rounded-lg border border-white/10 bg-[#101622] px-3 py-1.5 text-xs text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none"
              />
            )}
          </div>

          {filteredRows.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#151B26] p-4 text-xs text-[#9AA5B8]">
              {sourceMode === 'INVOICE'
                ? 'Pilih faktur referensi yang memiliki item barang.'
                : 'Supplier belum memiliki SKU terhubung. Gunakan menu Atur SKU pada daftar supplier.'}
            </div>
          ) : (
            <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
              {filteredRows.map((row) => {
                const prod = prodMap.get(row.productId);
                const unitOpts = prod
                  ? getProductUnitOptions(prod)
                  : [{ unitName: row.baseUnitName, conversionFactor: 1, sellPrice: 0, barcode: '' }];
                const chosenUnit = selectedUnitByProduct[row.productId] || unitOpts[0];
                const qtyRaw = qtyByProduct[row.productId] ?? '';
                const qtyNum = Number(qtyRaw || 0);
                const baseQty = qtyNum * chosenUnit.conversionFactor;
                const costRaw =
                  costByProduct[row.productId] ??
                  String(Math.round(row.defaultCostPrice * chosenUnit.conversionFactor));
                const exceeds = Number.isFinite(baseQty) && baseQty > row.maxReturnQty;
                const active = Number.isFinite(qtyNum) && qtyNum > 0 && !exceeds;

                return (
                  <div
                    key={row.productId}
                    className={`rounded-xl border p-3 ${
                      exceeds
                        ? 'border-[#FF4D6D]/50 bg-[#FF4D6D]/10'
                        : active
                          ? 'border-[#FFB020]/50 bg-[#FFB020]/[0.05]'
                          : 'border-white/10 bg-[#151B26]'
                    }`}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                      <div className="sm:col-span-6 min-w-0">
                        <p className="text-xs font-semibold text-[#F3F6FC] truncate">{row.productName}</p>
                        <p className="font-mono text-[11px] text-[#9AA5B8]">
                          Stok gudang: {formatNumber(row.currentStock)} {row.baseUnitName}
                          {row.remainingInvoiceQty !== null &&
                            ` · Sisa faktur: ${formatNumber(row.remainingInvoiceQty)} (Retur lalu: ${formatNumber(
                              row.alreadyReturnedQty
                            )})`}
                        </p>
                        {unitOpts.length > 1 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {unitOpts.map((opt) => (
                              <FilterChip
                                key={opt.unitName}
                                active={opt.unitName === chosenUnit.unitName}
                                onClick={() => {
                                  setSelectedUnitByProduct((prev) => ({ ...prev, [row.productId]: opt }));
                                  setCostByProduct((prev) => ({
                                    ...prev,
                                    [row.productId]: String(Math.round(row.defaultCostPrice * opt.conversionFactor)),
                                  }));
                                }}
                              >
                                {opt.conversionFactor > 1
                                  ? `${opt.unitName} (${opt.conversionFactor} ${row.baseUnitName})`
                                  : opt.unitName}
                              </FilterChip>
                            ))}
                          </div>
                        )}
                        {active && chosenUnit.conversionFactor > 1 && (
                          <p className="mt-1 text-[11px] font-mono text-[#FFB020]">
                            = -{formatNumber(baseQty)} {row.baseUnitName} dipotong dari gudang
                          </p>
                        )}
                        {exceeds && (
                          <p className="mt-1 text-[11px] font-medium text-[#FF4D6D]">
                            Melebihi batas maksimum retur ({formatNumber(row.maxReturnQty)} {row.baseUnitName})
                          </p>
                        )}
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          label={`Qty (${chosenUnit.unitName}, maks ${formatNumber(
                            Math.floor((row.maxReturnQty / chosenUnit.conversionFactor) * 100) / 100
                          )})`}
                          type="number"
                          min={0}
                          step="any"
                          placeholder="0"
                          value={qtyRaw}
                          onChange={(e) =>
                            setQtyByProduct((prev) => ({ ...prev, [row.productId]: e.target.value }))
                          }
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          label={`Harga/${chosenUnit.unitName} (Rp)`}
                          type="number"
                          min={0}
                          value={costRaw}
                          onChange={(e) =>
                            setCostByProduct((prev) => ({ ...prev, [row.productId]: e.target.value }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {canDeductDebt && (
          <div className="rounded-xl border border-[#38BDF8]/35 bg-[#38BDF8]/10 p-3 space-y-1.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#F3F6FC] cursor-pointer">
              <input
                type="checkbox"
                checked={reduceInvoiceDebt}
                onChange={(e) => setReduceInvoiceDebt(e.target.checked)}
                className="h-4 w-4 accent-[#00FFAA]"
              />
              Potong Sisa Hutang Faktur Ini (Sisa hutang: {formatRupiah(invoiceRemainingDebt)})
            </label>
            <p className="text-[11px] text-[#9AA5B8]">
              {reduceInvoiceDebt
                ? totalAmount > 0
                  ? `Potong hutang sebesar ${formatRupiah(previewDebtCut)}${
                      previewExcessRefund > 0.01
                        ? ` + selisih lebih ${formatRupiah(previewExcessRefund)} dapat dicatat sebagai refund`
                        : ''
                    }.`
                  : 'Nilai retur akan langsung mengurangi sisa hutang faktur referensi.'
                : 'Nonaktif: sisa hutang faktur tetap, seluruh nilai retur diperlakukan sebagai retur stok/refund.'}
            </p>
          </div>
        )}

        <div className="rounded-xl border border-white/10 bg-[#151B26] p-3 space-y-1.5">
          <label className="flex items-center gap-2 text-xs font-semibold text-[#F3F6FC] cursor-pointer">
            <input
              type="checkbox"
              checked={recordRefund}
              onChange={(e) => setRecordRefund(e.target.checked)}
              className="h-4 w-4 accent-[#00FFAA]"
            />
            Catat refund ke Arus Kas Modal Stok (Kategori: Retur Pembelian Stok)
          </label>
          <p className="text-[11px] text-[#9AA5B8]">
            {canDeductDebt && reduceInvoiceDebt
              ? 'Bila seluruh retur memotong hutang, refund kas bernilai Rp 0 kecuali terdapat kelebihan nilai retur di atas sisa hutang.'
              : selectedInvoice
                ? selectedInvoice.recordAsExpense === 'TRUE'
                  ? 'Faktur referensi tercatat di Arus Kas Modal Stok — refund kas otomatis disarankan aktif.'
                  : 'Faktur referensi tidak tercatat sebagai pengeluaran kas — biarkan nonaktif agar laporan kas tetap konsisten.'
                : 'Aktifkan hanya bila pembelian stok sebelumnya ikut dicatat di arus kas.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
          <div className="text-xs">
            <span className="text-[#9AA5B8]">
              {selectedCount} item · {formatNumber(totalQty)} unit · Total Retur:{' '}
            </span>
            <span className="font-mono text-sm font-bold text-[#FFB020]">
              {formatRupiah(totalAmount)}
            </span>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Batal
            </Button>
            <Button
              type="submit"
              disabled={saving || selectedCount === 0 || hasExceedingQty || !reason.trim()}
            >
              {saving ? 'Memproses...' : 'Simpan Retur'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

export function SupplierInvoiceDetailModal({
  invoice,
  onClose,
  supplierPhone,
  supplierAddress,
  settings,
  debtPayments = [],
  onStartReturnFromInvoice,
  onOpenPayDebt,
  onPrint,
  onToast,
}: {
  invoice: SupplierInvoice | null;
  onClose: () => void;
  supplierPhone?: string;
  supplierAddress?: string;
  settings: StoreSettings;
  debtPayments?: SupplierDebtPayment[];
  onStartReturnFromInvoice: (invoice: SupplierInvoice) => void;
  onOpenPayDebt?: (invoice: SupplierInvoice) => void;
  onPrint: (payload: PrintablePayload) => void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [busyDoc, setBusyDoc] = useState<'IMG' | 'PDF' | null>(null);

  const invoicePayments = useMemo(() => {
    if (!invoice) return [];
    return debtPayments
      .filter((p) => p.isDeleted !== 'TRUE' && p.invoiceId === invoice.id)
      .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || b.createdAt.localeCompare(a.createdAt));
  }, [invoice, debtPayments]);

  const handleShareImage = async () => {
    if (!invoice) return;
    setBusyDoc('IMG');
    try {
      const mode = await exportSupplierInvoiceImage({
        invoice,
        settings,
        supplierPhone,
        supplierAddress,
      });
      onToast(
        'SUCCESS',
        mode === 'SHARED' ? 'Gambar faktur dibagikan.' : 'Gambar faktur (.png) berhasil diunduh.'
      );
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        onToast('ERROR', 'Gagal membuat gambar faktur.');
      }
    } finally {
      setBusyDoc(null);
    }
  };

  const handleSharePdf = async () => {
    if (!invoice) return;
    setBusyDoc('PDF');
    try {
      const mode = await exportSupplierInvoiceA4Pdf({
        invoice,
        settings,
        supplierPhone,
        supplierAddress,
      });
      onToast(
        'SUCCESS',
        mode === 'SHARED' ? 'PDF A4 faktur dibagikan.' : 'PDF A4 faktur berhasil diunduh.'
      );
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        onToast('ERROR', 'Gagal membuat PDF A4 faktur.');
      }
    } finally {
      setBusyDoc(null);
    }
  };

  const paid = invoice ? isSupplierInvoicePaid(invoice) : true;
  const remainingDebt = invoice?.remainingDebt ?? 0;
  const paidAmount = invoice ? invoice.paidAmount ?? (paid ? invoice.totalAmount : 0) : 0;

  return (
    <Modal
      open={Boolean(invoice)}
      onClose={onClose}
      title={invoice ? `Detail Faktur ${invoice.id}` : 'Detail Faktur'}
      subtitle={invoice ? `${invoice.supplierName} · ${invoice.invoiceNumber}` : ''}
      maxWidth="max-w-2xl"
    >
      {invoice && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-white/10 bg-[#151B26] p-3 text-[#9AA5B8]">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span>Status Pembayaran:</span>
                <SupplierInvoiceStatusBadge invoice={invoice} />
              </div>
              <p>
                Tanggal: <span className="font-mono text-[#F3F6FC]">{invoice.invoiceDate}</span>
              </p>
              {invoice.dueDate && (
                <p>
                  Jatuh Tempo: <span className="font-mono text-[#FFB020]">{invoice.dueDate}</span>
                </p>
              )}
              <p>
                Supplier: <span className="text-[#F3F6FC] font-medium">{invoice.supplierName}</span>
              </p>
              <p>
                Telp Supplier: <span className="font-mono text-[#F3F6FC]">{supplierPhone || '-'}</span>
              </p>
            </div>
            <div className="space-y-1">
              <p>
                Dicatat Oleh: <span className="text-[#F3F6FC]">{invoice.createdBy}</span>
              </p>
              <p>
                Sudah Dibayar / Potong Retur:{' '}
                <span className="font-mono text-[#00FFAA]">{formatRupiah(paidAmount)}</span>
              </p>
              <p>
                Sisa Hutang Faktur:{' '}
                <span className={`font-mono font-bold ${remainingDebt > 0.01 ? 'text-[#FFB020]' : 'text-[#00FFAA]'}`}>
                  {formatRupiah(remainingDebt)}
                </span>
              </p>
              <p>
                Status Kas:{' '}
                <StatusText tone={invoice.recordAsExpense === 'TRUE' ? 'warning' : 'muted'}>
                  {invoice.recordAsExpense === 'TRUE'
                    ? `Arus Kas Modal Stok (${invoice.expenseId || 'EXP'})`
                    : 'Arsip Pembelian'}
                </StatusText>
              </p>
              {invoice.notes && <p>Catatan: {invoice.notes}</p>}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-white/10 text-[#9AA5B8]">
                  <th className="py-2 text-left">Produk</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">HPP Baru (Lama)</th>
                  <th className="py-2 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {invoice.items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-2 text-[#F3F6FC]">
                      <p>{it.productName}</p>
                      {it.sku && <p className="font-mono text-[10px] text-[#647085]">{it.sku}</p>}
                      {(it.conversionFactor ?? 1) > 1 && (
                        <p className="font-mono text-[10px] text-[#38BDF8]">
                          Konversi stok: +{formatNumber(it.baseQty ?? it.qty * it.conversionFactor!)} satuan dasar
                        </p>
                      )}
                    </td>
                    <td className="py-2 text-right font-mono">
                      {formatNumber(it.qty)} {it.unit}
                    </td>
                    <td className="py-2 text-right font-mono">
                      {formatRupiah(it.costPrice)}{' '}
                      <span className="text-[#647085]">({formatRupiah(it.previousCostPrice)})</span>
                    </td>
                    <td className="py-2 text-right font-mono text-[#00FFAA]">
                      {formatRupiah(it.subtotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {invoicePayments.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-[#151B26] p-3 space-y-2">
              <p className="font-semibold text-[#F3F6FC]">
                Riwayat Cicilan / Pelunasan ({invoicePayments.length})
              </p>
              <div className="divide-y divide-white/5">
                {invoicePayments.map((pm) => (
                  <div key={pm.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <div>
                      <p className="font-mono text-[#F3F6FC]">
                        {pm.id} · {pm.paymentDate} · {pm.paymentMethod}
                      </p>
                      {pm.notes && <p className="text-[11px] text-[#9AA5B8]">{pm.notes}</p>}
                    </div>
                    <span className="font-mono font-semibold text-[#00FFAA]">
                      {formatRupiah(pm.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
            <span className="font-mono font-bold text-sm text-[#F3F6FC]">
              Total ({formatNumber(invoice.totalQty)} unit): {formatRupiah(invoice.totalAmount)}
            </span>
            <div className="flex flex-wrap gap-2">
              {!paid && onOpenPayDebt && (
                <Button
                  size="sm"
                  onClick={() => {
                    onClose();
                    onOpenPayDebt(invoice);
                  }}
                >
                  <Banknote className="h-4 w-4" />
                  Bayar / Cicil Hutang ({formatRupiah(remainingDebt)})
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  onClose();
                  onStartReturnFromInvoice(invoice);
                }}
              >
                <RotateCcw className="h-4 w-4 text-[#FFB020]" />
                Retur Barang dari Faktur Ini
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            <Button size="sm" variant="secondary" onClick={handleShareImage} disabled={busyDoc !== null}>
              <ImageIcon className="h-4 w-4 text-[#00FFAA]" />
              {busyDoc === 'IMG' ? 'Memproses...' : 'Bagikan Gambar'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onPrint({ kind: 'SUPPLIER_INVOICE', invoice, supplierPhone })}
            >
              <Printer className="h-4 w-4" />
              Cetak Termal
            </Button>
            <Button size="sm" variant="secondary" onClick={handleSharePdf} disabled={busyDoc !== null}>
              <FileDown className="h-4 w-4 text-[#38BDF8]" />
              {busyDoc === 'PDF' ? 'Membuat PDF...' : 'Bagikan PDF A4'}
            </Button>
            <Button
              size="sm"
              onClick={() =>
                onPrint({ kind: 'SUPPLIER_INVOICE_A4', invoice, supplierPhone, supplierAddress })
              }
            >
              <Printer className="h-4 w-4" />
              Cetak A4
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function SupplierReturnDetailModal({
  supplierReturn,
  onClose,
  supplierPhone,
  supplierAddress,
  settings,
  onPrint,
  onToast,
}: {
  supplierReturn: SupplierReturn | null;
  onClose: () => void;
  supplierPhone?: string;
  supplierAddress?: string;
  settings: StoreSettings;
  onPrint: (payload: PrintablePayload) => void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [busyDoc, setBusyDoc] = useState<'IMG' | 'PDF' | null>(null);

  const handleShareImage = async () => {
    if (!supplierReturn) return;
    setBusyDoc('IMG');
    try {
      const mode = await exportSupplierReturnImage({
        supplierReturn,
        settings,
        supplierPhone,
      });
      onToast(
        'SUCCESS',
        mode === 'SHARED' ? 'Gambar retur dibagikan.' : 'Gambar retur (.png) berhasil diunduh.'
      );
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        onToast('ERROR', 'Gagal membuat gambar retur.');
      }
    } finally {
      setBusyDoc(null);
    }
  };

  const handleSharePdf = async () => {
    if (!supplierReturn) return;
    setBusyDoc('PDF');
    try {
      const mode = await exportSupplierReturnA4Pdf({
        supplierReturn,
        settings,
        supplierPhone,
        supplierAddress,
      });
      onToast(
        'SUCCESS',
        mode === 'SHARED' ? 'PDF A4 retur dibagikan.' : 'PDF A4 retur berhasil diunduh.'
      );
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        onToast('ERROR', 'Gagal membuat PDF A4 retur.');
      }
    } finally {
      setBusyDoc(null);
    }
  };

  return (
    <Modal
      open={Boolean(supplierReturn)}
      onClose={onClose}
      title={supplierReturn ? `Detail Retur ${supplierReturn.id}` : 'Detail Retur'}
      subtitle={supplierReturn ? `${supplierReturn.supplierName} · ${supplierReturn.returnDate}` : ''}
      maxWidth="max-w-2xl"
    >
      {supplierReturn && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-white/10 bg-[#151B26] p-3 text-[#9AA5B8]">
            <div className="space-y-1">
              <p>
                Supplier: <span className="text-[#F3F6FC] font-medium">{supplierReturn.supplierName}</span>
              </p>
              <p>
                Telp Supplier: <span className="font-mono text-[#F3F6FC]">{supplierPhone || '-'}</span>
              </p>
              <p>
                Ref. Faktur:{' '}
                <span className="font-mono text-[#F3F6FC]">
                  {supplierReturn.invoiceNumber || 'Tanpa Faktur (SKU Supplier)'}
                </span>
              </p>
            </div>
            <div className="space-y-1">
              <p>
                Alasan: <span className="text-[#F3F6FC]">{supplierReturn.reason}</span>
              </p>
              <p>
                Penyelesaian:{' '}
                <StatusText
                  tone={
                    supplierReturn.settlementType === 'DEBT_DEDUCTION' ||
                    supplierReturn.settlementType === 'DEBT_AND_CASH' ||
                    supplierReturn.recordAsExpenseRefund === 'TRUE'
                      ? 'success'
                      : 'muted'
                  }
                >
                  {supplierReturn.settlementType === 'DEBT_DEDUCTION'
                    ? `Potong Hutang (${formatRupiah(supplierReturn.debtDeductionAmount ?? supplierReturn.totalAmount)})`
                    : supplierReturn.settlementType === 'DEBT_AND_CASH'
                      ? `Potong Hutang (${formatRupiah(supplierReturn.debtDeductionAmount ?? 0)}) + Refund`
                      : supplierReturn.recordAsExpenseRefund === 'TRUE'
                        ? `Refund (${supplierReturn.expenseId || 'EXP'})`
                        : 'Arsip & Potong Stok Saja'}
                </StatusText>
              </p>
              {supplierReturn.notes && <p>Catatan: {supplierReturn.notes}</p>}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-white/10 text-[#9AA5B8]">
                  <th className="py-2 text-left">Produk</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Harga</th>
                  <th className="py-2 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {supplierReturn.items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-2 text-[#F3F6FC]">
                      <p>{it.productName}</p>
                      {it.sku && <p className="font-mono text-[10px] text-[#647085]">{it.sku}</p>}
                      {(it.conversionFactor ?? 1) > 1 && (
                        <p className="font-mono text-[10px] text-[#FFB020]">
                          Konversi stok: -{formatNumber(it.baseQty ?? it.qty * it.conversionFactor!)} satuan dasar
                        </p>
                      )}
                    </td>
                    <td className="py-2 text-right font-mono">
                      {formatNumber(it.qty)} {it.unit}
                    </td>
                    <td className="py-2 text-right font-mono">{formatRupiah(it.costPrice)}</td>
                    <td className="py-2 text-right font-mono text-[#FFB020]">
                      {formatRupiah(it.subtotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-white/10 pt-3">
            <span className="font-mono font-bold text-sm text-[#F3F6FC]">
              Total ({formatNumber(supplierReturn.totalQty)} unit):{' '}
              {formatRupiah(supplierReturn.totalAmount)}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            <Button size="sm" variant="secondary" onClick={handleShareImage} disabled={busyDoc !== null}>
              <ImageIcon className="h-4 w-4 text-[#00FFAA]" />
              {busyDoc === 'IMG' ? 'Memproses...' : 'Bagikan Gambar'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onPrint({ kind: 'SUPPLIER_RETURN', supplierReturn, supplierPhone })}
            >
              <Printer className="h-4 w-4" />
              Cetak Termal
            </Button>
            <Button size="sm" variant="secondary" onClick={handleSharePdf} disabled={busyDoc !== null}>
              <FileDown className="h-4 w-4 text-[#38BDF8]" />
              {busyDoc === 'PDF' ? 'Membuat PDF...' : 'Bagikan PDF A4'}
            </Button>
            <Button
              size="sm"
              onClick={() =>
                onPrint({
                  kind: 'SUPPLIER_RETURN_A4',
                  supplierReturn,
                  supplierPhone,
                  supplierAddress,
                })
              }
            >
              <Printer className="h-4 w-4" />
              Cetak A4
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
