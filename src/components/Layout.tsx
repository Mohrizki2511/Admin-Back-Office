import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  LayoutGrid,
  LogOut,
  Package,
  ReceiptText,
  RefreshCw,
  Store,
} from 'lucide-react';
import type { PosUser, StoreSettings } from '../types/pos';
import { Button, ConfirmDialog, ConnectionBadge } from './ui/SharedUI';

const NAV_ITEMS = [
  { to: '/transaksi', label: 'Transaksi', icon: ReceiptText },
  { to: '/produk', label: 'Produk', icon: Package },
  { to: '/laporan', label: 'Laporan', icon: BarChart3 },
  { to: '/lainnya', label: 'Lainnya', icon: LayoutGrid },
];

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(err: unknown): ErrorBoundaryState {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan pada tampilan aplikasi.';
    return { hasError: true, message };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0F19] text-[#F3F6FC] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-[#FF4D6D]/35 bg-[#151B26] p-6 space-y-4">
            <h1 className="text-lg font-bold text-[#FF4D6D]">Terjadi Kesalahan Aplikasi</h1>
            <p className="text-xs text-[#9AA5B8] leading-relaxed">{this.state.message}</p>
            <Button onClick={() => window.location.reload()}>Muat Ulang Halaman</Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function Layout({
  adminUser,
  settings,
  isOnline,
  isDemo,
  pendingCount,
  syncing,
  onSync,
  onOpenGuide,
  onLogout,
  children,
}: {
  adminUser: PosUser;
  settings: StoreSettings;
  isOnline: boolean;
  isDemo: boolean;
  pendingCount: number;
  syncing: boolean;
  onSync: () => Promise<void>;
  onOpenGuide: () => void;
  onLogout: () => Promise<void>;
  children: React.ReactNode;
}) {
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const location = useLocation();

  const currentTab = NAV_ITEMS.find((n) => location.pathname.startsWith(n.to)) || NAV_ITEMS[0];

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
      setLogoutOpen(false);
    }
  };

  return (
    <div className="no-print min-h-screen bg-[#0B0F19] text-[#F3F6FC] flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex md:w-[248px] md:shrink-0 md:flex-col border-r border-white/10 bg-[#101622] sticky top-0 h-screen">
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#00FFAA] text-[#051B11]">
            <Store className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#F3F6FC] truncate">{settings.storeName || 'KasirPro'}</p>
            <p className="text-[11px] text-[#9AA5B8] truncate">Back-Office Admin</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Navigasi Utama">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#00FFAA]/15 text-[#00FFAA] border border-[#00FFAA]/30 font-semibold'
                      : 'text-[#9AA5B8] hover:bg-white/5 hover:text-[#F3F6FC] border border-transparent'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 space-y-3">
          <div className="rounded-lg border border-white/10 bg-[#151B26] px-3 py-2.5">
            <p className="text-xs font-semibold text-[#F3F6FC] truncate">{adminUser.fullName}</p>
            <p className="font-mono text-[11px] text-[#9AA5B8] truncate">
              @{adminUser.username} · {adminUser.role}
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Button size="sm" variant="secondary" className="w-full justify-start" onClick={onOpenGuide}>
              <BookOpen className="h-3.5 w-3.5 text-[#00FFAA]" />
              Panduan Firebase
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="w-full justify-start text-[#FF4D6D] hover:bg-[#FF4D6D]/10 hover:text-[#FF4D6D]"
              onClick={() => setLogoutOpen(true)}
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Clean Single-Row Top Header */}
        <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0B0F19]/90 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex md:hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#00FFAA] text-[#051B11]">
                <Store className="h-4 w-4" />
              </div>
              <span className="text-sm font-bold text-[#F3F6FC] truncate">
                {currentTab.label}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <ConnectionBadge isOnline={isOnline} pendingCount={pendingCount} isDemo={isDemo} />
              <Button
                size="sm"
                variant="secondary"
                onClick={onSync}
                disabled={syncing || !isOnline}
                aria-label="Sinkronkan data"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{syncing ? 'Sinkron...' : 'Sinkron'}</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="md:hidden text-[#FF4D6D]"
                onClick={() => setLogoutOpen(true)}
                aria-label="Keluar"
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-5 pb-24 md:pb-8">
          {children}
        </main>
      </div>

      {/* Mobile 4-Tab Bottom Navigation */}
      <nav
        aria-label="Navigasi Mobile"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-[#101622]/95 backdrop-blur-md"
      >
        <div className="grid grid-cols-4 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                    isActive ? 'text-[#00FFAA] font-semibold' : 'text-[#9AA5B8]'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      <ConfirmDialog
        open={logoutOpen}
        title="Keluar dari KasirPro Back-Office"
        message={`Anda yakin ingin keluar dari akun @${adminUser.username}?`}
        confirmLabel="Keluar"
        danger
        loading={loggingOut}
        onConfirm={handleConfirmLogout}
        onCancel={() => setLogoutOpen(false)}
      />
    </div>
  );
}
