import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Edit3,
  FileSpreadsheet,
  Plus,
  QrCode,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  calculateDailyStockMutations,
  isLowStock,
  matchesProductBarcode,
} from '../domain/calculations';
import type {
  DatePreset,
  PosUser,
  Product,
  ProductUnitOption,
  StockLog,
  StoreSettings,
  Supplier,
  SupplierDebtPayment,
  SupplierInvoice,
  SupplierReturn,
  WholesaleTier,
} from '../types/pos';
import { saveProduct, softDeleteProduct } from '../services/posRepository';
import { formatNumber, formatRupiah } from '../utils/currency';
import { mapFirebaseError } from '../utils/errors';
import type { PrintablePayload } from '../utils/printHelper';
import { dkToBusinessDate, getDateRangeForPreset, isDkInRange, todayJakartaIsoDate, toComparableDateKey } from '../utils/time';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { ImportProductsModal } from '../components/ImportProductsModal';
import { StockAdjustModal } from '../components/StockAdjustModal';
import { SuppliersSection } from '../components/more/SuppliersSection';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FilterChip,
  GlassCard,
  Input,
  Modal,
  Select,
  StatusText,
  TableSkeleton,
} from '../components/ui/SharedUI';

const PAGE_SIZE = 50;

type SortOption = 'NAME_ASC' | 'NAME_DESC' | 'STOCK_ASC' | 'STOCK_DESC' | 'PRICE_ASC' | 'PRICE_DESC';

export function ProductsPage({
  adminUser,
  settings,
  products,
  stockLogs,
  suppliers,
  invoices,
  debtPayments = [],
  returns,
  loading,
  onReload,
  onPrint,
  onToast,
}: {
  adminUser: PosUser;
  settings: StoreSettings;
  products: Product[];
  stockLogs: StockLog[];
  suppliers: Supplier[];
  invoices: SupplierInvoice[];
  debtPayments?: SupplierDebtPayment[];
  returns: SupplierReturn[];
  loading: boolean;
  onReload: () => Promise<void>;
  onPrint: (payload: PrintablePayload) => void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [subTab, setSubTab] = useState<'PRODUCTS' | 'MUTATIONS' | 'SUPPLIERS'>('PRODUCTS');

  // Products state
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('NAME_ASC');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Import Excel/CSV modal
  const [importOpen, setImportOpen] = useState(false);

  // Add/Edit Product Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Umum');
  const [unit, setUnit] = useState('pcs');
  const [costPrice, setCostPrice] = useState('0');
  const [sellPrice, setSellPrice] = useState('0');
  const [stock, setStock] = useState('0');
  const [minStock, setMinStock] = useState('5');
  const [isActive, setIsActive] = useState(true);
  const [unitRows, setUnitRows] = useState<
    Array<{ unitName: string; conversionFactor: string; sellPrice: string; barcode: string }>
  >([]);
  const [tierRows, setTierRows] = useState<Array<{ minQty: string; unitPrice: string }>>([]);
  const [savingProduct, setSavingProduct] = useState(false);
  const [formError, setFormError] = useState('');

  // Delete & Stock Adjust & Scanner
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [scannerMode, setScannerMode] = useState<
    null | 'LIST_SEARCH' | 'FORM_SKU' | 'MUTATION_SEARCH' | { kind: 'UNIT_BARCODE'; index: number }
  >(null);

  // Mutations state (P6.4)
  const [mutView, setMutView] = useState<'DAILY' | 'DETAIL'>('DAILY');
  const [mutType, setMutType] = useState<'ALL' | 'IN' | 'OUT' | 'OPNAME' | 'SALE' | 'VOID'>('ALL');
  const [mutDatePreset, setMutDatePreset] = useState<DatePreset>('7DAYS');
  const [mutCustomFrom, setMutCustomFrom] = useState(todayJakartaIsoDate());
  const [mutCustomTo, setMutCustomTo] = useState(todayJakartaIsoDate());
  const [mutSearch, setMutSearch] = useState('');

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.isDeleted !== 'TRUE') set.add(p.category || 'Umum');
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (p.isDeleted === 'TRUE') return false;
      if (selectedCategory !== 'ALL' && (p.category || 'Umum') !== selectedCategory) return false;
      if (onlyLowStock && !isLowStock(p)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        matchesProductBarcode(p, search)
      );
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'NAME_DESC':
          return b.name.localeCompare(a.name, 'id');
        case 'STOCK_ASC':
          return a.stock - b.stock;
        case 'STOCK_DESC':
          return b.stock - a.stock;
        case 'PRICE_ASC':
          return a.sellPrice - b.sellPrice;
        case 'PRICE_DESC':
          return b.sellPrice - a.sellPrice;
        case 'NAME_ASC':
        default:
          return a.name.localeCompare(b.name, 'id');
      }
    });
    return list;
  }, [products, search, selectedCategory, onlyLowStock, sortBy]);

  const visibleProducts = filteredProducts.slice(0, visibleCount);

  const mutDateRange = useMemo(
    () => getDateRangeForPreset(mutDatePreset, mutCustomFrom, mutCustomTo),
    [mutDatePreset, mutCustomFrom, mutCustomTo]
  );

  const filteredLogs = useMemo(() => {
    const q = mutSearch.trim().toLowerCase();
    return stockLogs
      .filter((l) => {
        if (l.isDeleted === 'TRUE') return false;
        const t = l.type.toUpperCase();
        if (mutType !== 'ALL') {
          if (mutType === 'OPNAME') {
            if (!t.startsWith('OPNA')) return false;
          } else if (t !== mutType) {
            return false;
          }
        }
        const dk = l._dk || toComparableDateKey(l.createdAt);
        if (!isDkInRange(dk, mutDateRange)) return false;
        if (!q) return true;
        return l.productName.toLowerCase().includes(q) || l.sku.toLowerCase().includes(q);
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  }, [stockLogs, mutType, mutDateRange, mutSearch]);

  const dailyMutationRows = useMemo(() => {
    // Daily mutation uses date-filtered logs (independent of type filter unless searched)
    const q = mutSearch.trim().toLowerCase();
    const dateScoped = stockLogs.filter((l) => {
      if (l.isDeleted === 'TRUE') return false;
      const dk = l._dk || toComparableDateKey(l.createdAt);
      if (!isDkInRange(dk, mutDateRange)) return false;
      if (!q) return true;
      return l.productName.toLowerCase().includes(q) || l.sku.toLowerCase().includes(q);
    });
    return calculateDailyStockMutations(dateScoped);
  }, [stockLogs, mutDateRange, mutSearch]);

  const openAddForm = () => {
    setEditingProduct(null);
    setSku('');
    setName('');
    setCategory('Umum');
    setUnit('pcs');
    setCostPrice('0');
    setSellPrice('0');
    setStock('0');
    setMinStock('5');
    setIsActive(true);
    setUnitRows([]);
    setTierRows([]);
    setFormError('');
    setFormOpen(true);
  };

  const openEditForm = (p: Product) => {
    setEditingProduct(p);
    setSku(p.sku);
    setName(p.name);
    setCategory(p.category || 'Umum');
    setUnit(p.unit || 'pcs');
    setCostPrice(String(p.costPrice));
    setSellPrice(String(p.sellPrice));
    setStock(String(p.stock));
    setMinStock(String(p.minStock));
    setIsActive(p.isActive === 'TRUE');
    setUnitRows(
      (p.additionalUnits ?? []).map((u) => ({
        unitName: u.unitName,
        conversionFactor: String(u.conversionFactor),
        sellPrice: String(u.sellPrice),
        barcode: u.barcode || '',
      }))
    );
    setTierRows(
      (p.wholesaleTiers ?? []).map((t) => ({
        minQty: String(t.minQty),
        unitPrice: String(t.unitPrice),
      }))
    );
    setFormError('');
    setFormOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const parsedUnits: ProductUnitOption[] = [];
    for (let i = 0; i < unitRows.length; i += 1) {
      const r = unitRows[i];
      const uName = r.unitName.trim();
      const hasAny = Boolean(uName || r.conversionFactor.trim() || r.sellPrice.trim() || r.barcode.trim());
      if (!hasAny) continue;
      const factor = Math.floor(Number(r.conversionFactor));
      const price = Number(r.sellPrice);
      if (!uName) {
        setFormError(`Multi-satuan baris #${i + 1}: Nama satuan wajib diisi.`);
        return;
      }
      if (!Number.isFinite(factor) || factor < 2) {
        setFormError(`Multi-satuan "${uName}": Isi / konversi minimal 2.`);
        return;
      }
      if (!Number.isFinite(price) || price < 0) {
        setFormError(`Multi-satuan "${uName}": Harga jual tidak valid.`);
        return;
      }
      parsedUnits.push({
        unitName: uName,
        conversionFactor: factor,
        sellPrice: price,
        barcode: r.barcode.trim(),
      });
    }

    const parsedTiers: WholesaleTier[] = [];
    for (let i = 0; i < tierRows.length; i += 1) {
      const r = tierRows[i];
      const hasAny = Boolean(r.minQty.trim() || r.unitPrice.trim());
      if (!hasAny) continue;
      const minQty = Math.floor(Number(r.minQty));
      const unitPrice = Number(r.unitPrice);
      if (!Number.isFinite(minQty) || minQty < 2) {
        setFormError(`Harga grosir baris #${i + 1}: Min Qty minimal 2.`);
        return;
      }
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        setFormError(`Harga grosir baris #${i + 1}: Harga satuan harus lebih dari Rp 0.`);
        return;
      }
      parsedTiers.push({ minQty, unitPrice });
    }

    setSavingProduct(true);
    try {
      await saveProduct(adminUser, {
        id: editingProduct?.id,
        sku,
        name,
        category,
        unit,
        costPrice: Number(costPrice),
        sellPrice: Number(sellPrice),
        stock: Number(stock),
        minStock: Number(minStock),
        isActive,
        additionalUnits: parsedUnits,
        wholesaleTiers: parsedTiers,
      });
      await onReload();
      setFormOpen(false);
      onToast('SUCCESS', editingProduct ? 'Produk berhasil diperbarui.' : 'Produk baru berhasil ditambahkan.');
    } catch (err) {
      const msg = mapFirebaseError(err).message;
      setFormError(msg);
      onToast('ERROR', msg);
    } finally {
      setSavingProduct(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await softDeleteProduct(adminUser, deleteTarget.id);
      await onReload();
      onToast('SUCCESS', `Produk "${deleteTarget.name}" dihapus.`);
      setDeleteTarget(null);
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#F3F6FC]">Produk &amp; Mutasi Stok</h1>
          <p className="text-xs text-[#9AA5B8]">
            Kelola katalog produk, SKU barcode, penyesuaian IN/OUT/OPNAME, dan rekap mutasi harian
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-white/10 bg-[#101622] p-1">
            <button
              type="button"
              onClick={() => setSubTab('PRODUCTS')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                subTab === 'PRODUCTS' ? 'bg-[#00FFAA] text-[#051B11] font-semibold' : 'text-[#9AA5B8]'
              }`}
            >
              Daftar Produk
            </button>
            <button
              type="button"
              onClick={() => setSubTab('MUTATIONS')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                subTab === 'MUTATIONS' ? 'bg-[#00FFAA] text-[#051B11] font-semibold' : 'text-[#9AA5B8]'
              }`}
            >
              Mutasi Stok
            </button>
            <button
              type="button"
              onClick={() => setSubTab('SUPPLIERS')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                subTab === 'SUPPLIERS' ? 'bg-[#00FFAA] text-[#051B11] font-semibold' : 'text-[#9AA5B8]'
              }`}
            >
              Supplier
            </button>
          </div>

          {subTab === 'PRODUCTS' && (
            <>
              <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
                <FileSpreadsheet className="h-4 w-4 text-[#38BDF8]" />
                Impor Excel/CSV
              </Button>
              <Button size="sm" onClick={openAddForm}>
                <Plus className="h-4 w-4" />
                Tambah Produk
              </Button>
            </>
          )}
        </div>
      </div>

      {subTab === 'SUPPLIERS' ? (
        <SuppliersSection
          adminUser={adminUser}
          settings={settings}
          suppliers={suppliers}
          products={products}
          invoices={invoices}
          debtPayments={debtPayments}
          returns={returns}
          onReload={onReload}
          onPrint={onPrint}
          onToast={onToast}
        />
      ) : subTab === 'PRODUCTS' ? (
        <>
          <GlassCard className="p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#647085]" />
                <input
                  type="search"
                  aria-label="Cari produk"
                  placeholder="Cari nama produk, SKU/barcode, atau kategori..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className="min-h-[42px] w-full rounded-lg border border-white/10 bg-[#101622] pl-9 pr-3.5 py-2 text-sm text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none"
                />
              </div>

              <Button
                variant="secondary"
                size="sm"
                aria-label="Scan barcode pencarian produk"
                onClick={() => setScannerMode('LIST_SEARCH')}
              >
                <QrCode className="h-4 w-4 text-[#00FFAA]" />
                Scan
              </Button>

              <button
                type="button"
                onClick={() => setOnlyLowStock((v) => !v)}
                className={`min-h-[42px] inline-flex items-center gap-2 rounded-lg border px-3.5 text-xs font-medium cursor-pointer transition-colors ${
                  onlyLowStock
                    ? 'border-[#FF4D6D]/50 bg-[#FF4D6D]/15 text-[#FF4D6D]'
                    : 'border-white/10 bg-[#101622] text-[#9AA5B8] hover:text-[#F3F6FC]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Stok Menipis
              </button>

              <div className="flex items-center gap-1.5">
                <ArrowUpDown className="h-4 w-4 text-[#647085]" />
                <select
                  aria-label="Urutkan produk"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="min-h-[42px] rounded-lg border border-white/10 bg-[#101622] px-3 py-2 text-xs text-[#F3F6FC] focus:border-[#00FFAA] focus:outline-none"
                >
                  <option value="NAME_ASC">Nama A–Z</option>
                  <option value="NAME_DESC">Nama Z–A</option>
                  <option value="STOCK_ASC">Stok Terendah</option>
                  <option value="STOCK_DESC">Stok Tertinggi</option>
                  <option value="PRICE_ASC">Harga Terendah</option>
                  <option value="PRICE_DESC">Harga Tertinggi</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <FilterChip active={selectedCategory === 'ALL'} onClick={() => setSelectedCategory('ALL')}>
                Semua Kategori
              </FilterChip>
              {categories.map((cat) => (
                <FilterChip
                  key={cat}
                  active={selectedCategory === cat}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
                </FilterChip>
              ))}
            </div>
          </GlassCard>

          {loading ? (
            <TableSkeleton rows={6} />
          ) : visibleProducts.length === 0 ? (
            <EmptyState
              title="Produk tidak ditemukan"
              subtitle="Tambahkan produk baru atau ubah kata kunci dan filter kategori Anda."
              action={
                <Button onClick={openAddForm}>
                  <Plus className="h-4 w-4" />
                  Tambah Produk Pertama
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {visibleProducts.map((p) => {
                const low = isLowStock(p);
                return (
                  <GlassCard key={p.id} className="p-4 flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[#F3F6FC] truncate">{p.name}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#9AA5B8]">
                          <span className="font-mono">{p.sku || 'Tanpa SKU'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{p.category || 'Umum'}</span>
                          <span aria-hidden="true">·</span>
                          <StatusText tone={p.isActive === 'TRUE' ? 'success' : 'muted'}>
                            {p.isActive === 'TRUE' ? 'Aktif' : 'Nonaktif'}
                          </StatusText>
                        </div>
                        {((p.additionalUnits?.length ?? 0) > 0 || (p.wholesaleTiers?.length ?? 0) > 0) && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {(p.additionalUnits?.length ?? 0) > 0 && (
                              <span className="inline-flex items-center rounded-md border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-2 py-0.5 text-[10px] font-medium text-[#38BDF8]">
                                +{p.additionalUnits!.length} Satuan (
                                {p.additionalUnits!.map((u) => u.unitName).join('/')})
                              </span>
                            )}
                            {(p.wholesaleTiers?.length ?? 0) > 0 && (
                              <span className="inline-flex items-center rounded-md border border-[#00FFAA]/35 bg-[#00FFAA]/10 px-2 py-0.5 text-[10px] font-medium text-[#00FFAA]">
                                Grosir {p.wholesaleTiers!.length} Tier
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`font-mono text-sm font-bold ${
                            low ? 'text-[#FF4D6D]' : 'text-[#00FFAA]'
                          }`}
                        >
                          {formatNumber(p.stock)} {p.unit}
                        </span>
                        {low && <p className="text-[11px] font-medium text-[#FF4D6D]">Stok menipis (min {p.minStock})</p>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
                      <div className="flex items-center gap-4 text-xs">
                        <div>
                          <span className="text-[#647085]">Jual: </span>
                          <span className="font-mono font-semibold text-[#F3F6FC]">{formatRupiah(p.sellPrice)}</span>
                        </div>
                        <div>
                          <span className="text-[#647085]">Modal: </span>
                          <span className="font-mono text-[#9AA5B8]">{formatRupiah(p.costPrice)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setAdjustTarget(p)}
                          aria-label={`Sesuaikan stok ${p.name}`}
                        >
                          Sesuaikan Stok
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openEditForm(p)}
                          aria-label={`Ubah ${p.name}`}
                        >
                          <Edit3 className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteTarget(p)}
                          aria-label={`Hapus ${p.name}`}
                        >
                          <Trash2 className="h-4 w-4 text-[#FF4D6D]" />
                        </Button>
                      </div>
                    </div>
                  </GlassCard>
                );
              })}
            </div>
          )}

          {visibleProducts.length < filteredProducts.length && (
            <div className="flex justify-center">
              <Button variant="secondary" onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}>
                Muat Lagi ({filteredProducts.length - visibleProducts.length} tersisa)
              </Button>
            </div>
          )}
        </>
      ) : (
        /* SUB-TAB MUTASI STOK (P6.4) */
        <div className="space-y-4">
          <GlassCard className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                <FilterChip active={mutView === 'DAILY'} onClick={() => setMutView('DAILY')}>
                  Tabel Harian
                </FilterChip>
                <FilterChip active={mutView === 'DETAIL'} onClick={() => setMutView('DETAIL')}>
                  Detail Log
                </FilterChip>
              </div>

              <div className="flex flex-1 min-w-[220px] max-w-md items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#647085]" />
                  <input
                    type="search"
                    placeholder="Cari nama produk atau SKU..."
                    value={mutSearch}
                    onChange={(e) => setMutSearch(e.target.value)}
                    className="min-h-[38px] w-full rounded-lg border border-white/10 bg-[#101622] pl-9 pr-3 py-1.5 text-xs text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none"
                  />
                </div>
                <Button size="sm" variant="secondary" onClick={() => setScannerMode('MUTATION_SEARCH')}>
                  <QrCode className="h-4 w-4 text-[#00FFAA]" />
                </Button>
              </div>
            </div>

            {mutView === 'DETAIL' && (
              <div className="flex flex-wrap gap-2">
                {(['ALL', 'IN', 'OUT', 'OPNAME', 'SALE', 'VOID'] as const).map((t) => (
                  <FilterChip key={t} active={mutType === t} onClick={() => setMutType(t)}>
                    {t === 'ALL' ? 'Semua Jenis' : t}
                  </FilterChip>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <FilterChip active={mutDatePreset === 'ALL'} onClick={() => setMutDatePreset('ALL')}>
                Semua Tanggal
              </FilterChip>
              <FilterChip active={mutDatePreset === 'TODAY'} onClick={() => setMutDatePreset('TODAY')}>
                Hari Ini
              </FilterChip>
              <FilterChip active={mutDatePreset === '7DAYS'} onClick={() => setMutDatePreset('7DAYS')}>
                7 Hari
              </FilterChip>
              <FilterChip active={mutDatePreset === 'MONTH'} onClick={() => setMutDatePreset('MONTH')}>
                Bulan Ini
              </FilterChip>
              <FilterChip active={mutDatePreset === 'CUSTOM'} onClick={() => setMutDatePreset('CUSTOM')}>
                Pilih Tanggal
              </FilterChip>
            </div>

            {mutDatePreset === 'CUSTOM' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Dari Tanggal"
                  type="date"
                  value={mutCustomFrom}
                  onChange={(e) => setMutCustomFrom(e.target.value)}
                />
                <Input
                  label="Sampai Tanggal"
                  type="date"
                  value={mutCustomTo}
                  onChange={(e) => setMutCustomTo(e.target.value)}
                />
              </div>
            )}
          </GlassCard>

          {mutView === 'DAILY' ? (
            dailyMutationRows.length === 0 ? (
              <EmptyState
                title="Belum ada mutasi stok pada periode ini"
                subtitle="Lakukan penyesuaian stok atau perluas rentang tanggal untuk melihat tabel mutasi harian."
              />
            ) : (
              <GlassCard className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-[#9AA5B8]">
                      <th className="py-3 px-4 font-medium">Tanggal</th>
                      <th className="py-3 px-4 font-medium">Produk</th>
                      <th className="py-3 px-3 text-right font-medium">Awal</th>
                      <th className="py-3 px-3 text-right font-medium">Jual</th>
                      <th className="py-3 px-3 text-right font-medium">Masuk</th>
                      <th className="py-3 px-3 text-right font-medium">Keluar</th>
                      <th className="py-3 px-3 text-right font-medium">Opname</th>
                      <th className="py-3 px-3 text-right font-medium">Void</th>
                      <th className="py-3 px-4 text-right font-medium">Akhir</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {dailyMutationRows.map((row) => (
                      <tr key={`${row.dateKey}-${row.productId}`} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 px-4 font-mono text-[#9AA5B8]">{dkToBusinessDate(row.dateKey)}</td>
                        <td className="py-2.5 px-4">
                          <p className="font-medium text-[#F3F6FC]">{row.productName}</p>
                          <p className="font-mono text-[11px] text-[#647085]">{row.sku || '-'}</p>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatNumber(row.stokAwal)}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-[#9AA5B8]">{formatNumber(row.penjualan)}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-[#00FFAA]">{formatNumber(row.masuk)}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-[#FF4D6D]">{formatNumber(row.keluar)}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-[#FFB020]">{formatNumber(row.opname)}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-[#38BDF8]">{formatNumber(row.voidQty)}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-[#F3F6FC]">
                          {formatNumber(row.stokAkhir)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </GlassCard>
            )
          ) : filteredLogs.length === 0 ? (
            <EmptyState
              title="Belum ada detail log mutasi"
              subtitle="Tidak ada log stok yang sesuai dengan filter jenis dan tanggal."
            />
          ) : (
            <GlassCard className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[#9AA5B8]">
                    <th className="py-3 px-4 font-medium">Waktu</th>
                    <th className="py-3 px-3 font-medium">Jenis</th>
                    <th className="py-3 px-4 font-medium">Produk</th>
                    <th className="py-3 px-3 text-right font-medium">Perubahan</th>
                    <th className="py-3 px-3 text-right font-medium">Sebelum → Sesudah</th>
                    <th className="py-3 px-4 font-medium">Catatan &amp; Pelaku</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-4 font-mono text-[#9AA5B8]">
                        <p>{l.createdAt}</p>
                        <p className="text-[11px] text-[#647085]">{l.id}</p>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusText
                          tone={
                            l.type === 'IN' || l.type === 'VOID'
                              ? 'success'
                              : l.type === 'OUT' || l.type === 'SALE'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {l.type}
                        </StatusText>
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-[#F3F6FC]">{l.productName}</p>
                        <p className="font-mono text-[11px] text-[#647085]">{l.sku || '-'}</p>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-semibold ${
                          l.qtyChange >= 0 ? 'text-[#00FFAA]' : 'text-[#FF4D6D]'
                        }`}
                      >
                        {l.qtyChange > 0 ? `+${l.qtyChange}` : l.qtyChange}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#9AA5B8]">
                        {l.stockBefore} → <span className="text-[#F3F6FC] font-semibold">{l.stockAfter}</span>
                      </td>
                      <td className="py-2.5 px-4 text-[#9AA5B8]">
                        <p>{l.notes || '-'}</p>
                        <p className="text-[11px] text-[#647085]">Oleh: {l.createdBy || '-'}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </GlassCard>
          )}
        </div>
      )}

      {/* Modal Tambah/Ubah Produk */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingProduct ? 'Ubah Produk' : 'Tambah Produk Baru'}
        subtitle={
          editingProduct
            ? `ID: ${editingProduct.id} · Stok dikunci di form edit; gunakan Sesuaikan Stok untuk mutasi.`
            : 'Lengkapi data produk baru'
        }
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveProduct} className="space-y-4">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Input
                label="SKU / Barcode (Opsional)"
                placeholder="Contoh: 8991002101111"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
              />
            </div>
            <Button
              variant="secondary"
              type="button"
              onClick={() => setScannerMode('FORM_SKU')}
              aria-label="Scan SKU barcode"
            >
              <QrCode className="h-4 w-4 text-[#00FFAA]" />
              Scan
            </Button>
          </div>

          <Input
            label="Nama Produk (Wajib)"
            placeholder="Contoh: Kopi Arabika Gayo 250g"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Kategori"
              placeholder="Umum"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
            <Input
              label="Satuan Dasar"
              placeholder="pcs"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Harga Modal (Rp)"
              type="number"
              min={0}
              value={costPrice}
              onChange={(e) => setCostPrice(e.target.value)}
              required
            />
            <Input
              label="Harga Jual (Rp)"
              type="number"
              min={0}
              value={sellPrice}
              onChange={(e) => setSellPrice(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {editingProduct ? (
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#9AA5B8]">Stok Saat Ini (Hanya-Baca)</label>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={`${editingProduct.stock} ${editingProduct.unit}`}
                    className="min-h-[42px] flex-1 rounded-lg border border-white/10 bg-[#0B0F19] px-3.5 py-2 font-mono text-sm text-[#9AA5B8]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setFormOpen(false);
                      setAdjustTarget(editingProduct);
                    }}
                  >
                    Sesuaikan Stok
                  </Button>
                </div>
              </div>
            ) : (
              <Input
                label="Stok Awal"
                type="number"
                min={0}
                step="any"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                required
              />
            )}

            <Input
              label="Stok Minimum"
              type="number"
              min={0}
              step="any"
              value={minStock}
              onChange={(e) => setMinStock(e.target.value)}
              required
            />
          </div>

          {/* Multi-Satuan (Pack / Dus / Karton) */}
          <div className="rounded-xl border border-white/10 bg-[#151B26] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#F3F6FC]">Multi-Satuan (Pack / Dus / Karton)</p>
                <p className="text-[11px] text-[#9AA5B8]">
                  Tambahkan satuan besar dengan konversi ke satuan dasar ({unit || 'pcs'}) &amp; barcode khusus
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                type="button"
                onClick={() =>
                  setUnitRows((prev) => [
                    ...prev,
                    { unitName: '', conversionFactor: '12', sellPrice: '', barcode: '' },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5 text-[#38BDF8]" />
                Tambah Satuan
              </Button>
            </div>

            {unitRows.length === 0 ? (
              <p className="text-[11px] text-[#647085]">
                Belum ada satuan tambahan (produk hanya dijual dalam satuan dasar {unit || 'pcs'}).
              </p>
            ) : (
              <div className="space-y-2.5">
                {unitRows.map((row, idx) => {
                  const factorNum = Number(row.conversionFactor || 0);
                  const priceNum = Number(row.sellPrice || 0);
                  const perBase =
                    factorNum >= 2 && Number.isFinite(priceNum) && priceNum > 0
                      ? Math.round(priceNum / factorNum)
                      : 0;
                  return (
                    <div
                      key={idx}
                      className="rounded-lg border border-white/10 bg-[#101622] p-2.5 space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                        <div className="sm:col-span-3">
                          <Input
                            label="Nama Satuan"
                            placeholder="Dus / Pack"
                            value={row.unitName}
                            onChange={(e) =>
                              setUnitRows((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, unitName: e.target.value } : it))
                              )
                            }
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <Input
                            label={`Isi (${unit || 'pcs'})`}
                            type="number"
                            min={2}
                            placeholder="12"
                            value={row.conversionFactor}
                            onChange={(e) =>
                              setUnitRows((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, conversionFactor: e.target.value } : it
                                )
                              )
                            }
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <Input
                            label="Harga Jual (Rp)"
                            type="number"
                            min={0}
                            placeholder="0"
                            value={row.sellPrice}
                            onChange={(e) =>
                              setUnitRows((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, sellPrice: e.target.value } : it))
                              )
                            }
                          />
                        </div>
                        <div className="sm:col-span-3 flex items-end gap-1.5">
                          <div className="flex-1 min-w-0">
                            <Input
                              label="Barcode (Ops.)"
                              placeholder="Opsional"
                              value={row.barcode}
                              onChange={(e) =>
                                setUnitRows((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, barcode: e.target.value } : it))
                                )
                              }
                            />
                          </div>
                          <Button
                            size="sm"
                            variant="secondary"
                            type="button"
                            aria-label={`Scan barcode satuan baris ${idx + 1}`}
                            onClick={() => setScannerMode({ kind: 'UNIT_BARCODE', index: idx })}
                          >
                            <QrCode className="h-4 w-4 text-[#00FFAA]" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            type="button"
                            aria-label={`Hapus satuan baris ${idx + 1}`}
                            onClick={() => setUnitRows((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <Trash2 className="h-4 w-4 text-[#FF4D6D]" />
                          </Button>
                        </div>
                      </div>
                      {perBase > 0 && (
                        <p className="text-[11px] font-mono text-[#38BDF8]">
                          Setara {formatRupiah(perBase)} / {unit || 'pcs'}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Harga Grosir Bertingkat */}
          <div className="rounded-xl border border-white/10 bg-[#151B26] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#F3F6FC]">
                  Harga Grosir Bertingkat ({unit || 'pcs'})
                </p>
                <p className="text-[11px] text-[#9AA5B8]">
                  Otomatis diterapkan di kasir Android saat jumlah beli mencapai batas minimum
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                type="button"
                onClick={() =>
                  setTierRows((prev) => [...prev, { minQty: '6', unitPrice: '' }])
                }
              >
                <Plus className="h-3.5 w-3.5 text-[#00FFAA]" />
                Tambah Tier
              </Button>
            </div>

            {tierRows.length === 0 ? (
              <p className="text-[11px] text-[#647085]">Belum ada harga grosir bertingkat.</p>
            ) : (
              <div className="space-y-2">
                {tierRows.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end rounded-lg border border-white/10 bg-[#101622] p-2.5"
                  >
                    <div className="sm:col-span-5">
                      <Input
                        label={`Min Qty (${unit || 'pcs'}, >=2)`}
                        type="number"
                        min={2}
                        placeholder="6"
                        value={row.minQty}
                        onChange={(e) =>
                          setTierRows((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, minQty: e.target.value } : it))
                          )
                        }
                      />
                    </div>
                    <div className="sm:col-span-6">
                      <Input
                        label={`Harga / ${unit || 'pcs'} (Rp)`}
                        type="number"
                        min={1}
                        placeholder="0"
                        value={row.unitPrice}
                        onChange={(e) =>
                          setTierRows((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, unitPrice: e.target.value } : it))
                          )
                        }
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <Button
                        size="sm"
                        variant="ghost"
                        type="button"
                        aria-label={`Hapus tier grosir baris ${idx + 1}`}
                        onClick={() => setTierRows((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-4 w-4 text-[#FF4D6D]" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2.5 text-xs text-[#F3F6FC] cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-[#00FFAA]"
            />
            Produk Aktif (tampil di daftar kasir)
          </label>

          {formError && (
            <p className="rounded-lg border border-[#FF4D6D]/35 bg-[#FF4D6D]/10 px-3 py-2 text-xs text-[#FF4D6D]">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={savingProduct}>
              Batal
            </Button>
            <Button type="submit" disabled={savingProduct}>
              {savingProduct ? 'Menyimpan...' : 'Simpan Produk'}
            </Button>
          </div>
        </form>
      </Modal>

      <ImportProductsModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        adminUser={adminUser}
        existingProducts={products}
        existingSuppliers={suppliers}
        onReload={onReload}
        onToast={onToast}
      />

      <StockAdjustModal
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        product={adjustTarget}
        adminUser={adminUser}
        onSuccess={onReload}
        onToast={onToast}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Produk"
        message={
          deleteTarget
            ? `Apakah Anda yakin ingin menghapus produk "${deleteTarget.name}"? Data akan ditandai terhapus (soft delete) dan tetap aman di riwayat transaksi lama.`
            : ''
        }
        confirmLabel="Hapus Produk"
        danger
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <BarcodeScannerModal
        open={Boolean(scannerMode)}
        onClose={() => setScannerMode(null)}
        onDetected={(code) => {
          if (scannerMode === 'LIST_SEARCH') setSearch(code);
          else if (scannerMode === 'FORM_SKU') setSku(code);
          else if (scannerMode === 'MUTATION_SEARCH') setMutSearch(code);
          else if (scannerMode && typeof scannerMode === 'object' && scannerMode.kind === 'UNIT_BARCODE') {
            const targetIdx = scannerMode.index;
            setUnitRows((prev) =>
              prev.map((it, i) => (i === targetIdx ? { ...it, barcode: code } : it))
            );
          }
        }}
      />
    </div>
  );
}
