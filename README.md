# KasirPro Back-Office (Web Admin)

Aplikasi web **Back-Office Admin** untuk ekosistem KasirPro POS — dirancang untuk manajemen inventaris, mutasi stok, supplier & faktur masuk/retur, riwayat transaksi & VOID admin, pelanggan & kartu loyalitas Code 128, pengeluaran, riwayat shift, dasbor keuangan, ekspor 11 laporan (`.xlsx`, `.pdf`, `.csv`, `.png`), sinkronisasi offline-first Firestore, serta konfigurasi proyek Firebase dinamis.

> **Batasan Modul:** Sesuai spesifikasi back-office, aplikasi ini sengaja **tidak** memuat layar kasir penjualan (POS checkout, keranjang belanja, pembayaran nota baru, atau buka/tutup shift kasir). Seluruh operasi transaksi penjualan dilakukan oleh aplikasi Kasir (Android/POS) pada proyek Firebase yang sama.

---

## 1. Struktur Folder

```
├── firebase-applet-config.json   # Konfigurasi Firebase bawaan workspace (opsional)
├── firebase-blueprint.json       # Skema koleksi Firestore
├── firestore.rules               # Aturan keamanan Firestore (P7 RBAC admin/kasir)
├── vercel.json                   # Rewrite SPA untuk deploy ke Vercel
├── .env.example                  # Template variabel environment (VITE_FIREBASE_*)
└── src/
    ├── domain/
    │   ├── calculations.ts       # Rumus bisnis P5 (Omzet, HPP, Laba, Opname, Shift, Mutasi)
    │   └── calculations.test.ts  # Unit test logika bisnis
    ├── services/
    │   ├── firebaseConfig.ts     # Prioritas config: Custom Local > ENV Vercel > Built-in
    │   ├── firebase.ts           # Modular Firebase + persistentLocalCache + instance sekunder
    │   ├── demoStore.ts          # Data uji Mode Demo Lokal
    │   └── posRepository.ts      # Operasi CRUD, VOID, Faktur, Retur, Opname, Sync
    ├── utils/
    │   ├── code128.ts            # Generator Barcode Code 128 B/C (SVG + PNG)
    │   ├── currency.ts           # Pemformatan Rupiah & angka lokal Indonesia
    │   ├── errors.ts             # Pemetaan error Firebase ke bahasa Indonesia
    │   ├── exportReports.ts      # 11 jenis laporan Excel/PDF/CSV/PNG + Tarik DB Multi-sheet
    │   ├── mappers.ts            # Konversi toleran dokumen Firestore & generator ID
    │   ├── printHelper.ts        # Preferensi kertas 58/80mm & format teks WhatsApp
    │   └── time.ts               # Zona waktu wajib Asia/Jakarta (WIB)
    ├── components/               # Layout, UI shared, Scanner, PrintPreview, Modals & Sub-section
    └── pages/                    # LoginPage, TransactionsPage, ProductsPage, ReportsPage, MorePage
```

---

## 2. Menjalankan Secara Lokal

```bash
npm install
npm run dev       # Menjalankan server Vite di http://localhost:3000
```

### Pengujian & Build

```bash
npx tsx --test src/domain/calculations.test.ts src/utils/mappers.test.ts
npm run lint
npm run build
```

---

## 3. Panduan Koneksi ke Firebase (8 Langkah)

1. **Buat Proyek Firebase** di [Firebase Console](https://console.firebase.google.com).
2. **Daftarkan Aplikasi Web** (`</>`): salin `firebaseConfig` (atau gunakan `google-services.json` dari aplikasi Android kasir yang berbagi database yang sama).
3. **Aktifkan Authentication Email/Password**: buka *Authentication > Sign-in method > Email/Password > Enable*.
4. **Buat Akun Admin Pertama**: di *Authentication > Users > Add user*:
   - **Email:** `admin@kasirpro.local` *(pola wajib: `{username}@kasirpro.local`)*
   - **Password:** PIN 6 digit angka (contoh: `123456`)
5. **Aktifkan Cloud Firestore**: pilih *Start in production mode* dan region terdekat (misal `asia-southeast2` Jakarta).
6. **Buat Dokumen Awal**:
   - Koleksi `users`, Document ID **`admin`** (harus huruf kecil sama dengan bagian sebelum `@kasirpro.local`):
     ```json
     {
       "id": "admin",
       "username": "admin",
       "fullName": "Admin Toko",
       "role": "admin",
       "isActive": "TRUE",
       "isDeleted": "FALSE",
       "createdAt": "2026-11-30 08:00:00",
       "updatedAt": "2026-11-30 08:00:00"
     }
     ```
   - Koleksi `store_settings`, Document ID **`SET-DEFAULT`**:
     ```json
     {
       "id": "SET-DEFAULT",
       "storeName": "Nama Toko Anda",
       "storeAddress": "Alamat Toko",
       "storePhone": "08123456789",
       "receiptFooter": "Terima kasih atas kunjungan Anda!",
       "taxPercent": 0,
       "pointsPerAmount": 10000,
       "redeemPointValue": 100,
       "isDeleted": "FALSE",
       "createdAt": "2026-11-30 08:00:00",
       "updatedAt": "2026-11-30 08:00:00"
     }
     ```
7. **Terapkan Security Rules**: salin isi file `firestore.rules` pada proyek ini ke tab *Firestore Database > Rules* lalu klik **Publish**.
8. **Hubungkan dari Aplikasi**:
   - Bisa langsung menempel JSON `firebaseConfig` atau mengunggah `google-services.json` lewat tombol **Konfigurasi Firebase** di halaman Login atau tab **Lainnya > Firebase & Sinkron**, ATAU lewat Environment Variables Vercel di bawah.

---

## 4. Panduan Deploy Online ke Vercel

1. **Push kode ke GitHub** (atau gunakan Vercel CLI).
2. Buka [vercel.com](https://vercel.com) → **Add New Project** → pilih repository ini.
3. Pastikan konfigurasi build:
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   *(File `vercel.json` sudah disertakan agar routing `/transaksi`, `/produk`, `/laporan`, `/lainnya` tidak 404 saat di-refresh.)*
4. Tambahkan **Environment Variables** pada Vercel Project Settings:
   ```env
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=...
   VITE_FIREBASE_PROJECT_ID=...
   VITE_FIREBASE_STORAGE_BUCKET=...
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=...
   # Opsional jika menggunakan database Firestore selain (default):
   VITE_FIREBASE_DATABASE_ID=
   ```
5. Klik **Deploy**. Setelah aplikasi live (misal `https://kasirpro-admin.vercel.app`), salin domain Vercel Anda dan tambahkan ke **Firebase Console > Authentication > Settings > Authorized domains** agar login Firebase berjalan lancar.

---

## 5. Catatan Implementasi Web & Asumsi

- **Cetak Thermal (58mm / 80mm):** Pada browser web, pencetakan menggunakan dialog cetak sistem (`window.print()`) dengan stylesheet `@media print` khusus kertas 58mm/80mm yang kompatibel dengan printer thermal USB/Bluetooth OS maupun cetak PDF.
- **Pemindai Barcode:** Menggunakan kamera perangkat via `@zxing/browser` dengan fallback input manual jika kamera tidak tersedia.
- **Mode Demo Lokal:** Tersedia tombol **"Masuk Mode Demo Lokal"** di halaman Login untuk menguji seluruh fitur dan data contoh tanpa menunggu setup akun Firebase.
