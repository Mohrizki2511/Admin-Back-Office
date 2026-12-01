import React, { useMemo, useState } from 'react';
import { Edit3, Plus, QrCode, Search, Trash2 } from 'lucide-react';
import type { Customer, PosUser, StoreSettings } from '../../types/pos';
import { saveCustomer, softDeleteCustomer } from '../../services/posRepository';
import { formatNumber, formatRupiah } from '../../utils/currency';
import { mapFirebaseError } from '../../utils/errors';
import { renderCode128DataUrl } from '../../utils/code128';
import type { PrintablePayload } from '../../utils/printHelper';
import { BarcodeScannerModal } from '../BarcodeScannerModal';
import { CustomerBarcodeModal } from '../CustomerBarcodeModal';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  GlassCard,
  Input,
  Modal,
  Textarea,
} from '../ui/SharedUI';

export function CustomersSection({
  adminUser,
  settings,
  customers,
  onReload,
  onPrint,
  onToast,
}: {
  adminUser: PosUser;
  settings: StoreSettings;
  customers: Customer[];
  onReload: () => Promise<void>;
  onPrint: (payload: PrintablePayload) => void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [barcodeTarget, setBarcodeTarget] = useState<Customer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (c.isDeleted === 'TRUE') return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.notes.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.clientId.toLowerCase().includes(q)
      );
    });
  }, [customers, search]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setNotes('');
    setFormOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setName(c.name);
    setPhone(c.phone);
    setNotes(c.notes);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveCustomer(adminUser, { id: editing?.id, name, phone, notes });
      await onReload();
      setFormOpen(false);
      onToast('SUCCESS', editing ? 'Data pelanggan diperbarui.' : 'Pelanggan baru ditambahkan.');
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await softDeleteCustomer(adminUser, deleteTarget.id);
      await onReload();
      setDeleteTarget(null);
      onToast('SUCCESS', 'Pelanggan dihapus.');
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setDeleting(false);
    }
  };

  const handleScanDetected = (code: string) => {
    const codeLower = code.trim().toLowerCase();
    const matched = customers.find(
      (c) =>
        c.isDeleted !== 'TRUE' &&
        (c.id.toLowerCase() === codeLower || c.clientId.toLowerCase() === codeLower)
    );
    if (matched) {
      setSearch(matched.id);
      setBarcodeTarget(matched);
      onToast('SUCCESS', `Pelanggan ditemukan: ${matched.name}`);
    } else {
      setSearch(code);
      onToast('WARNING', `Tidak ada pelanggan dengan ID/barcode "${code}".`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#F3F6FC]">Pelanggan &amp; Poin Loyalitas</h2>
          <p className="text-xs text-[#9AA5B8]">Kelola anggota, saldo poin, total belanja, dan kartu barcode Code 128</p>
        </div>
        <Button size="sm" onClick={openAdd}>
          <Plus className="h-4 w-4" />
          Tambah Pelanggan
        </Button>
      </div>

      <GlassCard className="p-4 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#647085]" />
          <input
            type="search"
            placeholder="Cari nama, telepon, catatan, atau ID pelanggan..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-h-[42px] w-full rounded-lg border border-white/10 bg-[#101622] pl-9 pr-3.5 py-2 text-sm text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none"
          />
        </div>
        <Button variant="secondary" size="sm" onClick={() => setScannerOpen(true)}>
          <QrCode className="h-4 w-4 text-[#00FFAA]" />
          Scan Kartu
        </Button>
      </GlassCard>

      {filtered.length === 0 ? (
        <EmptyState
          title="Belum ada pelanggan ditemukan"
          subtitle="Tambahkan pelanggan untuk mulai melacak poin loyalitas dan riwayat belanja mereka."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((c) => (
            <GlassCard key={c.id} className="p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-[#F3F6FC] truncate">{c.name}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#9AA5B8]">
                    <span className="font-mono">{c.id}</span>
                    {c.phone && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{c.phone}</span>
                      </>
                    )}
                  </div>
                  {c.notes && <p className="mt-1 text-xs text-[#647085]">{c.notes}</p>}
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-sm font-bold text-[#00FFAA]">{formatNumber(c.points)} poin</p>
                  <p className="text-[11px] text-[#9AA5B8]">
                    {formatNumber(c.transactionCount)} trx · {formatRupiah(c.totalSpent)}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-1.5 border-t border-white/10 pt-2.5">
                <Button size="sm" variant="secondary" onClick={() => setBarcodeTarget(c)}>
                  <QrCode className="h-3.5 w-3.5 text-[#00FFAA]" />
                  Barcode
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openEdit(c)} aria-label={`Ubah ${c.name}`}>
                  <Edit3 className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDeleteTarget(c)}
                  aria-label={`Hapus ${c.name}`}
                >
                  <Trash2 className="h-4 w-4 text-[#FF4D6D]" />
                </Button>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Ubah Pelanggan' : 'Tambah Pelanggan'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Nama Pelanggan (Wajib, maks 120)"
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Input label="Nomor Telepon" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Textarea label="Catatan" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </form>
      </Modal>

      <CustomerBarcodeModal
        open={Boolean(barcodeTarget)}
        onClose={() => setBarcodeTarget(null)}
        customer={barcodeTarget}
        settings={settings}
        onPrint={(cust) => {
          const dataUrl = renderCode128DataUrl(cust.id || cust.clientId || cust.name, 90, 2);
          onPrint({ kind: 'CUSTOMER_BARCODE', customer: cust, barcodeDataUrl: dataUrl });
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Pelanggan"
        message={deleteTarget ? `Hapus pelanggan "${deleteTarget.name}"?` : ''}
        confirmLabel="Hapus"
        danger
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title="Scan Kartu Pelanggan"
        onDetected={handleScanDetected}
      />
    </div>
  );
}
