/**
 * Code 128 (Auto B/C switching for >= 4 consecutive digits) encoder
 * with 10-module quiet zone per KasirPro spec P6.7.
 */

const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_B = 104;
const START_C = 105;
const CODE_C = 99;
const CODE_B = 100;
const STOP = 106;

function isDigitRun(str: string, index: number, minLen: number): boolean {
  if (index + minLen > str.length) return false;
  for (let i = 0; i < minLen; i++) {
    const ch = str.charCodeAt(index + i);
    if (ch < 48 || ch > 57) return false;
  }
  return true;
}

export function encodeCode128(text: string): number[] {
  const sanitized = (text || '0000').replace(/[^\x20-\x7E]/g, '');
  const safeText = sanitized.length > 0 ? sanitized : '0000';
  const codes: number[] = [];

  let i = 0;
  let inC = isDigitRun(safeText, 0, 4);
  codes.push(inC ? START_C : START_B);

  while (i < safeText.length) {
    if (inC) {
      if (isDigitRun(safeText, i, 2)) {
        codes.push(parseInt(safeText.slice(i, i + 2), 10));
        i += 2;
      } else {
        codes.push(CODE_B);
        inC = false;
      }
    } else {
      if (isDigitRun(safeText, i, 4)) {
        codes.push(CODE_C);
        inC = true;
      } else {
        const charCode = safeText.charCodeAt(i);
        codes.push(Math.max(0, Math.min(94, charCode - 32)));
        i += 1;
      }
    }
  }

  let checksum = codes[0];
  for (let idx = 1; idx < codes.length; idx++) {
    checksum += codes[idx] * idx;
  }
  codes.push(checksum % 103);
  codes.push(STOP);

  return codes;
}

export interface BarcodeBar {
  x: number;
  width: number;
}

export function buildCode128Bars(text: string, quietZoneModules = 10): { bars: BarcodeBar[]; totalModules: number } {
  const codes = encodeCode128(text);
  const bars: BarcodeBar[] = [];
  let cursor = quietZoneModules;

  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code] ?? CODE128_PATTERNS[0];
    for (let p = 0; p < pattern.length; p++) {
      const w = parseInt(pattern[p], 10);
      if (p % 2 === 0) {
        bars.push({ x: cursor, width: w });
      }
      cursor += w;
    }
  }

  return { bars, totalModules: cursor + quietZoneModules };
}

export function renderCode128DataUrl(text: string, height = 84, moduleWidth = 2): string {
  const { bars, totalModules } = buildCode128Bars(text, 10);
  const canvas = document.createElement('canvas');
  canvas.width = totalModules * moduleWidth;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000000';
  for (const bar of bars) {
    ctx.fillRect(bar.x * moduleWidth, 6, bar.width * moduleWidth, height - 12);
  }
  return canvas.toDataURL('image/png');
}
