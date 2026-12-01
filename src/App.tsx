import React, { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import type {
  Customer,
  Expense,
  PosUser,
  Product,
  Shift,
  StockLog,
  StoreSettings,
  Supplier,
  SupplierDebtPayment,
  SupplierInvoice,
  SupplierReturn,
  ToastMessage,
  Transaction,
} from './types/pos';
import { isDemoModeActive } from './services/demoStore';
import { testConnection } from './services/firebase';
import {
  fetchCustomers,
  fetchExpenses,
  fetchProducts,
  fetchShifts,
  fetchStockLogs,
  fetchStoreSettings,
  fetchSupplierDebtPayments,
  fetchSupplierInvoices,
  fetchSupplierReturns,
  fetchSuppliers,
  fetchTransactions,
  fetchUsers,
  getCachedStoreSettings,
  getPendingWritesCount,
  logoutSession,
  restoreSession,
  synchronizePendingWrites,
} from './services/posRepository';
import { mapFirebaseError } from './utils/errors';
import { getPrintSettings, type PrintablePayload } from './utils/printHelper';
import { FirebaseGuideModal } from './components/FirebaseGuideModal';
import { ErrorBoundary, Layout } from './components/Layout';
import { PrintPreviewModal, PrintableBody } from './components/PrintPreviewModal';
import { Modal, ToastContainer } from './components/ui/SharedUI';
import { FirebaseAndSyncPanel } from './components/more/SettingsAndAccountsSection';
import { LoginPage } from './pages/LoginPage';
import { MorePage } from './pages/MorePage';
import { ProductsPage } from './pages/ProductsPage';
import { ReportsPage } from './pages/ReportsPage';
import { TransactionsPage } from './pages/TransactionsPage';

function AppShell() {
  const [adminUser, setAdminUser] = useState<PosUser | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState(() => getPendingWritesCount());
  const [loadingData, setLoadingData] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Domain state
  const [settings, setSettings] = useState<StoreSettings>(() => getCachedStoreSettings());
  const [products, setProducts] = useState<Product[]>([]);
  const [stockLogs, setStockLogs] = useState<StockLog[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [debtPayments, setDebtPayments] = useState<SupplierDebtPayment[]>([]);
  const [returns, setReturns] = useState<SupplierReturn[]>([]);
  const [users, setUsers] = useState<PosUser[]>([]);

  // Global modals & toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [guideOpen, setGuideOpen] = useState(false);
  const [loginConfigOpen, setLoginConfigOpen] = useState(false);
  const [printPayload, setPrintPayload] = useState<PrintablePayload | null>(null);
  const [printPaperWidth, setPrintPaperWidth] = useState<58 | 80>(
    () => getPrintSettings().paperWidthMm
  );

  const pushToast = useCallback(
    (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadAllData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [
        st,
        prods,
        logs,
        custs,
        trxs,
        shs,
        exps,
        sups,
        invs,
        debtPms,
        rets,
        usrs,
      ] = await Promise.all([
        fetchStoreSettings().catch(() => getCachedStoreSettings()),
        fetchProducts().catch(() => []),
        fetchStockLogs().catch(() => []),
        fetchCustomers().catch(() => []),
        fetchTransactions().catch(() => []),
        fetchShifts().catch(() => []),
        fetchExpenses().catch(() => []),
        fetchSuppliers().catch(() => []),
        fetchSupplierInvoices().catch(() => []),
        fetchSupplierDebtPayments().catch(() => []),
        fetchSupplierReturns().catch(() => []),
        fetchUsers().catch(() => []),
      ]);
      setSettings(st);
      setProducts(prods);
      setStockLogs(logs);
      setCustomers(custs);
      setTransactions(trxs);
      setShifts(shs);
      setExpenses(exps);
      setSuppliers(sups);
      setInvoices(invs);
      setDebtPayments(debtPms);
      setReturns(rets);
      setUsers(usrs);
      setPendingCount(getPendingWritesCount());
    } finally {
      setLoadingData(false);
    }
  }, []);

  // Init connection + restore session
  useEffect(() => {
    let mounted = true;
    (async () => {
      testConnection().catch(() => false);
      const user = await restoreSession().catch(() => null);
      if (!mounted) return;
      if (user) {
        setAdminUser(user);
        await loadAllData();
      }
      if (mounted) setAuthReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, [loadAllData]);

  // Listen to browser connectivity events
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      if (adminUser) {
        try {
          await synchronizePendingWrites();
          setPendingCount(getPendingWritesCount());
          await loadAllData();
          pushToast('INFO', 'Koneksi kembali online. Data telah disinkronkan.');
        } catch {
          // ignore silent sync error
        }
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      pushToast('WARNING', 'Perangkat offline. Operasi offline memakai cache Firestore lokal.');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [adminUser, loadAllData, pushToast]);

  const handleLoginSuccess = async (user: PosUser) => {
    setAdminUser(user);
    await loadAllData();
  };

  const handleLogout = async () => {
    await logoutSession();
    setAdminUser(null);
    setProducts([]);
    setStockLogs([]);
    setCustomers([]);
    setTransactions([]);
    setShifts([]);
    setExpenses([]);
    setSuppliers([]);
    setInvoices([]);
    setDebtPayments([]);
    setReturns([]);
    setUsers([]);
    pushToast('INFO', 'Anda telah keluar.');
  };

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      await synchronizePendingWrites();
      await loadAllData();
      pushToast('SUCCESS', 'Sinkronisasi dan pemuatan ulang data selesai.');
    } catch (err) {
      pushToast('ERROR', mapFirebaseError(err).message);
    } finally {
      setSyncing(false);
    }
  };

  const handleTriggerPrint = (paperWidthMm: 58 | 80) => {
    setPrintPaperWidth(paperWidthMm);
    setTimeout(() => {
      window.print();
    }, 80);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0F19] text-[#F3F6FC] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#00FFAA] border-t-transparent" />
          <p className="text-xs text-[#9AA5B8]">Memeriksa sesi KasirPro Back-Office...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {!adminUser ? (
        <LoginPage
          isOnline={isOnline}
          onLoginSuccess={handleLoginSuccess}
          onOpenGuide={() => setGuideOpen(true)}
          onOpenFirebaseConfig={() => setLoginConfigOpen(true)}
          onToast={pushToast}
        />
      ) : (
        <Layout
          adminUser={adminUser}
          settings={settings}
          isOnline={isOnline}
          isDemo={isDemoModeActive()}
          pendingCount={pendingCount}
          syncing={syncing}
          onSync={handleManualSync}
          onOpenGuide={() => setGuideOpen(true)}
          onLogout={handleLogout}
        >
          <Routes>
            <Route path="/" element={<Navigate to="/transaksi" replace />} />
            <Route
              path="/transaksi"
              element={
                <TransactionsPage
                  adminUser={adminUser}
                  settings={settings}
                  transactions={transactions}
                  loading={loadingData}
                  onReload={loadAllData}
                  onPrint={setPrintPayload}
                  onToast={pushToast}
                />
              }
            />
            <Route
              path="/produk"
              element={
                <ProductsPage
                  adminUser={adminUser}
                  settings={settings}
                  products={products}
                  stockLogs={stockLogs}
                  suppliers={suppliers}
                  invoices={invoices}
                  debtPayments={debtPayments}
                  returns={returns}
                  loading={loadingData}
                  onReload={loadAllData}
                  onPrint={setPrintPayload}
                  onToast={pushToast}
                />
              }
            />
            <Route
              path="/laporan"
              element={
                <ReportsPage
                  adminUser={adminUser}
                  settings={settings}
                  isOnline={isOnline}
                  transactions={transactions}
                  products={products}
                  stockLogs={stockLogs}
                  expenses={expenses}
                  shifts={shifts}
                  invoices={invoices}
                  debtPayments={debtPayments}
                  returns={returns}
                  loading={loadingData}
                  onReload={loadAllData}
                  onToast={pushToast}
                />
              }
            />
            <Route
              path="/lainnya"
              element={
                <MorePage
                  adminUser={adminUser}
                  settings={settings}
                  isOnline={isOnline}
                  pendingCount={pendingCount}
                  customers={customers}
                  suppliers={suppliers}
                  products={products}
                  stockLogs={stockLogs}
                  expenses={expenses}
                  invoices={invoices}
                  debtPayments={debtPayments}
                  returns={returns}
                  shifts={shifts}
                  transactions={transactions}
                  users={users}
                  onReload={loadAllData}
                  onPrint={setPrintPayload}
                  onOpenGuide={() => setGuideOpen(true)}
                  onSignedOut={() => setAdminUser(null)}
                  onToast={pushToast}
                />
              }
            />
            <Route path="*" element={<Navigate to="/transaksi" replace />} />
          </Routes>
        </Layout>
      )}

      {/* Modals & Toasts */}
      <FirebaseGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />

      <Modal
        open={loginConfigOpen}
        onClose={() => setLoginConfigOpen(false)}
        title="Konfigurasi Proyek Firebase"
        subtitle="Impor firebaseConfig / google-services.json atau isi parameter proyek secara manual"
        maxWidth="max-w-2xl"
      >
        <FirebaseAndSyncPanel
          isOnline={isOnline}
          pendingCount={pendingCount}
          onSyncComplete={loadAllData}
          onOpenGuide={() => {
            setLoginConfigOpen(false);
            setGuideOpen(true);
          }}
          onSignedOutAfterConfigChange={() => setLoginConfigOpen(false)}
          onToast={pushToast}
        />
      </Modal>

      <PrintPreviewModal
        open={Boolean(printPayload)}
        onClose={() => setPrintPayload(null)}
        payload={printPayload}
        settings={settings}
        onTriggerPrint={handleTriggerPrint}
      />

      {/* Print-only surface rendered during window.print() */}
      {printPayload && (
        <div
          className={
            printPayload.kind === 'SUPPLIER_INVOICE_A4' ||
            printPayload.kind === 'SUPPLIER_RETURN_A4'
              ? 'print-only a4-sheet font-sans'
              : `print-only font-mono ${
                  printPaperWidth === 58 ? 'thermal-58' : 'thermal-80'
                }`
          }
        >
          <PrintableBody payload={printPayload} settings={settings} />
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </ErrorBoundary>
  );
}
