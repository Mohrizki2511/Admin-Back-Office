import React, { useState } from 'react';
import { BookOpen, Eye, EyeOff, Lock, Settings2, Store } from 'lucide-react';
import type { PosUser } from '../types/pos';
import { loginWithUsernameAndPin } from '../services/posRepository';
import { mapFirebaseError } from '../utils/errors';
import { Button, ConnectionBadge, GlassCard, Input } from '../components/ui/SharedUI';

export function LoginPage({
  isOnline,
  onLoginSuccess,
  onOpenGuide,
  onOpenFirebaseConfig,
  onToast,
}: {
  isOnline: boolean;
  onLoginSuccess: (user: PosUser) => Promise<void> | void;
  onOpenGuide: () => void;
  onOpenFirebaseConfig: () => void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!username.trim() || !/^\d{6}$/.test(pin.trim())) {
      setErrorMsg('Masukkan username dan PIN 6 digit.');
      return;
    }
    setLoading(true);
    try {
      const user = await loginWithUsernameAndPin(username, pin);
      await onLoginSuccess(user);
      onToast('SUCCESS', `Selamat datang, ${user.fullName}.`);
    } catch (err) {
      const mapped = mapFirebaseError(err);
      setErrorMsg(mapped.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F19] text-[#F3F6FC] flex flex-col justify-between p-4 sm:p-6">
      <div className="mx-auto w-full max-w-5xl flex items-center justify-between gap-4 py-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#00FFAA] text-[#051B11]">
            <Store className="h-5 w-5" />
          </div>
          <span className="text-base font-bold tracking-tight text-[#F3F6FC] whitespace-nowrap">
            KasirPro Back-Office
          </span>
        </div>
        <ConnectionBadge isOnline={isOnline} />
      </div>

      <main className="mx-auto w-full max-w-md my-auto py-8">
        <GlassCard className="p-6 sm:p-8 space-y-6" highlight>
          <div className="text-center">
            <h1 className="text-xl font-bold text-[#F3F6FC]">Masuk Admin Back-Office</h1>
            <p className="mt-1 text-xs text-[#9AA5B8]">Khusus akun admin toko</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Username Admin"
              placeholder="Contoh: admin"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="pin-input" className="text-xs font-medium text-[#9AA5B8]">
                PIN 6 Digit
              </label>
              <div className="relative">
                <input
                  id="pin-input"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="current-password"
                  placeholder="••••••"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="min-h-[42px] w-full rounded-lg border border-white/10 bg-[#101622] px-3.5 pr-10 py-2 font-mono text-sm tracking-widest text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((s) => !s)}
                  aria-label={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#9AA5B8] hover:text-[#F3F6FC] cursor-pointer"
                >
                  {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-[#FF4D6D]/35 bg-[#FF4D6D]/10 px-3.5 py-2.5 text-xs text-[#FF4D6D]"
              >
                {errorMsg}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={loading}>
              <Lock className="h-4 w-4" />
              {loading ? 'Memverifikasi...' : 'Masuk'}
            </Button>
          </form>
        </GlassCard>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <Button variant="ghost" size="sm" onClick={onOpenGuide}>
            <BookOpen className="h-4 w-4" />
            Panduan Setup Firebase &amp; Vercel
          </Button>
          <Button variant="ghost" size="sm" onClick={onOpenFirebaseConfig}>
            <Settings2 className="h-4 w-4" />
            Konfigurasi Firebase
          </Button>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-5xl py-2 text-center text-xs text-[#647085]">
        KasirPro Back-Office · Manajemen Stok, Supplier, Pelanggan &amp; Analitik Keuangan (Asia/Jakarta)
      </footer>
    </div>
  );
}
