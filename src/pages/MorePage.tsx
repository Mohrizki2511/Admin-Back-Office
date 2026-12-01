import React, { useState } from 'react';
import {
  Clock,
  CloudCog,
  DatabaseBackup,
  FileSpreadsheet,
  Store,
  Truck,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  Customer,
  Expense,
  PosUser,
  Product,
  ReportType,
  Shift,
  StockLog,
  StoreSettings,
  Supplier,
  SupplierDebtPayment,
  SupplierInvoice,
  SupplierReturn,
  Transaction,
} from '../types/pos';
import type { PrintablePayload } from '../utils/printHelper';
import { ExportReportModal } from '../components/ExportReportModal';
import { CustomersSection } from '../components/more/CustomersSection';
import { ShiftsSection } from '../components/more/ShiftsSection';
import { SuppliersSection } from '../components/more/SuppliersSection';
import {
  AccountsPanel,
  FirebaseAndSyncPanel,
  StoreSettingsPanel,
} from '../components/more/SettingsAndAccountsSection';
import { Button } from '../components/ui/SharedUI';

export type MoreSubTab =
  | 'CUSTOMERS'
  | 'SUPPLIERS'
  | 'SHIFTS'
  | 'STORE'
  | 'ACCOUNTS'
  | 'FIREBASE';

const SUB_TABS: Array<{
  id: MoreSubTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'CUSTOMERS', label: 'Pelanggan & Poin', icon: Users },
  { id: 'SUPPLIERS', label: 'Supplier & Faktur', icon: Truck },
  { id: 'SHIFTS', label: 'Riwayat Shift', icon: Clock },
  { id: 'STORE', label: 'Pengaturan Toko', icon: Store },
  { id: 'ACCOUNTS', label: 'Kelola Akun & PIN', icon: UserCheck },
  { id: 'FIREBASE', label: 'Firebase & Sinkron', icon: CloudCog },
];

export function MorePage({
  adminUser,
  settings,
  isOnline,
  pendingCount,
  customers,
  suppliers,
  products,
  stockLogs,
  expenses,
  invoices,
  debtPayments = [],
  returns,
  shifts,
  transactions,
  users,
  onReload,
  onPrint,
  onOpenGuide,
  onSignedOut,
  onToast,
}: {
  adminUser: PosUser;
  settings: StoreSettings;
  isOnline: boolean;
  pendingCount: number;
  customers: Customer[];
  suppliers: Supplier[];
  products: Product[];
  stockLogs: StockLog[];
  expenses: Expense[];
  invoices: SupplierInvoice[];
  debtPayments?: SupplierDebtPayment[];
  returns: SupplierReturn[];
  shifts: Shift[];
  transactions: Transaction[];
  users: PosUser[];
  onReload: () => Promise<void>;
  onPrint: (payload: PrintablePayload) => void;
  onOpenGuide: () => void;
  onSignedOut: () => void;
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [activeSub, setActiveSub] = useState<MoreSubTab>('CUSTOMERS');
  const [exportOpen, setExportOpen] = useState(false);
  const [exportInitialType, setExportInitialType] = useState<ReportType>('KEUANGAN');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#F3F6FC]">Lainnya</h1>
          <p className="text-xs text-[#9AA5B8]">
            Pelanggan, supplier, riwayat shift, pengaturan toko, akun kasir/admin, ekspor database, &amp; konfigurasi Firebase
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setExportInitialType('KEUANGAN');
              setExportOpen(true);
            }}
          >
            <FileSpreadsheet className="h-4 w-4 text-[#00FFAA]" />
            Ekspor Laporan
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setExportInitialType('TARIK_DATABASE');
              setExportOpen(true);
            }}
          >
            <DatabaseBackup className="h-4 w-4" />
            Tarik Data Database (.xlsx)
          </Button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Submenu Lainnya"
        className="flex flex-wrap gap-2 rounded-xl border border-white/10 bg-[#151B26]/90 p-2"
      >
        {SUB_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeSub === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSub(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-[#00FFAA] text-[#051B11] font-semibold'
                  : 'text-[#9AA5B8] hover:bg-[#1C2433] hover:text-[#F3F6FC]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div>
        {activeSub === 'CUSTOMERS' && (
          <CustomersSection
            adminUser={adminUser}
            settings={settings}
            customers={customers}
            onReload={onReload}
            onPrint={onPrint}
            onToast={onToast}
          />
        )}

        {activeSub === 'SUPPLIERS' && (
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
        )}

        {activeSub === 'SHIFTS' && (
          <ShiftsSection
            adminUser={adminUser}
            settings={settings}
            shifts={shifts}
            transactions={transactions}
            onReload={onReload}
            onPrint={onPrint}
            onToast={onToast}
          />
        )}

        {activeSub === 'STORE' && (
          <StoreSettingsPanel
            adminUser={adminUser}
            settings={settings}
            onReload={onReload}
            onToast={onToast}
          />
        )}

        {activeSub === 'ACCOUNTS' && (
          <AccountsPanel
            adminUser={adminUser}
            users={users}
            onReload={onReload}
            onToast={onToast}
          />
        )}

        {activeSub === 'FIREBASE' && (
          <FirebaseAndSyncPanel
            isOnline={isOnline}
            pendingCount={pendingCount}
            onSyncComplete={onReload}
            onOpenGuide={onOpenGuide}
            onPrintTest={() => onPrint({ kind: 'TEST_PRINT' })}
            onSignedOutAfterConfigChange={onSignedOut}
            onToast={onToast}
          />
        )}
      </div>

      <ExportReportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        initialReportType={exportInitialType}
        adminUser={adminUser}
        settings={settings}
        transactions={transactions}
        products={products}
        stockLogs={stockLogs}
        expenses={expenses}
        shifts={shifts}
        invoices={invoices}
        debtPayments={debtPayments}
        returns={returns}
        onToast={onToast}
      />
    </div>
  );
}
