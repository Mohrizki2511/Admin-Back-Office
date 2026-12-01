import React, { useState } from 'react';
import { Ban, MessageCircle, Printer } from 'lucide-react';
import type { PosUser, StoreSettings, Transaction } from '../types/pos';
import { voidTransaction } from '../services/posRepository';
import { formatNumber, formatRupiah } from '../utils/currency';
import { mapFirebaseError } from '../utils/errors';
import { buildWhatsAppReceiptText, type PrintablePayload } from '../utils/printHelper';
import { Button, Modal, StatusText, Textarea } from './ui/SharedUI';

export function TransactionDetailModal({
  transaction,
  onClose,
  adminUser,
  settings,
  onUpdated,
  onReload,
  onPrint,
  onToast,
}: {
  transaction: Transaction | null;
  onClose: () => void;
  adminUser: PosUser;
  settings: StoreSettings;
  onUpdated?: (updated: Transaction) => void;
  onReload: () => Promise<void>;
  onPrint: (payload: PrintablePayload) => void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [voidModalOpen, setVoidModalOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);

  const handleShareWhatsApp = async (trx: Transaction) => {
    const text = buildWhatsAppReceiptText(trx, settings);
    try {
      await navigator.clipboard.writeText(text);
      onToast('SUCCESS', 'Teks nota disalin ke clipboard (siap ditempel ke WhatsApp).');
    } catch {
      onToast('INFO', 'Teks nota siap dibagikan.');
    }
  };

  const handleVoidSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transaction) return;
    setVoiding(true);
    try {
      const updated = await voidTransaction(adminUser, transaction.id, voidReason);
      await onReload();
      onUpdated?.(updated);
      setVoidModalOpen(false);
      setVoidReason('');
      onToast(
        'SUCCESS',
        `Transaksi ${updated.invoiceNumber} berhasil dibatalkan (VOID) dan stok dikembalikan.`
      );
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setVoiding(false);
    }
  };

  return (
    <>
      <Modal
        open={Boolean(transaction)}
        onClose={onClose}
        title={transaction ? `Detail Nota ${transaction.invoiceNumber}` : 'Detail Nota'}
        subtitle={
          transaction
            ? `${transaction.createdAt || transaction.trxDate} · Kasir ${
                transaction.cashierName || transaction.cashierUsername
              }`
            : ''
        }
        maxWidth="max-w-xl"
      >
        {transaction && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3 text-xs">
              <div className="space-y-0.5">
                <p className="text-[#9AA5B8]">
                  Pelanggan:{' '}
                  <span className="text-[#F3F6FC] font-medium">{transaction.customerName || 'Umum'}</span>
                </p>
                <p className="text-[#9AA5B8]">
                  Metode Bayar:{' '}
                  <span className="text-[#38BDF8] font-medium">{transaction.paymentMethod}</span>
                </p>
              </div>
              <StatusText tone={transaction.status === 'VOID' ? 'danger' : 'success'}>
                Status: {transaction.status}
              </StatusText>
            </div>

            {transaction.status === 'VOID' && (
              <div className="rounded-lg border border-[#FF4D6D]/35 bg-[#FF4D6D]/10 px-3.5 py-2.5 text-xs text-[#FF4D6D] space-y-0.5">
                <p className="font-semibold">
                  Dibatalkan (VOID) oleh {transaction.voidedBy} · {transaction.voidedAt}
                </p>
                <p>Alasan: {transaction.voidReason}</p>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[#9AA5B8]">
                    <th className="py-2 text-left font-medium">Item</th>
                    <th className="py-2 text-right font-medium">Qty</th>
                    <th className="py-2 text-right font-medium">Harga</th>
                    <th className="py-2 text-right font-medium">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {transaction.items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-2 pr-2 text-[#F3F6FC]">{it.productName}</td>
                      <td className="py-2 text-right font-mono text-[#9AA5B8]">
                        {formatNumber(it.qty)} {it.unit}
                      </td>
                      <td className="py-2 text-right font-mono text-[#9AA5B8]">{formatRupiah(it.price)}</td>
                      <td className="py-2 text-right font-mono text-[#F3F6FC]">{formatRupiah(it.subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#151B26] p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between text-[#9AA5B8]">
                <span>Subtotal</span>
                <span className="font-mono">{formatRupiah(transaction.subtotal)}</span>
              </div>
              {transaction.manualDiscountAmount > 0 && (
                <div className="flex justify-between text-[#9AA5B8]">
                  <span>Diskon Manual</span>
                  <span className="font-mono text-[#FFB020]">
                    -{formatRupiah(transaction.manualDiscountAmount)}
                  </span>
                </div>
              )}
              {transaction.redeemDiscountAmount > 0 && (
                <div className="flex justify-between text-[#9AA5B8]">
                  <span>Diskon Poin ({transaction.redeemPoints} poin)</span>
                  <span className="font-mono text-[#FFB020]">
                    -{formatRupiah(transaction.redeemDiscountAmount)}
                  </span>
                </div>
              )}
              {transaction.taxAmount > 0 && (
                <div className="flex justify-between text-[#9AA5B8]">
                  <span>Pajak</span>
                  <span className="font-mono">{formatRupiah(transaction.taxAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-white/10 pt-2 text-sm font-bold text-[#F3F6FC]">
                <span>Total Akhir</span>
                <span className="font-mono text-[#00FFAA]">{formatRupiah(transaction.grandTotal)}</span>
              </div>
              <div className="flex justify-between text-[#9AA5B8]">
                <span>Dibayar</span>
                <span className="font-mono">{formatRupiah(transaction.amountPaid)}</span>
              </div>
              <div className="flex justify-between text-[#9AA5B8]">
                <span>Kembalian</span>
                <span className="font-mono">{formatRupiah(transaction.changeAmount)}</span>
              </div>
              {transaction.notes && <p className="pt-1 text-[#9AA5B8]">Catatan: {transaction.notes}</p>}
            </div>

            {transaction.hasPointSnapshot === 'TRUE' && (
              <div className="rounded-xl border border-white/10 bg-[#151B26] p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#9AA5B8]">Snapshot Poin Pelanggan</span>
                <div className="font-mono text-[#F3F6FC] flex items-center gap-3">
                  <span>Sebelum: {transaction.pointsBefore}</span>
                  <span>Ditukar: -{transaction.redeemPoints}</span>
                  <span className="text-[#00FFAA]">Didapat: +{transaction.pointsEarned}</span>
                  <span className="font-bold">Sesudah: {transaction.pointsAfter}</span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => handleShareWhatsApp(transaction)}>
                  <MessageCircle className="h-4 w-4 text-[#00FFAA]" />
                  Bagikan Teks WA
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onPrint({ kind: 'RECEIPT', transaction })}
                >
                  <Printer className="h-4 w-4" />
                  Cetak Ulang
                </Button>
              </div>
              {transaction.status !== 'VOID' && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setVoidReason('');
                    setVoidModalOpen(true);
                  }}
                >
                  <Ban className="h-4 w-4" />
                  VOID Transaksi
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={voidModalOpen}
        onClose={() => setVoidModalOpen(false)}
        title="Batalkan Transaksi (VOID)"
        subtitle={
          transaction
            ? `Nota ${transaction.invoiceNumber} · ${formatRupiah(transaction.grandTotal)}`
            : ''
        }
        maxWidth="max-w-md"
      >
        <form onSubmit={handleVoidSubmit} className="space-y-4">
          <p className="text-xs text-[#9AA5B8] leading-relaxed">
            Operasi ini membutuhkan koneksi internet. Stok produk akan dikembalikan, log stok VOID dicatat,
            serta poin dan total belanja pelanggan akan dikoreksi otomatis.
          </p>
          <Textarea
            label="Alasan Pembatalan (Wajib, maks 300 karakter)"
            maxLength={300}
            rows={3}
            required
            placeholder="Contoh: Salah input metode bayar / barang batal dibeli..."
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setVoidModalOpen(false)} disabled={voiding}>
              Batal
            </Button>
            <Button type="submit" variant="danger" disabled={voiding || !voidReason.trim()}>
              {voiding ? 'Memproses VOID...' : 'Konfirmasi VOID'}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
