import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import type {
  Product,
  ProductUnitOption,
  Supplier,
  WholesaleTier,
} from '../types/pos';
import { todayJakartaKey } from './time';

export type ImportDuplicateMode =
  | 'SKIP_EXISTING'
  | 'UPDATE_INFO_ONLY'
  | 'UPDATE_WITH_STOCK';

export interface ImportProductPayload {
  sku: string;
  name: string;
  category: string;
  unit: string;
  costPrice: number;
  sellPrice: number;
  stock: number;
  minStock: number;
  isActive: boolean;
  supplierName: string;
  additionalUnits: ProductUnitOption[];
  wholesaleTiers: WholesaleTier[];
}

export interface ImportSupplierPayload {
  name: string;
  phone: string;
  address: string;
  notes: string;
  linkedSkus: string[];
}

export interface ImportPreviewResult {
  products: ImportProductPayload[];
  suppliers: ImportSupplierPayload[];
  newProductCount: number;
  existingProductCount: number;
  newSupplierCount: number;
  existingSupplierCount: number;
  mappedRelationCount: number;
  errors: string[];
  warnings: string[];
  sourceSummary: string;
}

export interface ParsedTabularSheet {
  sheetName: string;
  rows: string[][];
}

export const PRODUCT_HEADERS = [
  'SKU/Barcode',
  'Nama Produk',
  'Kategori',
  'Satuan Dasar',
  'Harga Modal',
  'Harga Jual',
  'Stok Awal',
  'Min Stok',
  'Status Aktif',
  'Nama Supplier',
  'Satuan Tambahan',
  'Harga Grosir',
];

export const SUPPLIER_HEADERS = [
  'Nama Supplier',
  'Telepon',
  'Alamat',
  'Catatan',
  'Daftar SKU',
];

export const SAMPLE_PRODUCT_ROWS: string[][] = [
  [
    '8990001001',
    'Indomie Goreng Original',
    'Makanan',
    'pcs',
    '2600',
    '3500',
    '120',
    '24',
    'TRUE',
    'PT Sinar Pangan',
    'Dus=40@132000',
    '5@3300;10@3150',
  ],
  [
    '8990001002',
    'Air Mineral 600ml',
    'Minuman',
    'botol',
    '2000',
    '3500',
    '72',
    '12',
    'TRUE',
    'CV Sejahtera',
    'Pack=12@38000;Dus=24@72000',
    '6@3200',
  ],
];

export const SAMPLE_SUPPLIER_ROWS: string[][] = [
  [
    'PT Sinar Pangan',
    '081234567890',
    'Jl. Industri No. 12',
    'Tempo 14 hari',
    '8990001001',
  ],
  [
    'CV Sejahtera',
    '085299887766',
    'Jl. Merdeka No. 8',
    'Distributor minuman',
    '8990001002',
  ],
];

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(raw: string): string {
  const need = raw.includes(',') || raw.includes('"') || raw.includes('\n') || raw.includes('\r');
  return need ? `"${raw.replace(/"/g, '""')}"` : raw;
}

export async function downloadMultiSheetTemplateXlsx(): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'KasirPro';

  const applyWorksheet = (
    name: string,
    headers: string[],
    rows: string[][],
    numericCols: Set<number>
  ) => {
    const ws = wb.addWorksheet(name);
    const headerRow = ws.addRow(headers);
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FF051B11' }, size: 10 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF00FFAA' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    });
    rows.forEach((row) => {
      const vals = row.map((v, idx) => (numericCols.has(idx) ? Number(v) : v));
      ws.addRow(vals);
    });
    headers.forEach((h, i) => {
      const col = ws.getColumn(i + 1);
      const maxLen = Math.max(h.length, ...rows.map((r) => (r[i] || '').length));
      col.width = Math.min(42, Math.max(14, maxLen + 4));
    });
  };

  applyWorksheet('Produk', PRODUCT_HEADERS, SAMPLE_PRODUCT_ROWS, new Set([4, 5, 6, 7]));
  applyWorksheet('Supplier', SUPPLIER_HEADERS, SAMPLE_SUPPLIER_ROWS, new Set());

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, `Template_Impor_Produk_Supplier_KasirPro_${todayJakartaKey()}.xlsx`);
}

export function downloadProductCsvTemplate(): void {
  const lines = [
    PRODUCT_HEADERS.map(escapeCsvCell).join(','),
    ...SAMPLE_PRODUCT_ROWS.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  triggerBlobDownload(blob, 'Template_Produk_KasirPro.csv');
}

export function downloadSupplierCsvTemplate(): void {
  const lines = [
    SUPPLIER_HEADERS.map(escapeCsvCell).join(','),
    ...SAMPLE_SUPPLIER_ROWS.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  triggerBlobDownload(blob, 'Template_Supplier_KasirPro.csv');
}

function excelCellValueToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    return Number.isInteger(val) ? String(val) : String(val);
  }
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').trim();
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return excelCellValueToString(val.result as ExcelJS.CellValue);
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
  }
  return String(val).trim();
}

export async function parseSheetsFromFile(file: File): Promise<ParsedTabularSheet[]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const buffer = await file.arrayBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const sheets: ParsedTabularSheet[] = [];
    wb.worksheets.forEach((ws) => {
      const rows: string[][] = [];
      let maxCol = 0;
      ws.eachRow({ includeEmpty: false }, (row) => {
        maxCol = Math.max(maxCol, row.cellCount);
      });
      ws.eachRow({ includeEmpty: false }, (row) => {
        const vals: string[] = [];
        for (let c = 1; c <= maxCol; c += 1) {
          vals.push(excelCellValueToString(row.getCell(c).value));
        }
        if (vals.some((v) => v !== '')) {
          rows.push(vals);
        }
      });
      if (rows.length > 0) {
        sheets.push({ sheetName: ws.name || 'Sheet', rows });
      }
    });
    return sheets;
  }

  const text = await file.text();
  const cleanText = text.replace(/^\uFEFF/, '');
  const parsed = Papa.parse<string[]>(cleanText, {
    skipEmptyLines: 'greedy',
  });
  const rows = (parsed.data || []).map((r) => r.map((c) => String(c ?? '').trim()));
  return rows.length > 0 ? [{ sheetName: file.name, rows }] : [];
}

export function normalizeHeader(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\uFEFF/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function parseFlexibleMoney(raw: string): number | null {
  if (!raw || !raw.trim()) return null;
  let cleaned = raw.trim().replace(/rp/gi, '').replace(/\s+/g, '');
  if (!cleaned) return null;
  if (cleaned.includes('.') && cleaned.includes(',')) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes('.') && cleaned.slice(cleaned.lastIndexOf('.') + 1).length === 3) {
    cleaned = cleaned.replace(/\./g, '');
  } else if (cleaned.includes(',') && cleaned.slice(cleaned.lastIndexOf(',') + 1).length === 3) {
    cleaned = cleaned.replace(/,/g, '');
  } else if (cleaned.includes(',')) {
    cleaned = cleaned.replace(',', '.');
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function parseFlexibleInt(raw: string): number | null {
  const num = parseFlexibleMoney(raw);
  return num === null ? null : Math.trunc(num);
}

export function isLikelyProductSheet(sheet: ParsedTabularSheet): boolean {
  const headerText = (sheet.rows[0] || []).map(normalizeHeader).join(' ');
  const sheetName = sheet.sheetName.toLowerCase();
  return (
    sheetName.includes('produk') ||
    sheetName.includes('product') ||
    headerText.includes('namaproduk') ||
    headerText.includes('hargajual') ||
    headerText.includes('hargamodal') ||
    headerText.includes('hargabeli')
  );
}

function findColumnIndex(headers: string[], ...keys: string[]): number {
  for (const key of keys) {
    const exactIdx = headers.findIndex((h) => h === key);
    if (exactIdx >= 0) return exactIdx;
  }
  for (const key of keys) {
    const partialIdx = headers.findIndex((h) => h.includes(key));
    if (partialIdx >= 0) return partialIdx;
  }
  return -1;
}

export function isLikelySupplierSheet(sheet: ParsedTabularSheet): boolean {
  const headerText = (sheet.rows[0] || []).map(normalizeHeader).join(' ');
  const sheetName = sheet.sheetName.toLowerCase();
  const hasSupplierCol = headerText.includes('namasupplier') || headerText.includes('pemasok');
  const hasProductPriceCols = headerText.includes('hargajual') || headerText.includes('hargamodal');
  return (
    sheetName.includes('supplier') ||
    sheetName.includes('pemasok') ||
    (hasSupplierCol && !hasProductPriceCols)
  );
}

/**
 * Format: `Pack=12@57000;Dus=24@110000` or with optional barcode: `Pack=12@57000|899123`
 */
export function parseAdditionalUnitsSpec(
  raw: string,
  warnings: string[],
  rowNum: number
): ProductUnitOption[] {
  if (!raw || !raw.trim()) return [];
  const list: ProductUnitOption[] = [];
  raw.split(';').forEach((part) => {
    const trimmed = part.trim();
    if (!trimmed) return;
    const eqIdx = trimmed.indexOf('=');
    const atIdx = trimmed.indexOf('@');
    if (eqIdx <= 0 || atIdx <= eqIdx + 1) {
      warnings.push(
        `Baris ${rowNum}: format Satuan Tambahan "${trimmed}" diabaikan (gunakan Satuan=Isi@Harga, mis. Dus=24@110000).`
      );
      return;
    }
    const unitName = trimmed.slice(0, eqIdx).trim();
    const factor = Number.parseInt(trimmed.slice(eqIdx + 1, atIdx).trim(), 10);
    const rightPart = trimmed.slice(atIdx + 1).trim();
    const pipeIdx = rightPart.indexOf('|');
    const priceStr = pipeIdx >= 0 ? rightPart.slice(0, pipeIdx).trim() : rightPart;
    const barcode = pipeIdx >= 0 ? rightPart.slice(pipeIdx + 1).trim() : '';
    const price = parseFlexibleMoney(priceStr);
    if (!unitName || !Number.isFinite(factor) || factor < 2 || price === null || price < 0) {
      warnings.push(
        `Baris ${rowNum}: nilai Satuan Tambahan "${trimmed}" tidak valid (konversi min. 2).`
      );
    } else {
      list.push({
        unitName,
        conversionFactor: factor,
        sellPrice: price,
        barcode,
      });
    }
  });
  return list;
}

/**
 * Format: `5@3300;10@3150`
 */
export function parseWholesaleTiersSpec(
  raw: string,
  warnings: string[],
  rowNum: number
): WholesaleTier[] {
  if (!raw || !raw.trim()) return [];
  const list: WholesaleTier[] = [];
  raw.split(';').forEach((part) => {
    const trimmed = part.trim();
    if (!trimmed) return;
    const atIdx = trimmed.indexOf('@');
    if (atIdx <= 0) {
      warnings.push(
        `Baris ${rowNum}: format Harga Grosir "${trimmed}" diabaikan (gunakan MinQty@Harga, mis. 5@3300).`
      );
      return;
    }
    const minQty = Number.parseInt(trimmed.slice(0, atIdx).trim(), 10);
    const price = parseFlexibleMoney(trimmed.slice(atIdx + 1).trim());
    if (!Number.isFinite(minQty) || minQty < 2 || price === null || price <= 0) {
      warnings.push(
        `Baris ${rowNum}: nilai Harga Grosir "${trimmed}" tidak valid (minQty >= 2).`
      );
    } else {
      list.push({ minQty, unitPrice: price });
    }
  });
  return list.sort((a, b) => a.minQty - b.minQty);
}

function parseProductSheet(
  sheet: ParsedTabularSheet,
  errors: string[],
  warnings: string[]
): ImportProductPayload[] {
  if (sheet.rows.length < 2) {
    errors.push('File Produk kosong atau hanya berisi header.');
    return [];
  }
  const headers = sheet.rows[0].map(normalizeHeader);
  const findCol = (...keys: string[]) => findColumnIndex(headers, ...keys);

  const colSku = findCol('skubarcode', 'sku', 'kodeproduk', 'barcode', 'kode');
  const colName = findCol('namaproduk', 'productname', 'nama', 'name');
  const colCategory = findCol('kategori', 'category');
  const colUnit = findCol('satuandasar', 'satuan', 'unit');
  const colCost = findCol('hargamodal', 'hargabeli', 'modal', 'beli', 'hpp', 'costprice', 'cost');
  const colSell = findCol('hargajual', 'jual', 'sellprice', 'price', 'harga');
  const colStock = findCol('stokawal', 'stok', 'stock', 'qty');
  const colMinStock = findCol('minstok', 'stokminimum', 'minstock');
  const colActive = findCol('statusaktif', 'aktif', 'isactive', 'active');
  const colSupplier = findCol('namasupplier', 'supplier', 'pemasok');
  const colExtraUnits = findCol('satuantambahan', 'multisatuan', 'additionalunits', 'satuanlain');
  const colWholesale = findCol('hargagrosir', 'grosir', 'wholesaletiers', 'wholesale');

  if (colName < 0) {
    errors.push('Kolom "Nama Produk" tidak ditemukan pada file produk.');
    return [];
  }

  const results: ImportProductPayload[] = [];
  const seenSkus = new Set<string>();

  for (let rIdx = 1; rIdx < sheet.rows.length; rIdx += 1) {
    const row = sheet.rows[rIdx];
    if (row.every((c) => !c.trim())) continue;
    const rowNum = rIdx + 1;
    const cell = (col: number) => (col >= 0 && col < row.length ? row[col].trim() : '');

    const name = cell(colName);
    if (!name) {
      errors.push(`Produk baris ${rowNum}: Nama produk wajib diisi.`);
      continue;
    }

    const sku = cell(colSku);
    const rawCost = cell(colCost);
    let costPrice = 0;
    if (rawCost) {
      const parsedCost = parseFlexibleMoney(rawCost);
      if (parsedCost === null) {
        errors.push(`Produk baris ${rowNum} (${name}): Harga modal "${rawCost}" tidak valid.`);
        continue;
      }
      costPrice = parsedCost;
    }

    const rawSell = cell(colSell);
    const parsedSell = rawSell ? parseFlexibleMoney(rawSell) : null;
    if (parsedSell === null || parsedSell < 0) {
      errors.push(`Produk baris ${rowNum} (${name}): Harga jual wajib berupa angka >= 0.`);
      continue;
    }

    const rawStock = cell(colStock);
    let stock = 0;
    if (rawStock) {
      const parsedStock = parseFlexibleInt(rawStock);
      if (parsedStock === null || parsedStock < 0) {
        errors.push(`Produk baris ${rowNum} (${name}): Stok awal harus angka bulat >= 0.`);
        continue;
      }
      stock = parsedStock;
    }

    const rawMinStock = cell(colMinStock);
    const minStock = rawMinStock
      ? Math.max(0, parseFlexibleInt(rawMinStock) ?? 5)
      : 5;

    const unit = cell(colUnit) || 'pcs';
    const category = cell(colCategory) || 'Umum';
    const rawActive = cell(colActive).toLowerCase();
    const isActive = !rawActive
      ? true
      : ['true', '1', 'ya', 'yes', 'aktif', 'active'].includes(rawActive);

    const supplierName = cell(colSupplier);
    const additionalUnits = parseAdditionalUnitsSpec(cell(colExtraUnits), warnings, rowNum);
    const wholesaleTiers = parseWholesaleTiersSpec(cell(colWholesale), warnings, rowNum);

    if (sku) {
      const skuKey = sku.toLowerCase();
      if (seenSkus.has(skuKey)) {
        warnings.push(
          `Duplikat SKU "${sku}" di file produk baris ${rowNum} — baris terakhir akan menimpa sebelumnya.`
        );
      }
      seenSkus.add(skuKey);
    }

    results.push({
      sku,
      name,
      category,
      unit,
      costPrice,
      sellPrice: parsedSell,
      stock,
      minStock,
      isActive,
      supplierName,
      additionalUnits,
      wholesaleTiers,
    });
  }

  return results;
}

function parseSupplierSheet(
  sheet: ParsedTabularSheet,
  errors: string[]
): ImportSupplierPayload[] {
  if (sheet.rows.length < 2) return [];
  const headers = sheet.rows[0].map(normalizeHeader);
  const findCol = (...keys: string[]) => findColumnIndex(headers, ...keys);

  const colName = findCol('namasupplier', 'supplier', 'pemasok', 'nama', 'name');
  const colPhone = findCol('telepon', 'telp', 'nohp', 'hp', 'phone', 'wa');
  const colAddress = findCol('alamat', 'address');
  const colNotes = findCol('catatan', 'notes', 'keterangan');
  const colSkus = findCol('daftarsku', 'sku', 'daftarbarang', 'kodeproduk', 'product');

  if (colName < 0) {
    errors.push('Kolom "Nama Supplier" tidak ditemukan pada file supplier.');
    return [];
  }

  const results: ImportSupplierPayload[] = [];
  for (let rIdx = 1; rIdx < sheet.rows.length; rIdx += 1) {
    const row = sheet.rows[rIdx];
    if (row.every((c) => !c.trim())) continue;
    const cell = (col: number) => (col >= 0 && col < row.length ? row[col].trim() : '');
    const name = cell(colName);
    if (!name) {
      errors.push(`Supplier baris ${rIdx + 1}: Nama supplier wajib diisi.`);
      continue;
    }
    const rawSkus = cell(colSkus);
    const linkedSkus = Array.from(
      new Set(
        rawSkus
          .split(/[;,\n|]/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    results.push({
      name,
      phone: cell(colPhone),
      address: cell(colAddress),
      notes: cell(colNotes),
      linkedSkus,
    });
  }
  return results;
}

export function buildImportPreviewFromSheets(
  productSheets: ParsedTabularSheet[],
  supplierSheets: ParsedTabularSheet[],
  existingProducts: Product[],
  existingSuppliers: Supplier[]
): ImportPreviewResult {
  const selectedProductSheet =
    productSheets.length === 0
      ? null
      : productSheets.find((s) => isLikelyProductSheet(s)) || productSheets[0];

  const selectedSupplierSheet =
    supplierSheets.length > 0
      ? supplierSheets.find((s) => isLikelySupplierSheet(s)) || supplierSheets[0]
      : productSheets.length > 1
        ? productSheets.find((s) => s !== selectedProductSheet && isLikelySupplierSheet(s)) || null
        : null;

  const errors: string[] = [];
  const warnings: string[] = [];

  const parsedProducts = selectedProductSheet
    ? parseProductSheet(selectedProductSheet, errors, warnings)
    : [];
  const parsedSuppliers = selectedSupplierSheet
    ? parseSupplierSheet(selectedSupplierSheet, errors)
    : [];

  const activeExistingProducts = existingProducts.filter((p) => p.isDeleted !== 'TRUE');
  const activeExistingSuppliers = existingSuppliers.filter((s) => s.isDeleted !== 'TRUE');

  const existingSkus = new Set(
    activeExistingProducts
      .map((p) => p.sku.trim().toLowerCase())
      .filter(Boolean)
  );
  const importedSkus = new Set(
    parsedProducts.map((p) => p.sku.trim().toLowerCase()).filter(Boolean)
  );
  const allKnownSkus = new Set([...existingSkus, ...importedSkus]);

  let newProductCount = 0;
  let existingProductCount = 0;
  parsedProducts.forEach((p) => {
    const skuKey = p.sku.trim().toLowerCase();
    if (skuKey && existingSkus.has(skuKey)) {
      existingProductCount += 1;
    } else {
      newProductCount += 1;
    }
  });

  const existingSupNames = new Set(
    activeExistingSuppliers.map((s) => s.name.trim().toLowerCase()).filter(Boolean)
  );
  const allSupplierNames = new Set<string>();
  const relationPairs = new Set<string>();

  parsedSuppliers.forEach((sup) => {
    const supKey = sup.name.trim().toLowerCase();
    if (!supKey) return;
    allSupplierNames.add(supKey);
    sup.linkedSkus.forEach((rawSku) => {
      const skuKey = rawSku.trim().toLowerCase();
      if (!skuKey) return;
      if (allKnownSkus.has(skuKey)) {
        relationPairs.add(`${supKey}::${skuKey}`);
      } else {
        warnings.push(
          `SKU "${rawSku}" pada supplier "${sup.name}" belum ditemukan di daftar produk/katalog.`
        );
      }
    });
  });

  parsedProducts.forEach((prod) => {
    const supKey = prod.supplierName.trim().toLowerCase();
    const skuKey = prod.sku.trim().toLowerCase();
    if (supKey) {
      allSupplierNames.add(supKey);
      if (skuKey) {
        relationPairs.add(`${supKey}::${skuKey}`);
      }
    }
  });

  let newSupplierCount = 0;
  let existingSupplierCount = 0;
  allSupplierNames.forEach((supKey) => {
    if (existingSupNames.has(supKey)) existingSupplierCount += 1;
    else newSupplierCount += 1;
  });

  const summaryParts: string[] = [`${parsedProducts.length} produk`];
  if (allSupplierNames.size > 0) summaryParts.push(`${allSupplierNames.size} supplier`);
  if (relationPairs.size > 0) summaryParts.push(`${relationPairs.size} relasi SKU`);

  return {
    products: parsedProducts,
    suppliers: parsedSuppliers,
    newProductCount,
    existingProductCount,
    newSupplierCount,
    existingSupplierCount,
    mappedRelationCount: relationPairs.size,
    errors: errors.slice(0, 25),
    warnings: warnings.slice(0, 25),
    sourceSummary: summaryParts.join(' · '),
  };
}

export async function parseFilesAndBuildPreview(
  productFile: File | null,
  supplierFile: File | null,
  existingProducts: Product[],
  existingSuppliers: Supplier[]
): Promise<ImportPreviewResult> {
  const [productSheets, supplierSheets] = await Promise.all([
    productFile ? parseSheetsFromFile(productFile) : Promise.resolve([]),
    supplierFile ? parseSheetsFromFile(supplierFile) : Promise.resolve([]),
  ]);
  return buildImportPreviewFromSheets(
    productSheets,
    supplierSheets,
    existingProducts,
    existingSuppliers
  );
}
