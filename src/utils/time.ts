import type { DatePreset, DateRange } from '../types/pos';

const JAKARTA_TZ = 'Asia/Jakarta';

function getJakartaParts(date: Date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: JAKARTA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
    second: map.second,
  };
}

/** yyyy-MM-dd HH:mm:ss in Asia/Jakarta */
export function nowJakartaTimestamp(date: Date = new Date()): string {
  const p = getJakartaParts(date);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/** dd/MM/yyyy in Asia/Jakarta */
export function todayJakartaBusinessDate(date: Date = new Date()): string {
  const p = getJakartaParts(date);
  return `${p.day}/${p.month}/${p.year}`;
}

/** yyyy-MM-dd in Asia/Jakarta */
export function todayJakartaIsoDate(date: Date = new Date()): string {
  const p = getJakartaParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

/** yyyyMMdd in Asia/Jakarta */
export function todayJakartaKey(date: Date = new Date()): string {
  const p = getJakartaParts(date);
  return `${p.year}${p.month}${p.day}`;
}

/** yyyyMMddHHmmss in Asia/Jakarta */
export function nowJakartaCompact(date: Date = new Date()): string {
  const p = getJakartaParts(date);
  return `${p.year}${p.month}${p.day}${p.hour}${p.minute}${p.second}`;
}

/**
 * Accepts dd/MM/yyyy, yyyy-MM-dd, yyyyMMdd, or timestamp (yyyy-MM-dd HH:mm:ss / ISO)
 * and returns yyyyMMdd. Returns '' if unparseable.
 */
export function toComparableDateKey(input: unknown): string {
  if (typeof input !== 'string') return '';
  const s = input.trim();
  if (!s) return '';

  // Already yyyyMMdd
  if (/^\d{8}$/.test(s)) {
    return s;
  }

  // dd/MM/yyyy (optionally with trailing time)
  const dmyMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmyMatch) {
    return `${dmyMatch[3]}${dmyMatch[2]}${dmyMatch[1]}`;
  }

  // yyyy-MM-dd (optionally with trailing time / T)
  const ymdMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    return `${ymdMatch[1]}${ymdMatch[2]}${ymdMatch[3]}`;
  }

  // Fallback Date parse
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return todayJakartaKey(parsed);
  }

  return '';
}

/** Convert yyyyMMdd -> yyyy-MM-dd */
export function dkToIsoDate(dk: string): string {
  if (!/^\d{8}$/.test(dk)) return '';
  return `${dk.slice(0, 4)}-${dk.slice(4, 6)}-${dk.slice(6, 8)}`;
}

/** Convert yyyyMMdd -> dd/MM/yyyy */
export function dkToBusinessDate(dk: string): string {
  if (!/^\d{8}$/.test(dk)) return dk;
  return `${dk.slice(6, 8)}/${dk.slice(4, 6)}/${dk.slice(0, 4)}`;
}

/** Convert yyyy-MM-dd -> dd/MM/yyyy */
export function isoToBusinessDate(iso: string): string {
  const dk = toComparableDateKey(iso);
  return dk ? dkToBusinessDate(dk) : iso;
}

/** Convert dd/MM/yyyy -> yyyy-MM-dd */
export function businessToIsoDate(biz: string): string {
  const dk = toComparableDateKey(biz);
  return dk ? dkToIsoDate(dk) : biz;
}

export function addDaysJakartaKey(daysDelta: number, baseDate: Date = new Date()): string {
  const iso = todayJakartaIsoDate(baseDate);
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + daysDelta));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
}

export function getDateRangeForPreset(preset: DatePreset, customFromIso?: string, customToIso?: string): DateRange {
  const todayDk = todayJakartaKey();
  switch (preset) {
    case 'TODAY':
      return { preset: 'TODAY', fromDk: todayDk, toDk: todayDk };
    case '7DAYS':
      return { preset: '7DAYS', fromDk: addDaysJakartaKey(-6), toDk: todayDk };
    case 'MONTH':
      return { preset: 'MONTH', fromDk: `${todayDk.slice(0, 6)}01`, toDk: todayDk };
    case 'CUSTOM': {
      const f = toComparableDateKey(customFromIso) || todayDk;
      const t = toComparableDateKey(customToIso) || f;
      return f <= t
        ? { preset: 'CUSTOM', fromDk: f, toDk: t }
        : { preset: 'CUSTOM', fromDk: t, toDk: f };
    }
    case 'ALL':
    default:
      return { preset: 'ALL', fromDk: '00000000', toDk: '99999999' };
  }
}

export function isDkInRange(dk: string, range: DateRange): boolean {
  if (range.preset === 'ALL') return true;
  if (!dk) return false;
  return dk >= range.fromDk && dk <= range.toDk;
}

export function formatRangeLabel(range: DateRange): string {
  if (range.preset === 'ALL') return 'Semua Waktu';
  if (range.preset === 'TODAY') return `Hari Ini (${dkToBusinessDate(range.fromDk)})`;
  if (range.preset === '7DAYS') return `7 Hari Terakhir (${dkToBusinessDate(range.fromDk)} – ${dkToBusinessDate(range.toDk)})`;
  if (range.preset === 'MONTH') return `Bulan Ini (${dkToBusinessDate(range.fromDk)} – ${dkToBusinessDate(range.toDk)})`;
  return `${dkToBusinessDate(range.fromDk)} – ${dkToBusinessDate(range.toDk)}`;
}

/** Matches Android FormatUtils.apiDateToDisplay / formatDateDisplay: dd/MM/yyyy */
export function formatDateDisplay(raw: string | undefined | null): string {
  if (!raw || !raw.trim()) return '-';
  const trimmed = raw.trim();
  const dk = toComparableDateKey(trimmed);
  if (dk && /^\d{8}$/.test(dk)) {
    return dkToBusinessDate(dk);
  }
  return trimmed;
}

/** Matches Android FormatUtils.toApiDateKey: yyyy-MM-dd */
export function toApiDateKey(raw: string | undefined | null): string {
  if (!raw || !raw.trim()) return '';
  const trimmed = raw.trim();
  const dk = toComparableDateKey(trimmed);
  if (dk && /^\d{8}$/.test(dk)) {
    return dkToIsoDate(dk);
  }
  return trimmed.length >= 10 ? trimmed.slice(0, 10) : trimmed;
}

/** Matches Android FormatUtils.formatDateTimeDisplay: dd/MM/yyyy HH:mm */
export function formatDateTimeDisplay(raw: string | undefined | null): string {
  if (!raw || !raw.trim()) return '-';
  const trimmed = raw.trim();
  // Match yyyy-MM-dd HH:mm[:ss] or yyyy-MM-ddTHH:mm[:ss]
  const ymdTime = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/);
  if (ymdTime) {
    return `${ymdTime[3]}/${ymdTime[2]}/${ymdTime[1]} ${ymdTime[4]}:${ymdTime[5]}`;
  }
  // Match dd/MM/yyyy HH:mm[:ss]
  const dmyTime = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})/);
  if (dmyTime) {
    return `${dmyTime[1]}/${dmyTime[2]}/${dmyTime[3]} ${dmyTime[4]}:${dmyTime[5]}`;
  }
  // Date-only fallback
  const ymdOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdOnly) {
    return `${ymdOnly[3]}/${ymdOnly[2]}/${ymdOnly[1]} 00:00`;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const p = getJakartaParts(parsed);
    return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
  }
  return trimmed;
}
