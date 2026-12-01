# Security Specification — KasirPro Back-Office Firestore Rules

## 1. Data Invariants
1. Hanya pengguna yang terautentikasi (`request.auth != null && request.auth.token.email != null`), terdaftar pada `users/{usernameKey()}`, berstatus `isActive == 'TRUE'`, dan `isDeleted != 'TRUE'` yang diizinkan mengakses database.
2. Pengguna dengan `role == 'admin'` memiliki akses penuh atas Back-Office (termasuk `users`, `store_settings`, `products`, `suppliers`, `supplier_invoices`, `supplier_returns`, VOID `transactions`, soft-delete `customers` & `expenses`).
3. Pengguna `kasir` (untuk kompatibilitas aplikasi kasir Android pada database yang sama) tidak dapat melihat daftar user lain, tidak dapat mengakses koleksi `suppliers`, `supplier_invoices`, `supplier_returns`, tidak dapat melakukan VOID atau menghapus transaksi, dan tidak dapat menghapus data master/pengeluaran.
4. Pengguna biasa hanya dapat membaca profil miliknya sendiri atau memperbarui `updatedAt` saat ganti PIN sendiri. Admin tidak dapat mencabut status admin/aktif dirinya sendiri di UI, dan seluruh field dibatasi ukuran & tipe datanya.
5. Semua document ID wajib lolos `isValidId()` (`^[a-zA-Z0-9._-]+$`, max 128 karakter).

## 2. Dirty Dozen Attack Payloads (Wajib Ditolak `PERMISSION_DENIED`)
1. Unauthenticated read ke `/products/PRD-1` -> ditolak (`isActiveUser()` gagal).
2. Inactive user (`isActive: "FALSE"`) membaca `/transactions/TRX-1` -> ditolak.
3. Soft-deleted user (`isDeleted: "TRUE"`) menulis `/products/PRD-1` -> ditolak.
4. Kasir membaca `/suppliers/SUP-1` -> ditolak (`isAdmin()` wajib).
5. Kasir membuat `/supplier_invoices/FKT-1` -> ditolak (`isAdmin()` wajib).
6. Kasir melakukan VOID pada `/transactions/TRX-1` (update `status: "VOID"`) -> ditolak (`isAdmin()` wajib).
7. Kasir menghapus `/products/PRD-1` atau `/expenses/EXP-1` -> ditolak.
8. Non-admin mengubah `role` miliknya menjadi `"admin"` pada `/users/kasir1` -> ditolak (`affectedKeys().hasOnly(['updatedAt'])`).
9. Shadow field injection (`isSuperAdmin: true`) pada `/users/admin` -> ditolak (`hasOnly` / key validation).
10. Resource poisoning dengan `name` > 160 karakter pada `/products/PRD-1` -> ditolak.
11. Unbounded `productIds` array (> 5000 item) atau tipe non-string pada `/suppliers/SUP-1` -> ditolak.
12. Query scraping ke `/users` oleh non-admin -> ditolak (`isAdmin()` wajib untuk `list`).
