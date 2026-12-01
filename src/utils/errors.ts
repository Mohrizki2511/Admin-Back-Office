import type { PosUser } from '../types/pos';

export type InternalErrorCode = 'VALIDATION' | 'AUTH' | 'FORBIDDEN' | 'OFFLINE' | 'NETWORK';

export class AppError extends Error {
  code: InternalErrorCode;

  constructor(code: InternalErrorCode, message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}

export function requireAdmin(user: PosUser | null): PosUser {
  if (!user) {
    throw new AppError('AUTH', 'Sesi berakhir, silakan masuk kembali.');
  }
  if (user.role !== 'admin' || user.isActive !== 'TRUE' || user.isDeleted === 'TRUE') {
    throw new AppError('FORBIDDEN', 'Akses ditolak. Fitur ini khusus admin.');
  }
  return user;
}

export function mapFirebaseError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  const rawMsg =
    error instanceof Error ? error.message : typeof error === 'string' ? error : String(error ?? '');
  const msgLower = rawMsg.toLowerCase();

  if (
    rawCode.includes('permission-denied') ||
    rawCode.includes('permission_denied') ||
    msgLower.includes('permission_denied') ||
    msgLower.includes('missing or insufficient permissions')
  ) {
    return new AppError('FORBIDDEN', 'Akses Firestore ditolak. Periksa Firestore Rules atau role akun Anda.');
  }

  if (
    rawCode.includes('unauthenticated') ||
    rawCode.includes('requires-recent-login') ||
    msgLower.includes('unauthenticated')
  ) {
    return new AppError('AUTH', 'Sesi autentikasi berakhir. Silakan login ulang.');
  }

  if (
    rawCode.includes('unavailable') ||
    rawCode.includes('deadline-exceeded') ||
    rawCode.includes('network-request-failed') ||
    msgLower.includes('offline') ||
    msgLower.includes('timeout') ||
    msgLower.includes('network')
  ) {
    return new AppError('NETWORK', 'Koneksi ke server Firebase terganggu.');
  }

  return new AppError('VALIDATION', rawMsg || 'Terjadi kesalahan saat memproses permintaan.');
}

export function isNetworkOrTimeoutError(error: unknown): boolean {
  const mapped = mapFirebaseError(error);
  return mapped.code === 'NETWORK' || mapped.code === 'OFFLINE';
}
