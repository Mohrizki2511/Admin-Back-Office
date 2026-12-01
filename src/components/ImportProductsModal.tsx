import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import type { PosUser, Product, Supplier } from '../types/pos';
import { importProductsAndSuppliers } from '../services/posRepository';
import { formatNumber } from '../utils/currency';
import { mapFirebaseError } from '../utils/errors';
import {
  downloadMultiSheetTemplateXlsx,
  downloadProductCsvTemplate,
  downloadSupplierCsvTemplate,
  parseFilesAndBuildPreview,
  type ImportDuplicateMode,
  type ImportPreviewResult,
} from '../utils/productSupplierImporter';
import { Button, Modal } from './ui/SharedUI';

const DUPLICATE_MODE_OPTIONS: Array<{
  mode: ImportDuplicateMode;
  title: string;
  desc: string;
}> = [
  {
    mode: 'SKIP_EXISTING',
    title: 'Lewati Produk SKU Sudah Ada',
    desc: 'Hanya menambahkan produk baru; produk dengan SKU sama di katalog tidak diubah.',
  },
  {
    mode: 'UPDATE_INFO_ONLY',
    title: 'Perbarui Info & Harga (Stok Tetap)',
    desc: 'Memperbarui nama, kategori, satuan, multi-satuan, grosir, modal & jual; stok gudang tidak ditimpa.',
  },
  {
    mode: 'UPDATE_WITH_STOCK',
    title: 'Perbarui Info, Harga & Timpa Stok',
    desc: 'Memperbarui seluruh info produk sekaligus menimpa jumlah stok dengan kolom Stok Awal.',
  },
];

export function ImportProductsModal({
  open,
  onClose,
  adminUser,
  existingProducts,
  existingSuppliers,
  onReload,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  adminUser: PosUser;
  existingProducts: Product[];
  existingSuppliers: Supplier[];
  onReload: () => Promise<void>;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [productFile, setProductFile] = useState<File | null>(null);
  const [supplierFile, setSupplierFile] = useState<File | null>(null);
  const [duplicateMode, setDuplicateMode] = useState<ImportDuplicateMode>('UPDATE_INFO_ONLY');
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [parseError, setParseError] = useState('');

  const prodInputRef = useRef<HTMLInputElement | null>(null);
  const supInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setProductFile(null);
    setSupplierFile(null);
    setDuplicateMode('UPDATE_INFO_ONLY');
    setParsing(false);
    setImporting(false);
    setPreview(null);
    setParseError('');
  }, [open]);

  const runPreview = async (nextProdFile: File | null, nextSupFile: File | null) => {
    if (!nextProdFile && !nextSupFile) {
      setPreview(null);
      setParseError('');
      return;
    }
    setParsing(true);
    setParseError('');
    try {
      const result = await parseFilesAndBuildPreview(
        nextProdFile,
        nextSupFile,
        existingProducts,
        existingSuppliers
      );
      setPreview(result);
    } catch (err) {
      setPreview(null);
      setParseError(
        err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV. Pastikan format valid.'
      );
    } finally {
      setParsing(false);
    }
  };

  const handleDownloadXlsxTemplate = async () => {
    try {
      await downloadMultiSheetTemplateXlsx();
      onToast('SUCCESS', 'Template Excel (2 Sheet: Produk & Supplier) berhasil diunduh.');
    } catch {
      onToast('ERROR', 'Gagal membuat template Excel.');
    }
  };

  const handleImport = async () => {
    if (!preview || preview.errors.length > 0) return;
    if (preview.products.length === 0 && preview.suppliers.length === 0) return;

    setImporting(true);
    try {
      const res = await importProductsAndSuppliers(adminUser, {
        products: preview.products,
        suppliers: preview.suppliers,
        duplicateMode,
      });
      await onReload();
      onClose();
      onToast(
        'SUCCESS',
        `Impor selesai: ${res.createdProducts} produk baru, ${res.updatedProducts} produk diperbarui, ${res.createdSuppliers} supplier baru, ${res.updatedSuppliers} supplier diperbarui.`
      );
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setImporting(false);
    }
  };

  const canSubmit =
    !parsing &&
    !importing &&
    !parseError &&
    Boolean(preview) &&
    preview!.errors.length === 0 &&
    (preview!.products.length > 0 || preview!.suppliers.length > 0);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Impor Produk & Supplier (Excel / CSV)"
      subtitle="Dukung file Excel (.xlsx) 2 sheet (Produk & Supplier) atau CSV terpisah lengkap dengan Multi-Satuan & Harga Grosir"
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* 1. Unduh Template */}
        <div className="rounded-xl border border-white/10 bg-[#151B26] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#F3F6FC]">1. Unduh Template Impor</span>
            <span className="text-[11px] text-[#9AA5B8]">Format resmi KasirPro</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" type="button" onClick={handleDownloadXlsxTemplate}>
              <Download className="h-3.5 w-3.5 text-[#00FFAA]" />
              Template Excel (2 Sheet)
            </Button>
            <Button
              size="sm"
              variant="secondary"
              type="button"
              onClick={() => {
                downloadProductCsvTemplate();
                onToast('INFO', 'Template CSV Produk diunduh.');
              }}
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#38BDF8]" />
              CSV Produk
            </Button>
            <Button
              size="sm"
              variant="secondary"
              type="button"
              onClick={() => {
                downloadSupplierCsvTemplate();
                onToast('INFO', 'Template CSV Supplier diunduh.');
              }}
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#FFB020]" />
              CSV Supplier
            </Button>
          </div>
          <p className="text-[11px] text-[#9AA5B8] leading-relaxed">
            Kolom <span className="font-mono text-[#F3F6FC]">Satuan Tambahan</span> memakai format{' '}
            <span className="font-mono text-[#00FFAA]">Satuan=Isi@Harga|Barcode</span> (pisahkan dengan{' '}
            <span className="font-mono">;</span>), dan{' '}
            <span className="font-mono text-[#F3F6FC]">Harga Grosir</span> memakai{' '}
            <span className="font-mono text-[#00FFAA]">MinQty@Harga</span> (mis.{' '}
            <span className="font-mono">5@3300;10@3150</span>).
          </p>
        </div>

        {/* 2. Pilih File */}
        <div className="rounded-xl border border-white/10 bg-[#151B26] p-3.5 space-y-3">
          <span className="block text-xs font-semibold text-[#F3F6FC]">2. Pilih File Sumber Data</span>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-white/10 bg-[#101622] p-3 space-y-2">
              <span className="block text-xs font-medium text-[#9AA5B8]">
                File Utama / Produk (.xlsx atau .csv)
              </span>
              <input
                ref={prodInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setProductFile(file);
                  runPreview(file, supplierFile);
                }}
              />
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  type="button"
                  onClick={() => prodInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5 text-[#00FFAA]" />
                  {productFile ? 'Ganti File' : 'Pilih File'}
                </Button>
                {productFile && (
                  <button
                    type="button"
                    aria-label="Hapus file produk"
                    onClick={() => {
                      if (prodInputRef.current) prodInputRef.current.value = '';
                      setProductFile(null);
                      runPreview(null, supplierFile);
                    }}
                    className="rounded p-1 text-[#9AA5B8] hover:text-[#FF4D6D] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="text-[11px] font-mono text-[#F3F6FC] truncate">
                {productFile ? productFile.name : 'Belum ada file dipilih'}
              </p>
            </div>

            <div className="rounded-lg border border-white/10 bg-[#101622] p-3 space-y-2">
              <span className="block text-xs font-medium text-[#9AA5B8]">
                File Supplier Terpisah (Opsional)
              </span>
              <input
                ref={supInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setSupplierFile(file);
                  runPreview(productFile, file);
                }}
              />
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  type="button"
                  onClick={() => supInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5 text-[#38BDF8]" />
                  {supplierFile ? 'Ganti File' : 'Pilih File'}
                </Button>
                {supplierFile && (
                  <button
                    type="button"
                    aria-label="Hapus file supplier"
                    onClick={() => {
                      if (supInputRef.current) supInputRef.current.value = '';
                      setSupplierFile(null);
                      runPreview(productFile, null);
                    }}
                    className="rounded p-1 text-[#9AA5B8] hover:text-[#FF4D6D] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="text-[11px] font-mono text-[#F3F6FC] truncate">
                {supplierFile ? supplierFile.name : 'Opsional jika pakai Excel 2 sheet'}
              </p>
            </div>
          </div>
        </div>

        {/* 3. Preview Hasil Baca File */}
        {parsing && (
          <div className="rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/10 p-3.5 text-xs text-[#38BDF8]">
            Membaca dan memvalidasi isi file...
          </div>
        )}

        {parseError && (
          <div className="rounded-xl border border-[#FF4D6D]/40 bg-[#FF4D6D]/10 p-3.5 flex items-start gap-2.5 text-xs text-[#FF4D6D]">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <p>{parseError}</p>
          </div>
        )}

        {preview && (
          <div className="rounded-xl border border-white/10 bg-[#151B26] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F3F6FC]">3. Preview Hasil Baca File</span>
              <span className="font-mono text-[11px] text-[#00FFAA]">{preview.sourceSummary}</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-lg border border-white/10 bg-[#101622] p-2.5">
                <p className="text-[#9AA5B8] text-[11px]">Produk Baru</p>
                <p className="font-mono text-sm font-bold text-[#00FFAA]">
                  {formatNumber(preview.newProductCount)}
                </p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#101622] p-2.5">
                <p className="text-[#9AA5B8] text-[11px]">SKU Sudah Ada</p>
                <p className="font-mono text-sm font-bold text-[#38BDF8]">
                  {formatNumber(preview.existingProductCount)}
                </p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#101622] p-2.5">
                <p className="text-[#9AA5B8] text-[11px]">Relasi Supplier–SKU</p>
                <p className="font-mono text-sm font-bold text-[#F3F6FC]">
                  {formatNumber(preview.mappedRelationCount)}
                </p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#101622] p-2.5">
                <p className="text-[#9AA5B8] text-[11px]">Supplier Baru</p>
                <p className="font-mono text-sm font-bold text-[#00FFAA]">
                  {formatNumber(preview.newSupplierCount)}
                </p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#101622] p-2.5">
                <p className="text-[#9AA5B8] text-[11px]">Supplier Terdaftar</p>
                <p className="font-mono text-sm font-bold text-[#FFB020]">
                  {formatNumber(preview.existingSupplierCount)}
                </p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#101622] p-2.5">
                <p className="text-[#9AA5B8] text-[11px]">Validasi Error</p>
                <p
                  className={`font-mono text-sm font-bold ${
                    preview.errors.length > 0 ? 'text-[#FF4D6D]' : 'text-[#00FFAA]'
                  }`}
                >
                  {preview.errors.length}
                </p>
              </div>
            </div>

            {preview.errors.length > 0 && (
              <div className="rounded-lg border border-[#FF4D6D]/40 bg-[#FF4D6D]/10 p-3 space-y-1">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#FF4D6D]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  Ditemukan {preview.errors.length} kesalahan wajib diperbaiki:
                </p>
                <ul className="max-h-28 overflow-y-auto list-disc pl-5 text-[11px] text-[#FF4D6D] space-y-0.5">
                  {preview.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {preview.warnings.length > 0 && (
              <div className="rounded-lg border border-[#FFB020]/35 bg-[#FFB020]/10 p-3 space-y-1">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#FFB020]">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Catatan / Peringatan ({preview.warnings.length}):
                </p>
                <ul className="max-h-28 overflow-y-auto list-disc pl-5 text-[11px] text-[#FFB020] space-y-0.5">
                  {preview.warnings.map((warn, i) => (
                    <li key={i}>{warn}</li>
                  ))}
                </ul>
              </div>
            )}

            {preview.errors.length === 0 && (
              <p className="flex items-center gap-1.5 text-[11px] text-[#00FFAA]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                Data siap diimpor ke katalog.
              </p>
            )}
          </div>
        )}

        {/* 4. Penanganan Duplikat SKU */}
        <div className="rounded-xl border border-white/10 bg-[#151B26] p-3.5 space-y-2.5">
          <span className="block text-xs font-semibold text-[#F3F6FC]">4. Mode Penanganan SKU Duplikat</span>
          <div className="space-y-2">
            {DUPLICATE_MODE_OPTIONS.map((opt) => {
              const selected = duplicateMode === opt.mode;
              return (
                <label
                  key={opt.mode}
                  className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${
                    selected
                      ? 'border-[#00FFAA]/50 bg-[#00FFAA]/[0.06]'
                      : 'border-white/10 bg-[#101622] hover:bg-white/[0.02]'
                  }`}
                >
                  <input
                    type="radio"
                    name="duplicateMode"
                    checked={selected}
                    onChange={() => setDuplicateMode(opt.mode)}
                    className="mt-0.5 h-4 w-4 accent-[#00FFAA]"
                  />
                  <div className="text-xs">
                    <p className="font-semibold text-[#F3F6FC]">{opt.title}</p>
                    <p className="text-[11px] text-[#9AA5B8]">{opt.desc}</p>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-white/10 pt-3">
          <Button variant="secondary" type="button" onClick={onClose} disabled={importing}>
            Batal
          </Button>
          <Button type="button" onClick={handleImport} disabled={!canSubmit}>
            {importing ? 'Mengimpor...' : 'Impor Sekarang'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
