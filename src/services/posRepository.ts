import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  waitForPendingWrites,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  calculateReturnedQtyByProduct,
  calculateVoidCustomerCorrection,
  isSupplierInvoicePaid,
  matchesProductBarcode,
  mergeSupplierInvoiceItems,
} from '../domain/calculations';
import type {
  Customer,
  Expense,
  PosUser,
  Product,
  ProductUnitOption,
  Shift,
  StockLog,
  StoreSettings,
  Supplier,
  SupplierDebtPayment,
  SupplierInvoice,
  SupplierReturn,
  Transaction,
  UserRole,
  WholesaleTier,
} from '../types/pos';
import { AppError, isNetworkOrTimeoutError, mapFirebaseError, requireAdmin } from '../utils/errors';
import {
  encodeAdditionalUnitsToJson,
  encodeWholesaleTiersToJson,
  formatSequentialId,
  fromBoolFlag,
  generateClientId,
  generateExpenseId,
  generateOfflineStockLogId,
  generateTimestampId,
  mapCustomer,
  mapExpense,
  mapProduct,
  mapShift,
  mapStockLog,
  mapStoreSettings,
  mapSupplier,
  mapSupplierDebtPayment,
  mapSupplierInvoice,
  mapSupplierReturn,
  mapTransaction,
  mapUser,
  parseCounterValue,
} from '../utils/mappers';
import type {
  ImportDuplicateMode,
  ImportProductPayload,
  ImportSupplierPayload,
} from '../utils/productSupplierImporter';
import {
  businessToIsoDate,
  isoToBusinessDate,
  nowJakartaTimestamp,
  todayJakartaBusinessDate,
  todayJakartaKey,
  toComparableDateKey,
} from '../utils/time';
import {
  createSeedDemoDatabase,
  isDemoModeActive,
  loadDemoDb,
  saveDemoDb,
  setDemoModeActive,
} from './demoStore';
import {
  OperationType,
  getFirebaseServices,
  getSecondaryAuth,
  handleFirestoreError,
  readDocOnlineOrCache,
  readQueryOnlineOrCache,
} from './firebase';

const LOCAL_SESSION_KEY = 'kasirpro_session_user';
const LOCAL_SETTINGS_KEY = 'kasirpro_store_settings';
const LOCAL_PENDING_COUNT_KEY = 'kasirpro_pending_writes';

export function getCachedSessionUser(): PosUser | null {
  try {
    const raw = localStorage.getItem(LOCAL_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PosUser;
  } catch {
    return null;
  }
}

export function setCachedSessionUser(user: PosUser | null): void {
  try {
    if (user) {
      localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(LOCAL_SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

export function getCachedStoreSettings(): StoreSettings {
  try {
    const raw = localStorage.getItem(LOCAL_SETTINGS_KEY);
    if (raw) return JSON.parse(raw) as StoreSettings;
  } catch {
    // ignore
  }
  return {
    id: 'SET-DEFAULT',
    storeName: 'KasirPro Store',
    storeAddress: '',
    storePhone: '',
    receiptFooter: 'Terima kasih atas kunjungan Anda!',
    taxPercent: 0,
    pointsPerAmount: 10000,
    redeemPointValue: 100,
    isDeleted: 'FALSE',
    createdAt: '',
    updatedAt: '',
  };
}

export function setCachedStoreSettings(settings: StoreSettings): void {
  try {
    localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function getPendingWritesCount(): number {
  try {
    return Number(localStorage.getItem(LOCAL_PENDING_COUNT_KEY) || '0') || 0;
  } catch {
    return 0;
  }
}

function setPendingWritesCount(n: number): void {
  try {
    localStorage.setItem(LOCAL_PENDING_COUNT_KEY, String(Math.max(0, n)));
  } catch {
    // ignore
  }
}

function ensureOnline(message: string): void {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new AppError('OFFLINE', message);
  }
}

// ============================================================================
// AUTHENTICATION & ACCOUNTS (P6.1)
// ============================================================================

export async function loginWithUsernameAndPin(usernameInput: string, pinInput: string): Promise<PosUser> {
  const username = usernameInput.trim();
  const pin = pinInput.trim();
  if (!username || !/^\d{6}$/.test(pin)) {
    throw new AppError('VALIDATION', 'Masukkan username dan PIN 6 digit.');
  }

  setDemoModeActive(false);
  const { auth, db } = getFirebaseServices();
  const usernameLower = username.toLowerCase();
  const email = `${usernameLower}@kasirpro.local`;

  try {
    await signInWithEmailAndPassword(auth, email, pin);
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (
      code === 'auth/wrong-password' ||
      code === 'auth/invalid-credential' ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email'
    ) {
      throw new AppError('AUTH', 'Username atau PIN salah.');
    }
    if (code === 'auth/too-many-requests') {
      throw new AppError('AUTH', 'Terlalu banyak percobaan gagal. Coba lagi beberapa saat lagi.');
    }
    if (code === 'auth/network-request-failed') {
      throw new AppError('NETWORK', 'Gagal terhubung ke Firebase Auth. Periksa koneksi internet Anda.');
    }
    throw mapFirebaseError(err);
  }

  try {
    let profile: PosUser | null = null;
    const directRef = doc(db, 'users', usernameLower);
    const directSnap = await readDocOnlineOrCache(directRef, `users/${usernameLower}`);
    if (directSnap.exists()) {
      profile = mapUser(directSnap.id, directSnap.data() as Record<string, unknown>);
    } else {
      const usersQ = query(collection(db, 'users'), where('isDeleted', '==', 'FALSE'));
      const snap = await readQueryOnlineOrCache(usersQ, 'users');
      for (const d of snap.docs) {
        const mapped = mapUser(d.id, d.data() as Record<string, unknown>);
        if (mapped.username.toLowerCase() === usernameLower || mapped.id.toLowerCase() === usernameLower) {
          profile = mapped;
          break;
        }
      }
    }

    if (!profile || profile.isDeleted === 'TRUE') {
      await signOut(auth);
      throw new AppError('AUTH', `Profil akun "${username}" belum terdaftar di Firestore koleksi users.`);
    }
    if (profile.isActive !== 'TRUE') {
      await signOut(auth);
      throw new AppError('FORBIDDEN', 'Akun ini berstatus nonaktif. Hubungi admin.');
    }
    if (profile.role !== 'admin') {
      await signOut(auth);
      throw new AppError('FORBIDDEN', 'Aplikasi ini khusus admin.');
    }

    setCachedSessionUser(profile);
    await fetchStoreSettings().catch(() => null);
    return profile;
  } catch (err) {
    if (err instanceof AppError) throw err;
    await signOut(auth).catch(() => null);
    throw mapFirebaseError(err);
  }
}

export async function loginDemoAdmin(usernameInput = 'admin', pinInput = '123456'): Promise<PosUser> {
  const username = usernameInput.trim().toLowerCase();
  const pin = pinInput.trim();
  if (!username || !/^\d{6}$/.test(pin)) {
    throw new AppError('VALIDATION', 'Masukkan username dan PIN 6 digit.');
  }
  const db = loadDemoDb();
  const user = db.users.find((u) => u.username.toLowerCase() === username && u.isDeleted !== 'TRUE');
  if (!user) {
    throw new AppError('AUTH', `Profil akun "${usernameInput}" belum terdaftar di koleksi users.`);
  }
  if (user.isActive !== 'TRUE') {
    throw new AppError('FORBIDDEN', 'Akun ini berstatus nonaktif. Hubungi admin.');
  }
  if (user.role !== 'admin') {
    throw new AppError('FORBIDDEN', 'Aplikasi ini khusus admin.');
  }
  if (pin !== '123456') {
    throw new AppError('AUTH', 'Username atau PIN salah. (Mode Demo memakai PIN 123456)');
  }
  setDemoModeActive(true);
  setCachedSessionUser(user);
  setCachedStoreSettings(db.store_settings);
  return user;
}

export async function logoutSession(): Promise<void> {
  setCachedSessionUser(null);
  if (isDemoModeActive()) {
    setDemoModeActive(false);
    return;
  }
  try {
    const { auth } = getFirebaseServices();
    await signOut(auth);
  } catch {
    // ignore signOut failure
  }
}

export async function restoreSession(): Promise<PosUser | null> {
  if (isDemoModeActive()) {
    const cached = getCachedSessionUser();
    if (cached && cached.role === 'admin' && cached.isActive === 'TRUE' && cached.isDeleted !== 'TRUE') {
      return cached;
    }
    return null;
  }
  const { auth, db } = getFirebaseServices();
  const current = auth.currentUser;
  if (!current || !current.email) return null;
  const usernameKey = current.email.split('@')[0].toLowerCase();
  try {
    const snap = await readDocOnlineOrCache(doc(db, 'users', usernameKey), `users/${usernameKey}`);
    if (!snap.exists()) return getCachedSessionUser();
    const profile = mapUser(snap.id, snap.data() as Record<string, unknown>);
    if (profile.isDeleted === 'TRUE' || profile.isActive !== 'TRUE' || profile.role !== 'admin') {
      await signOut(auth);
      setCachedSessionUser(null);
      return null;
    }
    setCachedSessionUser(profile);
    return profile;
  } catch {
    return getCachedSessionUser();
  }
}

export async function changeOwnPin(
  currentUser: PosUser,
  oldPin: string,
  newPin: string,
  confirmPin: string
): Promise<void> {
  requireAdmin(currentUser);
  if (!/^\d{6}$/.test(oldPin) || !/^\d{6}$/.test(newPin)) {
    throw new AppError('VALIDATION', 'PIN lama dan PIN baru wajib 6 digit angka.');
  }
  if (newPin !== confirmPin) {
    throw new AppError('VALIDATION', 'Konfirmasi PIN baru tidak cocok.');
  }
  ensureOnline('Koneksi internet dibutuhkan untuk mengganti PIN.');

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    if (oldPin !== '123456') {
      throw new AppError('AUTH', 'PIN lama tidak sesuai.');
    }
    const idx = demoDb.users.findIndex((u) => u.id === currentUser.id);
    if (idx >= 0) {
      demoDb.users[idx].updatedAt = nowJakartaTimestamp();
      saveDemoDb(demoDb);
    }
    return;
  }

  const { auth, db } = getFirebaseServices();
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new AppError('AUTH', 'Sesi autentikasi berakhir. Silakan login ulang.');
  }

  try {
    const cred = EmailAuthProvider.credential(user.email, oldPin);
    await reauthenticateWithCredential(user, cred);
    await updatePassword(user, newPin);
    await updateDoc(doc(db, 'users', currentUser.id), {
      updatedAt: nowJakartaTimestamp(),
    });
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      throw new AppError('AUTH', 'PIN lama tidak sesuai.');
    }
    if (code === 'auth/network-request-failed') {
      throw new AppError('NETWORK', 'Koneksi internet dibutuhkan untuk mengganti PIN.');
    }
    throw mapFirebaseError(err);
  }
}

export async function fetchUsers(): Promise<PosUser[]> {
  if (isDemoModeActive()) {
    return loadDemoDb()
      .users.filter((u) => u.isDeleted !== 'TRUE')
      .sort((a, b) => a.username.localeCompare(b.username, 'id'));
  }
  const { db } = getFirebaseServices();
  const snap = await readQueryOnlineOrCache(collection(db, 'users'), 'users');
  return snap.docs
    .map((d) => mapUser(d.id, d.data() as Record<string, unknown>))
    .filter((u) => u.isDeleted !== 'TRUE')
    .sort((a, b) => a.username.localeCompare(b.username, 'id'));
}

export async function createUserAccount(
  adminUser: PosUser,
  input: { username: string; fullName: string; pin: string; role: UserRole; isActive: boolean }
): Promise<PosUser> {
  requireAdmin(adminUser);
  ensureOnline('Pembuatan akun baru membutuhkan koneksi internet.');

  const username = input.username.trim();
  const fullName = input.fullName.trim();
  const pin = input.pin.trim();

  if (!/^[a-zA-Z0-9._-]{3,50}$/.test(username)) {
    throw new AppError('VALIDATION', 'Username harus 3–50 karakter (huruf, angka, titik, underscore, strip).');
  }
  if (!fullName || fullName.length > 100) {
    throw new AppError('VALIDATION', 'Nama lengkap wajib diisi (maksimal 100 karakter).');
  }
  if (!/^\d{6}$/.test(pin)) {
    throw new AppError('VALIDATION', 'PIN awal wajib 6 digit angka.');
  }

  const usernameLower = username.toLowerCase();
  const existing = await fetchUsers();
  if (existing.some((u) => u.username.toLowerCase() === usernameLower || u.id.toLowerCase() === usernameLower)) {
    throw new AppError('VALIDATION', `Username "${username}" sudah terdaftar.`);
  }

  const now = nowJakartaTimestamp();
  const newUser: PosUser = {
    id: usernameLower,
    username,
    fullName,
    role: input.role,
    isActive: fromBoolFlag(input.isActive),
    isDeleted: 'FALSE',
    createdAt: now,
    updatedAt: now,
  };

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    demoDb.users.push(newUser);
    saveDemoDb(demoDb);
    return newUser;
  }

  const { db } = getFirebaseServices();
  const secondaryAuth = getSecondaryAuth();
  try {
    await createUserWithEmailAndPassword(secondaryAuth, `${usernameLower}@kasirpro.local`, pin);
    await signOut(secondaryAuth);
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (code === 'auth/email-already-in-use') {
      throw new AppError('VALIDATION', `Akun Auth untuk "${usernameLower}@kasirpro.local" sudah ada di Firebase.`);
    }
    throw mapFirebaseError(err);
  }

  try {
    await setDoc(doc(db, 'users', usernameLower), newUser);
    return newUser;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${usernameLower}`);
  }
}

export async function updateUserAccount(
  adminUser: PosUser,
  targetUser: PosUser,
  updates: { fullName: string; role: UserRole; isActive: boolean }
): Promise<PosUser> {
  requireAdmin(adminUser);
  const fullName = updates.fullName.trim();
  if (!fullName || fullName.length > 100) {
    throw new AppError('VALIDATION', 'Nama lengkap wajib diisi (maksimal 100 karakter).');
  }
  if (targetUser.id === adminUser.id) {
    if (!updates.isActive) {
      throw new AppError('VALIDATION', 'Admin tidak dapat menonaktifkan akunnya sendiri.');
    }
    if (updates.role !== 'admin') {
      throw new AppError('VALIDATION', 'Admin tidak dapat menurunkan role akunnya sendiri.');
    }
  }

  const updated: PosUser = {
    ...targetUser,
    fullName,
    role: updates.role,
    isActive: fromBoolFlag(updates.isActive),
    updatedAt: nowJakartaTimestamp(),
  };

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const idx = demoDb.users.findIndex((u) => u.id === targetUser.id);
    if (idx >= 0) {
      demoDb.users[idx] = updated;
      saveDemoDb(demoDb);
    }
    return updated;
  }

  const { db } = getFirebaseServices();
  try {
    await setDoc(doc(db, 'users', targetUser.id), updated, { merge: true });
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.id}`);
  }
}

export async function softDeleteUserAccount(adminUser: PosUser, targetUser: PosUser): Promise<void> {
  requireAdmin(adminUser);
  if (targetUser.id === adminUser.id) {
    throw new AppError('VALIDATION', 'Admin tidak dapat menghapus akunnya sendiri.');
  }
  const now = nowJakartaTimestamp();
  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const idx = demoDb.users.findIndex((u) => u.id === targetUser.id);
    if (idx >= 0) {
      demoDb.users[idx] = { ...demoDb.users[idx], isDeleted: 'TRUE', isActive: 'FALSE', updatedAt: now };
      saveDemoDb(demoDb);
    }
    return;
  }
  const { db } = getFirebaseServices();
  try {
    await updateDoc(doc(db, 'users', targetUser.id), {
      isDeleted: 'TRUE',
      isActive: 'FALSE',
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${targetUser.id}`);
  }
}

// ============================================================================
// STORE SETTINGS (P6.2)
// ============================================================================

export async function fetchStoreSettings(): Promise<StoreSettings> {
  if (isDemoModeActive()) {
    const settings = loadDemoDb().store_settings;
    setCachedStoreSettings(settings);
    return settings;
  }
  const { db } = getFirebaseServices();
  const defaultRef = doc(db, 'store_settings', 'SET-DEFAULT');
  const snap = await readDocOnlineOrCache(defaultRef, 'store_settings/SET-DEFAULT');
  if (snap.exists()) {
    const mapped = mapStoreSettings(snap.id, snap.data() as Record<string, unknown>);
    setCachedStoreSettings(mapped);
    return mapped;
  }
  const q = query(collection(db, 'store_settings'), where('isDeleted', '==', 'FALSE'));
  const listSnap = await readQueryOnlineOrCache(q, 'store_settings');
  if (!listSnap.empty) {
    const first = listSnap.docs[0];
    const mapped = mapStoreSettings(first.id, first.data() as Record<string, unknown>);
    setCachedStoreSettings(mapped);
    return mapped;
  }
  return getCachedStoreSettings();
}

export async function saveStoreSettings(
  adminUser: PosUser,
  input: Omit<StoreSettings, 'isDeleted' | 'createdAt' | 'updatedAt'>
): Promise<StoreSettings> {
  requireAdmin(adminUser);
  const storeName = input.storeName.trim();
  if (!storeName || storeName.length > 120) {
    throw new AppError('VALIDATION', 'Nama toko wajib diisi (maksimal 120 karakter).');
  }
  if (input.taxPercent < 0 || input.taxPercent > 100) {
    throw new AppError('VALIDATION', 'Pajak persen harus berada di antara 0 hingga 100.');
  }
  if (input.pointsPerAmount < 0) {
    throw new AppError('VALIDATION', 'Poin per nominal belanja minimal 0.');
  }
  if (input.redeemPointValue < 1) {
    throw new AppError('VALIDATION', 'Nilai tukar 1 poin minimal Rp 1.');
  }

  const existing = await fetchStoreSettings().catch(() => null);
  const now = nowJakartaTimestamp();
  const docId = existing?.id || input.id || 'SET-DEFAULT';
  const payload: StoreSettings = {
    id: docId,
    storeName,
    storeAddress: input.storeAddress.trim(),
    storePhone: input.storePhone.trim(),
    receiptFooter: input.receiptFooter.trim() || 'Terima kasih atas kunjungan Anda!',
    taxPercent: Number(input.taxPercent),
    pointsPerAmount: Number(input.pointsPerAmount),
    redeemPointValue: Number(input.redeemPointValue),
    isDeleted: 'FALSE',
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  setCachedStoreSettings(payload);

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    demoDb.store_settings = payload;
    saveDemoDb(demoDb);
    return payload;
  }

  const { db } = getFirebaseServices();
  try {
    await setDoc(doc(db, 'store_settings', docId), payload, { merge: true });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `store_settings/${docId}`);
  }
}

// ============================================================================
// PRODUCTS (P6.3)
// ============================================================================

export async function fetchProducts(): Promise<Product[]> {
  if (isDemoModeActive()) {
    return loadDemoDb().products.filter((p) => p.isDeleted !== 'TRUE');
  }
  const { db } = getFirebaseServices();
  const q = query(collection(db, 'products'), where('isDeleted', '==', 'FALSE'));
  const snap = await readQueryOnlineOrCache(q, 'products');
  return snap.docs.map((d) => mapProduct(d.id, d.data() as Record<string, unknown>));
}

export async function saveProduct(
  adminUser: PosUser,
  input: {
    id?: string;
    sku: string;
    name: string;
    category: string;
    unit: string;
    costPrice: number;
    sellPrice: number;
    stock: number;
    minStock: number;
    isActive: boolean;
    additionalUnits?: ProductUnitOption[];
    wholesaleTiers?: WholesaleTier[];
  }
): Promise<Product> {
  requireAdmin(adminUser);
  const name = input.name.trim();
  const sku = input.sku.trim();
  const cleanUnit = input.unit.trim() || 'pcs';
  const cleanCategory = input.category.trim() || 'Umum';
  if (
    !name ||
    input.costPrice < 0 ||
    input.sellPrice < 0 ||
    input.stock < 0 ||
    input.minStock < 0 ||
    !Number.isFinite(input.costPrice) ||
    !Number.isFinite(input.sellPrice)
  ) {
    throw new AppError('VALIDATION', 'Data produk tidak valid.');
  }

  const seenUnits = new Set<string>([cleanUnit.toLowerCase()]);
  const cleanedUnits: ProductUnitOption[] = [];
  for (const u of input.additionalUnits ?? []) {
    const unitName = u.unitName.trim();
    const factor = Math.floor(u.conversionFactor);
    if (!unitName || factor < 2) continue;
    const key = unitName.toLowerCase();
    if (seenUnits.has(key)) continue;
    seenUnits.add(key);
    cleanedUnits.push({
      unitName,
      conversionFactor: factor,
      sellPrice: Math.max(0, Number(u.sellPrice) || 0),
      barcode: (u.barcode || '').trim(),
    });
  }

  const tierMap = new Map<number, WholesaleTier>();
  for (const t of input.wholesaleTiers ?? []) {
    const minQty = Math.floor(t.minQty);
    const unitPrice = Number(t.unitPrice) || 0;
    if (minQty < 2 || unitPrice <= 0) continue;
    tierMap.set(minQty, { minQty, unitPrice });
  }
  const cleanedTiers = Array.from(tierMap.values()).sort((a, b) => a.minQty - b.minQty);

  const localBarcodes: string[] = [];
  if (sku) localBarcodes.push(sku.toLowerCase());
  cleanedUnits.forEach((u) => {
    if (u.barcode) localBarcodes.push(u.barcode.toLowerCase());
  });
  if (new Set(localBarcodes).size !== localBarcodes.length) {
    throw new AppError('VALIDATION', 'Barcode antar satuan dalam satu produk tidak boleh sama.');
  }

  const allProducts = await fetchProducts();
  const otherProducts = allProducts.filter((p) => p.id !== input.id && p.isDeleted !== 'TRUE');
  if (sku) {
    const duplicate = otherProducts.find((p) => matchesProductBarcode(p, sku));
    if (duplicate) {
      throw new AppError('VALIDATION', `SKU/Barcode "${sku}" sudah digunakan produk "${duplicate.name}".`);
    }
  }
  for (const u of cleanedUnits) {
    if (!u.barcode) continue;
    const duplicate = otherProducts.find((p) => matchesProductBarcode(p, u.barcode));
    if (duplicate) {
      throw new AppError(
        'VALIDATION',
        `Barcode satuan "${u.barcode}" sudah digunakan produk "${duplicate.name}".`
      );
    }
  }

  const now = nowJakartaTimestamp();
  const existing = input.id ? allProducts.find((p) => p.id === input.id) : undefined;
  const id = existing ? existing.id : generateTimestampId('PRD');
  const additionalUnitsJson = encodeAdditionalUnitsToJson(cleanedUnits);
  const wholesaleTiersJson = encodeWholesaleTiersToJson(cleanedTiers);

  const firestoreProductDoc = {
    id,
    clientId: existing?.clientId || generateClientId(),
    sku,
    name,
    category: cleanCategory,
    unit: cleanUnit,
    costPrice: Number(input.costPrice),
    ...(existing?.previousCostPrice !== undefined ? { previousCostPrice: existing.previousCostPrice } : {}),
    sellPrice: Number(input.sellPrice),
    stock: existing ? existing.stock : Number(input.stock),
    minStock: Number(input.minStock),
    additionalUnitsJson,
    wholesaleTiersJson,
    isActive: fromBoolFlag(input.isActive),
    isDeleted: 'FALSE' as const,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  const product: Product = {
    ...firestoreProductDoc,
    additionalUnits: cleanedUnits,
    wholesaleTiers: cleanedTiers,
  };

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const idx = demoDb.products.findIndex((p) => p.id === id);
    if (idx >= 0) demoDb.products[idx] = product;
    else demoDb.products.unshift(product);
    saveDemoDb(demoDb);
    return product;
  }

  const { db } = getFirebaseServices();
  try {
    await setDoc(doc(db, 'products', id), firestoreProductDoc, { merge: true });
    return product;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `products/${id}`);
  }
}

export async function importProductsAndSuppliers(
  adminUser: PosUser,
  params: {
    products: ImportProductPayload[];
    suppliers: ImportSupplierPayload[];
    duplicateMode: ImportDuplicateMode;
  }
): Promise<{
  createdProducts: number;
  updatedProducts: number;
  createdSuppliers: number;
  updatedSuppliers: number;
}> {
  requireAdmin(adminUser);
  ensureOnline('Impor data massal ke server membutuhkan koneksi internet.');

  const now = nowJakartaTimestamp();
  const todayDk = todayJakartaKey();

  // Deduplicate product payloads by non-empty SKU (last row wins)
  const dedupedProducts: ImportProductPayload[] = [];
  const skuLastIdx = new Map<string, number>();
  for (const item of params.products) {
    const key = item.sku.trim().toLowerCase();
    if (key) {
      if (skuLastIdx.has(key)) {
        const prevIdx = skuLastIdx.get(key)!;
        dedupedProducts[prevIdx] = item;
      } else {
        skuLastIdx.set(key, dedupedProducts.length);
        dedupedProducts.push(item);
      }
    } else {
      dedupedProducts.push(item);
    }
  }

  const cleanUnitsFor = (units: ProductUnitOption[], baseUnit: string): ProductUnitOption[] => {
    const seen = new Set<string>([baseUnit.toLowerCase()]);
    const out: ProductUnitOption[] = [];
    for (const u of units) {
      const unitName = u.unitName.trim();
      const factor = Math.floor(u.conversionFactor);
      if (!unitName || factor < 2) continue;
      const key = unitName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        unitName,
        conversionFactor: factor,
        sellPrice: Math.max(0, Number(u.sellPrice) || 0),
        barcode: (u.barcode || '').trim(),
      });
    }
    return out;
  };

  const cleanTiersFor = (tiers: WholesaleTier[]): WholesaleTier[] => {
    const byQty = new Map<number, WholesaleTier>();
    for (const t of tiers) {
      const minQty = Math.floor(t.minQty);
      const unitPrice = Number(t.unitPrice) || 0;
      if (minQty < 2 || unitPrice <= 0) continue;
      byQty.set(minQty, { minQty, unitPrice });
    }
    return Array.from(byQty.values()).sort((a, b) => a.minQty - b.minQty);
  };

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const existingBySku = new Map<string, number>();
    demoDb.products.forEach((p, idx) => {
      if (p.isDeleted !== 'TRUE' && p.sku.trim()) {
        existingBySku.set(p.sku.trim().toLowerCase(), idx);
      }
    });
    const skuToProductId = new Map<string, string>();
    existingBySku.forEach((idx, skuKey) => {
      skuToProductId.set(skuKey, demoDb.products[idx].id);
    });

    const supplierLinkedSkusMap = new Map<string, Set<string>>();
    const addLink = (supName: string, skuVal: string) => {
      const sKey = supName.trim().toLowerCase();
      const kKey = skuVal.trim().toLowerCase();
      if (!sKey || !kKey) return;
      if (!supplierLinkedSkusMap.has(sKey)) supplierLinkedSkusMap.set(sKey, new Set());
      supplierLinkedSkusMap.get(sKey)!.add(kKey);
    };
    params.suppliers.forEach((sup) => {
      sup.linkedSkus.forEach((s) => addLink(sup.name, s));
    });

    let createdProducts = 0;
    let updatedProducts = 0;
    const stkKey = `STK_${todayDk}`;
    let stkSeq = demoDb._counters[stkKey]?.seq ?? 0;

    for (const item of dedupedProducts) {
      const skuKey = item.sku.trim().toLowerCase();
      const existingIdx = skuKey ? existingBySku.get(skuKey) : undefined;
      if (item.supplierName.trim() && item.sku.trim()) {
        addLink(item.supplierName, item.sku);
      }
      const cleanUnit = item.unit.trim() || 'pcs';
      const cleanCat = item.category.trim() || 'Umum';
      const cleanedUnits = cleanUnitsFor(item.additionalUnits, cleanUnit);
      const cleanedTiers = cleanTiersFor(item.wholesaleTiers);

      if (existingIdx === undefined) {
        const newId = generateTimestampId('PRD');
        const safeStock = Math.max(0, Math.floor(item.stock));
        const newProd: Product = {
          id: newId,
          clientId: generateClientId(),
          sku: item.sku.trim(),
          name: item.name.trim(),
          category: cleanCat,
          unit: cleanUnit,
          costPrice: Math.max(0, item.costPrice),
          sellPrice: Math.max(0, item.sellPrice),
          stock: safeStock,
          minStock: Math.max(0, Math.floor(item.minStock)),
          additionalUnits: cleanedUnits,
          wholesaleTiers: cleanedTiers,
          additionalUnitsJson: encodeAdditionalUnitsToJson(cleanedUnits),
          wholesaleTiersJson: encodeWholesaleTiersToJson(cleanedTiers),
          isActive: fromBoolFlag(item.isActive),
          isDeleted: 'FALSE',
          createdAt: now,
          updatedAt: now,
        };
        demoDb.products.unshift(newProd);
        if (skuKey) {
          skuToProductId.set(skuKey, newId);
          existingBySku.set(skuKey, 0);
        }
        if (safeStock > 0) {
          stkSeq += 1;
          const stkId = formatSequentialId('STK', todayDk, stkSeq);
          demoDb.stock_logs.unshift({
            id: stkId,
            clientId: generateClientId(),
            productId: newProd.id,
            productName: newProd.name,
            sku: newProd.sku,
            type: 'IN',
            qtyChange: safeStock,
            stockBefore: 0,
            stockAfter: safeStock,
            referenceId: 'IMPORT',
            notes: `Impor awal produk (${newProd.sku})`,
            createdBy: adminUser.username,
            _dk: todayDk,
            isDeleted: 'FALSE',
            createdAt: now,
            updatedAt: now,
          });
        }
        createdProducts += 1;
      } else {
        const cur = demoDb.products[existingIdx];
        if (skuKey) skuToProductId.set(skuKey, cur.id);
        if (params.duplicateMode !== 'SKIP_EXISTING') {
          const finalStock =
            params.duplicateMode === 'UPDATE_WITH_STOCK' ? Math.max(0, Math.floor(item.stock)) : cur.stock;
          const finalUnits = cleanedUnits.length > 0 ? cleanedUnits : cur.additionalUnits ?? [];
          const finalTiers = cleanedTiers.length > 0 ? cleanedTiers : cur.wholesaleTiers ?? [];
          demoDb.products[existingIdx] = {
            ...cur,
            name: item.name.trim() || cur.name,
            category: cleanCat || cur.category,
            unit: cleanUnit || cur.unit,
            costPrice: Math.max(0, item.costPrice),
            sellPrice: Math.max(0, item.sellPrice),
            stock: finalStock,
            minStock: Math.max(0, Math.floor(item.minStock)),
            additionalUnits: finalUnits,
            wholesaleTiers: finalTiers,
            additionalUnitsJson: encodeAdditionalUnitsToJson(finalUnits),
            wholesaleTiersJson: encodeWholesaleTiersToJson(finalTiers),
            isActive: fromBoolFlag(item.isActive),
            isDeleted: 'FALSE',
            updatedAt: now,
          };
          updatedProducts += 1;
        }
      }
    }
    demoDb._counters[stkKey] = { count: stkSeq, seq: stkSeq, updatedAt: now };

    const supplierInputsByKey = new Map<string, ImportSupplierPayload>();
    params.suppliers.forEach((s) => {
      const key = s.name.trim().toLowerCase();
      if (key) supplierInputsByKey.set(key, s);
    });
    supplierLinkedSkusMap.forEach((_, supKey) => {
      if (!supplierInputsByKey.has(supKey)) {
        const orig = dedupedProducts.find((p) => p.supplierName.trim().toLowerCase() === supKey)?.supplierName.trim() || '';
        if (orig) {
          supplierInputsByKey.set(supKey, { name: orig, phone: '', address: '', notes: '', linkedSkus: [] });
        }
      }
    });

    let createdSuppliers = 0;
    let updatedSuppliers = 0;
    supplierInputsByKey.forEach((supInput, supKey) => {
      const resolvedIds = Array.from(supplierLinkedSkusMap.get(supKey) ?? [])
        .map((sk) => skuToProductId.get(sk))
        .filter((x): x is string => Boolean(x));
      const idx = demoDb.suppliers.findIndex(
        (s) => s.isDeleted !== 'TRUE' && s.name.trim().toLowerCase() === supKey
      );
      if (idx < 0) {
        demoDb.suppliers.unshift({
          id: generateTimestampId('SUP'),
          clientId: generateClientId(),
          name: supInput.name.trim(),
          phone: supInput.phone.trim(),
          address: supInput.address.trim(),
          notes: supInput.notes.trim(),
          productIds: Array.from(new Set(resolvedIds)),
          isActive: 'TRUE',
          isDeleted: 'FALSE',
          createdAt: now,
          updatedAt: now,
        });
        createdSuppliers += 1;
      } else {
        const cur = demoDb.suppliers[idx];
        demoDb.suppliers[idx] = {
          ...cur,
          phone: supInput.phone.trim() || cur.phone,
          address: supInput.address.trim() || cur.address,
          notes: supInput.notes.trim() || cur.notes,
          productIds: Array.from(new Set([...cur.productIds, ...resolvedIds])),
          updatedAt: now,
        };
        updatedSuppliers += 1;
      }
    });

    saveDemoDb(demoDb);
    return { createdProducts, updatedProducts, createdSuppliers, updatedSuppliers };
  }

  const { db } = getFirebaseServices();
  try {
    const [existingProducts, existingSuppliers] = await Promise.all([fetchProducts(), fetchSuppliers()]);
    const existingBySku = new Map<string, Product>();
    existingProducts.forEach((p) => {
      const k = p.sku.trim().toLowerCase();
      if (k) existingBySku.set(k, p);
    });
    const existingSupByName = new Map<string, Supplier>();
    existingSuppliers.forEach((s) => {
      const k = s.name.trim().toLowerCase();
      if (k) existingSupByName.set(k, s);
    });

    const skuToProductId = new Map<string, string>();
    existingBySku.forEach((p, k) => skuToProductId.set(k, p.id));

    const supplierLinkedSkusMap = new Map<string, Set<string>>();
    const addLink = (supName: string, skuVal: string) => {
      const sKey = supName.trim().toLowerCase();
      const kKey = skuVal.trim().toLowerCase();
      if (!sKey || !kKey) return;
      if (!supplierLinkedSkusMap.has(sKey)) supplierLinkedSkusMap.set(sKey, new Set());
      supplierLinkedSkusMap.get(sKey)!.add(kKey);
    };
    params.suppliers.forEach((sup) => {
      sup.linkedSkus.forEach((s) => addLink(sup.name, s));
    });

    const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown>; merge: boolean }> = [];
    const stockLogEntries: Array<{ product: Product; qty: number }> = [];
    let createdProducts = 0;
    let updatedProducts = 0;

    for (const input of dedupedProducts) {
      const skuKey = input.sku.trim().toLowerCase();
      const existing = skuKey ? existingBySku.get(skuKey) : undefined;
      if (input.supplierName.trim() && input.sku.trim()) {
        addLink(input.supplierName, input.sku);
      }
      const cleanUnit = input.unit.trim() || existing?.unit || 'pcs';
      const cleanCat = input.category.trim() || existing?.category || 'Umum';
      const cleanedUnits = cleanUnitsFor(input.additionalUnits, cleanUnit);
      const cleanedTiers = cleanTiersFor(input.wholesaleTiers);

      if (!existing) {
        const newId = generateTimestampId('PRD');
        const safeStock = Math.max(0, Math.floor(input.stock));
        const prodDoc = {
          id: newId,
          clientId: generateClientId(),
          sku: input.sku.trim(),
          name: input.name.trim(),
          category: cleanCat,
          unit: cleanUnit,
          costPrice: Math.max(0, input.costPrice),
          sellPrice: Math.max(0, input.sellPrice),
          stock: safeStock,
          minStock: Math.max(0, Math.floor(input.minStock)),
          additionalUnitsJson: encodeAdditionalUnitsToJson(cleanedUnits),
          wholesaleTiersJson: encodeWholesaleTiersToJson(cleanedTiers),
          isActive: fromBoolFlag(input.isActive),
          isDeleted: 'FALSE',
          createdAt: now,
          updatedAt: now,
        };
        ops.push({ ref: doc(db, 'products', newId), data: prodDoc, merge: true });
        const fullProd: Product = {
          ...prodDoc,
          isActive: fromBoolFlag(input.isActive),
          isDeleted: 'FALSE',
          additionalUnits: cleanedUnits,
          wholesaleTiers: cleanedTiers,
        };
        if (skuKey) {
          skuToProductId.set(skuKey, newId);
          existingBySku.set(skuKey, fullProd);
        }
        if (safeStock > 0) {
          stockLogEntries.push({ product: fullProd, qty: safeStock });
        }
        createdProducts += 1;
      } else {
        if (skuKey) skuToProductId.set(skuKey, existing.id);
        if (params.duplicateMode !== 'SKIP_EXISTING') {
          const finalStock =
            params.duplicateMode === 'UPDATE_WITH_STOCK'
              ? Math.max(0, Math.floor(input.stock))
              : existing.stock;
          const finalUnits = cleanedUnits.length > 0 ? cleanedUnits : existing.additionalUnits ?? [];
          const finalTiers = cleanedTiers.length > 0 ? cleanedTiers : existing.wholesaleTiers ?? [];
          ops.push({
            ref: doc(db, 'products', existing.id),
            data: {
              id: existing.id,
              name: input.name.trim() || existing.name,
              category: cleanCat,
              costPrice: Math.max(0, input.costPrice),
              sellPrice: Math.max(0, input.sellPrice),
              stock: finalStock,
              minStock: Math.max(0, Math.floor(input.minStock)),
              unit: cleanUnit,
              additionalUnitsJson: encodeAdditionalUnitsToJson(finalUnits),
              wholesaleTiersJson: encodeWholesaleTiersToJson(finalTiers),
              isActive: fromBoolFlag(input.isActive),
              updatedAt: now,
              isDeleted: 'FALSE',
            },
            merge: true,
          });
          updatedProducts += 1;
        }
      }
    }

    if (stockLogEntries.length > 0) {
      const stkCtrRef = doc(db, '_counters', `STK_${todayDk}`);
      const stkSnap = await readDocOnlineOrCache(stkCtrRef, `_counters/STK_${todayDk}`).catch(() => null);
      const baseStkSeq = parseCounterValue(
        stkSnap && stkSnap.exists() ? (stkSnap.data() as Record<string, unknown>) : null
      );
      stockLogEntries.forEach((entry, idx) => {
        const stkId = formatSequentialId('STK', todayDk, baseStkSeq + idx + 1);
        ops.push({
          ref: doc(db, 'stock_logs', stkId),
          data: {
            id: stkId,
            clientId: generateClientId(),
            productId: entry.product.id,
            productName: entry.product.name,
            sku: entry.product.sku,
            type: 'IN',
            qtyChange: entry.qty,
            stockBefore: 0,
            stockAfter: entry.qty,
            referenceId: 'IMPORT',
            notes: `Impor awal produk (${entry.product.sku})`,
            createdBy: adminUser.username,
            _dk: todayDk,
            isDeleted: 'FALSE',
            createdAt: now,
            updatedAt: now,
          },
          merge: true,
        });
      });
      ops.push({
        ref: stkCtrRef,
        data: {
          count: baseStkSeq + stockLogEntries.length,
          seq: baseStkSeq + stockLogEntries.length,
          updatedAt: now,
        },
        merge: true,
      });
    }

    const supplierInputsByKey = new Map<string, ImportSupplierPayload>();
    params.suppliers.forEach((s) => {
      const k = s.name.trim().toLowerCase();
      if (k) supplierInputsByKey.set(k, s);
    });
    supplierLinkedSkusMap.forEach((_, supKey) => {
      if (!supplierInputsByKey.has(supKey)) {
        const originalName =
          dedupedProducts.find((p) => p.supplierName.trim().toLowerCase() === supKey)?.supplierName.trim() || '';
        if (originalName) {
          supplierInputsByKey.set(supKey, {
            name: originalName,
            phone: '',
            address: '',
            notes: '',
            linkedSkus: [],
          });
        }
      }
    });

    let createdSuppliers = 0;
    let updatedSuppliers = 0;
    supplierInputsByKey.forEach((supInput, supKey) => {
      const resolvedLinkedIds = Array.from(supplierLinkedSkusMap.get(supKey) ?? [])
        .map((skuKey) => skuToProductId.get(skuKey))
        .filter((x): x is string => Boolean(x));
      const existingSup = existingSupByName.get(supKey);
      if (!existingSup) {
        const newSupId = generateTimestampId('SUP');
        ops.push({
          ref: doc(db, 'suppliers', newSupId),
          data: {
            id: newSupId,
            clientId: generateClientId(),
            name: supInput.name.trim(),
            phone: supInput.phone.trim(),
            address: supInput.address.trim(),
            notes: supInput.notes.trim(),
            productIds: Array.from(new Set(resolvedLinkedIds)),
            isActive: 'TRUE',
            createdAt: now,
            updatedAt: now,
            isDeleted: 'FALSE',
          },
          merge: true,
        });
        createdSuppliers += 1;
      } else {
        const mergedIds = Array.from(new Set([...existingSup.productIds, ...resolvedLinkedIds]));
        const data: Record<string, unknown> = {
          productIds: mergedIds,
          updatedAt: now,
          isDeleted: 'FALSE',
        };
        if (supInput.phone.trim()) data.phone = supInput.phone.trim();
        if (supInput.address.trim()) data.address = supInput.address.trim();
        if (supInput.notes.trim()) data.notes = supInput.notes.trim();
        ops.push({ ref: doc(db, 'suppliers', existingSup.id), data, merge: true });
        updatedSuppliers += 1;
      }
    });

    for (let i = 0; i < ops.length; i += 400) {
      const chunk = ops.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((op) => batch.set(op.ref, op.data, { merge: op.merge }));
      await batch.commit();
    }

    return { createdProducts, updatedProducts, createdSuppliers, updatedSuppliers };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw mapFirebaseError(err);
  }
}

export async function softDeleteProduct(adminUser: PosUser, productId: string): Promise<void> {
  requireAdmin(adminUser);
  const now = nowJakartaTimestamp();
  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const idx = demoDb.products.findIndex((p) => p.id === productId);
    if (idx >= 0) {
      demoDb.products[idx] = { ...demoDb.products[idx], isDeleted: 'TRUE', isActive: 'FALSE', updatedAt: now };
      saveDemoDb(demoDb);
    }
    return;
  }
  const { db } = getFirebaseServices();
  try {
    await updateDoc(doc(db, 'products', productId), {
      isDeleted: 'TRUE',
      isActive: 'FALSE',
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `products/${productId}`);
  }
}

// ============================================================================
// STOCK ADJUSTMENT & LOGS (P6.4)
// ============================================================================

export async function fetchStockLogs(): Promise<StockLog[]> {
  if (isDemoModeActive()) {
    return [...loadDemoDb().stock_logs]
      .filter((l) => l.isDeleted !== 'TRUE')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  }
  const { db } = getFirebaseServices();
  const q = query(collection(db, 'stock_logs'), where('isDeleted', '==', 'FALSE'));
  const snap = await readQueryOnlineOrCache(q, 'stock_logs');
  return snap.docs
    .map((d) => mapStockLog(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

export async function adjustProductStock(
  adminUser: PosUser,
  params: {
    product: Product;
    type: 'IN' | 'OUT' | 'OPNAME';
    qtyInput: number;
    physicalStock?: number;
    notes: string;
  }
): Promise<{ product: Product; log: StockLog; isOfflineQueued: boolean }> {
  requireAdmin(adminUser);
  const { product, type, qtyInput, physicalStock, notes } = params;

  let delta = 0;
  if (type === 'IN') {
    if (!Number.isFinite(qtyInput) || qtyInput <= 0) {
      throw new AppError('VALIDATION', 'Jumlah stok masuk harus lebih dari 0.');
    }
    delta = qtyInput;
  } else if (type === 'OUT') {
    if (!Number.isFinite(qtyInput) || qtyInput === 0) {
      throw new AppError('VALIDATION', 'Jumlah stok keluar tidak boleh 0.');
    }
    delta = -Math.abs(qtyInput);
  } else {
    const target = Number(physicalStock ?? 0);
    if (!Number.isFinite(target) || target < 0) {
      throw new AppError('VALIDATION', 'Stok fisik tidak boleh negatif.');
    }
    delta = target - product.stock;
  }

  const now = nowJakartaTimestamp();
  const dk = todayJakartaKey();
  const clientId = generateClientId();

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const pIdx = demoDb.products.findIndex((p) => p.id === product.id);
    if (pIdx < 0) throw new AppError('VALIDATION', 'Produk tidak ditemukan.');
    const cur = demoDb.products[pIdx];
    const stockBefore = cur.stock;
    const stockAfter = type === 'OPNAME' && physicalStock !== undefined ? physicalStock : stockBefore + delta;
    if (stockAfter < 0) {
      throw new AppError('VALIDATION', `Stok tidak mencukupi (tersedia: ${stockBefore}).`);
    }
    const counterKey = `STK_${dk}`;
    const nextSeq = (demoDb._counters[counterKey]?.seq ?? 0) + 1;
    demoDb._counters[counterKey] = { count: nextSeq, seq: nextSeq, updatedAt: now };
    const logId = formatSequentialId('STK', dk, nextSeq);

    const updatedProd: Product = { ...cur, stock: stockAfter, updatedAt: now };
    const newLog: StockLog = {
      id: logId,
      clientId,
      productId: cur.id,
      productName: cur.name,
      sku: cur.sku,
      type,
      qtyChange: stockAfter - stockBefore,
      stockBefore,
      stockAfter,
      referenceId: '',
      notes: notes.trim(),
      createdBy: adminUser.username,
      _dk: dk,
      isDeleted: 'FALSE',
      createdAt: now,
      updatedAt: now,
    };
    demoDb.products[pIdx] = updatedProd;
    demoDb.stock_logs.unshift(newLog);
    saveDemoDb(demoDb);
    return { product: updatedProd, log: newLog, isOfflineQueued: false };
  }

  const { db } = getFirebaseServices();
  const productRef = doc(db, 'products', product.id);
  const counterRef = doc(db, '_counters', `STK_${dk}`);

  const runOfflineBatchFallback = async (): Promise<{ product: Product; log: StockLog; isOfflineQueued: boolean }> => {
    const stockBefore = product.stock;
    const stockAfter = stockBefore + delta;
    if (stockAfter < 0) {
      throw new AppError('VALIDATION', `Stok tidak mencukupi (tersedia: ${stockBefore}).`);
    }
    const offId = generateOfflineStockLogId(dk);
    const logRef = doc(db, 'stock_logs', offId);
    const newLog: StockLog = {
      id: offId,
      clientId,
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      type,
      qtyChange: delta,
      stockBefore,
      stockAfter,
      referenceId: '',
      notes: notes.trim(),
      createdBy: adminUser.username,
      _dk: dk,
      isDeleted: 'FALSE',
      createdAt: now,
      updatedAt: now,
    };
    const batch = writeBatch(db);
    batch.update(productRef, { stock: stockAfter, updatedAt: now });
    batch.set(logRef, newLog);
    await batch.commit();
    setPendingWritesCount(getPendingWritesCount() + 1);
    return {
      product: { ...product, stock: stockAfter, updatedAt: now },
      log: newLog,
      isOfflineQueued: true,
    };
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return runOfflineBatchFallback();
  }

  try {
    const result = await runTransaction(db, async (tx) => {
      const [prodSnap, ctrSnap] = await Promise.all([tx.get(productRef), tx.get(counterRef)]);
      if (!prodSnap.exists()) {
        throw new AppError('VALIDATION', 'Produk tidak ditemukan di Firestore.');
      }
      const latestProd = mapProduct(prodSnap.id, prodSnap.data() as Record<string, unknown>);
      const stockBefore = latestProd.stock;
      const actualDelta = type === 'OPNAME' && physicalStock !== undefined ? physicalStock - stockBefore : delta;
      const stockAfter = stockBefore + actualDelta;
      if (stockAfter < 0) {
        throw new AppError('VALIDATION', `Stok tidak mencukupi (tersedia: ${stockBefore}).`);
      }

      const nextSeq = parseCounterValue(ctrSnap.exists() ? (ctrSnap.data() as Record<string, unknown>) : null) + 1;
      const logId = formatSequentialId('STK', dk, nextSeq);

      const newLog: StockLog = {
        id: logId,
        clientId,
        productId: latestProd.id,
        productName: latestProd.name,
        sku: latestProd.sku,
        type,
        qtyChange: actualDelta,
        stockBefore,
        stockAfter,
        referenceId: '',
        notes: notes.trim(),
        createdBy: adminUser.username,
        _dk: dk,
        isDeleted: 'FALSE',
        createdAt: now,
        updatedAt: now,
      };

      tx.set(counterRef, { count: nextSeq, seq: nextSeq, updatedAt: now }, { merge: true });
      tx.update(productRef, { stock: stockAfter, updatedAt: now });
      tx.set(doc(db, 'stock_logs', logId), newLog);

      return {
        product: { ...latestProd, stock: stockAfter, updatedAt: now },
        log: newLog,
        isOfflineQueued: false,
      };
    });
    return result;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isNetworkOrTimeoutError(err)) {
      return runOfflineBatchFallback();
    }
    throw mapFirebaseError(err);
  }
}

// ============================================================================
// CUSTOMERS (P6.7)
// ============================================================================

export async function fetchCustomers(): Promise<Customer[]> {
  if (isDemoModeActive()) {
    return loadDemoDb().customers.filter((c) => c.isDeleted !== 'TRUE');
  }
  const { db } = getFirebaseServices();
  const q = query(collection(db, 'customers'), where('isDeleted', '==', 'FALSE'));
  const snap = await readQueryOnlineOrCache(q, 'customers');
  return snap.docs.map((d) => mapCustomer(d.id, d.data() as Record<string, unknown>));
}

export async function saveCustomer(
  adminUser: PosUser,
  input: { id?: string; name: string; phone: string; notes: string }
): Promise<Customer> {
  requireAdmin(adminUser);
  const name = input.name.trim();
  if (!name || name.length > 120) {
    throw new AppError('VALIDATION', 'Nama pelanggan wajib diisi (maksimal 120 karakter).');
  }
  const all = await fetchCustomers();
  const existing = input.id ? all.find((c) => c.id === input.id) : undefined;
  const now = nowJakartaTimestamp();
  const id = existing ? existing.id : generateTimestampId('CST');
  const customer: Customer = {
    id,
    clientId: existing?.clientId || generateClientId(),
    name,
    phone: input.phone.trim(),
    notes: input.notes.trim(),
    points: existing?.points ?? 0,
    totalSpent: existing?.totalSpent ?? 0,
    transactionCount: existing?.transactionCount ?? 0,
    isDeleted: 'FALSE',
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const idx = demoDb.customers.findIndex((c) => c.id === id);
    if (idx >= 0) demoDb.customers[idx] = customer;
    else demoDb.customers.unshift(customer);
    saveDemoDb(demoDb);
    return customer;
  }

  const { db } = getFirebaseServices();
  try {
    await setDoc(doc(db, 'customers', id), customer, { merge: true });
    return customer;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `customers/${id}`);
  }
}

export async function softDeleteCustomer(adminUser: PosUser, customerId: string): Promise<void> {
  requireAdmin(adminUser);
  const now = nowJakartaTimestamp();
  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const idx = demoDb.customers.findIndex((c) => c.id === customerId);
    if (idx >= 0) {
      demoDb.customers[idx] = { ...demoDb.customers[idx], isDeleted: 'TRUE', updatedAt: now };
      saveDemoDb(demoDb);
    }
    return;
  }
  const { db } = getFirebaseServices();
  try {
    await updateDoc(doc(db, 'customers', customerId), { isDeleted: 'TRUE', updatedAt: now });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `customers/${customerId}`);
  }
}

// ============================================================================
// SUPPLIERS, INVOICES & RETURNS (P6.5)
// ============================================================================

export async function fetchSuppliers(): Promise<Supplier[]> {
  if (isDemoModeActive()) {
    return loadDemoDb().suppliers.filter((s) => s.isDeleted !== 'TRUE');
  }
  const { db } = getFirebaseServices();
  const q = query(collection(db, 'suppliers'), where('isDeleted', '==', 'FALSE'));
  const snap = await readQueryOnlineOrCache(q, 'suppliers');
  return snap.docs.map((d) => mapSupplier(d.id, d.data() as Record<string, unknown>));
}

export async function saveSupplier(
  adminUser: PosUser,
  input: {
    id?: string;
    name: string;
    phone: string;
    address: string;
    notes: string;
    productIds: string[];
    isActive: boolean;
  }
): Promise<Supplier> {
  requireAdmin(adminUser);
  const name = input.name.trim();
  if (!name || name.length > 120) {
    throw new AppError('VALIDATION', 'Nama supplier wajib diisi (maksimal 120 karakter).');
  }
  const all = await fetchSuppliers();
  const existing = input.id ? all.find((s) => s.id === input.id) : undefined;
  const now = nowJakartaTimestamp();
  const id = existing ? existing.id : generateTimestampId('SUP');
  const supplier: Supplier = {
    id,
    clientId: generateClientId(),
    name,
    phone: input.phone.trim(),
    address: input.address.trim(),
    notes: input.notes.trim(),
    productIds: Array.from(new Set(input.productIds)),
    isActive: fromBoolFlag(input.isActive),
    isDeleted: 'FALSE',
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const idx = demoDb.suppliers.findIndex((s) => s.id === id);
    if (idx >= 0) demoDb.suppliers[idx] = supplier;
    else demoDb.suppliers.unshift(supplier);
    saveDemoDb(demoDb);
    return supplier;
  }

  const { db } = getFirebaseServices();
  try {
    await setDoc(doc(db, 'suppliers', id), supplier, { merge: true });
    return supplier;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `suppliers/${id}`);
  }
}

export async function softDeleteSupplier(adminUser: PosUser, supplierId: string): Promise<void> {
  requireAdmin(adminUser);
  const now = nowJakartaTimestamp();
  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const idx = demoDb.suppliers.findIndex((s) => s.id === supplierId);
    if (idx >= 0) {
      demoDb.suppliers[idx] = { ...demoDb.suppliers[idx], isDeleted: 'TRUE', isActive: 'FALSE', updatedAt: now };
      saveDemoDb(demoDb);
    }
    return;
  }
  const { db } = getFirebaseServices();
  try {
    await updateDoc(doc(db, 'suppliers', supplierId), {
      isDeleted: 'TRUE',
      isActive: 'FALSE',
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `suppliers/${supplierId}`);
  }
}

export async function fetchSupplierInvoices(): Promise<SupplierInvoice[]> {
  if (isDemoModeActive()) {
    return [...loadDemoDb().supplier_invoices]
      .filter((i) => i.isDeleted !== 'TRUE')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  const { db } = getFirebaseServices();
  const q = query(collection(db, 'supplier_invoices'), where('isDeleted', '==', 'FALSE'));
  const snap = await readQueryOnlineOrCache(q, 'supplier_invoices');
  return snap.docs
    .map((d) => mapSupplierInvoice(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function fetchSupplierReturns(): Promise<SupplierReturn[]> {
  if (isDemoModeActive()) {
    return [...loadDemoDb().supplier_returns]
      .filter((r) => r.isDeleted !== 'TRUE')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  const { db } = getFirebaseServices();
  const q = query(collection(db, 'supplier_returns'), where('isDeleted', '==', 'FALSE'));
  const snap = await readQueryOnlineOrCache(q, 'supplier_returns');
  return snap.docs
    .map((d) => mapSupplierReturn(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function fetchSupplierDebtPayments(): Promise<SupplierDebtPayment[]> {
  if (isDemoModeActive()) {
    return [...(loadDemoDb().supplier_debt_payments ?? [])]
      .filter((p) => p.isDeleted !== 'TRUE')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  const { db } = getFirebaseServices();
  try {
    const q = query(collection(db, 'supplier_debt_payments'), where('isDeleted', '==', 'FALSE'));
    const snap = await readQueryOnlineOrCache(q, 'supplier_debt_payments');
    return snap.docs
      .map((d) => mapSupplierDebtPayment(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function receiveSupplierInvoice(
  adminUser: PosUser,
  params: {
    supplierId: string;
    invoiceNumber: string;
    invoiceDate: string; // yyyy-MM-dd
    notes: string;
    recordAsExpense: boolean;
    isTempo?: boolean;
    paidAmount?: number;
    dueDate?: string;
    items: Array<{
      product: Product;
      qty: number;
      costPrice: number;
      unitName?: string;
      conversionFactor?: number;
    }>;
  }
): Promise<SupplierInvoice> {
  requireAdmin(adminUser);
  ensureOnline('Penerimaan faktur supplier membutuhkan koneksi internet agar stok & HPP sinkron dengan server.');

  const invoiceNumber = params.invoiceNumber.trim();
  if (!invoiceNumber || invoiceNumber.length > 80) {
    throw new AppError('VALIDATION', 'Nomor faktur wajib diisi (maksimal 80 karakter).');
  }
  const positiveItems = params.items.filter((i) => i.qty > 0);
  if (positiveItems.length === 0) {
    throw new AppError('VALIDATION', 'Isi minimal 1 produk dengan Qty Masuk lebih dari 0.');
  }
  for (const it of positiveItems) {
    if (it.costPrice < 0 || !Number.isFinite(it.costPrice)) {
      throw new AppError('VALIDATION', `Harga modal "${it.product.name}" tidak boleh negatif.`);
    }
  }

  const mergedItems = mergeSupplierInvoiceItems(positiveItems);
  const dk = toComparableDateKey(params.invoiceDate) || todayJakartaKey();
  const todayDk = todayJakartaKey();
  const now = nowJakartaTimestamp();
  const totalAmount = mergedItems.reduce((acc, i) => acc + i.subtotal, 0);
  const totalQty = mergedItems.reduce((acc, i) => acc + i.qty, 0);
  const notes = params.notes.trim();
  const isTempo = Boolean(params.isTempo);
  const finalPaidAmount = !isTempo
    ? totalAmount
    : Math.min(totalAmount, Math.max(0, Number(params.paidAmount ?? 0) || 0));
  const finalRemainingDebt = Math.max(0, totalAmount - finalPaidAmount);
  const finalPaymentStatus =
    finalRemainingDebt <= 0.01 ? 'PAID' : finalPaidAmount > 0.01 ? 'PARTIAL' : 'UNPAID';
  const finalDueDate = finalPaymentStatus === 'PAID' ? '' : (params.dueDate || '').trim();
  const cashOutAmount = !isTempo ? totalAmount : finalPaidAmount;
  const shouldWriteExpense = params.recordAsExpense && cashOutAmount > 0;

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const supplier = demoDb.suppliers.find((s) => s.id === params.supplierId && s.isDeleted !== 'TRUE');
    if (!supplier || supplier.isActive !== 'TRUE') {
      throw new AppError('VALIDATION', 'Supplier tidak ditemukan atau nonaktif.');
    }

    const fktKey = `FKT_${todayDk}`;
    const stkKey = `STK_${todayDk}`;
    const fktSeq = (demoDb._counters[fktKey]?.seq ?? 0) + 1;
    let stkSeq = demoDb._counters[stkKey]?.seq ?? 0;
    const fktId = formatSequentialId('FKT', todayDk, fktSeq);
    const expenseId = shouldWriteExpense ? generateExpenseId(dk, false) : '';

    const finalItems = mergedItems.map((it) => {
      const pIdx = demoDb.products.findIndex((p) => p.id === it.productId);
      if (pIdx < 0) throw new AppError('VALIDATION', `Produk "${it.productName}" tidak ditemukan.`);
      const p = demoDb.products[pIdx];
      const factor = Math.max(1, Math.floor(it.conversionFactor ?? 1));
      const baseQty = it.baseQty && it.baseQty > 0 ? it.baseQty : it.qty * factor;
      const prevCostInUnit = p.costPrice * factor;
      const nextBaseCost = it.costPrice / factor;
      const stockBefore = p.stock;
      const stockAfter = stockBefore + baseQty;

      demoDb.products[pIdx] = {
        ...p,
        stock: stockAfter,
        previousCostPrice: p.costPrice,
        costPrice: nextBaseCost,
        updatedAt: now,
      };
      stkSeq += 1;
      const logId = formatSequentialId('STK', todayDk, stkSeq);
      const unitDetail = factor > 1 ? ` [${it.qty} ${it.unit} = ${baseQty} ${p.unit}]` : '';
      demoDb.stock_logs.unshift({
        id: logId,
        clientId: generateClientId(),
        productId: p.id,
        productName: p.name,
        sku: p.sku,
        type: 'IN',
        qtyChange: baseQty,
        stockBefore,
        stockAfter,
        referenceId: fktId,
        notes: `Faktur ${supplier.name} (${invoiceNumber})${unitDetail}${notes ? ` - ${notes}` : ''}`,
        createdBy: adminUser.username,
        _dk: todayDk,
        isDeleted: 'FALSE',
        createdAt: now,
        updatedAt: now,
      });
      return { ...it, previousCostPrice: prevCostInUnit, conversionFactor: factor, baseQty };
    });

    demoDb._counters[fktKey] = { count: fktSeq, seq: fktSeq, updatedAt: now };
    demoDb._counters[stkKey] = { count: stkSeq, seq: stkSeq, updatedAt: now };

    if (expenseId) {
      const dpTag = isTempo && finalRemainingDebt > 0.01 ? ' (DP Tempo)' : '';
      demoDb.expenses.unshift({
        id: expenseId,
        clientId: generateClientId(),
        expenseDate: isoToBusinessDate(params.invoiceDate),
        category: 'Pembelian Stok',
        description: `Faktur ${supplier.name} (${fktId} / ${invoiceNumber})${dpTag}`,
        amount: cashOutAmount,
        notes,
        referenceId: fktId,
        createdBy: adminUser.username,
        _dk: dk,
        isDeleted: 'FALSE',
        createdAt: now,
        updatedAt: now,
      });
    }

    const invoice: SupplierInvoice = {
      id: fktId,
      clientId: generateClientId(),
      invoiceNumber,
      invoiceDate: params.invoiceDate,
      supplierId: supplier.id,
      supplierName: supplier.name,
      itemsJson: JSON.stringify(finalItems),
      items: finalItems,
      totalAmount,
      totalQty,
      recordAsExpense: fromBoolFlag(shouldWriteExpense),
      expenseId,
      paymentStatus: finalPaymentStatus,
      paidAmount: finalPaidAmount,
      remainingDebt: finalPaymentStatus === 'PAID' ? 0 : finalRemainingDebt,
      dueDate: finalDueDate,
      notes,
      createdBy: adminUser.username,
      _dk: dk,
      isDeleted: 'FALSE',
      createdAt: now,
      updatedAt: now,
    };
    demoDb.supplier_invoices.unshift(invoice);
    saveDemoDb(demoDb);
    return invoice;
  }

  const { db } = getFirebaseServices();
  try {
    const createdInvoice = await runTransaction(db, async (tx) => {
      const supRef = doc(db, 'suppliers', params.supplierId);
      const fktCtrRef = doc(db, '_counters', `FKT_${todayDk}`);
      const stkCtrRef = doc(db, '_counters', `STK_${todayDk}`);
      const uniqueProdIds = Array.from(new Set(mergedItems.map((it) => it.productId)));
      const prodRefs = uniqueProdIds.map((pid) => doc(db, 'products', pid));

      const [supSnap, fktCtrSnap, stkCtrSnap, ...prodSnaps] = await Promise.all([
        tx.get(supRef),
        tx.get(fktCtrRef),
        tx.get(stkCtrRef),
        ...prodRefs.map((r) => tx.get(r)),
      ]);

      if (!supSnap.exists()) {
        throw new AppError('VALIDATION', 'Supplier tidak ditemukan.');
      }
      const supplier = mapSupplier(supSnap.id, supSnap.data() as Record<string, unknown>);
      if (supplier.isDeleted === 'TRUE' || supplier.isActive !== 'TRUE') {
        throw new AppError('VALIDATION', 'Supplier berstatus nonaktif.');
      }

      const prodMap = new Map<string, Product>();
      prodSnaps.forEach((snap) => {
        if (snap.exists()) {
          const p = mapProduct(snap.id, snap.data() as Record<string, unknown>);
          prodMap.set(p.id, p);
        }
      });

      const fktSeq = parseCounterValue(fktCtrSnap.exists() ? (fktCtrSnap.data() as Record<string, unknown>) : null) + 1;
      let stkSeq = parseCounterValue(stkCtrSnap.exists() ? (stkCtrSnap.data() as Record<string, unknown>) : null);
      const fktId = formatSequentialId('FKT', todayDk, fktSeq);
      const expenseId = shouldWriteExpense ? generateExpenseId(dk, false) : '';

      const stockLogWrites: Array<{ logId: string; payload: Record<string, unknown> }> = [];
      const originalPrevCost = new Map<string, number>();

      const finalItems = mergedItems.map((it) => {
        const prod = prodMap.get(it.productId);
        if (!prod) {
          throw new AppError('VALIDATION', `Produk "${it.productName}" tidak ditemukan di server.`);
        }
        if (!originalPrevCost.has(prod.id)) {
          originalPrevCost.set(prod.id, prod.costPrice);
        }
        const factor = Math.max(1, Math.floor(it.conversionFactor ?? 1));
        const baseQty = it.baseQty && it.baseQty > 0 ? it.baseQty : it.qty * factor;
        const prevCostInUnit = prod.costPrice * factor;
        const nextBaseCost = it.costPrice / factor;
        const stockBefore = prod.stock;
        const stockAfter = stockBefore + baseQty;

        prodMap.set(prod.id, {
          ...prod,
          stock: stockAfter,
          previousCostPrice: originalPrevCost.get(prod.id),
          costPrice: nextBaseCost,
          updatedAt: now,
        });

        stkSeq += 1;
        const logId = formatSequentialId('STK', todayDk, stkSeq);
        const unitDetail = factor > 1 ? ` [${it.qty} ${it.unit} = ${baseQty} ${prod.unit}]` : '';
        stockLogWrites.push({
          logId,
          payload: {
            id: logId,
            clientId: generateClientId(),
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            type: 'IN',
            qtyChange: baseQty,
            stockBefore,
            stockAfter,
            referenceId: fktId,
            notes: `Faktur ${supplier.name} (${invoiceNumber})${unitDetail}${notes ? ` - ${notes}` : ''}`,
            createdBy: adminUser.username,
            _dk: todayDk,
            isDeleted: 'FALSE',
            createdAt: now,
            updatedAt: now,
          },
        });

        return { ...it, previousCostPrice: prevCostInUnit, conversionFactor: factor, baseQty };
      });

      tx.set(fktCtrRef, { count: fktSeq, seq: fktSeq, updatedAt: now }, { merge: true });
      tx.set(stkCtrRef, { count: stkSeq, seq: stkSeq, updatedAt: now }, { merge: true });

      uniqueProdIds.forEach((pid) => {
        const upd = prodMap.get(pid)!;
        tx.update(doc(db, 'products', pid), {
          stock: upd.stock,
          costPrice: upd.costPrice,
          previousCostPrice: originalPrevCost.get(pid) ?? upd.costPrice,
          updatedAt: now,
        });
      });

      stockLogWrites.forEach(({ logId, payload }) => {
        tx.set(doc(db, 'stock_logs', logId), payload);
      });

      if (expenseId) {
        const dpTag = isTempo && finalRemainingDebt > 0.01 ? ' (DP Tempo)' : '';
        tx.set(doc(db, 'expenses', expenseId), {
          id: expenseId,
          clientId: generateClientId(),
          expenseDate: isoToBusinessDate(params.invoiceDate),
          category: 'Pembelian Stok',
          description: `Faktur ${supplier.name} (${fktId} / ${invoiceNumber})${dpTag}`,
          amount: cashOutAmount,
          notes,
          referenceId: fktId,
          createdBy: adminUser.username,
          _dk: dk,
          isDeleted: 'FALSE',
          createdAt: now,
          updatedAt: now,
        });
      }

      const firestoreInvoiceDoc = {
        id: fktId,
        clientId: generateClientId(),
        invoiceNumber,
        invoiceDate: params.invoiceDate,
        supplierId: supplier.id,
        supplierName: supplier.name,
        itemsJson: JSON.stringify(finalItems),
        totalAmount,
        totalQty,
        recordAsExpense: fromBoolFlag(shouldWriteExpense),
        expenseId,
        paymentStatus: finalPaymentStatus,
        paidAmount: finalPaidAmount,
        remainingDebt: finalPaymentStatus === 'PAID' ? 0 : finalRemainingDebt,
        dueDate: finalDueDate,
        notes,
        createdBy: adminUser.username,
        _dk: dk,
        isDeleted: 'FALSE',
        createdAt: now,
        updatedAt: now,
      };
      tx.set(doc(db, 'supplier_invoices', fktId), firestoreInvoiceDoc);

      return { ...firestoreInvoiceDoc, items: finalItems } as SupplierInvoice;
    });

    return createdInvoice;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw mapFirebaseError(err);
  }
}

export async function paySupplierInvoiceDebt(
  adminUser: PosUser,
  params: {
    invoiceId: string;
    amount: number;
    paymentDate: string;
    paymentMethod: string;
    notes: string;
    recordAsExpense: boolean;
  }
): Promise<SupplierDebtPayment> {
  requireAdmin(adminUser);
  ensureOnline('Pelunasan hutang supplier membutuhkan koneksi internet agar status faktur sinkron dengan server.');

  const cleanInvoiceId = params.invoiceId.trim();
  const cleanPaymentDate = params.paymentDate.trim() || businessToIsoDate(todayJakartaBusinessDate());
  const cleanMethod = params.paymentMethod.trim().toUpperCase() || 'TUNAI';
  const cleanNotes = params.notes.trim();
  const amount = Number(params.amount);

  if (!cleanInvoiceId) {
    throw new AppError('VALIDATION', 'Faktur tidak valid.');
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError('VALIDATION', 'Nominal pembayaran harus lebih dari Rp 0.');
  }

  const now = nowJakartaTimestamp();
  const todayDk = todayJakartaKey();
  const payDk = toComparableDateKey(cleanPaymentDate) || todayDk;

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const invIdx = demoDb.supplier_invoices.findIndex(
      (i) => i.id === cleanInvoiceId && i.isDeleted !== 'TRUE'
    );
    if (invIdx < 0) {
      throw new AppError('VALIDATION', 'Faktur supplier tidak ditemukan.');
    }
    const invoice = demoDb.supplier_invoices[invIdx];
    const currentRemaining = invoice.remainingDebt ?? 0;
    if (isSupplierInvoicePaid(invoice)) {
      throw new AppError('VALIDATION', `Faktur ${invoice.invoiceNumber} sudah berstatus LUNAS.`);
    }
    if (amount > currentRemaining + 1) {
      throw new AppError('VALIDATION', 'Nominal bayar melebihi sisa hutang faktur.');
    }

    const appliedAmount = Math.min(amount, currentRemaining);
    const newPaid = Math.min(invoice.totalAmount, (invoice.paidAmount ?? 0) + appliedAmount);
    const newRemaining = Math.max(0, currentRemaining - appliedAmount);
    const newStatus = newRemaining <= 0.01 ? 'PAID' : 'PARTIAL';

    const hutKey = `HUT_${todayDk}`;
    const hutSeq = (demoDb._counters[hutKey]?.seq ?? 0) + 1;
    demoDb._counters[hutKey] = { count: hutSeq, seq: hutSeq, updatedAt: now };
    const payDocId = formatSequentialId('HUT', todayDk, hutSeq);
    const shouldWriteExpense = params.recordAsExpense && appliedAmount > 0;
    const expenseId = shouldWriteExpense ? generateExpenseId(payDk, false) : '';

    demoDb.supplier_invoices[invIdx] = {
      ...invoice,
      paidAmount: newPaid,
      remainingDebt: newStatus === 'PAID' ? 0 : newRemaining,
      paymentStatus: newStatus,
      updatedAt: now,
    };

    if (shouldWriteExpense && expenseId) {
      const statusTag = newStatus === 'PAID' ? 'Pelunasan' : 'Cicilan';
      demoDb.expenses.unshift({
        id: expenseId,
        clientId: generateClientId(),
        expenseDate: isoToBusinessDate(cleanPaymentDate),
        category: 'Pembayaran Hutang Supplier',
        description: `${statusTag} Hutang ${invoice.supplierName} (${invoice.invoiceNumber}) via ${cleanMethod}${cleanNotes ? ` - ${cleanNotes}` : ''}`,
        amount: appliedAmount,
        notes: `Pembayaran Hutang ${payDocId} / Faktur ${invoice.id}`,
        referenceId: payDocId,
        createdBy: adminUser.username,
        _dk: payDk,
        isDeleted: 'FALSE',
        createdAt: now,
        updatedAt: now,
      });
    }

    const payment: SupplierDebtPayment = {
      id: payDocId,
      clientId: generateClientId(),
      paymentNumber: payDocId,
      paymentDate: cleanPaymentDate,
      supplierId: invoice.supplierId,
      supplierName: invoice.supplierName,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      amount: appliedAmount,
      paymentMethod: cleanMethod,
      recordAsExpense: fromBoolFlag(shouldWriteExpense),
      expenseId,
      notes: cleanNotes,
      createdBy: adminUser.username,
      _dk: payDk,
      isDeleted: 'FALSE',
      createdAt: now,
      updatedAt: now,
    };
    demoDb.supplier_debt_payments = [payment, ...(demoDb.supplier_debt_payments ?? [])];
    saveDemoDb(demoDb);
    return payment;
  }

  const { db } = getFirebaseServices();
  try {
    const createdPayment = await runTransaction(db, async (tx) => {
      const invoiceRef = doc(db, 'supplier_invoices', cleanInvoiceId);
      const hutCtrRef = doc(db, '_counters', `HUT_${todayDk}`);

      const [invSnap, hutCtrSnap] = await Promise.all([tx.get(invoiceRef), tx.get(hutCtrRef)]);
      if (!invSnap.exists()) {
        throw new AppError('VALIDATION', 'Faktur supplier tidak ditemukan.');
      }
      const invoice = mapSupplierInvoice(invSnap.id, invSnap.data() as Record<string, unknown>);
      if (invoice.isDeleted === 'TRUE') {
        throw new AppError('VALIDATION', 'Faktur supplier tidak ditemukan.');
      }
      const currentRemaining = invoice.remainingDebt ?? 0;
      if (isSupplierInvoicePaid(invoice)) {
        throw new AppError('VALIDATION', `Faktur ${invoice.invoiceNumber} sudah berstatus LUNAS.`);
      }
      if (amount > currentRemaining + 1) {
        throw new AppError('VALIDATION', 'Nominal bayar melebihi sisa hutang faktur.');
      }

      const appliedAmount = Math.min(amount, currentRemaining);
      const newPaid = Math.min(invoice.totalAmount, (invoice.paidAmount ?? 0) + appliedAmount);
      const newRemaining = Math.max(0, currentRemaining - appliedAmount);
      const newStatus = newRemaining <= 0.01 ? 'PAID' : 'PARTIAL';

      const hutSeq =
        parseCounterValue(hutCtrSnap.exists() ? (hutCtrSnap.data() as Record<string, unknown>) : null) + 1;
      const payDocId = formatSequentialId('HUT', todayDk, hutSeq);
      const shouldWriteExpense = params.recordAsExpense && appliedAmount > 0;
      const expenseId = shouldWriteExpense ? generateExpenseId(payDk, false) : '';

      tx.set(hutCtrRef, { count: hutSeq, seq: hutSeq, updatedAt: now }, { merge: true });
      tx.update(invoiceRef, {
        paidAmount: newPaid,
        remainingDebt: newStatus === 'PAID' ? 0 : newRemaining,
        paymentStatus: newStatus,
        updatedAt: now,
      });

      const payData: SupplierDebtPayment = {
        id: payDocId,
        clientId: generateClientId(),
        paymentNumber: payDocId,
        paymentDate: cleanPaymentDate,
        supplierId: invoice.supplierId,
        supplierName: invoice.supplierName,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        amount: appliedAmount,
        paymentMethod: cleanMethod,
        recordAsExpense: fromBoolFlag(shouldWriteExpense),
        expenseId,
        notes: cleanNotes,
        createdBy: adminUser.username,
        _dk: payDk,
        isDeleted: 'FALSE',
        createdAt: now,
        updatedAt: now,
      };
      tx.set(doc(db, 'supplier_debt_payments', payDocId), payData);

      if (shouldWriteExpense && expenseId) {
        const statusTag = newStatus === 'PAID' ? 'Pelunasan' : 'Cicilan';
        tx.set(doc(db, 'expenses', expenseId), {
          id: expenseId,
          clientId: generateClientId(),
          expenseDate: isoToBusinessDate(cleanPaymentDate),
          category: 'Pembayaran Hutang Supplier',
          description: `${statusTag} Hutang ${invoice.supplierName} (${invoice.invoiceNumber}) via ${cleanMethod}${cleanNotes ? ` - ${cleanNotes}` : ''}`,
          amount: appliedAmount,
          notes: `Pembayaran Hutang ${payDocId} / Faktur ${invoice.id}`,
          referenceId: payDocId,
          createdBy: adminUser.username,
          _dk: payDk,
          isDeleted: 'FALSE',
          createdAt: now,
          updatedAt: now,
        });
      }

      return payData;
    });

    return createdPayment;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw mapFirebaseError(err);
  }
}

export async function createSupplierReturn(
  adminUser: PosUser,
  params: {
    supplierId: string;
    invoiceId?: string;
    returnDate: string; // yyyy-MM-dd
    reason: string;
    notes: string;
    recordAsExpenseRefund: boolean;
    reduceInvoiceDebt?: boolean;
    items: Array<{
      product: Product;
      qty: number;
      costPrice: number;
      unitName?: string;
      conversionFactor?: number;
    }>;
  }
): Promise<SupplierReturn> {
  requireAdmin(adminUser);
  ensureOnline('Retur supplier membutuhkan koneksi internet agar stok & riwayat faktur sinkron dengan server.');

  const reason = params.reason.trim();
  if (!reason || reason.length > 120) {
    throw new AppError('VALIDATION', 'Alasan retur wajib diisi (maksimal 120 karakter).');
  }
  const positiveItems = params.items.filter((i) => i.qty > 0);
  if (positiveItems.length === 0) {
    throw new AppError('VALIDATION', 'Isi minimal 1 produk dengan Qty Retur lebih dari 0.');
  }

  const todayDk = todayJakartaKey();
  const dk = toComparableDateKey(params.returnDate) || todayDk;
  const now = nowJakartaTimestamp();
  const notes = params.notes.trim();
  const reduceInvoiceDebt = Boolean(params.reduceInvoiceDebt);

  // Merge duplicates per product + unit + factor
  const mergedMap = new Map<
    string,
    { product: Product; qty: number; costPrice: number; unit: string; conversionFactor: number; baseQty: number }
  >();
  for (const it of positiveItems) {
    const factor = Math.max(1, Math.floor(it.conversionFactor ?? 1));
    const unit = (it.unitName ?? '').trim() || it.product.unit || 'pcs';
    const key = `${it.product.id}|${unit.toLowerCase()}|${factor}`;
    const prev = mergedMap.get(key);
    if (prev) {
      prev.qty += it.qty;
      prev.baseQty = prev.qty * factor;
      prev.costPrice = it.costPrice;
    } else {
      mergedMap.set(key, {
        product: it.product,
        qty: it.qty,
        costPrice: it.costPrice,
        unit,
        conversionFactor: factor,
        baseQty: it.qty * factor,
      });
    }
  }
  const mergedItems = Array.from(mergedMap.values());
  const totalAmount = mergedItems.reduce((acc, i) => acc + i.qty * i.costPrice, 0);
  const totalQty = mergedItems.reduce((acc, i) => acc + i.qty, 0);

  // Sum baseQty requested per unique productId
  const requestedBaseQtyByProduct = new Map<string, number>();
  for (const it of mergedItems) {
    requestedBaseQtyByProduct.set(
      it.product.id,
      (requestedBaseQtyByProduct.get(it.product.id) ?? 0) + it.baseQty
    );
  }

  // Pre-query previous returns for invoice before starting transaction (P4.3)
  let priorReturnsForInvoice: SupplierReturn[] = [];
  if (params.invoiceId) {
    if (isDemoModeActive()) {
      priorReturnsForInvoice = loadDemoDb().supplier_returns.filter(
        (r) => r.invoiceId === params.invoiceId && r.isDeleted !== 'TRUE'
      );
    } else {
      const { db } = getFirebaseServices();
      const q = query(
        collection(db, 'supplier_returns'),
        where('invoiceId', '==', params.invoiceId),
        where('isDeleted', '==', 'FALSE')
      );
      const snap = await getDocs(q);
      priorReturnsForInvoice = snap.docs.map((d) => mapSupplierReturn(d.id, d.data() as Record<string, unknown>));
    }
  }
  const returnedMap = calculateReturnedQtyByProduct(priorReturnsForInvoice);

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const supplier = demoDb.suppliers.find((s) => s.id === params.supplierId && s.isDeleted !== 'TRUE');
    if (!supplier) throw new AppError('VALIDATION', 'Supplier tidak ditemukan.');

    let refInvoice: SupplierInvoice | undefined;
    let refInvIdx = -1;
    if (params.invoiceId) {
      refInvIdx = demoDb.supplier_invoices.findIndex((i) => i.id === params.invoiceId && i.isDeleted !== 'TRUE');
      refInvoice = refInvIdx >= 0 ? demoDb.supplier_invoices[refInvIdx] : undefined;
      if (!refInvoice || refInvoice.supplierId !== supplier.id) {
        throw new AppError('VALIDATION', 'Faktur tidak sesuai dengan supplier yang dipilih.');
      }
      for (const [productId, reqBaseQty] of requestedBaseQtyByProduct.entries()) {
        const invBaseQty = refInvoice.items
          .filter((ii) => ii.productId === productId)
          .reduce((acc, ii) => acc + (ii.baseQty && ii.baseQty > 0 ? ii.baseQty : ii.qty * Math.max(1, Math.floor(ii.conversionFactor ?? 1))), 0);
        const remaining = invBaseQty - (returnedMap.get(productId) ?? 0);
        if (reqBaseQty > remaining) {
          throw new AppError(
            'VALIDATION',
            `Qty retur melebihi sisa qty faktur (${Math.max(0, remaining)} satuan dasar).`
          );
        }
      }
    }

    const rtrKey = `RTR_${todayDk}`;
    const stkKey = `STK_${todayDk}`;
    const rtrSeq = (demoDb._counters[rtrKey]?.seq ?? 0) + 1;
    let stkSeq = demoDb._counters[stkKey]?.seq ?? 0;
    const rtrId = formatSequentialId('RTR', todayDk, rtrSeq);

    const refRemainingDebt = refInvoice?.remainingDebt ?? 0;
    const debtDeductionAmount =
      refInvoice && reduceInvoiceDebt && refRemainingDebt > 0.01 && totalAmount > 0
        ? Math.min(totalAmount, refRemainingDebt)
        : 0;
    const cashRefundAmount =
      debtDeductionAmount > 0 ? Math.max(0, totalAmount - debtDeductionAmount) : totalAmount;
    const shouldWriteExpenseRefund = params.recordAsExpenseRefund && cashRefundAmount > 0.01;
    const settlementType =
      debtDeductionAmount > 0 && shouldWriteExpenseRefund
        ? 'DEBT_AND_CASH'
        : debtDeductionAmount > 0
          ? 'DEBT_DEDUCTION'
          : shouldWriteExpenseRefund
            ? 'CASH_REFUND'
            : 'STOCK_ONLY';
    const expenseId = shouldWriteExpenseRefund ? generateExpenseId(dk, false) : '';

    const retItems = mergedItems.map((it) => {
      const pIdx = demoDb.products.findIndex((p) => p.id === it.product.id);
      if (pIdx < 0) throw new AppError('VALIDATION', `Produk "${it.product.name}" tidak ditemukan.`);
      const p = demoDb.products[pIdx];
      if (it.baseQty > p.stock) {
        throw new AppError(
          'VALIDATION',
          `Stok "${p.name}" tidak cukup untuk retur (tersedia ${p.stock} ${p.unit}, diminta ${it.baseQty} ${p.unit}).`
        );
      }
      const stockBefore = p.stock;
      const stockAfter = stockBefore - it.baseQty;
      demoDb.products[pIdx] = { ...p, stock: stockAfter, updatedAt: now };
      stkSeq += 1;
      const logId = formatSequentialId('STK', todayDk, stkSeq);
      const unitDetail = it.conversionFactor > 1 ? ` [${it.qty} ${it.unit} = ${it.baseQty} ${p.unit}]` : '';
      demoDb.stock_logs.unshift({
        id: logId,
        clientId: generateClientId(),
        productId: p.id,
        productName: p.name,
        sku: p.sku,
        type: 'OUT',
        qtyChange: -it.baseQty,
        stockBefore,
        stockAfter,
        referenceId: rtrId,
        notes: `Retur ke ${supplier.name} (${rtrId})${unitDetail} - ${reason}${notes ? ` (${notes})` : ''}`,
        createdBy: adminUser.username,
        _dk: todayDk,
        isDeleted: 'FALSE',
        createdAt: now,
        updatedAt: now,
      });
      return {
        productId: p.id,
        sku: p.sku,
        productName: p.name,
        unit: it.unit,
        qty: it.qty,
        costPrice: it.costPrice,
        subtotal: it.qty * it.costPrice,
        conversionFactor: it.conversionFactor,
        baseQty: it.baseQty,
      };
    });

    if (refInvoice && refInvIdx >= 0 && debtDeductionAmount > 0) {
      const newDebt = Math.max(0, refRemainingDebt - debtDeductionAmount);
      const newStatus =
        newDebt <= 0.01 ? 'PAID' : (refInvoice.paidAmount ?? 0) > 0.01 ? 'PARTIAL' : 'UNPAID';
      demoDb.supplier_invoices[refInvIdx] = {
        ...refInvoice,
        remainingDebt: newStatus === 'PAID' ? 0 : newDebt,
        paymentStatus: newStatus,
        updatedAt: now,
      };
    }

    demoDb._counters[rtrKey] = { count: rtrSeq, seq: rtrSeq, updatedAt: now };
    demoDb._counters[stkKey] = { count: stkSeq, seq: stkSeq, updatedAt: now };

    if (expenseId && shouldWriteExpenseRefund) {
      demoDb.expenses.unshift({
        id: expenseId,
        clientId: generateClientId(),
        expenseDate: isoToBusinessDate(params.returnDate),
        category: 'Retur Pembelian Stok',
        description: `Refund Retur ${supplier.name} (${rtrId} / ${refInvoice?.invoiceNumber || '-'}) - ${reason}`,
        amount: -cashRefundAmount,
        notes,
        referenceId: rtrId,
        createdBy: adminUser.username,
        _dk: dk,
        isDeleted: 'FALSE',
        createdAt: now,
        updatedAt: now,
      });
    }

    const retDoc: SupplierReturn = {
      id: rtrId,
      clientId: generateClientId(),
      returnNumber: rtrId,
      returnDate: params.returnDate,
      supplierId: supplier.id,
      supplierName: supplier.name,
      invoiceId: refInvoice?.id || '',
      invoiceNumber: refInvoice?.invoiceNumber || '',
      itemsJson: JSON.stringify(retItems),
      items: retItems,
      totalAmount,
      totalQty,
      reason,
      recordAsExpenseRefund: fromBoolFlag(shouldWriteExpenseRefund),
      settlementType,
      debtDeductionAmount,
      expenseId,
      notes,
      createdBy: adminUser.username,
      _dk: dk,
      isDeleted: 'FALSE',
      createdAt: now,
      updatedAt: now,
    };
    demoDb.supplier_returns.unshift(retDoc);
    saveDemoDb(demoDb);
    return retDoc;
  }

  const { db } = getFirebaseServices();
  try {
    const createdReturn = await runTransaction(db, async (tx) => {
      const supRef = doc(db, 'suppliers', params.supplierId);
      const rtrCtrRef = doc(db, '_counters', `RTR_${todayDk}`);
      const stkCtrRef = doc(db, '_counters', `STK_${todayDk}`);
      const invRef = params.invoiceId ? doc(db, 'supplier_invoices', params.invoiceId) : null;
      const uniqueProdIds = Array.from(new Set(mergedItems.map((it) => it.product.id)));
      const prodRefs = uniqueProdIds.map((pid) => doc(db, 'products', pid));

      const reads = await Promise.all([
        tx.get(supRef),
        tx.get(rtrCtrRef),
        tx.get(stkCtrRef),
        invRef ? tx.get(invRef) : Promise.resolve(null),
        ...prodRefs.map((r) => tx.get(r)),
      ]);

      const supSnap = reads[0];
      const rtrCtrSnap = reads[1];
      const stkCtrSnap = reads[2];
      const invSnap = reads[3];
      const prodSnaps = reads.slice(4);

      if (!supSnap.exists()) throw new AppError('VALIDATION', 'Supplier tidak ditemukan.');
      const supplier = mapSupplier(supSnap.id, supSnap.data() as Record<string, unknown>);

      let refInvoice: SupplierInvoice | null = null;
      if (params.invoiceId) {
        if (!invSnap || !invSnap.exists()) {
          throw new AppError('VALIDATION', 'Faktur tidak sesuai dengan supplier yang dipilih.');
        }
        refInvoice = mapSupplierInvoice(invSnap.id, invSnap.data() as Record<string, unknown>);
        if (refInvoice.supplierId !== supplier.id) {
          throw new AppError('VALIDATION', 'Faktur tidak sesuai dengan supplier yang dipilih.');
        }
        for (const [productId, reqBaseQty] of requestedBaseQtyByProduct.entries()) {
          const invBaseQty = refInvoice.items
            .filter((ii) => ii.productId === productId)
            .reduce(
              (acc, ii) =>
                acc + (ii.baseQty && ii.baseQty > 0 ? ii.baseQty : ii.qty * Math.max(1, Math.floor(ii.conversionFactor ?? 1))),
              0
            );
          const remaining = invBaseQty - (returnedMap.get(productId) ?? 0);
          if (reqBaseQty > remaining) {
            throw new AppError(
              'VALIDATION',
              `Qty retur melebihi sisa qty faktur (${Math.max(0, remaining)} satuan dasar).`
            );
          }
        }
      }

      const prodMap = new Map<string, Product>();
      prodSnaps.forEach((pSnap) => {
        if (pSnap && pSnap.exists()) {
          const p = mapProduct(pSnap.id, pSnap.data() as Record<string, unknown>);
          prodMap.set(p.id, p);
        }
      });

      const rtrSeq = parseCounterValue(rtrCtrSnap.exists() ? (rtrCtrSnap.data() as Record<string, unknown>) : null) + 1;
      let stkSeq = parseCounterValue(stkCtrSnap.exists() ? (stkCtrSnap.data() as Record<string, unknown>) : null);
      const rtrId = formatSequentialId('RTR', todayDk, rtrSeq);

      const refRemainingDebt = refInvoice?.remainingDebt ?? 0;
      const debtDeductionAmount =
        refInvoice && reduceInvoiceDebt && refRemainingDebt > 0.01 && totalAmount > 0
          ? Math.min(totalAmount, refRemainingDebt)
          : 0;
      const cashRefundAmount =
        debtDeductionAmount > 0 ? Math.max(0, totalAmount - debtDeductionAmount) : totalAmount;
      const shouldWriteExpenseRefund = params.recordAsExpenseRefund && cashRefundAmount > 0.01;
      const settlementType =
        debtDeductionAmount > 0 && shouldWriteExpenseRefund
          ? 'DEBT_AND_CASH'
          : debtDeductionAmount > 0
            ? 'DEBT_DEDUCTION'
            : shouldWriteExpenseRefund
              ? 'CASH_REFUND'
              : 'STOCK_ONLY';
      const expenseId = shouldWriteExpenseRefund ? generateExpenseId(dk, false) : '';

      const stockLogWrites: Array<{ logId: string; payload: Record<string, unknown> }> = [];
      const retItems = mergedItems.map((it) => {
        const prod = prodMap.get(it.product.id);
        if (!prod) {
          throw new AppError('VALIDATION', `Produk "${it.product.name}" tidak ditemukan.`);
        }
        if (it.baseQty > prod.stock) {
          throw new AppError(
            'VALIDATION',
            `Stok "${prod.name}" tidak cukup untuk retur (tersedia ${prod.stock} ${prod.unit}, diminta ${it.baseQty} ${prod.unit}).`
          );
        }
        const stockBefore = prod.stock;
        const stockAfter = stockBefore - it.baseQty;
        prodMap.set(prod.id, { ...prod, stock: stockAfter, updatedAt: now });

        stkSeq += 1;
        const logId = formatSequentialId('STK', todayDk, stkSeq);
        const unitDetail = it.conversionFactor > 1 ? ` [${it.qty} ${it.unit} = ${it.baseQty} ${prod.unit}]` : '';
        stockLogWrites.push({
          logId,
          payload: {
            id: logId,
            clientId: generateClientId(),
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            type: 'OUT',
            qtyChange: -it.baseQty,
            stockBefore,
            stockAfter,
            referenceId: rtrId,
            notes: `Retur ke ${supplier.name} (${rtrId})${unitDetail} - ${reason}${notes ? ` (${notes})` : ''}`,
            createdBy: adminUser.username,
            _dk: todayDk,
            isDeleted: 'FALSE',
            createdAt: now,
            updatedAt: now,
          },
        });

        return {
          productId: prod.id,
          sku: prod.sku,
          productName: prod.name,
          unit: it.unit,
          qty: it.qty,
          costPrice: it.costPrice,
          subtotal: it.qty * it.costPrice,
          conversionFactor: it.conversionFactor,
          baseQty: it.baseQty,
        };
      });

      tx.set(rtrCtrRef, { count: rtrSeq, seq: rtrSeq, updatedAt: now }, { merge: true });
      tx.set(stkCtrRef, { count: stkSeq, seq: stkSeq, updatedAt: now }, { merge: true });

      uniqueProdIds.forEach((pid) => {
        const upd = prodMap.get(pid)!;
        tx.update(doc(db, 'products', pid), { stock: upd.stock, updatedAt: now });
      });

      stockLogWrites.forEach(({ logId, payload }) => {
        tx.set(doc(db, 'stock_logs', logId), payload);
      });

      if (refInvoice && invRef && debtDeductionAmount > 0) {
        const newDebt = Math.max(0, refRemainingDebt - debtDeductionAmount);
        const newStatus =
          newDebt <= 0.01 ? 'PAID' : (refInvoice.paidAmount ?? 0) > 0.01 ? 'PARTIAL' : 'UNPAID';
        tx.update(invRef, {
          remainingDebt: newStatus === 'PAID' ? 0 : newDebt,
          paymentStatus: newStatus,
          updatedAt: now,
        });
      }

      if (expenseId && shouldWriteExpenseRefund) {
        tx.set(doc(db, 'expenses', expenseId), {
          id: expenseId,
          clientId: generateClientId(),
          expenseDate: isoToBusinessDate(params.returnDate),
          category: 'Retur Pembelian Stok',
          description: `Refund Retur ${supplier.name} (${rtrId} / ${refInvoice?.invoiceNumber || '-'}) - ${reason}`,
          amount: -cashRefundAmount,
          notes,
          referenceId: rtrId,
          createdBy: adminUser.username,
          _dk: dk,
          isDeleted: 'FALSE',
          createdAt: now,
          updatedAt: now,
        });
      }

      const firestoreReturnDoc = {
        id: rtrId,
        clientId: generateClientId(),
        returnNumber: rtrId,
        returnDate: params.returnDate,
        supplierId: supplier.id,
        supplierName: supplier.name,
        invoiceId: refInvoice?.id || '',
        invoiceNumber: refInvoice?.invoiceNumber || '',
        itemsJson: JSON.stringify(retItems),
        totalAmount,
        totalQty,
        reason,
        recordAsExpenseRefund: fromBoolFlag(shouldWriteExpenseRefund),
        settlementType,
        debtDeductionAmount,
        expenseId,
        notes,
        createdBy: adminUser.username,
        _dk: dk,
        isDeleted: 'FALSE',
        createdAt: now,
        updatedAt: now,
      };
      tx.set(doc(db, 'supplier_returns', rtrId), firestoreReturnDoc);

      return { ...firestoreReturnDoc, items: retItems } as SupplierReturn;
    });

    return createdReturn;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw mapFirebaseError(err);
  }
}

// ============================================================================
// TRANSACTIONS & VOID (P6.6)
// ============================================================================

export async function fetchTransactions(): Promise<Transaction[]> {
  if (isDemoModeActive()) {
    return [...loadDemoDb().transactions]
      .filter((t) => t.isDeleted !== 'TRUE')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  }
  const { db } = getFirebaseServices();
  const q = query(collection(db, 'transactions'), where('isDeleted', '==', 'FALSE'));
  const snap = await readQueryOnlineOrCache(q, 'transactions');
  return snap.docs
    .map((d) => mapTransaction(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

export async function voidTransaction(
  adminUser: PosUser,
  trxId: string,
  reasonInput: string
): Promise<Transaction> {
  requireAdmin(adminUser);
  ensureOnline('Pembatalan transaksi (VOID) membutuhkan koneksi internet.');

  const reason = reasonInput.trim();
  if (!reason || reason.length > 300) {
    throw new AppError('VALIDATION', 'Alasan pembatalan (VOID) wajib diisi (maksimal 300 karakter).');
  }

  const now = nowJakartaTimestamp();
  const todayDk = todayJakartaKey();

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const tIdx = demoDb.transactions.findIndex((t) => t.id === trxId);
    if (tIdx < 0) throw new AppError('VALIDATION', 'Transaksi tidak ditemukan.');
    const trx = demoDb.transactions[tIdx];
    if (trx.status === 'VOID') {
      throw new AppError('VALIDATION', 'Transaksi ini sudah dibatalkan (VOID).');
    }

    const stkKey = `STK_${todayDk}`;
    let stkSeq = demoDb._counters[stkKey]?.seq ?? 0;

    for (const item of trx.items) {
      if (item.qty <= 0) continue;
      const pIdx = demoDb.products.findIndex((p) => p.id === item.productId && p.isDeleted !== 'TRUE');
      if (pIdx < 0) continue;
      const p = demoDb.products[pIdx];
      const stockBefore = p.stock;
      const stockAfter = stockBefore + item.qty;
      demoDb.products[pIdx] = { ...p, stock: stockAfter, updatedAt: now };
      stkSeq += 1;
      const logId = formatSequentialId('STK', todayDk, stkSeq);
      demoDb.stock_logs.unshift({
        id: logId,
        clientId: generateClientId(),
        productId: p.id,
        productName: p.name,
        sku: p.sku,
        type: 'VOID',
        qtyChange: item.qty,
        stockBefore,
        stockAfter,
        referenceId: trx.id,
        notes: `Void transaksi ${trx.id}: ${reason}`,
        createdBy: adminUser.username,
        _dk: todayDk,
        isDeleted: 'FALSE',
        createdAt: now,
        updatedAt: now,
      });
    }
    demoDb._counters[stkKey] = { count: stkSeq, seq: stkSeq, updatedAt: now };

    if (trx.customerId) {
      const cIdx = demoDb.customers.findIndex((c) => c.id === trx.customerId);
      if (cIdx >= 0) {
        const corrected = calculateVoidCustomerCorrection(
          demoDb.customers[cIdx],
          trx,
          demoDb.store_settings.pointsPerAmount
        );
        demoDb.customers[cIdx] = { ...demoDb.customers[cIdx], ...corrected, updatedAt: now };
      }
    }

    const updatedTrx: Transaction = {
      ...trx,
      status: 'VOID',
      voidReason: reason,
      voidedBy: adminUser.username,
      voidedAt: now,
      updatedAt: now,
    };
    demoDb.transactions[tIdx] = updatedTrx;
    saveDemoDb(demoDb);
    return updatedTrx;
  }

  const { db } = getFirebaseServices();
  try {
    const result = await runTransaction(db, async (tx) => {
      const trxRef = doc(db, 'transactions', trxId);
      const stkCtrRef = doc(db, '_counters', `STK_${todayDk}`);
      const settingsRef = doc(db, 'store_settings', 'SET-DEFAULT');

      const trxSnap = await tx.get(trxRef);
      if (!trxSnap.exists()) {
        throw new AppError('VALIDATION', 'Transaksi tidak ditemukan.');
      }
      const trx = mapTransaction(trxSnap.id, trxSnap.data() as Record<string, unknown>);
      if (trx.status === 'VOID') {
        throw new AppError('VALIDATION', 'Transaksi ini sudah dibatalkan (VOID).');
      }

      const uniqueProdIds = Array.from(new Set(trx.items.filter((i) => i.qty > 0 && i.productId).map((i) => i.productId)));
      const prodRefs = uniqueProdIds.map((pid) => doc(db, 'products', pid));
      const custRef = trx.customerId ? doc(db, 'customers', trx.customerId) : null;

      const [stkCtrSnap, settingsSnap, custSnap, ...prodSnaps] = await Promise.all([
        tx.get(stkCtrRef),
        tx.get(settingsRef),
        custRef ? tx.get(custRef) : Promise.resolve(null),
        ...prodRefs.map((r) => tx.get(r)),
      ]);

      let stkSeq = parseCounterValue(stkCtrSnap.exists() ? (stkCtrSnap.data() as Record<string, unknown>) : null);
      const pointsPerAmount = settingsSnap.exists()
        ? mapStoreSettings(settingsSnap.id, settingsSnap.data() as Record<string, unknown>).pointsPerAmount
        : getCachedStoreSettings().pointsPerAmount;

      const prodMap = new Map<string, Product>();
      prodSnaps.forEach((snap) => {
        if (snap.exists()) {
          const p = mapProduct(snap.id, snap.data() as Record<string, unknown>);
          if (p.isDeleted !== 'TRUE') prodMap.set(p.id, p);
        }
      });

      for (const item of trx.items) {
        if (item.qty <= 0 || !item.productId) continue;
        const prod = prodMap.get(item.productId);
        if (!prod) continue;
        const stockBefore = prod.stock;
        const stockAfter = stockBefore + item.qty;
        prod.stock = stockAfter; // handle multiple lines with same productId safely
        stkSeq += 1;
        const logId = formatSequentialId('STK', todayDk, stkSeq);

        tx.update(doc(db, 'products', prod.id), { stock: stockAfter, updatedAt: now });
        tx.set(doc(db, 'stock_logs', logId), {
          id: logId,
          clientId: generateClientId(),
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          type: 'VOID',
          qtyChange: item.qty,
          stockBefore,
          stockAfter,
          referenceId: trx.id,
          notes: `Void transaksi ${trx.id}: ${reason}`,
          createdBy: adminUser.username,
          _dk: todayDk,
          isDeleted: 'FALSE',
          createdAt: now,
          updatedAt: now,
        });
      }

      tx.set(stkCtrRef, { count: stkSeq, seq: stkSeq, updatedAt: now }, { merge: true });

      if (custRef && custSnap && custSnap.exists()) {
        const customer = mapCustomer(custSnap.id, custSnap.data() as Record<string, unknown>);
        const corrected = calculateVoidCustomerCorrection(customer, trx, pointsPerAmount);
        tx.update(custRef, {
          points: corrected.points,
          totalSpent: corrected.totalSpent,
          transactionCount: corrected.transactionCount,
          updatedAt: now,
        });
      }

      tx.update(trxRef, {
        status: 'VOID',
        voidReason: reason,
        voidedBy: adminUser.username,
        voidedAt: now,
        updatedAt: now,
      });

      return {
        ...trx,
        status: 'VOID' as const,
        voidReason: reason,
        voidedBy: adminUser.username,
        voidedAt: now,
        updatedAt: now,
      };
    });

    return result;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw mapFirebaseError(err);
  }
}

// ============================================================================
// EXPENSES (P6.8)
// ============================================================================

export async function fetchExpenses(): Promise<Expense[]> {
  if (isDemoModeActive()) {
    return [...loadDemoDb().expenses]
      .filter((e) => e.isDeleted !== 'TRUE')
      .sort((a, b) => b._dk.localeCompare(a._dk) || b.createdAt.localeCompare(a.createdAt));
  }
  const { db } = getFirebaseServices();
  const q = query(collection(db, 'expenses'), where('isDeleted', '==', 'FALSE'));
  const snap = await readQueryOnlineOrCache(q, 'expenses');
  return snap.docs
    .map((d) => mapExpense(d.id, d.data() as Record<string, unknown>, d.metadata.hasPendingWrites))
    .sort((a, b) => b._dk.localeCompare(a._dk) || b.createdAt.localeCompare(a.createdAt));
}

export async function addExpense(
  adminUser: PosUser,
  input: { isoDate: string; category: string; description: string; amount: number; notes?: string }
): Promise<Expense> {
  requireAdmin(adminUser);
  const category = input.category.trim();
  const description = input.description.trim();
  if (!category || !Number.isFinite(input.amount) || input.amount <= 0) {
    throw new AppError('VALIDATION', 'Kategori dan nominal pengeluaran wajib valid.');
  }

  const dk = toComparableDateKey(input.isoDate) || todayJakartaKey();
  const expenseDate = input.isoDate ? isoToBusinessDate(input.isoDate) : todayJakartaBusinessDate();
  const now = nowJakartaTimestamp();
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const id = generateExpenseId(dk, isOffline);

  const expense: Expense = {
    id,
    clientId: generateClientId(),
    expenseDate,
    category,
    description,
    amount: Number(input.amount),
    notes: (input.notes || '').trim(),
    referenceId: '',
    createdBy: adminUser.username,
    _dk: dk,
    isDeleted: 'FALSE',
    createdAt: now,
    updatedAt: now,
    pendingSync: isOffline,
  };

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    demoDb.expenses.unshift(expense);
    saveDemoDb(demoDb);
    return expense;
  }

  const { db } = getFirebaseServices();
  const docPayload = { ...expense };
  delete docPayload.pendingSync;

  try {
    const writePromise = setDoc(doc(db, 'expenses', id), docPayload, { merge: true });
    await Promise.race([
      writePromise,
      new Promise<void>((resolve) => {
        setTimeout(() => {
          setPendingWritesCount(getPendingWritesCount() + 1);
          expense.pendingSync = true;
          resolve();
        }, 8000);
      }),
    ]);
    return expense;
  } catch (err) {
    if (isNetworkOrTimeoutError(err)) {
      setPendingWritesCount(getPendingWritesCount() + 1);
      return { ...expense, pendingSync: true };
    }
    handleFirestoreError(err, OperationType.CREATE, `expenses/${id}`);
  }
}

export async function updateExpense(
  adminUser: PosUser,
  existing: Expense,
  input: { isoDate: string; category: string; description: string; amount: number; notes?: string }
): Promise<Expense> {
  requireAdmin(adminUser);
  const category = input.category.trim();
  const description = input.description.trim();
  if (!category || !Number.isFinite(input.amount) || input.amount <= 0) {
    throw new AppError('VALIDATION', 'Kategori dan nominal pengeluaran wajib lebih dari 0.');
  }

  const dk = toComparableDateKey(input.isoDate) || existing._dk || todayJakartaKey();
  const expenseDate = input.isoDate ? isoToBusinessDate(input.isoDate) : existing.expenseDate || todayJakartaBusinessDate();
  const now = nowJakartaTimestamp();
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

  const updated: Expense = {
    ...existing,
    expenseDate,
    category,
    description,
    amount: Number(input.amount),
    notes: (input.notes ?? '').trim(),
    _dk: dk,
    updatedAt: now,
    pendingSync: isOffline,
  };

  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const idx = demoDb.expenses.findIndex((e) => e.id === existing.id);
    if (idx >= 0) {
      demoDb.expenses[idx] = { ...updated, pendingSync: false };
      saveDemoDb(demoDb);
    }
    return { ...updated, pendingSync: false };
  }

  const { db } = getFirebaseServices();
  const docPayload = { ...updated };
  delete docPayload.pendingSync;

  try {
    const writePromise = setDoc(doc(db, 'expenses', existing.id), docPayload, { merge: true });
    await Promise.race([
      writePromise,
      new Promise<void>((resolve) => {
        setTimeout(() => {
          setPendingWritesCount(getPendingWritesCount() + 1);
          updated.pendingSync = true;
          resolve();
        }, 8000);
      }),
    ]);
    return updated;
  } catch (err) {
    if (isNetworkOrTimeoutError(err)) {
      setPendingWritesCount(getPendingWritesCount() + 1);
      return { ...updated, pendingSync: true };
    }
    handleFirestoreError(err, OperationType.UPDATE, `expenses/${existing.id}`);
  }
}

export async function softDeleteExpense(adminUser: PosUser, expenseId: string): Promise<void> {
  requireAdmin(adminUser);
  const now = nowJakartaTimestamp();
  if (isDemoModeActive()) {
    const demoDb = loadDemoDb();
    const idx = demoDb.expenses.findIndex((e) => e.id === expenseId);
    if (idx >= 0) {
      demoDb.expenses[idx] = { ...demoDb.expenses[idx], isDeleted: 'TRUE', updatedAt: now };
      saveDemoDb(demoDb);
    }
    return;
  }
  const { db } = getFirebaseServices();
  try {
    await updateDoc(doc(db, 'expenses', expenseId), { isDeleted: 'TRUE', updatedAt: now });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `expenses/${expenseId}`);
  }
}

// ============================================================================
// SHIFTS READ-ONLY (P6.9)
// ============================================================================

export async function fetchShifts(): Promise<Shift[]> {
  if (isDemoModeActive()) {
    return [...loadDemoDb().shifts]
      .filter((s) => s.isDeleted !== 'TRUE')
      .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  }
  const { db } = getFirebaseServices();
  const q = query(collection(db, 'shifts'), where('isDeleted', '==', 'FALSE'));
  const snap = await readQueryOnlineOrCache(q, 'shifts');
  return snap.docs
    .map((d) => mapShift(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
}

// ============================================================================
// SYNC & FULL DATABASE EXPORT (P6.11 #11, P6.13)
// ============================================================================

export async function synchronizePendingWrites(): Promise<void> {
  if (isDemoModeActive()) {
    setPendingWritesCount(0);
    return;
  }
  ensureOnline('Tidak dapat menyinkronkan saat sedang offline.');
  const { db } = getFirebaseServices();
  await waitForPendingWrites(db);
  setPendingWritesCount(0);
}

export async function fetchAllCollectionsForBackup(adminUser: PosUser): Promise<Record<string, Array<Record<string, unknown>>>> {
  requireAdmin(adminUser);
  if (isDemoModeActive()) {
    const d = loadDemoDb();
    const addDocId = <T extends { id: string }>(arr: T[]) =>
      arr.map((item) => ({ _docId: item.id, ...item } as Record<string, unknown>));
    return {
      transactions: d.transactions.map((t) => ({
        _docId: t.id,
        ...t,
        itemsSummary: t.items.map((i) => `${i.productName} x${i.qty}`).join('; '),
      })),
      products: addDocId(d.products),
      stock_logs: addDocId(d.stock_logs),
      customers: addDocId(d.customers),
      shifts: addDocId(d.shifts),
      expenses: addDocId(d.expenses),
      suppliers: addDocId(d.suppliers),
      supplier_invoices: d.supplier_invoices.map((i) => ({
        _docId: i.id,
        ...i,
        itemsSummary: i.items.map((x) => `${x.productName} x${x.qty}`).join('; '),
      })),
      supplier_debt_payments: addDocId(d.supplier_debt_payments ?? []),
      supplier_returns: d.supplier_returns.map((r) => ({
        _docId: r.id,
        ...r,
        itemsSummary: r.items.map((x) => `${x.productName} x${x.qty}`).join('; '),
      })),
      users: addDocId(d.users),
      store_settings: [{ _docId: d.store_settings.id, ...d.store_settings }],
      _counters: Object.entries(d._counters).map(([k, v]) => ({ _docId: k, ...v })),
    };
  }

  const { db } = getFirebaseServices();
  const collectionNames = [
    'transactions',
    'products',
    'stock_logs',
    'customers',
    'shifts',
    'expenses',
    'suppliers',
    'supplier_invoices',
    'supplier_debt_payments',
    'supplier_returns',
    'users',
    'store_settings',
    '_counters',
  ];

  const out: Record<string, Array<Record<string, unknown>>> = {};
  for (const name of collectionNames) {
    const snap = await readQueryOnlineOrCache(collection(db, name), name);
    out[name] = snap.docs.map((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      const row: Record<string, unknown> = { _docId: docSnap.id, ...data };
      if (data.itemsJson !== undefined) {
        try {
          const parsed =
            typeof data.itemsJson === 'string' ? JSON.parse(data.itemsJson) : data.itemsJson;
          if (Array.isArray(parsed)) {
            row.itemsSummary = parsed
              .map((it: Record<string, unknown>) => `${it.productName ?? ''} x${it.qty ?? 0}`)
              .join('; ');
          }
        } catch {
          row.itemsSummary = '';
        }
      }
      return row;
    });
  }
  return out;
}

export { businessToIsoDate, createSeedDemoDatabase };
