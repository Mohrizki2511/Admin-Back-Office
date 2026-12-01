import defaultAppletConfig from '../../firebase-applet-config.json';
import { AppError } from '../utils/errors';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId?: string;
}

const CUSTOM_CONFIG_STORAGE_KEY = 'kasirpro_custom_firebase_config';

const USER_CONFIGURED_PROJECT: FirebaseWebConfig = {
  apiKey: 'AIzaSyDHSLcoKL4cIx0_Gg7TkZ8dO_IIeFqDY8E',
  authDomain: 'kasirpro-pos-a8570.firebaseapp.com',
  projectId: 'kasirpro-pos-a8570',
  storageBucket: 'kasirpro-pos-a8570.firebasestorage.app',
  messagingSenderId: '546453696632',
  appId: '1:546453696632:web:f638e5604dc8c68fb33d8d',
};

function getEnvConfig(): FirebaseWebConfig | null {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  const appId = import.meta.env.VITE_FIREBASE_APP_ID;
  if (!apiKey || !projectId || !appId) return null;

  return {
    apiKey: String(apiKey),
    authDomain: String(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`),
    projectId: String(projectId),
    storageBucket: String(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || `${projectId}.firebasestorage.app`),
    messagingSenderId: String(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || ''),
    appId: String(appId),
    firestoreDatabaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID
      ? String(import.meta.env.VITE_FIREBASE_DATABASE_ID)
      : undefined,
  };
}

export function getBuiltInFirebaseConfig(): FirebaseWebConfig {
  const envCfg = getEnvConfig();
  if (envCfg) return envCfg;

  if (USER_CONFIGURED_PROJECT.projectId && USER_CONFIGURED_PROJECT.apiKey && USER_CONFIGURED_PROJECT.appId) {
    return USER_CONFIGURED_PROJECT;
  }

  const raw = defaultAppletConfig as Record<string, unknown>;
  return {
    apiKey: String(raw.apiKey ?? ''),
    authDomain: String(raw.authDomain ?? ''),
    projectId: String(raw.projectId ?? ''),
    storageBucket: String(raw.storageBucket ?? ''),
    messagingSenderId: String(raw.messagingSenderId ?? ''),
    appId: String(raw.appId ?? ''),
    firestoreDatabaseId: raw.firestoreDatabaseId ? String(raw.firestoreDatabaseId) : undefined,
  };
}

export function getCustomFirebaseConfig(): FirebaseWebConfig | null {
  try {
    const raw = localStorage.getItem(CUSTOM_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FirebaseWebConfig>;
    if (!parsed.apiKey || !parsed.projectId || !parsed.appId) return null;
    return {
      apiKey: parsed.apiKey,
      authDomain: parsed.authDomain || `${parsed.projectId}.firebaseapp.com`,
      projectId: parsed.projectId,
      storageBucket: parsed.storageBucket || `${parsed.projectId}.firebasestorage.app`,
      messagingSenderId: parsed.messagingSenderId || '',
      appId: parsed.appId,
      firestoreDatabaseId: parsed.firestoreDatabaseId || undefined,
    };
  } catch {
    return null;
  }
}

export function getActiveFirebaseConfig(): { config: FirebaseWebConfig; isCustom: boolean; sourceLabel: string } {
  const custom = getCustomFirebaseConfig();
  if (custom) {
    return { config: custom, isCustom: true, sourceLabel: 'Konfigurasi Kustom Browser' };
  }
  const envCfg = getEnvConfig();
  if (envCfg) {
    return { config: envCfg, isCustom: false, sourceLabel: 'Environment Variables (Vercel / .env)' };
  }
  const builtIn = getBuiltInFirebaseConfig();
  return {
    config: builtIn,
    isCustom: false,
    sourceLabel: `Konfigurasi Proyek (${builtIn.projectId})`,
  };
}

export function saveCustomFirebaseConfig(config: FirebaseWebConfig): void {
  if (!config.apiKey.trim() || !config.projectId.trim() || !config.appId.trim()) {
    throw new AppError('VALIDATION', 'apiKey, projectId, dan appId wajib diisi.');
  }
  localStorage.setItem(CUSTOM_CONFIG_STORAGE_KEY, JSON.stringify({
    apiKey: config.apiKey.trim(),
    authDomain: (config.authDomain || `${config.projectId.trim()}.firebaseapp.com`).trim(),
    projectId: config.projectId.trim(),
    storageBucket: (config.storageBucket || `${config.projectId.trim()}.firebasestorage.app`).trim(),
    messagingSenderId: (config.messagingSenderId || '').trim(),
    appId: config.appId.trim(),
    firestoreDatabaseId: config.firestoreDatabaseId?.trim() || undefined,
  }));
}

export function clearCustomFirebaseConfig(): void {
  localStorage.removeItem(CUSTOM_CONFIG_STORAGE_KEY);
}

function tryParseConfigText(trimmed: string): Record<string, unknown> {
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    // Support pasting Firebase Console JS snippet (e.g. const firebaseConfig = { apiKey: "..." };)
    const startBrace = trimmed.indexOf('{');
    const endBrace = trimmed.lastIndexOf('}');
    if (startBrace >= 0 && endBrace > startBrace) {
      const objectSlice = trimmed
        .slice(startBrace, endBrace + 1)
        .replace(/\/\/[^\n]*/g, '')
        .replace(/,\s*([}\]])/g, '$1')
        .replace(/([{,]\s*)([A-Za-z0-9_]+)\s*:/g, '$1"$2":');
      try {
        return JSON.parse(objectSlice) as Record<string, unknown>;
      } catch {
        // fall through
      }
    }
    throw new AppError(
      'VALIDATION',
      'Format JSON/firebaseConfig tidak valid. Pastikan tanda kutip dan kurung kurawal benar.'
    );
  }
}

/**
 * Parses either a Web firebaseConfig JSON/JS snippet OR an Android google-services.json
 * with specific Indonesian error messages per P6.14.
 */
export function parseFirebaseConfigInput(
  rawText: string,
  preferredPackageName = 'com.kasirpro.pos'
): { config: FirebaseWebConfig; warning?: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new AppError('VALIDATION', 'Isi file konfigurasi Firebase kosong.');
  }

  const parsed = tryParseConfigText(trimmed);

  // Case 1: Web firebaseConfig JSON
  if (typeof parsed.apiKey === 'string' && typeof parsed.projectId === 'string') {
    if (!parsed.appId || typeof parsed.appId !== 'string') {
      throw new AppError('VALIDATION', 'Field "appId" wajib ada pada firebaseConfig.');
    }
    return {
      config: {
        apiKey: parsed.apiKey.trim(),
        authDomain: String(parsed.authDomain || `${parsed.projectId}.firebaseapp.com`).trim(),
        projectId: parsed.projectId.trim(),
        storageBucket: String(parsed.storageBucket || `${parsed.projectId}.firebasestorage.app`).trim(),
        messagingSenderId: String(parsed.messagingSenderId || '').trim(),
        appId: parsed.appId.trim(),
        firestoreDatabaseId: parsed.firestoreDatabaseId ? String(parsed.firestoreDatabaseId).trim() : undefined,
      },
    };
  }

  // Case 2: google-services.json
  const projectInfo = parsed.project_info as Record<string, unknown> | undefined;
  if (!projectInfo || typeof projectInfo !== 'object') {
    throw new AppError('VALIDATION', 'Format JSON tidak valid: objek "project_info" atau "apiKey" tidak ditemukan.');
  }
  const projectId = String(projectInfo.project_id ?? '').trim();
  if (!projectId) {
    throw new AppError('VALIDATION', 'Field "project_info.project_id" tidak ditemukan.');
  }
  const projectNumber = String(projectInfo.project_number ?? '').trim();
  const storageBucket = String(projectInfo.storage_bucket ?? `${projectId}.firebasestorage.app`).trim();

  const clients = parsed.client as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(clients) || clients.length === 0) {
    throw new AppError('VALIDATION', 'Array "client" pada google-services.json kosong.');
  }

  let selectedClient = clients.find((c) => {
    const ci = c.client_info as Record<string, unknown> | undefined;
    const androidInfo = ci?.android_client_info as Record<string, unknown> | undefined;
    return androidInfo?.package_name === preferredPackageName;
  });

  let warning: string | undefined;
  if (!selectedClient) {
    selectedClient = clients[0];
    const ci = selectedClient.client_info as Record<string, unknown> | undefined;
    const androidInfo = ci?.android_client_info as Record<string, unknown> | undefined;
    const pkg = String(androidInfo?.package_name ?? 'tidak diketahui');
    warning = `Package "${preferredPackageName}" tidak ditemukan; menggunakan klien pertama (${pkg}).`;
  }

  const clientInfo = selectedClient.client_info as Record<string, unknown> | undefined;
  const appId = String(clientInfo?.mobilesdk_app_id ?? '').trim();
  if (!appId) {
    throw new AppError('VALIDATION', 'Field "mobilesdk_app_id" tidak ditemukan pada klien.');
  }

  const apiKeys = selectedClient.api_key as Array<Record<string, unknown>> | undefined;
  const apiKey = Array.isArray(apiKeys) && apiKeys[0]?.current_key ? String(apiKeys[0].current_key).trim() : '';
  if (!apiKey) {
    throw new AppError('VALIDATION', 'Field "api_key[].current_key" tidak ditemukan pada klien.');
  }

  return {
    config: {
      apiKey,
      authDomain: `${projectId}.firebaseapp.com`,
      projectId,
      storageBucket,
      messagingSenderId: projectNumber,
      appId,
    },
    warning,
  };
}
