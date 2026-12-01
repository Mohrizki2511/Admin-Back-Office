import React, { useState } from 'react';
import {
  BookOpen,
  Edit3,
  KeyRound,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import type { PosUser, StoreSettings, UserRole } from '../../types/pos';
import {
  clearCustomFirebaseConfig,
  getActiveFirebaseConfig,
  parseFirebaseConfigInput,
  saveCustomFirebaseConfig,
} from '../../services/firebaseConfig';
import { resetFirebaseServicesCache } from '../../services/firebase';
import {
  changeOwnPin,
  createUserAccount,
  logoutSession,
  saveStoreSettings,
  softDeleteUserAccount,
  synchronizePendingWrites,
  updateUserAccount,
} from '../../services/posRepository';
import { mapFirebaseError } from '../../utils/errors';
import { getPrintSettings, savePrintSettings, type PrintablePayload } from '../../utils/printHelper';
import {
  Button,
  ConfirmDialog,
  FilterChip,
  GlassCard,
  Input,
  Modal,
  Select,
  StatusText,
  Textarea,
} from '../ui/SharedUI';

export function StoreSettingsPanel({
  adminUser,
  settings,
  onReload,
  onToast,
}: {
  adminUser: PosUser;
  settings: StoreSettings;
  onReload: () => Promise<void>;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [storeName, setStoreName] = useState(settings.storeName);
  const [storeAddress, setStoreAddress] = useState(settings.storeAddress);
  const [storePhone, setStorePhone] = useState(settings.storePhone);
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter);
  const [taxPercent, setTaxPercent] = useState(String(settings.taxPercent));
  const [pointsPerAmount, setPointsPerAmount] = useState(String(settings.pointsPerAmount));
  const [redeemPointValue, setRedeemPointValue] = useState(String(settings.redeemPointValue));
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveStoreSettings(adminUser, {
        id: settings.id || 'SET-DEFAULT',
        storeName,
        storeAddress,
        storePhone,
        receiptFooter,
        taxPercent: Number(taxPercent),
        pointsPerAmount: Number(pointsPerAmount),
        redeemPointValue: Number(redeemPointValue),
      });
      await onReload();
      onToast('SUCCESS', 'Pengaturan toko disimpan ke Firestore & cache lokal.');
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassCard className="p-5 space-y-4">
      <div>
        <h2 className="text-lg font-bold text-[#F3F6FC]">Pengaturan Toko</h2>
        <p className="text-xs text-[#9AA5B8]">
          Identitas struk, pajak PPN (%), dan aturan poin loyalitas (store_settings/SET-DEFAULT)
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        <Input
          label="Nama Toko (Wajib, maks 120)"
          maxLength={120}
          value={storeName}
          onChange={(e) => setStoreName(e.target.value)}
          required
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Nomor Telepon Toko"
            value={storePhone}
            onChange={(e) => setStorePhone(e.target.value)}
          />
          <Input
            label="Pajak Persen (0–100%)"
            type="number"
            min={0}
            max={100}
            step="any"
            value={taxPercent}
            onChange={(e) => setTaxPercent(e.target.value)}
          />
        </div>
        <Textarea
          label="Alamat Toko"
          rows={2}
          value={storeAddress}
          onChange={(e) => setStoreAddress(e.target.value)}
        />
        <Input
          label="Footer Struk"
          value={receiptFooter}
          onChange={(e) => setReceiptFooter(e.target.value)}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Poin per Nominal Belanja (Rp, 0 = Nonaktif)"
            type="number"
            min={0}
            value={pointsPerAmount}
            onChange={(e) => setPointsPerAmount(e.target.value)}
          />
          <Input
            label="Nilai Tukar 1 Poin (Rp, min 1)"
            type="number"
            min={1}
            value={redeemPointValue}
            onChange={(e) => setRedeemPointValue(e.target.value)}
          />
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={saving}>
            <Save className="h-4 w-4" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </Button>
        </div>
      </form>
    </GlassCard>
  );
}

export function AccountsPanel({
  adminUser,
  users,
  onReload,
  onToast,
}: {
  adminUser: PosUser;
  users: PosUser[];
  onReload: () => Promise<void>;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  // Add/Edit user
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PosUser | null>(null);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [pin, setPin] = useState('');
  const [role, setRole] = useState<UserRole>('kasir');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PosUser | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Change own PIN
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [changingPin, setChangingPin] = useState(false);

  const openAdd = () => {
    setEditing(null);
    setUsername('');
    setFullName('');
    setPin('');
    setRole('kasir');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (u: PosUser) => {
    setEditing(u);
    setUsername(u.username);
    setFullName(u.fullName);
    setPin('');
    setRole(u.role);
    setIsActive(u.isActive === 'TRUE');
    setModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await updateUserAccount(adminUser, editing, { fullName, role, isActive });
        onToast('SUCCESS', `Akun "${editing.username}" diperbarui.`);
      } else {
        await createUserAccount(adminUser, { username, fullName, pin, role, isActive });
        onToast('SUCCESS', `Akun "${username}" berhasil dibuat tanpa keluar dari sesi Anda.`);
      }
      await onReload();
      setModalOpen(false);
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await softDeleteUserAccount(adminUser, deleteTarget);
      await onReload();
      setDeleteTarget(null);
      onToast('SUCCESS', `Akun "${deleteTarget.username}" dihapus.`);
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setDeleting(false);
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingPin(true);
    try {
      await changeOwnPin(adminUser, oldPin, newPin, confirmPin);
      setPinModalOpen(false);
      setOldPin('');
      setNewPin('');
      setConfirmPin('');
      onToast('SUCCESS', 'PIN Anda berhasil diperbarui.');
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setChangingPin(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-[#F3F6FC]">Kelola Akun &amp; Ganti PIN</h2>
          <p className="text-xs text-[#9AA5B8]">
            Buat akun admin/kasir untuk aplikasi kasir &amp; back-office. Akun baru dibuat melalui instance sekunder.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setPinModalOpen(true)}>
            <KeyRound className="h-4 w-4 text-[#00FFAA]" />
            Ganti PIN Saya
          </Button>
          <Button size="sm" onClick={openAdd}>
            <UserPlus className="h-4 w-4" />
            Tambah Akun
          </Button>
        </div>
      </div>

      <div className="space-y-2.5">
        {users.map((u) => {
          const isSelf = u.id === adminUser.id;
          return (
            <GlassCard key={u.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[#F3F6FC]">{u.fullName}</span>
                  <span className="font-mono text-xs text-[#9AA5B8]">@{u.username}</span>
                  {isSelf && <StatusText tone="info">(Anda)</StatusText>}
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs">
                  <StatusText tone={u.role === 'admin' ? 'info' : 'muted'}>
                    Role: {u.role}
                  </StatusText>
                  <span className="text-[#647085]">·</span>
                  <StatusText tone={u.isActive === 'TRUE' ? 'success' : 'danger'}>
                    {u.isActive === 'TRUE' ? 'Aktif' : 'Nonaktif'}
                  </StatusText>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => openEdit(u)} aria-label={`Ubah ${u.username}`}>
                  <Edit3 className="h-4 w-4" />
                </Button>
                {!isSelf && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDeleteTarget(u)}
                    aria-label={`Hapus ${u.username}`}
                  >
                    <Trash2 className="h-4 w-4 text-[#FF4D6D]" />
                  </Button>
                )}
              </div>
            </GlassCard>
          );
        })}
      </div>

      <p className="text-xs text-[#647085]">
        Catatan: Perubahan PIN akun lain tidak didukung langsung dari aplikasi (batasan Firebase Spark). Gunakan menu &quot;Ganti PIN Saya&quot; pada akun terkait atau Firebase Console.
      </p>

      {/* Modal Tambah/Ubah Akun */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Ubah Akun @${editing.username}` : 'Tambah Akun Baru'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          {!editing && (
            <Input
              label="Username (3–50 karakter, huruf/angka/./_/-)"
              placeholder="Contoh: kasir3"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          )}
          <Input
            label="Nama Lengkap (Wajib, maks 100)"
            maxLength={100}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          {!editing ? (
            <Input
              label="PIN Awal (Wajib 6 digit angka)"
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
            />
          ) : (
            <p className="rounded-lg border border-white/10 bg-[#151B26] p-3 text-xs text-[#9AA5B8]">
              Perubahan PIN akun lain tidak didukung langsung dari aplikasi. Gunakan menu &apos;Ganti PIN Saya&apos; pada akun terkait atau Firebase Console.
            </p>
          )}
          <Select
            label="Role Akun"
            value={role}
            disabled={editing?.id === adminUser.id}
            onChange={(e) => setRole(e.target.value as UserRole)}
          >
            <option value="kasir">kasir</option>
            <option value="admin">admin</option>
          </Select>

          <label className="flex items-center gap-2 text-xs text-[#F3F6FC] cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              disabled={editing?.id === adminUser.id}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-[#00FFAA]"
            />
            Akun Aktif
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Akun'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Ganti PIN Saya */}
      <Modal
        open={pinModalOpen}
        onClose={() => setPinModalOpen(false)}
        title="Ganti PIN Saya"
        subtitle={`Akun @${adminUser.username} · Memerlukan koneksi internet`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleChangePin} className="space-y-4">
          <Input
            label="PIN Lama (6 digit)"
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={oldPin}
            onChange={(e) => setOldPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
          />
          <Input
            label="PIN Baru (6 digit)"
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={newPin}
            onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
          />
          <Input
            label="Konfirmasi PIN Baru"
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={confirmPin}
            onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPinModalOpen(false)} disabled={changingPin}>
              Batal
            </Button>
            <Button type="submit" disabled={changingPin}>
              {changingPin ? 'Memperbarui...' : 'Perbarui PIN'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Akun"
        message={deleteTarget ? `Nonaktifkan & hapus akun "@${deleteTarget.username}"?` : ''}
        confirmLabel="Hapus Akun"
        danger
        loading={deleting}
        onConfirm={handleDeleteUser}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

export function FirebaseAndSyncPanel({
  isOnline,
  pendingCount,
  onSyncComplete,
  onOpenGuide,
  onPrintTest,
  onSignedOutAfterConfigChange,
  onToast,
}: {
  isOnline: boolean;
  pendingCount: number;
  onSyncComplete: () => Promise<void>;
  onOpenGuide: () => void;
  onPrintTest?: () => void;
  onSignedOutAfterConfigChange?: () => void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const active = getActiveFirebaseConfig();
  const [paperWidth, setPaperWidth] = useState<58 | 80>(getPrintSettings().paperWidthMm);
  const [syncing, setSyncing] = useState(false);

  const [apiKey, setApiKey] = useState(active.config.apiKey);
  const [authDomain, setAuthDomain] = useState(active.config.authDomain);
  const [projectId, setProjectId] = useState(active.config.projectId);
  const [storageBucket, setStorageBucket] = useState(active.config.storageBucket);
  const [messagingSenderId, setMessagingSenderId] = useState(active.config.messagingSenderId);
  const [appId, setAppId] = useState(active.config.appId);
  const [firestoreDatabaseId, setFirestoreDatabaseId] = useState(active.config.firestoreDatabaseId || '');
  const [importJson, setImportJson] = useState('');

  const handleSync = async () => {
    setSyncing(true);
    try {
      await synchronizePendingWrites();
      await onSyncComplete();
      onToast('SUCCESS', 'Sinkronisasi server dan pemuatan ulang data selesai.');
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setSyncing(false);
    }
  };

  const applyParsedConfig = async (cfg: ReturnType<typeof parseFirebaseConfigInput>['config'], warning?: string) => {
    saveCustomFirebaseConfig(cfg);
    resetFirebaseServicesCache();
    await logoutSession();
    if (warning) onToast('WARNING', warning);
    onToast('SUCCESS', `Konfigurasi proyek "${cfg.projectId}" diterapkan. Silakan login ulang.`);
    onSignedOutAfterConfigChange?.();
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await applyParsedConfig({
        apiKey,
        authDomain,
        projectId,
        storageBucket,
        messagingSenderId,
        appId,
        firestoreDatabaseId: firestoreDatabaseId.trim() || undefined,
      });
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    }
  };

  const handleImportJson = async () => {
    try {
      const { config, warning } = parseFirebaseConfigInput(importJson);
      setApiKey(config.apiKey);
      setAuthDomain(config.authDomain);
      setProjectId(config.projectId);
      setStorageBucket(config.storageBucket);
      setMessagingSenderId(config.messagingSenderId);
      setAppId(config.appId);
      setFirestoreDatabaseId(config.firestoreDatabaseId || '');
      await applyParsedConfig(config, warning);
    } catch (err) {
      onToast('ERROR', mapFirebaseError(err).message);
    }
  };

  const handleResetDefault = async () => {
    clearCustomFirebaseConfig();
    resetFirebaseServicesCache();
    await logoutSession();
    onToast('INFO', 'Konfigurasi Firebase dikembalikan ke bawaan.');
    onSignedOutAfterConfigChange?.();
  };

  return (
    <div className="space-y-4">
      {/* Sinkronisasi & Cetak */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <GlassCard className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#F3F6FC]">Sinkronisasi &amp; Mode Offline</h3>
            <StatusText tone={isOnline ? 'success' : 'warning'}>
              {isOnline ? 'Online' : 'Offline'} · {pendingCount} pending
            </StatusText>
          </div>
          <p className="text-xs text-[#9AA5B8]">
            Operasi produk, pelanggan, pengeluaran, dan penyesuaian stok tetap berjalan lewat cache Firestore saat offline. VOID, faktur, dan retur wajib online.
          </p>
          <Button size="sm" onClick={handleSync} disabled={syncing || !isOnline}>
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
          </Button>
        </GlassCard>

        {onPrintTest && (
          <GlassCard className="p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[#F3F6FC]">Pengaturan Cetak Browser</h3>
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#9AA5B8]">Lebar Kertas Thermal</span>
              <div className="flex gap-2">
                <FilterChip
                  active={paperWidth === 58}
                  onClick={() => {
                    setPaperWidth(58);
                    savePrintSettings({ paperWidthMm: 58 });
                  }}
                >
                  58 mm
                </FilterChip>
                <FilterChip
                  active={paperWidth === 80}
                  onClick={() => {
                    setPaperWidth(80);
                    savePrintSettings({ paperWidthMm: 80 });
                  }}
                >
                  80 mm
                </FilterChip>
              </div>
            </div>
            <Button size="sm" variant="secondary" onClick={onPrintTest}>
              <Printer className="h-4 w-4" />
              Cetak Uji Halaman
            </Button>
          </GlassCard>
        )}
      </div>

      {/* Konfigurasi Firebase Dinamis (P6.14) */}
      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#F3F6FC]">Konfigurasi Firebase Proyek</h3>
            <p className="text-xs text-[#9AA5B8]">
              Aktif: <span className="font-mono text-[#00FFAA]">{active.config.projectId}</span> ({active.sourceLabel})
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={onOpenGuide}>
              <BookOpen className="h-4 w-4 text-[#00FFAA]" />
              Panduan 8 Langkah &amp; Vercel
            </Button>
            {active.isCustom && (
              <Button size="sm" variant="danger" onClick={handleResetDefault}>
                <RotateCcw className="h-4 w-4" />
                Kembali ke Bawaan
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-white/10 bg-[#101622] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#9AA5B8]">
              Impor Konfigurasi (Tempel JSON/JS <span className="font-mono">firebaseConfig</span> atau <span className="font-mono">google-services.json</span>)
            </span>
            <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#1C2433] px-3 py-1.5 text-xs font-medium text-[#F3F6FC] hover:bg-[#253044] cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              Pilih File JSON
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const text = await file.text();
                  setImportJson(text);
                }}
              />
            </label>
          </div>
          <Textarea
            label="Isi Konfigurasi (JSON atau cuplikan const firebaseConfig = {...})"
            rows={4}
            placeholder='{ "apiKey": "...", "projectId": "...", "appId": "..." } atau const firebaseConfig = { ... };'
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
          />
          <div className="flex justify-end">
            <Button size="sm" variant="secondary" onClick={handleImportJson} disabled={!importJson.trim()}>
              Terapkan JSON
            </Button>
          </div>
        </div>

        <form onSubmit={handleSaveManual} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="apiKey" value={apiKey} onChange={(e) => setApiKey(e.target.value)} required />
            <Input label="projectId" value={projectId} onChange={(e) => setProjectId(e.target.value)} required />
            <Input label="authDomain" value={authDomain} onChange={(e) => setAuthDomain(e.target.value)} />
            <Input label="appId" value={appId} onChange={(e) => setAppId(e.target.value)} required />
            <Input label="storageBucket" value={storageBucket} onChange={(e) => setStorageBucket(e.target.value)} />
            <Input
              label="messagingSenderId"
              value={messagingSenderId}
              onChange={(e) => setMessagingSenderId(e.target.value)}
            />
          </div>
          <Input
            label="firestoreDatabaseId (Kosongkan jika memakai database default)"
            value={firestoreDatabaseId}
            onChange={(e) => setFirestoreDatabaseId(e.target.value)}
          />
          <div className="flex justify-end">
            <Button type="submit">
              <Save className="h-4 w-4" />
              Simpan Konfigurasi Manual
            </Button>
          </div>
        </form>
      </GlassCard>
    </div>
  );
}
