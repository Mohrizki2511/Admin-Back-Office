import { toPng } from 'html-to-image';
import jsPDF from 'jspdf';
import type { StoreSettings, SupplierInvoice, SupplierReturn } from '../types/pos';
import { formatRupiah } from './currency';
import { formatDateDisplay, formatDateTimeDisplay, nowJakartaTimestamp } from './time';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function shareOrDownloadElementImage(
  element: HTMLElement,
  filename: string,
  shareTitle: string
): Promise<'SHARED' | 'DOWNLOADED'> {
  const dataUrl = await toPng(element, {
    backgroundColor: '#FFFFFF',
    pixelRatio: 2,
  });
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return shareOrDownloadBlob(blob, filename, shareTitle, 'image/png');
}

export async function shareOrDownloadBlob(
  blob: Blob,
  filename: string,
  shareTitle: string,
  mimeType: string
): Promise<'SHARED' | 'DOWNLOADED'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: mimeType });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: shareTitle,
          files: [file],
        });
        return 'SHARED';
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
    }
  }
  triggerDownload(blob, filename);
  return 'DOWNLOADED';
}

// ============================================================================
// A4 PDF HELPERS (MATCHING ANDROID ReceiptPrinter.kt 1:1)
// ============================================================================

const RGB = {
  emeraldDark: [6, 95, 70] as const,
  redDark: [185, 28, 28] as const,
  slateDark: [15, 23, 42] as const,
  slateText: [30, 41, 59] as const,
  slateMuted: [71, 85, 105] as const,
  slateFooter: [100, 116, 139] as const,
  borderLight: [203, 213, 225] as const,
  signLine: [51, 65, 85] as const,
  rowAltBg: [248, 250, 252] as const,
  totalEmeraldBg: [236, 253, 245] as const,
  totalRedBg: [254, 242, 242] as const,
  noteBg: [255, 251, 235] as const,
  white: [255, 255, 255] as const,
};

function drawRight(
  pdf: jsPDF,
  text: string,
  rightX: number,
  baselineY: number
): void {
  pdf.text(text, rightX, baselineY, { align: 'right' });
}

function drawCenter(
  pdf: jsPDF,
  text: string,
  centerX: number,
  baselineY: number
): void {
  pdf.text(text, centerX, baselineY, { align: 'center' });
}

export async function exportSupplierInvoiceA4Pdf(params: {
  invoice: SupplierInvoice;
  settings: StoreSettings;
  supplierPhone?: string;
  supplierAddress?: string;
}): Promise<'SHARED' | 'DOWNLOADED'> {
  const { invoice, settings, supplierPhone, supplierAddress } = params;

  const pageWidth = 595;
  const pageHeight = 842;
  const marginX = 36;
  const topY = 36;
  const bottomLimit = pageHeight - 44;
  const contentWidth = pageWidth - marginX * 2; // 523

  const colWidths = [26, 68, 169, 44, 46, 82, 88]; // sum = 523
  const colLefts: number[] = [];
  let accX = marginX;
  for (const w of colWidths) {
    colLefts.push(accX);
    accX += w;
  }

  const storeName = settings.storeName?.trim() || 'KasirPro POS';
  const printedAt = formatDateTimeDisplay(nowJakartaTimestamp());
  const invoiceNoDisplay = invoice.invoiceNumber?.trim() || invoice.id;
  const invoiceDateDisplay = formatDateDisplay(invoice.invoiceDate || invoice.createdAt);
  const expenseInfo =
    invoice.recordAsExpense === 'TRUE'
      ? `Tercatat Biaya (${invoice.expenseId || '-'})`
      : 'Arsip Pembelian';

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  let pageNum = 1;
  let y = topY;

  const drawFooter = (num: number) => {
    pdf.setDrawColor(...RGB.borderLight);
    pdf.setLineWidth(0.8);
    pdf.line(marginX, pageHeight - 32, pageWidth - marginX, pageHeight - 32);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...RGB.slateFooter);
    pdf.text(`${storeName} • Bukti Penerimaan Barang Sah`, marginX, pageHeight - 18);
    drawRight(pdf, `Hal. ${num} • Dicetak: ${printedAt}`, pageWidth - marginX, pageHeight - 18);
  };

  const drawTableHeader = () => {
    const rowH = 22;
    pdf.setFillColor(...RGB.emeraldDark);
    pdf.rect(marginX, y, contentWidth, rowH, 'F');
    const headers = ['No', 'SKU', 'Nama Barang', 'Qty', 'Satuan', 'HPP Satuan', 'Subtotal'];
    const baseY = y + 14.5;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.8);
    pdf.setTextColor(...RGB.white);
    headers.forEach((h, i) => {
      const left = colLefts[i];
      const w = colWidths[i];
      if (i === 0 || i === 4) {
        drawCenter(pdf, h, left + w / 2, baseY);
      } else if (i === 3 || i === 5 || i === 6) {
        drawRight(pdf, h, left + w - 5, baseY);
      } else {
        pdf.text(h, left + 5, baseY);
      }
    });
    y += rowH;
  };

  const startNewPage = (repeatHeader: boolean) => {
    drawFooter(pageNum);
    pdf.addPage();
    pageNum += 1;
    y = topY;
    if (repeatHeader) {
      drawTableHeader();
    }
  };

  const ensureSpace = (neededHeight: number, repeatTableHeader = false) => {
    if (y + neededHeight > bottomLimit) {
      startNewPage(repeatTableHeader);
    }
  };

  // Header left: store details
  let leftHeaderY = y + 13;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.setTextColor(...RGB.emeraldDark);
  pdf.text(storeName, marginX, leftHeaderY);
  leftHeaderY += 13;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.slateMuted);
  if (settings.storeAddress?.trim()) {
    const addrLines = pdf.splitTextToSize(settings.storeAddress.trim(), 240) as string[];
    pdf.text(addrLines, marginX, leftHeaderY);
    leftHeaderY += addrLines.length * 11.5 + 2;
  }
  if (settings.storePhone?.trim()) {
    pdf.text(`Telp: ${settings.storePhone.trim()}`, marginX, leftHeaderY);
    leftHeaderY += 12;
  }

  // Header right: document title
  let rightHeaderY = y + 12;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(...RGB.slateDark);
  drawRight(pdf, 'LAPORAN DETAIL FAKTUR PEMBELIAN', pageWidth - marginX, rightHeaderY);
  rightHeaderY += 13;
  pdf.setFontSize(9.5);
  pdf.setTextColor(...RGB.emeraldDark);
  drawRight(pdf, 'Bukti Penerimaan Barang Supplier', pageWidth - marginX, rightHeaderY);
  rightHeaderY += 13;
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.slateDark);
  drawRight(pdf, `No. Faktur: ${invoiceNoDisplay}`, pageWidth - marginX, rightHeaderY);
  rightHeaderY += 10;

  y = Math.max(leftHeaderY, rightHeaderY) + 4;
  pdf.setDrawColor(...RGB.emeraldDark);
  pdf.setLineWidth(1.6);
  pdf.line(marginX, y, pageWidth - marginX, y);
  y += 14;

  // Meta boxes side by side
  const boxGap = 12;
  const boxWidth = (contentWidth - boxGap) / 2;
  const leftBoxX = marginX;
  const rightBoxX = marginX + boxWidth + boxGap;

  const supAddr = supplierAddress?.trim() || '-';
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  const addrWrapped = pdf.splitTextToSize(supAddr, Math.max(80, boxWidth - 78)) as string[];
  const addrHeight = addrWrapped.length * 11;
  const leftBoxNeed = 54 + addrHeight + 10;
  const metaBoxH = Math.max(82, leftBoxNeed);

  pdf.setFillColor(...RGB.rowAltBg);
  pdf.setDrawColor(...RGB.borderLight);
  pdf.setLineWidth(0.8);
  pdf.roundedRect(leftBoxX, y, boxWidth, metaBoxH, 5, 5, 'FD');
  pdf.roundedRect(rightBoxX, y, boxWidth, metaBoxH, 5, 5, 'FD');

  // Left box content
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.emeraldDark);
  pdf.text('INFORMASI SUPPLIER', leftBoxX + 10, y + 15);
  pdf.setDrawColor(...RGB.borderLight);
  pdf.line(leftBoxX + 10, y + 19, leftBoxX + boxWidth - 10, y + 19);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Nama', leftBoxX + 10, y + 32);
  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(...RGB.slateDark);
  drawRight(pdf, invoice.supplierName?.trim() || invoice.supplierId || '-', leftBoxX + boxWidth - 10, y + 32);

  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Telepon', leftBoxX + 10, y + 46);
  pdf.setTextColor(...RGB.slateText);
  drawRight(pdf, supplierPhone?.trim() || '-', leftBoxX + boxWidth - 10, y + 46);

  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Alamat', leftBoxX + 10, y + 60);
  pdf.setTextColor(...RGB.slateText);
  pdf.text(addrWrapped, leftBoxX + 65, y + 60);

  // Right box content
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.emeraldDark);
  pdf.text('INFORMASI FAKTUR', rightBoxX + 10, y + 15);
  pdf.line(rightBoxX + 10, y + 19, rightBoxX + boxWidth - 10, y + 19);

  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('ID Sistem', rightBoxX + 10, y + 32);
  pdf.setFont('courier', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...RGB.slateDark);
  drawRight(pdf, invoice.id, rightBoxX + boxWidth - 10, y + 32);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Tgl Faktur', rightBoxX + 10, y + 46);
  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(...RGB.slateDark);
  drawRight(pdf, invoiceDateDisplay, rightBoxX + boxWidth - 10, y + 46);

  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Penerima', rightBoxX + 10, y + 60);
  pdf.setTextColor(...RGB.slateText);
  drawRight(pdf, invoice.createdBy?.trim() || '-', rightBoxX + boxWidth - 10, y + 60);

  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Biaya', rightBoxX + 10, y + 74);
  pdf.setTextColor(...RGB.slateText);
  drawRight(pdf, expenseInfo, rightBoxX + boxWidth - 10, y + 74);

  y += metaBoxH + 14;

  // Items Table
  drawTableHeader();
  invoice.items.forEach((item, idx) => {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    const nameLines = pdf.splitTextToSize(item.productName || '-', Math.max(60, colWidths[2] - 10)) as string[];

    pdf.setFont('courier', 'normal');
    pdf.setFontSize(8.5);
    const skuText = item.sku?.trim() || '-';
    const skuLines = pdf.splitTextToSize(skuText, Math.max(36, colWidths[1] - 8)) as string[];

    const lineCount = Math.max(nameLines.length, skuLines.length);
    const rowH = Math.max(20, lineCount * 11 + 10);
    ensureSpace(rowH, true);

    if (idx % 2 === 1) {
      pdf.setFillColor(...RGB.rowAltBg);
      pdf.rect(marginX, y, contentWidth, rowH, 'F');
    }
    pdf.setDrawColor(...RGB.borderLight);
    pdf.setLineWidth(0.8);
    pdf.rect(marginX, y, contentWidth, rowH, 'S');
    for (let c = 1; c < colLefts.length; c++) {
      pdf.line(colLefts[c], y, colLefts[c], y + rowH);
    }

    const baselineY = y + 13.5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(...RGB.slateText);
    drawCenter(pdf, String(idx + 1), colLefts[0] + colWidths[0] / 2, baselineY);

    pdf.setFont('courier', 'normal');
    pdf.setFontSize(8.5);
    pdf.text(skuLines, colLefts[1] + 4, baselineY);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(nameLines, colLefts[2] + 5, baselineY);

    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(...RGB.slateDark);
    drawRight(pdf, `+${item.qty}`, colLefts[3] + colWidths[3] - 5, baselineY);

    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(...RGB.slateText);
    drawCenter(pdf, item.unit?.trim() || 'pcs', colLefts[4] + colWidths[4] / 2, baselineY);

    pdf.setFont('courier', 'normal');
    pdf.setFontSize(8.5);
    drawRight(pdf, formatRupiah(item.costPrice), colLefts[5] + colWidths[5] - 5, baselineY);

    pdf.setFont('courier', 'bold');
    pdf.setTextColor(...RGB.slateDark);
    drawRight(pdf, formatRupiah(item.subtotal), colLefts[6] + colWidths[6] - 5, baselineY);

    y += rowH;
  });

  // Grand Total Row
  const totalRowH = 24;
  ensureSpace(totalRowH, true);
  pdf.setFillColor(...RGB.totalEmeraldBg);
  pdf.rect(marginX, y, contentWidth, totalRowH, 'F');
  pdf.setDrawColor(...RGB.borderLight);
  pdf.setLineWidth(0.8);
  pdf.rect(marginX, y, contentWidth, totalRowH, 'S');
  pdf.setDrawColor(...RGB.emeraldDark);
  pdf.setLineWidth(1.6);
  pdf.line(marginX, y, marginX + contentWidth, y);

  const totalBaseY = y + 15.5;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(...RGB.emeraldDark);
  drawRight(pdf, `TOTAL (${invoice.items.length} SKU)`, colLefts[3] - 6, totalBaseY);
  drawRight(pdf, `+${invoice.totalQty}`, colLefts[3] + colWidths[3] - 5, totalBaseY);
  drawCenter(pdf, 'unit', colLefts[4] + colWidths[4] / 2, totalBaseY);
  drawRight(pdf, 'GRAND TOTAL', colLefts[5] + colWidths[5] - 5, totalBaseY);
  pdf.setFont('courier', 'bold');
  drawRight(pdf, formatRupiah(invoice.totalAmount), colLefts[6] + colWidths[6] - 5, totalBaseY);
  y += totalRowH + 12;

  // Notes Box
  if (invoice.notes?.trim()) {
    const noteText = `Catatan Faktur: ${invoice.notes.trim()}`;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    const noteLines = pdf.splitTextToSize(noteText, contentWidth - 20) as string[];
    const noteH = noteLines.length * 11.5 + 14;
    ensureSpace(noteH + 10);
    pdf.setFillColor(...RGB.noteBg);
    pdf.setDrawColor(...RGB.borderLight);
    pdf.setLineWidth(0.8);
    pdf.roundedRect(marginX, y, contentWidth, noteH, 5, 5, 'FD');
    pdf.setTextColor(...RGB.slateText);
    pdf.text(noteLines, marginX + 10, y + 15);
    y += noteH + 14;
  }

  // Signature Section
  const signBlockH = 92;
  ensureSpace(signBlockH);
  const leftSignCenter = marginX + contentWidth * 0.25;
  const rightSignCenter = marginX + contentWidth * 0.75;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.slateText);
  drawCenter(pdf, 'Diserahkan Oleh (Supplier / Kurir),', leftSignCenter, y + 12);
  drawCenter(pdf, 'Diterima Dalam Kondisi Baik Oleh,', rightSignCenter, y + 12);

  const lineY = y + 66;
  pdf.setDrawColor(...RGB.signLine);
  pdf.setLineWidth(0.9);
  pdf.line(leftSignCenter - 85, lineY, leftSignCenter + 85, lineY);
  pdf.line(rightSignCenter - 85, lineY, rightSignCenter + 85, lineY);

  pdf.setTextColor(...RGB.slateMuted);
  drawCenter(pdf, invoice.supplierName?.trim() || 'Supplier', leftSignCenter, lineY + 13);
  drawCenter(pdf, invoice.createdBy?.trim() || storeName, rightSignCenter, lineY + 13);

  drawFooter(pageNum);

  const blob = pdf.output('blob');
  return shareOrDownloadBlob(
    blob,
    `Faktur_${invoiceNoDisplay.replace(/[^A-Za-z0-9._-]/g, '_')}.pdf`,
    `Faktur Supplier ${invoiceNoDisplay}`,
    'application/pdf'
  );
}

export async function exportSupplierReturnA4Pdf(params: {
  supplierReturn: SupplierReturn;
  settings: StoreSettings;
  supplierPhone?: string;
  supplierAddress?: string;
}): Promise<'SHARED' | 'DOWNLOADED'> {
  const { supplierReturn: ret, settings, supplierPhone, supplierAddress } = params;

  const pageWidth = 595;
  const pageHeight = 842;
  const marginX = 36;
  const topY = 36;
  const bottomLimit = pageHeight - 44;
  const contentWidth = pageWidth - marginX * 2; // 523

  const colWidths = [26, 68, 169, 44, 46, 82, 88];
  const colLefts: number[] = [];
  let accX = marginX;
  for (const w of colWidths) {
    colLefts.push(accX);
    accX += w;
  }

  const storeName = settings.storeName?.trim() || 'KasirPro POS';
  const printedAt = formatDateTimeDisplay(nowJakartaTimestamp());
  const returnNoDisplay = ret.returnNumber?.trim() || ret.id;
  const returnDateDisplay = formatDateDisplay(ret.returnDate || ret.createdAt);
  const refundInfo =
    ret.recordAsExpenseRefund === 'TRUE'
      ? `Refund Biaya (${ret.expenseId || '-'})`
      : 'Potong Stok';

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  let pageNum = 1;
  let y = topY;

  const drawFooter = (num: number) => {
    pdf.setDrawColor(...RGB.borderLight);
    pdf.setLineWidth(0.8);
    pdf.line(marginX, pageHeight - 32, pageWidth - marginX, pageHeight - 32);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...RGB.slateFooter);
    pdf.text(`${storeName} • Bukti Retur Barang Supplier Sah`, marginX, pageHeight - 18);
    drawRight(pdf, `Hal. ${num} • Dicetak: ${printedAt}`, pageWidth - marginX, pageHeight - 18);
  };

  const drawTableHeader = () => {
    const rowH = 22;
    pdf.setFillColor(...RGB.redDark);
    pdf.rect(marginX, y, contentWidth, rowH, 'F');
    const headers = ['No', 'SKU', 'Nama Barang', 'Qty', 'Satuan', 'HPP Satuan', 'Subtotal'];
    const baseY = y + 14.5;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.8);
    pdf.setTextColor(...RGB.white);
    headers.forEach((h, i) => {
      const left = colLefts[i];
      const w = colWidths[i];
      if (i === 0 || i === 4) {
        drawCenter(pdf, h, left + w / 2, baseY);
      } else if (i === 3 || i === 5 || i === 6) {
        drawRight(pdf, h, left + w - 5, baseY);
      } else {
        pdf.text(h, left + 5, baseY);
      }
    });
    y += rowH;
  };

  const startNewPage = (repeatHeader: boolean) => {
    drawFooter(pageNum);
    pdf.addPage();
    pageNum += 1;
    y = topY;
    if (repeatHeader) {
      drawTableHeader();
    }
  };

  const ensureSpace = (neededHeight: number, repeatTableHeader = false) => {
    if (y + neededHeight > bottomLimit) {
      startNewPage(repeatTableHeader);
    }
  };

  // Header left
  let leftHeaderY = y + 13;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.setTextColor(...RGB.redDark);
  pdf.text(storeName, marginX, leftHeaderY);
  leftHeaderY += 13;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.slateMuted);
  if (settings.storeAddress?.trim()) {
    const addrLines = pdf.splitTextToSize(settings.storeAddress.trim(), 240) as string[];
    pdf.text(addrLines, marginX, leftHeaderY);
    leftHeaderY += addrLines.length * 11.5 + 2;
  }
  if (settings.storePhone?.trim()) {
    pdf.text(`Telp: ${settings.storePhone.trim()}`, marginX, leftHeaderY);
    leftHeaderY += 12;
  }

  // Header right
  let rightHeaderY = y + 12;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(...RGB.slateDark);
  drawRight(pdf, 'NOTA RETUR BARANG SUPPLIER', pageWidth - marginX, rightHeaderY);
  rightHeaderY += 13;
  pdf.setFontSize(9.5);
  pdf.setTextColor(...RGB.redDark);
  drawRight(pdf, 'Bukti Pengembalian Barang ke Supplier', pageWidth - marginX, rightHeaderY);
  rightHeaderY += 13;
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.slateDark);
  drawRight(pdf, `No. Retur: ${returnNoDisplay}`, pageWidth - marginX, rightHeaderY);
  rightHeaderY += 10;

  y = Math.max(leftHeaderY, rightHeaderY) + 4;
  pdf.setDrawColor(...RGB.redDark);
  pdf.setLineWidth(1.6);
  pdf.line(marginX, y, pageWidth - marginX, y);
  y += 14;

  const boxGap = 12;
  const boxWidth = (contentWidth - boxGap) / 2;
  const leftBoxX = marginX;
  const rightBoxX = marginX + boxWidth + boxGap;

  const supAddr = supplierAddress?.trim() || '-';
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  const addrWrapped = pdf.splitTextToSize(supAddr, Math.max(80, boxWidth - 78)) as string[];
  const leftBoxNeed = 54 + addrWrapped.length * 11 + 10;
  const metaBoxH = Math.max(82, leftBoxNeed);

  pdf.setFillColor(...RGB.rowAltBg);
  pdf.setDrawColor(...RGB.borderLight);
  pdf.setLineWidth(0.8);
  pdf.roundedRect(leftBoxX, y, boxWidth, metaBoxH, 5, 5, 'FD');
  pdf.roundedRect(rightBoxX, y, boxWidth, metaBoxH, 5, 5, 'FD');

  // Left box content
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.redDark);
  pdf.text('TUJUAN SUPPLIER', leftBoxX + 10, y + 15);
  pdf.setDrawColor(...RGB.borderLight);
  pdf.line(leftBoxX + 10, y + 19, leftBoxX + boxWidth - 10, y + 19);

  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Nama', leftBoxX + 10, y + 32);
  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(...RGB.slateDark);
  drawRight(pdf, ret.supplierName?.trim() || ret.supplierId || '-', leftBoxX + boxWidth - 10, y + 32);

  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Telepon', leftBoxX + 10, y + 46);
  pdf.setTextColor(...RGB.slateText);
  drawRight(pdf, supplierPhone?.trim() || '-', leftBoxX + boxWidth - 10, y + 46);

  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Alamat', leftBoxX + 10, y + 60);
  pdf.setTextColor(...RGB.slateText);
  pdf.text(addrWrapped, leftBoxX + 65, y + 60);

  // Right box content
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.redDark);
  pdf.text('INFORMASI RETUR', rightBoxX + 10, y + 15);
  pdf.line(rightBoxX + 10, y + 19, rightBoxX + boxWidth - 10, y + 19);

  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Ref Faktur', rightBoxX + 10, y + 32);
  pdf.setFont('courier', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...RGB.slateDark);
  drawRight(pdf, ret.invoiceNumber?.trim() || 'Tanpa Faktur', rightBoxX + boxWidth - 10, y + 32);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Tgl Retur', rightBoxX + 10, y + 46);
  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(...RGB.slateDark);
  drawRight(pdf, returnDateDisplay, rightBoxX + boxWidth - 10, y + 46);

  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Petugas', rightBoxX + 10, y + 60);
  pdf.setTextColor(...RGB.slateText);
  drawRight(pdf, ret.createdBy?.trim() || '-', rightBoxX + boxWidth - 10, y + 60);

  pdf.setTextColor(...RGB.slateMuted);
  pdf.text('Penyelesaian', rightBoxX + 10, y + 74);
  pdf.setTextColor(...RGB.slateText);
  drawRight(pdf, refundInfo, rightBoxX + boxWidth - 10, y + 74);

  y += metaBoxH + 14;

  // Items Table
  drawTableHeader();
  ret.items.forEach((item, idx) => {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    const nameLines = pdf.splitTextToSize(item.productName || '-', Math.max(60, colWidths[2] - 10)) as string[];

    pdf.setFont('courier', 'normal');
    pdf.setFontSize(8.5);
    const skuText = item.sku?.trim() || '-';
    const skuLines = pdf.splitTextToSize(skuText, Math.max(36, colWidths[1] - 8)) as string[];

    const rowH = Math.max(20, Math.max(nameLines.length, skuLines.length) * 11 + 10);
    ensureSpace(rowH, true);

    if (idx % 2 === 1) {
      pdf.setFillColor(...RGB.rowAltBg);
      pdf.rect(marginX, y, contentWidth, rowH, 'F');
    }
    pdf.setDrawColor(...RGB.borderLight);
    pdf.setLineWidth(0.8);
    pdf.rect(marginX, y, contentWidth, rowH, 'S');
    for (let c = 1; c < colLefts.length; c++) {
      pdf.line(colLefts[c], y, colLefts[c], y + rowH);
    }

    const baselineY = y + 13.5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(...RGB.slateText);
    drawCenter(pdf, String(idx + 1), colLefts[0] + colWidths[0] / 2, baselineY);

    pdf.setFont('courier', 'normal');
    pdf.setFontSize(8.5);
    pdf.text(skuLines, colLefts[1] + 4, baselineY);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(nameLines, colLefts[2] + 5, baselineY);

    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(...RGB.slateDark);
    drawRight(pdf, `-${item.qty}`, colLefts[3] + colWidths[3] - 5, baselineY);

    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(...RGB.slateText);
    drawCenter(pdf, item.unit?.trim() || 'pcs', colLefts[4] + colWidths[4] / 2, baselineY);

    pdf.setFont('courier', 'normal');
    pdf.setFontSize(8.5);
    drawRight(pdf, formatRupiah(item.costPrice), colLefts[5] + colWidths[5] - 5, baselineY);

    pdf.setFont('courier', 'bold');
    pdf.setTextColor(...RGB.slateDark);
    drawRight(pdf, formatRupiah(item.subtotal), colLefts[6] + colWidths[6] - 5, baselineY);

    y += rowH;
  });

  // Grand Total Row
  const totalRowH = 24;
  ensureSpace(totalRowH, true);
  pdf.setFillColor(...RGB.totalRedBg);
  pdf.rect(marginX, y, contentWidth, totalRowH, 'F');
  pdf.setDrawColor(...RGB.borderLight);
  pdf.setLineWidth(0.8);
  pdf.rect(marginX, y, contentWidth, totalRowH, 'S');
  pdf.setDrawColor(...RGB.redDark);
  pdf.setLineWidth(1.6);
  pdf.line(marginX, y, marginX + contentWidth, y);

  const totalBaseY = y + 15.5;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(...RGB.redDark);
  drawRight(pdf, `TOTAL (${ret.items.length} SKU)`, colLefts[3] - 6, totalBaseY);
  drawRight(pdf, `-${ret.totalQty}`, colLefts[3] + colWidths[3] - 5, totalBaseY);
  drawCenter(pdf, 'unit', colLefts[4] + colWidths[4] / 2, totalBaseY);
  drawRight(pdf, 'NILAI RETUR', colLefts[5] + colWidths[5] - 5, totalBaseY);
  pdf.setFont('courier', 'bold');
  drawRight(pdf, formatRupiah(ret.totalAmount), colLefts[6] + colWidths[6] - 5, totalBaseY);
  y += totalRowH + 12;

  // Reason & Notes Box
  const reasonLines: string[] = [`Alasan Retur: ${ret.reason?.trim() || '-'}`];
  if (ret.notes?.trim()) {
    reasonLines.push(`Catatan Tambahan: ${ret.notes.trim()}`);
  }
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  const wrappedReasonLines = reasonLines.flatMap(
    (line) => pdf.splitTextToSize(line, contentWidth - 20) as string[]
  );
  const noteH = wrappedReasonLines.length * 11.5 + 14;
  ensureSpace(noteH + 10);
  pdf.setFillColor(...RGB.noteBg);
  pdf.setDrawColor(...RGB.borderLight);
  pdf.setLineWidth(0.8);
  pdf.roundedRect(marginX, y, contentWidth, noteH, 5, 5, 'FD');
  pdf.setTextColor(...RGB.slateText);
  pdf.text(wrappedReasonLines, marginX + 10, y + 15);
  y += noteH + 14;

  // Signature Section
  const signBlockH = 92;
  ensureSpace(signBlockH);
  const leftSignCenter = marginX + contentWidth * 0.25;
  const rightSignCenter = marginX + contentWidth * 0.75;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(...RGB.slateText);
  drawCenter(pdf, 'Diserahkan Oleh (Pihak Toko),', leftSignCenter, y + 12);
  drawCenter(pdf, 'Diterima Oleh (Supplier / Kurir),', rightSignCenter, y + 12);

  const lineY = y + 66;
  pdf.setDrawColor(...RGB.signLine);
  pdf.setLineWidth(0.9);
  pdf.line(leftSignCenter - 85, lineY, leftSignCenter + 85, lineY);
  pdf.line(rightSignCenter - 85, lineY, rightSignCenter + 85, lineY);

  pdf.setTextColor(...RGB.slateMuted);
  drawCenter(pdf, ret.createdBy?.trim() || storeName, leftSignCenter, lineY + 13);
  drawCenter(pdf, ret.supplierName?.trim() || 'Supplier', rightSignCenter, lineY + 13);

  drawFooter(pageNum);

  const blob = pdf.output('blob');
  return shareOrDownloadBlob(
    blob,
    `Retur_${returnNoDisplay.replace(/[^A-Za-z0-9._-]/g, '_')}.pdf`,
    `Nota Retur Supplier ${returnNoDisplay}`,
    'application/pdf'
  );
}

// ============================================================================
// BITMAP / PNG SHARE RENDERER (MATCHING ANDROID ReceiptPrinter.kt 800px CARD)
// ============================================================================

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text) return [];
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!word) continue;
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Handle super-long unbroken token
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

export async function exportSupplierInvoiceImage(params: {
  invoice: SupplierInvoice;
  settings: StoreSettings;
  supplierPhone?: string;
  supplierAddress?: string;
}): Promise<'SHARED' | 'DOWNLOADED'> {
  const { invoice, settings, supplierPhone, supplierAddress } = params;
  const width = 800;
  const padX = 40;
  const padY = 42;
  const contentWidth = width - padX * 2;
  const invoiceNo = invoice.invoiceNumber?.trim() || invoice.id;
  const storeName = settings.storeName?.trim() || 'KasirPro POS';
  const printedAt = formatDateTimeDisplay(nowJakartaTimestamp());

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas 2D context tidak tersedia.');

  const ops: Array<(ctx: CanvasRenderingContext2D) => void> = [];
  let y = padY;

  const fontTitle = 'bold 31px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontBadge = 'bold 23px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontSub = '21px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontBody = '22px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontBodyBold = 'bold 23px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontMono = '21px "JetBrains Mono", ui-monospace, monospace';
  const fontMonoMuted = '20px "JetBrains Mono", ui-monospace, monospace';
  const fontTotalLabel = 'bold 27px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontTotalValue = 'bold 27px "JetBrains Mono", ui-monospace, monospace';
  const fontFooter = '20px "Plus Jakarta Sans", system-ui, Arial, sans-serif';

  const addCentered = (
    text: string,
    font: string,
    color: string,
    lineHeight: number,
    spacingBottom = 4
  ) => {
    if (!text.trim()) return;
    mctx.font = font;
    const lines = wrapCanvasText(mctx, text, contentWidth);
    const startY = y;
    ops.push((ctx) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, width / 2, startY + idx * lineHeight);
      });
    });
    y += lines.length * lineHeight + spacingBottom;
  };

  const addLeft = (
    text: string,
    font: string,
    color: string,
    lineHeight: number,
    spacingBottom = 4
  ) => {
    if (!text.trim()) return;
    mctx.font = font;
    const lines = wrapCanvasText(mctx, text, contentWidth);
    const startY = y;
    ops.push((ctx) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, padX, startY + idx * lineHeight);
      });
    });
    y += lines.length * lineHeight + spacingBottom;
  };

  const addDivider = (marginY = 14) => {
    y += marginY;
    const lineY = y;
    ops.push((ctx) => {
      ctx.save();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(padX, lineY);
      ctx.lineTo(width - padX, lineY);
      ctx.stroke();
      ctx.restore();
    });
    y += marginY;
  };

  const addKeyValueRow = (
    label: string,
    value: string,
    lFont = fontBody,
    lColor = '#1E293B',
    vFont = fontMono,
    vColor = '#1E293B',
    lineHeight = 28,
    spacingBottom = 8
  ) => {
    mctx.font = vFont;
    const valWidth = mctx.measureText(value).width;
    const maxLabelWidth = Math.max(120, contentWidth - valWidth - 16);
    mctx.font = lFont;
    const labelLines = wrapCanvasText(mctx, label, maxLabelWidth);
    const rowHeight = Math.max(labelLines.length * lineHeight, lineHeight);
    const top = y;
    ops.push((ctx) => {
      ctx.font = lFont;
      ctx.fillStyle = lColor;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      labelLines.forEach((ln, idx) => {
        ctx.fillText(ln, padX, top + idx * lineHeight);
      });
      ctx.font = vFont;
      ctx.fillStyle = vColor;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(value, width - padX, top);
    });
    y += rowHeight + spacingBottom;
  };

  addCentered(storeName, fontTitle, '#0F172A', 38, 6);
  if (settings.storeAddress?.trim()) {
    addCentered(settings.storeAddress.trim(), fontSub, '#475569', 28, 4);
  }
  if (settings.storePhone?.trim()) {
    addCentered(`Telp: ${settings.storePhone.trim()}`, fontSub, '#475569', 28, 6);
  }
  addCentered('BUKTI PENERIMAAN FAKTUR PEMBELIAN', fontBadge, '#065F46', 30, 4);

  addDivider();

  addKeyValueRow('No. Faktur', invoiceNo);
  addKeyValueRow('ID Dokumen', invoice.id);
  addKeyValueRow('Tanggal Faktur', formatDateDisplay(invoice.invoiceDate || invoice.createdAt));
  addKeyValueRow(
    'Supplier',
    invoice.supplierName?.trim() || invoice.supplierId,
    fontBody,
    '#1E293B',
    fontBodyBold,
    '#0F172A'
  );
  if (supplierPhone?.trim()) {
    addKeyValueRow('Telp Supplier', supplierPhone.trim());
  }
  if (supplierAddress?.trim()) {
    addKeyValueRow('Alamat Supplier', supplierAddress.trim(), fontBody, '#1E293B', fontSub, '#475569');
  }
  addKeyValueRow('Diterima Oleh', invoice.createdBy?.trim() || '-');

  addDivider();

  for (const item of invoice.items) {
    const skuPrefix = item.sku?.trim() ? `[${item.sku.trim()}] ` : '';
    addLeft(`${skuPrefix}${item.productName}`, fontBodyBold, '#0F172A', 30, 3);
    addKeyValueRow(
      `+${item.qty} ${item.unit || 'pcs'} x ${formatRupiah(item.costPrice)}`,
      formatRupiah(item.subtotal),
      fontMonoMuted,
      '#475569',
      fontMono,
      '#1E293B',
      27,
      10
    );
  }

  addDivider();

  addKeyValueRow('Jumlah SKU', `${invoice.items.length} SKU`);
  addKeyValueRow('Total Qty Diterima', `+${invoice.totalQty} unit`);
  y += 4;
  addKeyValueRow(
    'TOTAL FAKTUR',
    formatRupiah(invoice.totalAmount),
    fontTotalLabel,
    '#065F46',
    fontTotalValue,
    '#065F46',
    34,
    10
  );

  if (invoice.notes?.trim()) {
    addDivider(10);
    addLeft(`Catatan: ${invoice.notes.trim()}`, fontSub, '#475569', 28, 4);
  }

  addDivider();
  addCentered('Barang telah diterima dengan baik dan sesuai faktur.', fontFooter, '#475569', 26, 6);
  addCentered(`Dicetak: ${printedAt}`, fontFooter, '#475569', 26, 6);

  const totalHeight = Math.max(360, Math.ceil(y + padY));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context tidak tersedia.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalHeight);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, width - 3, totalHeight - 3);
  ops.forEach((op) => op(ctx));

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Gagal membuat file gambar PNG.'));
    }, 'image/png');
  });

  const safeNo = invoiceNo.replace(/[^A-Za-z0-9._-]/g, '_');
  return shareOrDownloadBlob(
    blob,
    `Faktur_${safeNo}.png`,
    `Faktur Supplier ${invoiceNo}`,
    'image/png'
  );
}

export async function exportSupplierReturnImage(params: {
  supplierReturn: SupplierReturn;
  settings: StoreSettings;
  supplierPhone?: string;
}): Promise<'SHARED' | 'DOWNLOADED'> {
  const { supplierReturn: ret, settings, supplierPhone } = params;
  const width = 800;
  const padX = 40;
  const padY = 42;
  const contentWidth = width - padX * 2;
  const retNo = ret.returnNumber?.trim() || ret.id;
  const storeName = settings.storeName?.trim() || 'KasirPro POS';
  const printedAt = formatDateTimeDisplay(nowJakartaTimestamp());

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas 2D context tidak tersedia.');

  const ops: Array<(ctx: CanvasRenderingContext2D) => void> = [];
  let y = padY;

  const fontTitle = 'bold 31px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontBadge = 'bold 23px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontSub = '21px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontBody = '22px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontBodyBold = 'bold 23px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontMono = '21px "JetBrains Mono", ui-monospace, monospace';
  const fontMonoMuted = '20px "JetBrains Mono", ui-monospace, monospace';
  const fontTotalLabel = 'bold 27px "Plus Jakarta Sans", system-ui, Arial, sans-serif';
  const fontTotalValue = 'bold 27px "JetBrains Mono", ui-monospace, monospace';
  const fontFooter = '20px "Plus Jakarta Sans", system-ui, Arial, sans-serif';

  const addCentered = (
    text: string,
    font: string,
    color: string,
    lineHeight: number,
    spacingBottom = 4
  ) => {
    if (!text.trim()) return;
    mctx.font = font;
    const lines = wrapCanvasText(mctx, text, contentWidth);
    const startY = y;
    ops.push((ctx) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, width / 2, startY + idx * lineHeight);
      });
    });
    y += lines.length * lineHeight + spacingBottom;
  };

  const addLeft = (
    text: string,
    font: string,
    color: string,
    lineHeight: number,
    spacingBottom = 4
  ) => {
    if (!text.trim()) return;
    mctx.font = font;
    const lines = wrapCanvasText(mctx, text, contentWidth);
    const startY = y;
    ops.push((ctx) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, padX, startY + idx * lineHeight);
      });
    });
    y += lines.length * lineHeight + spacingBottom;
  };

  const addDivider = (marginY = 14) => {
    y += marginY;
    const lineY = y;
    ops.push((ctx) => {
      ctx.save();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(padX, lineY);
      ctx.lineTo(width - padX, lineY);
      ctx.stroke();
      ctx.restore();
    });
    y += marginY;
  };

  const addKeyValueRow = (
    label: string,
    value: string,
    lFont = fontBody,
    lColor = '#1E293B',
    vFont = fontMono,
    vColor = '#1E293B',
    lineHeight = 28,
    spacingBottom = 8
  ) => {
    mctx.font = vFont;
    const valWidth = mctx.measureText(value).width;
    const maxLabelWidth = Math.max(120, contentWidth - valWidth - 16);
    mctx.font = lFont;
    const labelLines = wrapCanvasText(mctx, label, maxLabelWidth);
    const rowHeight = Math.max(labelLines.length * lineHeight, lineHeight);
    const top = y;
    ops.push((ctx) => {
      ctx.font = lFont;
      ctx.fillStyle = lColor;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      labelLines.forEach((ln, idx) => {
        ctx.fillText(ln, padX, top + idx * lineHeight);
      });
      ctx.font = vFont;
      ctx.fillStyle = vColor;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(value, width - padX, top);
    });
    y += rowHeight + spacingBottom;
  };

  addCentered(storeName, fontTitle, '#0F172A', 38, 6);
  if (settings.storeAddress?.trim()) {
    addCentered(settings.storeAddress.trim(), fontSub, '#475569', 28, 4);
  }
  if (settings.storePhone?.trim()) {
    addCentered(`Telp: ${settings.storePhone.trim()}`, fontSub, '#475569', 28, 6);
  }
  addCentered('BUKTI RETUR BARANG SUPPLIER', fontBadge, '#B91C1C', 30, 4);

  addDivider();

  addKeyValueRow('No. Retur', retNo);
  if (ret.invoiceNumber?.trim()) {
    addKeyValueRow('Ref. Faktur', ret.invoiceNumber.trim());
  }
  addKeyValueRow('Tanggal Retur', formatDateDisplay(ret.returnDate || ret.createdAt));
  addKeyValueRow(
    'Supplier',
    ret.supplierName?.trim() || ret.supplierId,
    fontBody,
    '#1E293B',
    fontBodyBold,
    '#0F172A'
  );
  if (supplierPhone?.trim()) {
    addKeyValueRow('Telp Supplier', supplierPhone.trim());
  }
  addKeyValueRow('Petugas', ret.createdBy?.trim() || '-');
  addLeft(`Alasan: ${ret.reason?.trim() || '-'}`, fontBody, '#1E293B', 28, 4);

  addDivider();

  for (const item of ret.items) {
    const skuPrefix = item.sku?.trim() ? `[${item.sku.trim()}] ` : '';
    addLeft(`${skuPrefix}${item.productName}`, fontBodyBold, '#0F172A', 30, 3);
    addKeyValueRow(
      `-${item.qty} ${item.unit || 'pcs'} x ${formatRupiah(item.costPrice)}`,
      formatRupiah(item.subtotal),
      fontMonoMuted,
      '#475569',
      fontMono,
      '#1E293B',
      27,
      10
    );
  }

  addDivider();

  addKeyValueRow('Jumlah SKU', `${ret.items.length} SKU`);
  addKeyValueRow('Total Qty Diretur', `-${ret.totalQty} unit`);
  y += 4;
  addKeyValueRow(
    'TOTAL NILAI RETUR',
    formatRupiah(ret.totalAmount),
    fontTotalLabel,
    '#B91C1C',
    fontTotalValue,
    '#B91C1C',
    34,
    10
  );

  if (ret.notes?.trim()) {
    addDivider(10);
    addLeft(`Catatan: ${ret.notes.trim()}`, fontSub, '#475569', 28, 4);
  }

  addDivider();
  addCentered('Barang retur telah diserahkan kepada supplier / kurir.', fontFooter, '#475569', 26, 6);
  addCentered(`Dicetak: ${printedAt}`, fontFooter, '#475569', 26, 6);

  const totalHeight = Math.max(360, Math.ceil(y + padY));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context tidak tersedia.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalHeight);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, width - 3, totalHeight - 3);
  ops.forEach((op) => op(ctx));

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Gagal membuat file gambar PNG.'));
    }, 'image/png');
  });

  const safeNo = retNo.replace(/[^A-Za-z0-9._-]/g, '_');
  return shareOrDownloadBlob(
    blob,
    `Retur_${safeNo}.png`,
    `Nota Retur Supplier ${retNo}`,
    'image/png'
  );
}
