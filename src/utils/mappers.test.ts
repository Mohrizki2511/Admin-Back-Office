import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCounterValue,
  parseItemsJson,
  toBoolFlag,
  toNumber,
} from './mappers';
import { toComparableDateKey } from './time';
import { formatRupiah } from './currency';

test('tolerant mappers parse string numbers, boolean flags, counters, and itemsJson', () => {
  assert.equal(toNumber('12500'), 12500);
  assert.equal(toNumber('invalid', 7), 7);
  assert.equal(toBoolFlag('TRUE'), true);
  assert.equal(toBoolFlag('1'), true);
  assert.equal(toBoolFlag(true), true);
  assert.equal(toBoolFlag('FALSE'), false);

  assert.equal(parseCounterValue({ seq: '14' }), 14);
  assert.equal(parseCounterValue({ count: 5 }), 5);
  assert.equal(parseCounterValue({ value: '9' }), 9);
  assert.equal(parseCounterValue(null), 0);

  const itemsFromString = parseItemsJson('[{"productId":"P1","productName":"Teh","qty":"3","price":"5000"}]');
  assert.equal(itemsFromString.length, 1);
  assert.equal(itemsFromString[0].qty, 3);
  assert.equal(itemsFromString[0].subtotal, 15000);
});

test('toComparableDateKey normalizes dd/MM/yyyy, yyyy-MM-dd, yyyyMMdd, and timestamps', () => {
  assert.equal(toComparableDateKey('30/11/2026'), '20261130');
  assert.equal(toComparableDateKey('2026-11-30'), '20261130');
  assert.equal(toComparableDateKey('20261130'), '20261130');
  assert.equal(toComparableDateKey('2026-11-30 14:25:00'), '20261130');
});

test('formatRupiah formats Indonesian Rupiah without decimals', () => {
  assert.equal(formatRupiah(1250000), 'Rp 1.250.000');
  assert.equal(formatRupiah(-5000), '-Rp 5.000');
});
