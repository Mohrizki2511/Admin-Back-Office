export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const absFormatted = Math.abs(safe).toLocaleString('id-ID');
  return safe < 0 ? `-Rp ${absFormatted}` : `Rp ${absFormatted}`;
}

export function formatSignedRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const absFormatted = Math.abs(safe).toLocaleString('id-ID');
  if (safe > 0) return `+Rp ${absFormatted}`;
  if (safe < 0) return `-Rp ${absFormatted}`;
  return `Rp 0`;
}

export function formatNumber(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return safe.toLocaleString('id-ID');
}
