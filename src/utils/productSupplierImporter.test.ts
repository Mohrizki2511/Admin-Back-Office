import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildImportPreviewFromSheets,
  parseAdditionalUnitsSpec,
  parseFlexibleMoney,
  parseWholesaleTiersSpec,
} from './productSupplierImporter';
import type { Product, Supplier } from '../types/pos';

function makeExistingProduct(sku: string, name: string): Product {
  return {
    id: `PRD-${sku}`,
    clientId: 'c1',
    sku,
    name,
    category: 'Minuman',
    unit: 'pcs',
    costPrice: 5000,
    sellPrice: 8000,
    stock: 10,
    minStock: 2,
    isActive: 'TRUE',
    isDeleted: 'FALSE',
    createdAt: '',
    updatedAt: '',
  };
}

function makeExistingSupplier(name: string): Supplier {
  return {
    id: `SUP-${name}`,
    clientId: 's1',
    name,
    phone: '0812',
    address: '',
    notes: '',
    productIds: [],
    isActive: 'TRUE',
    isDeleted: 'FALSE',
    createdAt: '',
    updatedAt: '',
  };
}

test('parseFlexibleMoney parses Indonesian formatted currency and plain numbers', () => {
  assert.equal(parseFlexibleMoney('Rp 12.500'), 12500);
  assert.equal(parseFlexibleMoney('15,000'), 15000);
  assert.equal(parseFlexibleMoney('12.500,50'), 12500.5);
  assert.equal(parseFlexibleMoney('3500'), 3500);
  assert.equal(parseFlexibleMoney(''), null);
});

test('parseAdditionalUnitsSpec and parseWholesaleTiersSpec parse valid specs and emit warnings for invalid entries', () => {
  const warnings: string[] = [];
  const units = parseAdditionalUnitsSpec('Pack=12@57000|899111;Dus=24@110000;BadSpec', warnings, 2);
  assert.equal(units.length, 2);
  assert.deepEqual(units[0], {
    unitName: 'Pack',
    conversionFactor: 12,
    sellPrice: 57000,
    barcode: '899111',
  });
  assert.deepEqual(units[1], {
    unitName: 'Dus',
    conversionFactor: 24,
    sellPrice: 110000,
    barcode: '',
  });
  assert.equal(warnings.length, 1);

  const tierWarnings: string[] = [];
  const tiers = parseWholesaleTiersSpec('10@3150;5@3300;1@1000', tierWarnings, 3);
  assert.deepEqual(tiers, [
    { minQty: 5, unitPrice: 3300 },
    { minQty: 10, unitPrice: 3150 },
  ]);
  assert.equal(tierWarnings.length, 1);
});

test('buildImportPreviewFromSheets processes 2-sheet Excel data, counts duplicates, maps supplier SKUs, and reports missing SKU warnings', () => {
  const productSheet = {
    sheetName: 'Produk',
    rows: [
      [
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
      ],
      ['899001', 'Air Mineral 600ml', 'Minuman', 'botol', '2000', '3500', '50', '10', 'TRUE', 'PT Tirta', 'Dus=24@72000', '6@3200'],
      ['899002', 'Teh Botol', 'Minuman', 'botol', '3000', '5000', '24', '5', 'TRUE', '', '', ''],
    ],
  };

  const supplierSheet = {
    sheetName: 'Supplier',
    rows: [
      ['Nama Supplier', 'Telepon', 'Alamat', 'Catatan', 'Daftar SKU'],
      ['PT Tirta', '08111', 'Jakarta', 'Tempo 14h', '899001'],
      ['CV Baru', '08222', 'Bandung', '', '899002;UNKNOWN-SKU'],
    ],
  };

  const preview = buildImportPreviewFromSheets(
    [productSheet, supplierSheet],
    [],
    [makeExistingProduct('899002', 'Teh Botol Lama')],
    [makeExistingSupplier('PT Tirta')]
  );

  assert.equal(preview.errors.length, 0);
  assert.equal(preview.products.length, 2);
  assert.equal(preview.suppliers.length, 2);
  assert.equal(preview.newProductCount, 1); // 899001
  assert.equal(preview.existingProductCount, 1); // 899002
  assert.equal(preview.newSupplierCount, 1); // CV Baru
  assert.equal(preview.existingSupplierCount, 1); // PT Tirta
  assert.equal(preview.mappedRelationCount, 2); // PT Tirta::899001, CV Baru::899002
  assert.equal(preview.warnings.some((w) => w.includes('UNKNOWN-SKU')), true);
});
