import React, { useEffect, useState } from 'react';
import type { PosUser, Product } from '../types/pos';
import { adjustProductStock } from '../services/posRepository';
import { mapFirebaseError } from '../utils/errors';
import { formatNumber } from '../utils/currency';
import { Button, FilterChip, Input, Modal, Textarea } from './ui/SharedUI';

export function StockAdjustModal({
  open,
  onClose,
  product,
  adminUser,
  onSuccess,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  product: Product | null;
  adminUser: PosUser;
  onSuccess: () => Promise<void> | void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [mode, setMode] = useState<'IN' | 'OUT' | 'OPNAME'>('IN');
  const [qtyStr, setQtyStr] = useState('1');
  const [physicalStr, setPhysicalStr] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (open && product) {
      setMode('IN');
      setQtyStr('1');
      setPhysicalStr(String(product.stock));
      setNotes('');
      setErrorMsg('');
    }
  }, [open, product]);

  if (!product) return null;

  const qtyNum = Number(qtyStr);
  const physicalNum = Number(physicalStr);
  const opnameDelta = Number.isFinite(physicalNum) ? physicalNum - product.stock : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSaving(true);
    try {
      const res = await adjustProductStock(adminUser, {
        product,
        type: mode,
        qtyInput: qtyNum,
        physicalStock: physicalNum,
        notes,
      });
      await onSuccess();
      if (res.isOfflineQueued) {
        onToast('WARNING', `Penyesuaian stok (${res.log.id}) disimpan offline dan akan sinkron saat online.`);
      } else {
        onToast('SUCCESS', `Stok "${product.name}" berhasil diperbarui menjadi ${formatNumber(res.product.stock)} ${product.unit}.`);
      }
      onClose();
    } catch (err) {
      const mapped = mapFirebaseError(err);
      setErrorMsg(mapped.message);
      onToast('ERROR', mapped.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Sesuaikan Stok Produk"
      subtitle={`${product.name} · Stok sistem saat ini: ${formatNumber(product.stock)} ${product.unit}`}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-[#9AA5B8]">Jenis Penyesuaian</span>
          <div className="flex flex-wrap gap-2">
            <FilterChip active={mode === 'IN'} onClick={() => setMode('IN')}>
              IN (Stok Masuk)
            </FilterChip>
            <FilterChip active={mode === 'OUT'} onClick={() => setMode('OUT')}>
              OUT (Stok Keluar)
            </FilterChip>
            <FilterChip active={mode === 'OPNAME'} onClick={() => setMode('OPNAME')}>
              OPNAME (Hitung Fisik)
            </FilterChip>
          </div>
        </div>

        {mode === 'OPNAME' ? (
          <div className="space-y-2">
            <Input
              label={`Stok Fisik (${product.unit})`}
              type="number"
              min={0}
              step="any"
              value={physicalStr}
              onChange={(e) => setPhysicalStr(e.target.value)}
              required
            />
            <div className="rounded-lg border border-white/10 bg-[#151B26] px-3.5 py-2.5 text-xs flex items-center justify-between">
              <span className="text-[#9AA5B8]">Selisih (Fisik − Sistem)</span>
              <span
                className={`font-mono font-semibold ${
                  opnameDelta < 0
                    ? 'text-[#FF4D6D]'
                    : opnameDelta > 0
                      ? 'text-[#00FFAA]'
                      : 'text-[#9AA5B8]'
                }`}
              >
                {opnameDelta > 0 ? `+${opnameDelta}` : opnameDelta} {product.unit}
              </span>
            </div>
          </div>
        ) : (
          <Input
            label={mode === 'IN' ? `Jumlah Masuk (${product.unit})` : `Jumlah Keluar (${product.unit})`}
            type="number"
            min={0}
            step="any"
            value={qtyStr}
            onChange={(e) => setQtyStr(e.target.value)}
            required
          />
        )}

        <Textarea
          label="Catatan (Opsional)"
          rows={2}
          placeholder="Contoh: Barang rusak, koreksi rak, stok tambahan..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        {errorMsg && (
          <p className="rounded-lg border border-[#FF4D6D]/30 bg-[#FF4D6D]/10 px-3 py-2 text-xs text-[#FF4D6D]">
            {errorMsg}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan Penyesuaian'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
