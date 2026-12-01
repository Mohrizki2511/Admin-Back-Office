import React, { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type {
  DatePreset,
  Expense,
  ExportFormat,
  PosUser,
  Product,
  ReportType,
  Shift,
  StockLog,
  StoreSettings,
  SupplierDebtPayment,
  SupplierInvoice,
  SupplierReturn,
  Transaction,
} from '../types/pos';
import { fetchAllCollectionsForBackup } from '../services/posRepository';
import {
  REPORT_OPTIONS,
  buildReportDocument,
  buildReportFilename,
  exportDatabaseMultiSheetExcel,
  exportReportAsCsv,
  exportReportAsExcel,
  exportReportAsPdf,
  exportReportAsPng,
} from '../utils/exportReports';
import { getDateRangeForPreset, todayJakartaIsoDate } from '../utils/time';
import { Button, FilterChip, Input, Modal, Select } from './ui/SharedUI';

export function ExportReportModal({
  open,
  onClose,
  initialReportType = 'KEUANGAN',
  adminUser,
  settings,
  transactions,
  products,
  stockLogs,
  expenses,
  shifts,
  invoices,
  debtPayments = [],
  returns,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  initialReportType?: ReportType;
  adminUser: PosUser;
  settings: StoreSettings;
  transactions: Transaction[];
  products: Product[];
  stockLogs: StockLog[];
  expenses: Expense[];
  shifts: Shift[];
  invoices: SupplierInvoice[];
  debtPayments?: SupplierDebtPayment[];
  returns: SupplierReturn[];
  onToast: (type: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO', message: string) => void;
}) {
  const [reportType, setReportType] = useState<ReportType>(initialReportType);
  const [preset, setPreset] = useState<DatePreset>('MONTH');
  const [customFrom, setCustomFrom] = useState(todayJakartaIsoDate());
  const [customTo, setCustomTo] = useState(todayJakartaIsoDate());
  const [format, setFormat] = useState<ExportFormat>('XLSX');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (open) {
      setReportType(initialReportType);
    }
  }, [open, initialReportType]);

  const selectedMeta = REPORT_OPTIONS.find((o) => o.type === reportType) ?? REPORT_OPTIONS[0];
  const effectiveFormat: ExportFormat = selectedMeta.excelOnly ? 'XLSX' : format;
  const range = useMemo(
    () => getDateRangeForPreset(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  const builtDoc = useMemo(() => {
    if (reportType === 'TARIK_DATABASE') return null;
    return buildReportDocument({
      type: reportType,
      range,
      settings,
      transactions,
      products,
      stockLogs,
      expenses,
      shifts,
      invoices,
      debtPayments,
      returns,
    });
  }, [
    reportType,
    range,
    settings,
    transactions,
    products,
    stockLogs,
    expenses,
    shifts,
    invoices,
    debtPayments,
    returns,
  ]);

  const handleExport = async () => {
    setExporting(true);
    try {
      if (reportType === 'TARIK_DATABASE') {
        const collections = await fetchAllCollectionsForBackup(adminUser);
        const fileBase = buildReportFilename('Database_KasirPro');
        await exportDatabaseMultiSheetExcel(collections, fileBase);
        onToast('SUCCESS', 'Ekspor multi-sheet 13 koleksi database selesai.');
        onClose();
        return;
      }

      if (!builtDoc) return;
      const fileBase = buildReportFilename(builtDoc.fileNamePrefix);

      if (effectiveFormat === 'XLSX') {
        await exportReportAsExcel(builtDoc, fileBase);
      } else if (effectiveFormat === 'PDF') {
        exportReportAsPdf(builtDoc, fileBase);
      } else if (effectiveFormat === 'CSV') {
        exportReportAsCsv(builtDoc, fileBase);
      } else if (effectiveFormat === 'PNG') {
        await exportReportAsPng(builtDoc, fileBase);
      }
      onToast('SUCCESS', `Laporan "${builtDoc.title}" berhasil diekspor (${effectiveFormat}).`);
      onClose();
    } catch (err) {
      onToast('ERROR', err instanceof Error ? err.message : 'Gagal mengekspor laporan.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ekspor Laporan"
      subtitle="15 jenis laporan siap ekspor ke Excel (.xlsx), PDF, CSV, atau PNG"
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <Select
            label="Jenis Laporan"
            value={reportType}
            onChange={(e) => setReportType(e.target.value as ReportType)}
          >
            {REPORT_OPTIONS.map((opt) => (
              <option key={opt.type} value={opt.type}>
                {opt.label}
              </option>
            ))}
          </Select>
          <p className="text-[11px] text-[#9AA5B8]">{selectedMeta.subtitle}</p>
        </div>

        {selectedMeta.needsDateRange && (
          <div className="space-y-2">
            <span className="text-xs font-medium text-[#9AA5B8]">Rentang Tanggal</span>
            <div className="flex flex-wrap gap-2">
              <FilterChip active={preset === 'TODAY'} onClick={() => setPreset('TODAY')}>
                Hari Ini
              </FilterChip>
              <FilterChip active={preset === '7DAYS'} onClick={() => setPreset('7DAYS')}>
                7 Hari Terakhir
              </FilterChip>
              <FilterChip active={preset === 'MONTH'} onClick={() => setPreset('MONTH')}>
                Bulan Ini
              </FilterChip>
              <FilterChip active={preset === 'ALL'} onClick={() => setPreset('ALL')}>
                Semua
              </FilterChip>
              <FilterChip active={preset === 'CUSTOM'} onClick={() => setPreset('CUSTOM')}>
                Custom
              </FilterChip>
            </div>
            {preset === 'CUSTOM' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <Input
                  label="Dari Tanggal"
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                />
                <Input
                  label="Sampai Tanggal"
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                />
              </div>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <span className="text-xs font-medium text-[#9AA5B8]">Format File</span>
          {selectedMeta.excelOnly ? (
            <p className="text-xs text-[#38BDF8]">
              Laporan Tarik Data Database hanya mendukung format Excel Multi-Sheet (.xlsx) — 13 sheet koleksi database.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {(['XLSX', 'PDF', 'CSV', 'PNG'] as ExportFormat[]).map((fmt) => (
                <FilterChip key={fmt} active={effectiveFormat === fmt} onClick={() => setFormat(fmt)}>
                  {fmt === 'XLSX' ? 'Excel (.xlsx)' : fmt}
                </FilterChip>
              ))}
            </div>
          )}
        </div>

        {/* Visual preview matching Android white document layout */}
        {builtDoc && (
          <div className="rounded-xl border border-white/10 bg-[#0B0F19] p-2.5 max-h-72 overflow-auto">
            <div className="rounded-lg border border-[#CBD5E1] bg-white p-4 text-[#1E293B] space-y-4">
              <div className="border-b border-[#CBD5E1] pb-2.5">
                <h3 className="text-sm font-bold text-[#065F46]">{builtDoc.title}</h3>
                <p className="mt-0.5 text-[11px] text-[#475569]">
                  {builtDoc.storeName} &nbsp;|&nbsp; Periode: {builtDoc.periodLabel} &nbsp;|&nbsp; Dicetak:{' '}
                  <span className="font-mono">{builtDoc.generatedAt}</span>
                </p>
              </div>

              {builtDoc.summaryRows.length > 0 && (
                <div className="rounded-lg border border-[#CBD5E1] bg-[#F1F5F9] px-3 py-2 space-y-1 text-xs">
                  {builtDoc.summaryRows.map((pair, idx) => (
                    <div
                      key={`${pair.label}_${idx}`}
                      className="flex items-center justify-between gap-4 py-0.5"
                    >
                      <span className="text-[#1E293B]">{pair.label}</span>
                      <span className="font-mono font-semibold text-[#0F172A] text-right">
                        {pair.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {builtDoc.sections.map((section, idx) => (
                <div key={idx} className="space-y-1.5">
                  {section.title.trim() && (
                    <h4 className="text-xs font-bold text-[#0F172A]">{section.title}</h4>
                  )}
                  {section.headers.length > 0 && (
                    <div className="overflow-x-auto rounded border border-[#CBD5E1]">
                      <table className="w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-[#065F46] text-white">
                            {section.headers.map((h, hIdx) => {
                              const isRight = section.rightAlignedCols.includes(hIdx);
                              return (
                                <th
                                  key={hIdx}
                                  className={`py-1.5 px-2 font-bold whitespace-nowrap ${
                                    isRight ? 'text-right' : 'text-left'
                                  }`}
                                >
                                  {h}
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody>
                          {section.rows.slice(0, 25).map((row, rIdx) => {
                            const isBoldRow = row.some((c) => c.isBold);
                            return (
                              <tr
                                key={rIdx}
                                className={`border-b border-[#CBD5E1] ${
                                  isBoldRow
                                    ? 'bg-[#ECFDF5] font-bold text-[#0F172A]'
                                    : rIdx % 2 === 1
                                      ? 'bg-[#F8FAFC]'
                                      : 'bg-white'
                                }`}
                              >
                                {section.headers.map((_, cIdx) => {
                                  const cell = row[cIdx];
                                  const isRight = section.rightAlignedCols.includes(cIdx);
                                  return (
                                    <td
                                      key={cIdx}
                                      className={`py-1.5 px-2 ${
                                        isRight ? 'text-right font-mono whitespace-nowrap' : ''
                                      }`}
                                    >
                                      {cell?.text ?? ''}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                          {section.rows.length > 25 && (
                            <tr className="bg-[#F8FAFC]">
                              <td
                                colSpan={section.headers.length}
                                className="py-1.5 px-2 text-[#475569] italic"
                              >
                                ... dan {section.rows.length - 25} baris lainnya akan disertakan di file ekspor.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={exporting}>
            Tutup
          </Button>
          <Button onClick={handleExport} disabled={exporting}>
            <Download className="h-4 w-4" />
            {exporting ? 'Membuat File...' : 'Buat & Unduh'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
