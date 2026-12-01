import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  getDocsFromCache,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Query,
  type QuerySnapshot,
} from 'firebase/firestore';
import { getActiveFirebaseConfig, type FirebaseWebConfig } from './firebaseConfig';
import { isNetworkOrTimeoutError } from '../utils/errors';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedKey = '';

function computeConfigKey(cfg: FirebaseWebConfig): string {
  return `${cfg.projectId}__${cfg.appId}__${cfg.firestoreDatabaseId ?? 'default'}`;
}

function getOrCreateApp(cfg: FirebaseWebConfig, appName: string): FirebaseApp {
  const existing = getApps().find((a) => a.name === appName);
  if (existing) return existing;
  return initializeApp(
    {
      apiKey: cfg.apiKey,
      authDomain: cfg.authDomain,
      projectId: cfg.projectId,
      storageBucket: cfg.storageBucket,
      messagingSenderId: cfg.messagingSenderId,
      appId: cfg.appId,
    },
    appName
  );
}

export function getFirebaseServices(): { app: FirebaseApp; auth: Auth; db: Firestore; config: FirebaseWebConfig } {
  const { config } = getActiveFirebaseConfig();
  const key = computeConfigKey(config);

  if (cachedApp && cachedAuth && cachedDb && cachedKey === key) {
    return { app: cachedApp, auth: cachedAuth, db: cachedDb, config };
  }

  const appName = `kasirpro-${key}`;
  const app = getOrCreateApp(config, appName);
  const auth = getAuth(app);

  let db: Firestore;
  try {
    db = config.firestoreDatabaseId
      ? initializeFirestore(
          app,
          { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) },
          config.firestoreDatabaseId
        )
      : initializeFirestore(app, {
          localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
        });
  } catch {
    db = config.firestoreDatabaseId ? getFirestore(app, config.firestoreDatabaseId) : getFirestore(app);
  }

  cachedApp = app;
  cachedAuth = auth;
  cachedDb = db;
  cachedKey = key;

  return { app, auth, db, config };
}

export function resetFirebaseServicesCache(): void {
  cachedApp = null;
  cachedAuth = null;
  cachedDb = null;
  cachedKey = '';
}

export function getSecondaryAuth(): Auth {
  const { config } = getActiveFirebaseConfig();
  const key = computeConfigKey(config);
  const secondaryApp = getOrCreateApp(config, `secondary-${key}`);
  return getAuth(secondaryApp);
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const { auth } = getFirebaseServices();
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw error instanceof Error ? error : new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    const { db } = getFirebaseServices();
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export function withTimeout<T>(promise: Promise<T>, ms = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('deadline-exceeded: timeout waiting for Firestore'));
    }, ms);
    promise
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export async function readQueryOnlineOrCache<T>(q: Query<T>, path: string): Promise<QuerySnapshot<T>> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return getDocsFromCache(q);
  }
  try {
    return await withTimeout(getDocs(q), 8000);
  } catch (err) {
    if (isNetworkOrTimeoutError(err)) {
      try {
        return await getDocsFromCache(q);
      } catch {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function readDocOnlineOrCache<T>(ref: DocumentReference<T>, path: string): Promise<DocumentSnapshot<T>> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return getDocFromCache(ref);
  }
  try {
    const { getDoc } = await import('firebase/firestore');
    return await withTimeout(getDoc(ref), 8000);
  } catch (err) {
    if (isNetworkOrTimeoutError(err)) {
      try {
        return await getDocFromCache(ref);
      } catch {
        handleFirestoreError(err, OperationType.GET, path);
      }
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}
