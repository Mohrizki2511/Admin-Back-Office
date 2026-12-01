import React from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { useState } from 'react';
import { Button, Modal } from './ui/SharedUI';

const P7_FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isSignedIn() {
      return request.auth != null && request.auth.token.email != null;
    }
    function usernameKey() {
      return request.auth.token.email.split('@')[0].lower();
    }
    function userPath() {
      return /databases/$(database)/documents/users/$(usernameKey());
    }
    function isActiveUser() {
      return isSignedIn() && exists(userPath())
        && get(userPath()).data.get('isActive', 'FALSE') == 'TRUE'
        && get(userPath()).data.get('isDeleted', 'FALSE') != 'TRUE';
    }
    function isAdmin() {
      return isActiveUser() && get(userPath()).data.get('role', '') == 'admin';
    }

    match /users/{usernameLower} {
      allow get: if isSignedIn() && (usernameKey() == usernameLower || isAdmin());
      allow list, create, delete: if isAdmin();
      allow update: if isAdmin() || (isActiveUser() && usernameKey() == usernameLower
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['updatedAt']));
    }
    match /store_settings/{id} {
      allow read: if isActiveUser();
      allow write: if isAdmin();
    }
    match /products/{id} {
      allow read: if isActiveUser();
      allow create, delete: if isAdmin();
      allow update: if isAdmin() || (isActiveUser() && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['stock', 'updatedAt']));
    }
    match /stock_logs/{id} {
      allow read: if isActiveUser();
      allow create: if isAdmin() || (isActiveUser() && request.resource.data.type == 'SALE');
      allow update, delete: if isAdmin();
    }
    match /customers/{id} {
      allow read, create: if isActiveUser();
      allow update: if isAdmin() || (isActiveUser() && request.resource.data.get('isDeleted', 'FALSE') == resource.data.get('isDeleted', 'FALSE'));
      allow delete: if isAdmin();
    }
    match /transactions/{id} {
      allow read: if isActiveUser();
      allow create: if isActiveUser() && request.resource.data.status == 'COMPLETED';
      allow update, delete: if isAdmin();
    }
    match /shifts/{id} {
      allow read: if isAdmin() || (isActiveUser() && (resource.data.cashierUsername == usernameKey() || resource.data.userId == usernameKey()));
      allow create, update: if isAdmin() || (isActiveUser() && (request.resource.data.cashierUsername == usernameKey() || resource.data.userId == usernameKey()));
      allow delete: if isAdmin();
    }
    match /expenses/{id} {
      allow read, create: if isActiveUser();
      allow update, delete: if isAdmin();
    }
    match /suppliers/{id} {
      allow read, write: if isAdmin();
    }
    match /supplier_invoices/{id} {
      allow read, write: if isAdmin();
    }
    match /supplier_returns/{id} {
      allow read, write: if isAdmin();
    }
    match /supplier_debt_payments/{id} {
      allow read, write: if isAdmin();
    }
    match /_counters/{id} {
      allow read, create, update: if isActiveUser();
      allow delete: if isAdmin();
    }
  }
}`;

const INITIAL_ADMIN_DOC = `{
  "id": "admin",
  "username": "admin",
  "fullName": "Admin Toko",
  "role": "admin",
  "isActive": "TRUE",
  "isDeleted": "FALSE",
  "createdAt": "2026-11-30 08:00:00",
  "updatedAt": "2026-11-30 08:00:00"
}`;

const INITIAL_STORE_DOC = `{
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
}`;

const VERCEL_ENV_TEXT = `VITE_FIREBASE_API_KEY=AIzaSy...
VITE_FIREBASE_AUTH_DOMAIN=proyek-anda.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=proyek-anda
VITE_FIREBASE_STORAGE_BUCKET=proyek-anda.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=123456789012
VITE_FIREBASE_APP_ID=1:123456789012:web:abcdef123456
# Opsional jika memakai Firestore database selain (default):
# VITE_FIREBASE_DATABASE_ID=`;

function CopyBlock({ label, content }: { label: string; content: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="rounded-xl border border-white/10 bg-[#0B0F19] overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
        <span className="text-xs font-medium text-[#9AA5B8]">{label}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#1C2433] px-2.5 py-1 text-xs text-[#F3F6FC] hover:bg-[#253044] cursor-pointer"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-[#00FFAA]" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Disalin' : 'Salin'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-xs text-[#F3F6FC] leading-relaxed">{content}</pre>
    </div>
  );
}

export function FirebaseGuideModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const handleExportGuide = () => {
    const markdown = `# Panduan Koneksi Firebase & Deploy Vercel — KasirPro Back-Office

## A. 8 Langkah Setup Firebase
1. Buat Proyek Firebase di https://console.firebase.google.com
2. Daftarkan Aplikasi Web (ikon </>) lalu salin firebaseConfig, atau hubungkan via menu Konfigurasi Firebase di aplikasi ini.
3. Aktifkan Authentication > Sign-in method > Email/Password (Enable).
4. Buat akun Admin pertama di menu Authentication > Users:
   - Email: admin@kasirpro.local (pola: {username}@kasirpro.local)
   - Password: 6 digit angka PIN (contoh: 123456)
5. Aktifkan Cloud Firestore (Start in production mode, pilih lokasi asia-southeast2 / Jakarta atau asia-southeast1).
6. Isi data awal di Firestore:
   - Koleksi \`users\`, Document ID \`admin\`:
\`\`\`json
${INITIAL_ADMIN_DOC}
\`\`\`
   - Koleksi \`store_settings\`, Document ID \`SET-DEFAULT\`:
\`\`\`json
${INITIAL_STORE_DOC}
\`\`\`
7. Pasang Security Rules pada Firestore > Rules:
\`\`\`
${P7_FIRESTORE_RULES}
\`\`\`
8. Uji coba login menggunakan username \`admin\` + PIN 6 digit. Jika memakai Vercel, tambahkan domain \`.vercel.app\` Anda ke Authentication > Settings > Authorized domains.

## B. Panduan Deploy Online ke Vercel
1. Upload / push kode proyek ke GitHub (atau pakai Vercel CLI \`npx vercel\`).
2. Masuk ke https://vercel.com > Add New Project > pilih repository ini.
3. Pastikan Framework Preset: **Vite**, Build Command: \`npm run build\`, Output Directory: \`dist\`.
4. Tambahkan Environment Variables di Vercel:
\`\`\`env
${VERCEL_ENV_TEXT}
\`\`\`
5. Klik **Deploy**. Setelah live, salin domain Vercel (misal \`kasirpro-admin.vercel.app\`) lalu masukkan ke Firebase Console > Authentication > Settings > Authorized domains.
`;
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Panduan_Firebase_dan_Vercel_KasirPro.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Panduan 8 Langkah Firebase & Deploy Vercel"
      subtitle="Ikuti langkah berurutan untuk menghubungkan database Firebase & online di Vercel"
      maxWidth="max-w-3xl"
    >
      <div className="space-y-5 text-xs text-[#9AA5B8] leading-relaxed">
        <div className="flex justify-end">
          <Button size="sm" variant="secondary" onClick={handleExportGuide}>
            <Download className="h-3.5 w-3.5" />
            Ekspor Panduan (.md)
          </Button>
        </div>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-[#F3F6FC]">01. Buat Proyek Firebase</h3>
          <p>
            Buka Firebase Console (<span className="font-mono text-[#F3F6FC]">console.firebase.google.com</span>),
            klik Add Project, beri nama proyek (misal <span className="font-mono">kasirpro-toko</span>).
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-[#F3F6FC]">02. Daftarkan Aplikasi Web / Android</h3>
          <p>
            Di Project Settings, tambahkan aplikasi Web (<span className="font-mono">&lt;/&gt;</span>) untuk mendapatkan{' '}
            <span className="font-mono">firebaseConfig</span>. Untuk aplikasi Android kasir yang berbagi database sama,
            unduh <span className="font-mono">google-services.json</span>. Anda bisa mengimpor salah satunya lewat menu{' '}
            <span className="text-[#00FFAA]">Konfigurasi Firebase</span> di tab Lainnya.
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-[#F3F6FC]">03. Aktifkan Authentication Email/Password</h3>
          <p>
            Buka menu <span className="text-[#F3F6FC]">Authentication &gt; Sign-in method</span>, pilih{' '}
            <span className="text-[#F3F6FC]">Email/Password</span> lalu aktifkan (Enable).
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-[#F3F6FC]">04. Buat Akun Admin Pertama</h3>
          <p>
            Buka <span className="text-[#F3F6FC]">Authentication &gt; Users &gt; Add user</span>. Isi email dengan pola{' '}
            <span className="font-mono text-[#00FFAA]">username@kasirpro.local</span> (contoh:{' '}
            <span className="font-mono text-[#F3F6FC]">admin@kasirpro.local</span>) dan password berupa PIN 6 digit angka (contoh:{' '}
            <span className="font-mono text-[#F3F6FC]">123456</span>).
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-[#F3F6FC]">05. Aktifkan Cloud Firestore</h3>
          <p>
            Buka <span className="text-[#F3F6FC]">Firestore Database &gt; Create database</span>, pilih mode Production,
            dan pilih region terdekat (misal <span className="font-mono">asia-southeast2</span> Jakarta).
          </p>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-[#F3F6FC]">06. Isi Dokumen Awal (users &amp; store_settings)</h3>
          <p>
            Di Firestore Data, buat dokumen <span className="font-mono text-[#F3F6FC]">users/admin</span> dan{' '}
            <span className="font-mono text-[#F3F6FC]">store_settings/SET-DEFAULT</span> dengan isi berikut:
          </p>
          <CopyBlock label="Dokumen users/admin" content={INITIAL_ADMIN_DOC} />
          <CopyBlock label="Dokumen store_settings/SET-DEFAULT" content={INITIAL_STORE_DOC} />
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-[#F3F6FC]">07. Pasang Firestore Security Rules (P7)</h3>
          <p>Salin aturan di bawah ke tab Firestore Database &gt; Rules lalu klik Publish:</p>
          <CopyBlock label="firestore.rules" content={P7_FIRESTORE_RULES} />
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-[#F3F6FC]">08. Uji Coba &amp; Deploy Online di Vercel</h3>
          <ul className="list-disc pl-5 space-y-1">
            <li>Push proyek ke GitHub lalu impor di <span className="text-[#F3F6FC]">vercel.com</span> (Framework: Vite).</li>
            <li>Masukkan variabel environment di bawah pada Vercel Project Settings &gt; Environment Variables.</li>
            <li>Tambahkan domain <span className="font-mono">*.vercel.app</span> Anda ke Firebase Console &gt; Authentication &gt; Settings &gt; Authorized domains.</li>
            <li>Jika muncul pesan profil tidak terdaftar saat login: pastikan Document ID di koleksi <span className="font-mono">users</span> huruf kecil sama persis dengan bagian sebelum <span className="font-mono">@kasirpro.local</span>.</li>
          </ul>
          <CopyBlock label="Environment Variables untuk Vercel" content={VERCEL_ENV_TEXT} />
        </section>
      </div>
    </Modal>
  );
}
