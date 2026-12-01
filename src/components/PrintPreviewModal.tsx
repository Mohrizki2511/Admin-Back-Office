import React, { useState } from 'react';
import { Printer } from 'lucide-react';
import type { StoreSettings } from '../types/pos';
import { formatNumber, formatRupiah } from '../utils/currency';
import { formatDateDisplay, formatDateTimeDisplay, nowJakartaTimestamp } from '../utils/time';
import {
  getPrintSettings,
  savePrintSettings,
  type PrintablePayload,
} from '../utils/printHelper';
import { Button, FilterChip, Modal } from './ui/SharedUI';

export function PrintPreviewModal({
  open,
  onClose,
  payload,
  settings,
  onTriggerPrint,
}: {
  open: boolean;
  onClose: () => void;
  payload: PrintablePayload | null;
  settings: StoreSettings;
  onTriggerPrint: (paperWidthMm: 58 | 80) => void;
}) {
  const [paperWidth, setPaperWidth] = useState<58 | 80>(getPrintSettings().paperWidthMm);

  if (!payload) return null;

  const isA4 = payload.kind === 'SUPPLIER_INVOICE_A4' || payload.kind === 'SUPPLIER_RETURN_A4';

  const handleWidthChange = (w: 58 | 80) => {
    setPaperWidth(w);
    savePrintSettings({ paperWidthMm: w });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isA4 ? 'Pratinjau Cetak Dokumen A4' : 'Pratinjau Cetak (Thermal / Browser)'}
      subtitle={
        isA4
          ? 'Format kertas A4 siap cetak atau simpan sebagai PDF melalui dialog cetak browser'
          : 'Pilih lebar kertas 58 mm atau 80 mm lalu klik Cetak'
      }
      maxWidth={isA4 ? 'max-w-3xl' : 'max-w-lg'}
    >
      <div className="space-y-4">
        {!isA4 && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#9AA5B8]">Lebar Kertas Cetak</span>
            <div className="flex gap-2">
              <FilterChip active={paperWidth === 58} onClick={() => handleWidthChange(58)}>
                58 mm
              </FilterChip>
              <FilterChip active={paperWidth === 80} onClick={() => handleWidthChange(80)}>
                80 mm
              </FilterChip>
            </div>
          </div>
        )}

        <div className="flex justify-center rounded-xl border border-white/10 bg-[#0B0F19] p-4 overflow-auto max-h-[60vh]">
          <div
            className={
              isA4
                ? 'w-full max-w-[680px] bg-white text-slate-900 p-6 font-sans text-xs leading-relaxed shadow-lg'
                : 'bg-white text-slate-900 p-4 font-mono text-[11px] leading-relaxed shadow-lg'
            }
            style={isA4 ? undefined : { width: paperWidth === 58 ? '240px' : '320px' }}
          >
            <PrintableBody payload={payload} settings={settings} />
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Tutup
          </Button>
          <Button onClick={() => onTriggerPrint(paperWidth)}>
            <Printer className="h-4 w-4" />
            {isA4 ? 'Cetak A4 Sekarang' : 'Cetak Sekarang'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function PrintableBody({
  payload,
  settings,
}: {
  payload: PrintablePayload;
  settings: StoreSettings;
}) {
  if (payload.kind === 'TEST_PRINT') {
    return (
      <div className="text-center space-y-1">
        <p className="font-bold text-xs">{settings.storeName}</p>
        {settings.storeAddress && <p>{settings.storeAddress}</p>}
        <p className="border-y border-dashed border-slate-400 py-1 my-2 font-bold">CETAK UJI PRINTER</p>
        <p>Koneksi cetak browser berfungsi normal.</p>
        <p className="pt-2">{settings.receiptFooter}</p>
      </div>
    );
  }

  if (payload.kind === 'CUSTOMER_BARCODE') {
    const { customer, barcodeDataUrl } = payload;
    return (
      <div className="text-center space-y-1.5">
        <p className="font-bold text-xs">{settings.storeName}</p>
        <p className="font-semibold">{customer.name}</p>
        {barcodeDataUrl && (
          <img src={barcodeDataUrl} alt={customer.id} className="mx-auto max-w-full h-auto" />
        )}
        <p>{customer.id}</p>
      </div>
    );
  }

  if (payload.kind === 'RECEIPT') {
    const trx = payload.transaction;
    return (
      <div className="space-y-1.5">
        <div className="text-center">
          <p className="font-bold text-xs">{settings.storeName}</p>
          {settings.storeAddress && <p>{settings.storeAddress}</p>}
          {settings.storePhone && <p>Telp: {settings.storePhone}</p>}
        </div>
        <div className="border-t border-dashed border-slate-400 pt-1">
          <p>Nota: {trx.invoiceNumber}</p>
          <p>Waktu: {trx.createdAt || trx.trxDate}</p>
          <p>Kasir: {trx.cashierName || trx.cashierUsername}</p>
          <p>Pelanggan: {trx.customerName || 'Umum'}</p>
          <p>Status: {trx.status}</p>
        </div>
        <div className="border-t border-dashed border-slate-400 pt-1 space-y-1">
          {trx.items.map((it, idx) => (
            <div key={idx}>
              <p className="font-semibold">{it.productName}</p>
              <div className="flex justify-between">
                <span>
                  {formatNumber(it.qty)} x {formatRupiah(it.price)}
                </span>
                <span>{formatRupiah(it.subtotal)}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="border-t border-dashed border-slate-400 pt-1 space-y-0.5">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatRupiah(trx.subtotal)}</span>
          </div>
          {trx.manualDiscountAmount > 0 && (
            <div className="flex justify-between">
              <span>Diskon</span>
              <span>-{formatRupiah(trx.manualDiscountAmount)}</span>
            </div>
          )}
          {trx.redeemDiscountAmount > 0 && (
            <div className="flex justify-between">
              <span>Diskon Poin ({trx.redeemPoints})</span>
              <span>-{formatRupiah(trx.redeemDiscountAmount)}</span>
            </div>
          )}
          {trx.taxAmount > 0 && (
            <div className="flex justify-between">
              <span>Pajak</span>
              <span>{formatRupiah(trx.taxAmount)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-xs pt-0.5">
            <span>TOTAL</span>
            <span>{formatRupiah(trx.grandTotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>Bayar ({trx.paymentMethod})</span>
            <span>{formatRupiah(trx.amountPaid)}</span>
          </div>
          <div className="flex justify-between">
            <span>Kembalian</span>
            <span>{formatRupiah(trx.changeAmount)}</span>
          </div>
        </div>
        {trx.status === 'VOID' && trx.voidReason && (
          <p className="border-t border-dashed border-slate-400 pt-1 font-bold">
            VOID: {trx.voidReason}
          </p>
        )}
        <p className="border-t border-dashed border-slate-400 pt-2 text-center">
          {settings.receiptFooter}
        </p>
      </div>
    );
  }

  if (payload.kind === 'SHIFT') {
    const { shift, shiftTransactions } = payload;
    return (
      <div className="space-y-1.5">
        <div className="text-center">
          <p className="font-bold text-xs">{settings.storeName}</p>
          <p className="font-bold">LAPORAN SHIFT</p>
        </div>
        <div className="border-t border-dashed border-slate-400 pt-1">
          <p>ID: {shift.id}</p>
          <p>Kasir: {shift.cashierName || shift.cashierUsername}</p>
          <p>Buka: {shift.openedAt}</p>
          <p>Tutup: {shift.closedAt || '-'}</p>
        </div>
        <div className="border-t border-dashed border-slate-400 pt-1 space-y-0.5">
          <div className="flex justify-between">
            <span>Modal Awal</span>
            <span>{formatRupiah(shift.openingCash)}</span>
          </div>
          <div className="flex justify-between">
            <span>Jual Tunai</span>
            <span>{formatRupiah(shift.cashSales)}</span>
          </div>
          <div className="flex justify-between">
            <span>Jual Non-Tunai</span>
            <span>{formatRupiah(shift.nonCashSales)}</span>
          </div>
          <div className="flex justify-between font-bold">
            <span>Total Penjualan</span>
            <span>{formatRupiah(shift.totalSales)}</span>
          </div>
          <div className="flex justify-between">
            <span>Kas Seharusnya</span>
            <span>{formatRupiah(shift.expectedCash)}</span>
          </div>
          <div className="flex justify-between">
            <span>Kas Aktual</span>
            <span>{formatRupiah(shift.actualCash)}</span>
          </div>
          <div className="flex justify-between font-bold">
            <span>Selisih</span>
            <span>{formatRupiah(shift.cashDifference)}</span>
          </div>
          <div className="flex justify-between">
            <span>Jml Nota COMPLETED</span>
            <span>{shiftTransactions.length}</span>
          </div>
        </div>
      </div>
    );
  }

  if (payload.kind === 'SUPPLIER_INVOICE') {
    const inv = payload.invoice;
    const storeName = settings.storeName?.trim() || 'KasirPro POS';
    const printedAt = formatDateTimeDisplay(nowJakartaTimestamp());
    return (
      <div className="space-y-1.5 text-[11px] leading-snug text-black">
        <div className="text-center">
          <p className="font-bold text-sm">{storeName}</p>
          {settings.storeAddress?.trim() && <p>{settings.storeAddress}</p>}
          {settings.storePhone?.trim() && <p>Telp: {settings.storePhone}</p>}
          <p className="font-bold mt-1">BUKTI TERIMA FAKTUR</p>
        </div>
        <div className="border-t border-dashed border-black pt-1.5 space-y-0.5">
          <div className="flex justify-between gap-2">
            <span>No.Faktur</span>
            <span className="text-right">{inv.invoiceNumber || inv.id}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>ID Doc</span>
            <span className="text-right">{inv.id}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Tgl</span>
            <span className="text-right">{formatDateDisplay(inv.invoiceDate || inv.createdAt)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Supplier</span>
            <span className="text-right">{inv.supplierName || inv.supplierId}</span>
          </div>
          {payload.supplierPhone?.trim() && (
            <div className="flex justify-between gap-2">
              <span>Telp Sup</span>
              <span className="text-right">{payload.supplierPhone}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span>Penerima</span>
            <span className="text-right">{inv.createdBy?.trim() || '-'}</span>
          </div>
        </div>
        <div className="border-t border-dashed border-black pt-1.5 space-y-1">
          {inv.items.map((it, idx) => (
            <div key={idx}>
              <p className="font-bold">{it.productName}</p>
              <div className="flex justify-between gap-2">
                <span>
                  +{formatNumber(it.qty)} {it.unit || 'pcs'} x {formatRupiah(it.costPrice)}
                </span>
                <span>{formatRupiah(it.subtotal)}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="border-t border-dashed border-black pt-1.5 space-y-0.5">
          <div className="flex justify-between gap-2">
            <span>Jumlah SKU</span>
            <span>{inv.items.length} SKU</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Total Qty</span>
            <span>+{formatNumber(inv.totalQty)} unit</span>
          </div>
          <div className="flex justify-between gap-2 font-bold text-[13px] pt-0.5">
            <span>TOTAL</span>
            <span>{formatRupiah(inv.totalAmount)}</span>
          </div>
        </div>
        {inv.notes?.trim() && (
          <div className="border-t border-dashed border-black pt-1.5">
            <p>Cat: {inv.notes.trim()}</p>
          </div>
        )}
        <div className="border-t border-dashed border-black pt-1.5 text-center">
          <p>Barang telah diterima dengan baik.</p>
          <p>Dicetak: {printedAt}</p>
        </div>
      </div>
    );
  }

  if (payload.kind === 'SUPPLIER_INVOICE_A4') {
    const inv = payload.invoice;
    const storeName = settings.storeName?.trim() || 'KasirPro POS';
    const printedAt = formatDateTimeDisplay(nowJakartaTimestamp());
    const expenseInfo =
      inv.recordAsExpense === 'TRUE'
        ? `Tercatat Pengeluaran (${inv.expenseId || '-'})`
        : 'Arsip Pembelian';

    return (
      <div className="text-[11.5px] leading-snug text-[#0F172A]">
        <div className="flex items-start justify-between border-b-2 border-[#065F46] pb-3 mb-4">
          <div>
            <p className="text-[18px] font-bold text-[#065F46] mb-1">{storeName}</p>
            <div className="text-[11px] text-[#475569] leading-relaxed">
              {settings.storeAddress?.trim() && <p>{settings.storeAddress}</p>}
              {settings.storePhone?.trim() && <p>Telp: {settings.storePhone}</p>}
            </div>
          </div>
          <div className="text-right">
            <p className="text-[14px] font-bold uppercase tracking-[0.4px] text-[#0F172A]">
              Laporan Detail Faktur Pembelian
            </p>
            <p className="text-[11px] font-semibold text-[#065F46] mt-0.5">
              Bukti Penerimaan Barang Supplier
            </p>
            <p className="text-[11px] text-[#475569] mt-1">
              No. Faktur: <span className="font-bold text-[#0F172A]">{inv.invoiceNumber || inv.id}</span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3.5 mb-4">
          <div className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2.5">
            <h4 className="mb-1.5 border-b border-[#E2E8F0] pb-1 text-[11px] font-bold uppercase text-[#065F46]">
              Informasi Supplier
            </h4>
            <div className="space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Nama Supplier</span>
                <span className="font-semibold text-right">{inv.supplierName || inv.supplierId}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Telepon</span>
                <span className="font-semibold text-right">{payload.supplierPhone?.trim() || '-'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Alamat</span>
                <span className="font-semibold text-right">{payload.supplierAddress?.trim() || '-'}</span>
              </div>
            </div>
          </div>

          <div className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2.5">
            <h4 className="mb-1.5 border-b border-[#E2E8F0] pb-1 text-[11px] font-bold uppercase text-[#065F46]">
              Informasi Faktur
            </h4>
            <div className="space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">ID Sistem</span>
                <span className="font-mono font-semibold text-right">{inv.id}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Tanggal Faktur</span>
                <span className="font-semibold text-right">{formatDateDisplay(inv.invoiceDate || inv.createdAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Penerima / Admin</span>
                <span className="font-semibold text-right">{inv.createdBy?.trim() || '-'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Status Biaya</span>
                <span className="font-semibold text-right">{expenseInfo}</span>
              </div>
            </div>
          </div>
        </div>

        <table className="w-full border-collapse mb-3.5">
          <thead>
            <tr>
              <th className="w-9 border border-[#065F46] bg-[#065F46] px-1.5 py-2 text-center text-[11px] font-bold text-white">No</th>
              <th className="w-28 border border-[#065F46] bg-[#065F46] px-1.5 py-2 text-left text-[11px] font-bold text-white">SKU</th>
              <th className="border border-[#065F46] bg-[#065F46] px-1.5 py-2 text-left text-[11px] font-bold text-white">Nama Barang</th>
              <th className="w-16 border border-[#065F46] bg-[#065F46] px-1.5 py-2 text-right text-[11px] font-bold text-white">Qty</th>
              <th className="w-16 border border-[#065F46] bg-[#065F46] px-1.5 py-2 text-center text-[11px] font-bold text-white">Satuan</th>
              <th className="w-28 border border-[#065F46] bg-[#065F46] px-1.5 py-2 text-right text-[11px] font-bold text-white">HPP Satuan</th>
              <th className="w-32 border border-[#065F46] bg-[#065F46] px-1.5 py-2 text-right text-[11px] font-bold text-white">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {inv.items.map((it, idx) => (
              <tr key={idx} className={idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'}>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 text-center">{idx + 1}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 font-mono">{it.sku?.trim() || '-'}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5">{it.productName}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 text-right font-bold">+{formatNumber(it.qty)}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 text-center">{it.unit?.trim() || 'pcs'}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 text-right font-mono">{formatRupiah(it.costPrice)}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 text-right font-mono font-bold">{formatRupiah(it.subtotal)}</td>
              </tr>
            ))}
            <tr className="bg-[#ECFDF5] text-[#065F46] font-bold text-[12px]">
              <td colSpan={3} className="border border-[#CBD5E1] border-t-2 border-t-[#065F46] px-1.5 py-2 text-right">
                TOTAL ({inv.items.length} SKU)
              </td>
              <td className="border border-[#CBD5E1] border-t-2 border-t-[#065F46] px-1.5 py-2 text-right">
                +{formatNumber(inv.totalQty)}
              </td>
              <td className="border border-[#CBD5E1] border-t-2 border-t-[#065F46] px-1.5 py-2 text-center">unit</td>
              <td className="border border-[#CBD5E1] border-t-2 border-t-[#065F46] px-1.5 py-2 text-right">GRAND TOTAL</td>
              <td className="border border-[#CBD5E1] border-t-2 border-t-[#065F46] px-1.5 py-2 text-right font-mono">
                {formatRupiah(inv.totalAmount)}
              </td>
            </tr>
          </tbody>
        </table>

        {inv.notes?.trim() && (
          <div className="rounded-md border border-[#CBD5E1] bg-[#FFFBEB] px-3 py-2 mb-6">
            <span className="font-bold">Catatan Faktur:</span> {inv.notes.trim()}
          </div>
        )}

        <div className="grid grid-cols-2 gap-6 mt-6">
          <div className="text-center">
            <p>Diserahkan Oleh (Supplier / Kurir),</p>
            <div className="h-16" />
            <div className="w-3/4 mx-auto border-t border-[#334155] mb-1" />
            <p className="text-[11px] text-[#475569]">{inv.supplierName?.trim() || 'Supplier'}</p>
          </div>
          <div className="text-center">
            <p>Diterima Dalam Kondisi Baik Oleh,</p>
            <div className="h-16" />
            <div className="w-3/4 mx-auto border-t border-[#334155] mb-1" />
            <p className="text-[11px] text-[#475569]">{inv.createdBy?.trim() || storeName}</p>
          </div>
        </div>

        <div className="mt-6 pt-2 border-t border-[#E2E8F0] flex justify-between text-[10px] text-[#64748B]">
          <span>{storeName} • Bukti Penerimaan Barang Sah</span>
          <span>Dicetak pada: {printedAt}</span>
        </div>
      </div>
    );
  }

  if (payload.kind === 'SUPPLIER_RETURN_A4') {
    const ret = payload.supplierReturn;
    const storeName = settings.storeName?.trim() || 'KasirPro POS';
    const printedAt = formatDateTimeDisplay(nowJakartaTimestamp());
    const refundInfo =
      ret.recordAsExpenseRefund === 'TRUE'
        ? `Refund Pengeluaran (${ret.expenseId || '-'})`
        : 'Arsip Retur / Potong Stok';

    return (
      <div className="text-[11.5px] leading-snug text-[#0F172A]">
        <div className="flex items-start justify-between border-b-2 border-[#B91C1C] pb-3 mb-4">
          <div>
            <p className="text-[18px] font-bold text-[#B91C1C] mb-1">{storeName}</p>
            <div className="text-[11px] text-[#475569] leading-relaxed">
              {settings.storeAddress?.trim() && <p>{settings.storeAddress}</p>}
              {settings.storePhone?.trim() && <p>Telp: {settings.storePhone}</p>}
            </div>
          </div>
          <div className="text-right">
            <p className="text-[14px] font-bold uppercase tracking-[0.4px] text-[#0F172A]">
              Nota Retur Barang Supplier
            </p>
            <p className="text-[11px] font-semibold text-[#B91C1C] mt-0.5">
              Bukti Pengembalian Barang ke Supplier
            </p>
            <p className="text-[11px] text-[#475569] mt-1">
              No. Retur: <span className="font-bold text-[#0F172A]">{ret.returnNumber || ret.id}</span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3.5 mb-4">
          <div className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2.5">
            <h4 className="mb-1.5 border-b border-[#E2E8F0] pb-1 text-[11px] font-bold uppercase text-[#B91C1C]">
              Tujuan Supplier
            </h4>
            <div className="space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Nama Supplier</span>
                <span className="font-semibold text-right">{ret.supplierName || ret.supplierId}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Telepon</span>
                <span className="font-semibold text-right">{payload.supplierPhone?.trim() || '-'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Alamat</span>
                <span className="font-semibold text-right">{payload.supplierAddress?.trim() || '-'}</span>
              </div>
            </div>
          </div>

          <div className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2.5">
            <h4 className="mb-1.5 border-b border-[#E2E8F0] pb-1 text-[11px] font-bold uppercase text-[#B91C1C]">
              Informasi Retur
            </h4>
            <div className="space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Ref. Faktur</span>
                <span className="font-mono font-semibold text-right">{ret.invoiceNumber || 'Tanpa Faktur (SKU)'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Tanggal Retur</span>
                <span className="font-semibold text-right">{formatDateDisplay(ret.returnDate || ret.createdAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Petugas / Admin</span>
                <span className="font-semibold text-right">{ret.createdBy?.trim() || '-'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475569]">Penyelesaian</span>
                <span className="font-semibold text-right">{refundInfo}</span>
              </div>
            </div>
          </div>
        </div>

        <table className="w-full border-collapse mb-3.5">
          <thead>
            <tr>
              <th className="w-9 border border-[#B91C1C] bg-[#B91C1C] px-1.5 py-2 text-center text-[11px] font-bold text-white">No</th>
              <th className="w-28 border border-[#B91C1C] bg-[#B91C1C] px-1.5 py-2 text-left text-[11px] font-bold text-white">SKU</th>
              <th className="border border-[#B91C1C] bg-[#B91C1C] px-1.5 py-2 text-left text-[11px] font-bold text-white">Nama Barang</th>
              <th className="w-16 border border-[#B91C1C] bg-[#B91C1C] px-1.5 py-2 text-right text-[11px] font-bold text-white">Qty</th>
              <th className="w-16 border border-[#B91C1C] bg-[#B91C1C] px-1.5 py-2 text-center text-[11px] font-bold text-white">Satuan</th>
              <th className="w-28 border border-[#B91C1C] bg-[#B91C1C] px-1.5 py-2 text-right text-[11px] font-bold text-white">HPP Satuan</th>
              <th className="w-32 border border-[#B91C1C] bg-[#B91C1C] px-1.5 py-2 text-right text-[11px] font-bold text-white">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {ret.items.map((it, idx) => (
              <tr key={idx} className={idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'}>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 text-center">{idx + 1}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 font-mono">{it.sku?.trim() || '-'}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5">{it.productName}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 text-right font-bold">-{formatNumber(it.qty)}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 text-center">{it.unit?.trim() || 'pcs'}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 text-right font-mono">{formatRupiah(it.costPrice)}</td>
                <td className="border border-[#CBD5E1] px-1.5 py-1.5 text-right font-mono font-bold">{formatRupiah(it.subtotal)}</td>
              </tr>
            ))}
            <tr className="bg-[#FEF2F2] text-[#B91C1C] font-bold text-[12px]">
              <td colSpan={3} className="border border-[#CBD5E1] border-t-2 border-t-[#B91C1C] px-1.5 py-2 text-right">
                TOTAL ({ret.items.length} SKU)
              </td>
              <td className="border border-[#CBD5E1] border-t-2 border-t-[#B91C1C] px-1.5 py-2 text-right">
                -{formatNumber(ret.totalQty)}
              </td>
              <td className="border border-[#CBD5E1] border-t-2 border-t-[#B91C1C] px-1.5 py-2 text-center">unit</td>
              <td className="border border-[#CBD5E1] border-t-2 border-t-[#B91C1C] px-1.5 py-2 text-right">NILAI RETUR</td>
              <td className="border border-[#CBD5E1] border-t-2 border-t-[#B91C1C] px-1.5 py-2 text-right font-mono">
                {formatRupiah(ret.totalAmount)}
              </td>
            </tr>
          </tbody>
        </table>

        <div className="rounded-md border border-[#CBD5E1] bg-[#FFFBEB] px-3 py-2 mb-6 space-y-0.5">
          <p>
            <span className="font-bold">Alasan Retur:</span> {ret.reason?.trim() || '-'}
          </p>
          {ret.notes?.trim() && (
            <p>
              <span className="font-bold">Catatan Tambahan:</span> {ret.notes.trim()}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-6 mt-6">
          <div className="text-center">
            <p>Diserahkan Oleh (Pihak Toko),</p>
            <div className="h-16" />
            <div className="w-3/4 mx-auto border-t border-[#334155] mb-1" />
            <p className="text-[11px] text-[#475569]">{ret.createdBy?.trim() || storeName}</p>
          </div>
          <div className="text-center">
            <p>Diterima Oleh (Supplier / Kurir),</p>
            <div className="h-16" />
            <div className="w-3/4 mx-auto border-t border-[#334155] mb-1" />
            <p className="text-[11px] text-[#475569]">{ret.supplierName?.trim() || 'Supplier'}</p>
          </div>
        </div>

        <div className="mt-6 pt-2 border-t border-[#E2E8F0] flex justify-between text-[10px] text-[#64748B]">
          <span>{storeName} • Bukti Retur Barang Supplier Sah</span>
          <span>Dicetak pada: {printedAt}</span>
        </div>
      </div>
    );
  }

  const ret = payload.supplierReturn;
  const storeName = settings.storeName?.trim() || 'KasirPro POS';
  const printedAt = formatDateTimeDisplay(nowJakartaTimestamp());
  return (
    <div className="space-y-1.5 text-[11px] leading-snug text-black">
      <div className="text-center">
        <p className="font-bold text-sm">{storeName}</p>
        {settings.storeAddress?.trim() && <p>{settings.storeAddress}</p>}
        {settings.storePhone?.trim() && <p>Telp: {settings.storePhone}</p>}
        <p className="font-bold mt-1">BUKTI RETUR SUPPLIER</p>
      </div>
      <div className="border-t border-dashed border-black pt-1.5 space-y-0.5">
        <div className="flex justify-between gap-2">
          <span>No.Retur</span>
          <span className="text-right">{ret.returnNumber || ret.id}</span>
        </div>
        {ret.invoiceNumber?.trim() && (
          <div className="flex justify-between gap-2">
            <span>Ref.Faktur</span>
            <span className="text-right">{ret.invoiceNumber}</span>
          </div>
        )}
        <div className="flex justify-between gap-2">
          <span>Tgl</span>
          <span className="text-right">{formatDateDisplay(ret.returnDate || ret.createdAt)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Supplier</span>
          <span className="text-right">{ret.supplierName || ret.supplierId}</span>
        </div>
        {payload.supplierPhone?.trim() && (
          <div className="flex justify-between gap-2">
            <span>Telp Sup</span>
            <span className="text-right">{payload.supplierPhone}</span>
          </div>
        )}
        <div className="flex justify-between gap-2">
          <span>Petugas</span>
          <span className="text-right">{ret.createdBy?.trim() || '-'}</span>
        </div>
        <p>Alasan: {ret.reason?.trim() || '-'}</p>
      </div>
      <div className="border-t border-dashed border-black pt-1.5 space-y-1">
        {ret.items.map((it, idx) => (
          <div key={idx}>
            <p className="font-bold">{it.productName}</p>
            <div className="flex justify-between gap-2">
              <span>
                -{formatNumber(it.qty)} {it.unit || 'pcs'} x {formatRupiah(it.costPrice)}
              </span>
              <span>{formatRupiah(it.subtotal)}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-dashed border-black pt-1.5 space-y-0.5">
        <div className="flex justify-between gap-2">
          <span>Jumlah SKU</span>
          <span>{ret.items.length} SKU</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Total Qty</span>
          <span>-{formatNumber(ret.totalQty)} unit</span>
        </div>
        <div className="flex justify-between gap-2 font-bold text-[13px] pt-0.5">
          <span>TOTAL RETUR</span>
          <span>{formatRupiah(ret.totalAmount)}</span>
        </div>
      </div>
      {ret.notes?.trim() && (
        <div className="border-t border-dashed border-black pt-1.5">
          <p>Cat: {ret.notes.trim()}</p>
        </div>
      )}
      <div className="border-t border-dashed border-black pt-1.5 text-center">
        <p>Barang retur telah diserahkan.</p>
        <p>Dicetak: {printedAt}</p>
      </div>
    </div>
  );
}
