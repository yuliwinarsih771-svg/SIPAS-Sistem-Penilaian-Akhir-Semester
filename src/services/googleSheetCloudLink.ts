import {
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { GoogleSheetLinkConfig } from '../types/sas';

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  const t = val.trim();
  return t ? t.slice(0, maxLen) : fallback;
}

function cleanEmail(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.trim().toLowerCase().slice(0, 120);
}

function parseGoogleSheetIntegrationDoc(
  data: Record<string, unknown> | undefined
): GoogleSheetLinkConfig | null {
  if (!data) return null;
  const spreadsheetId = clampStr(data.spreadsheetId, 128, '');
  const spreadsheetUrl = clampStr(data.spreadsheetUrl, 300, '');
  if (!spreadsheetId || !spreadsheetUrl) return null;
  return {
    spreadsheetId,
    spreadsheetUrl,
    title: clampStr(data.title, 150, 'Database RaporSAS'),
    lastSyncedAt: clampStr(data.lastSyncedAt, 64, '') || null,
    linkedByEmail: cleanEmail(data.linkedByEmail) || undefined,
  };
}

export function subscribeGoogleSheetConfigFirestore(
  onData: (config: GoogleSheetLinkConfig | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const docRef = doc(db, 'integrations', 'googleSheet');
  return onSnapshot(
    docRef,
    (snap) => {
      onData(
        snap.exists()
          ? parseGoogleSheetIntegrationDoc(snap.data() as Record<string, unknown>)
          : null
      );
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, 'integrations/googleSheet');
      } catch (wrapped) {
        if (onError) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function saveGoogleSheetConfigFirestore(
  config: GoogleSheetLinkConfig
): Promise<void> {
  const uid = auth.currentUser?.uid;
  const email = cleanEmail(auth.currentUser?.email);
  if (!uid || !email) {
    throw new Error('Sesi login Google Admin belum siap.');
  }

  const spreadsheetId = clampStr(config.spreadsheetId, 128, '');
  const spreadsheetUrl = clampStr(config.spreadsheetUrl, 300, '');
  if (!/^[a-zA-Z0-9_-]{10,128}$/.test(spreadsheetId)) {
    throw new Error('ID Spreadsheet Google Sheets tidak valid.');
  }
  if (!spreadsheetUrl.startsWith('https://docs.google.com/spreadsheets/')) {
    throw new Error('URL Google Sheets tidak valid.');
  }

  const payload = {
    spreadsheetId,
    spreadsheetUrl,
    title: clampStr(config.title, 150, 'Database RaporSAS'),
    lastSyncedAt: clampStr(config.lastSyncedAt ?? '', 64, ''),
    linkedByEmail: email,
    updatedByUid: uid,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'integrations', 'googleSheet'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'integrations/googleSheet');
  }
}

export async function clearGoogleSheetConfigFirestore(): Promise<void> {
  try {
    await deleteDoc(doc(db, 'integrations', 'googleSheet'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'integrations/googleSheet');
  }
}

export interface AppsScriptCloudConfig {
  webAppUrl: string;
  secretKey: string;
  autoSyncEnabled: boolean;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  lastSyncedAt: string | null;
  lastSyncSummary?: string | null;
  lastSyncError?: string | null;
}

const APPS_SCRIPT_URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/;

function parseAppsScriptIntegrationDoc(
  data: Record<string, unknown> | undefined
): AppsScriptCloudConfig | null {
  if (!data) return null;
  const webAppUrl = clampStr(data.webAppUrl, 400, '');
  if (!APPS_SCRIPT_URL_RE.test(webAppUrl)) return null;
  const rawSheetUrl = clampStr(data.spreadsheetUrl, 300, '');
  return {
    webAppUrl,
    secretKey: clampStr(data.secretKey, 160, ''),
    autoSyncEnabled: data.autoSyncEnabled !== false,
    ...(clampStr(data.spreadsheetTitle, 160, '')
      ? { spreadsheetTitle: clampStr(data.spreadsheetTitle, 160, '') }
      : {}),
    ...(rawSheetUrl.startsWith('https://docs.google.com/spreadsheets/')
      ? { spreadsheetUrl: rawSheetUrl }
      : {}),
    lastSyncedAt: clampStr(data.lastSyncedAt, 64, '') || null,
    lastSyncSummary: clampStr(data.lastSyncSummary, 240, '') || null,
    lastSyncError: clampStr(data.lastSyncError, 240, '') || null,
  };
}

export function subscribeAppsScriptConfigFirestore(
  onData: (config: AppsScriptCloudConfig | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const docRef = doc(db, 'integrations', 'appsScript');
  return onSnapshot(
    docRef,
    (snap) => {
      onData(
        snap.exists()
          ? parseAppsScriptIntegrationDoc(snap.data() as Record<string, unknown>)
          : null
      );
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, 'integrations/appsScript');
      } catch (wrapped) {
        if (onError) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function saveAppsScriptConfigFirestore(
  config: AppsScriptCloudConfig
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sesi login Google Admin belum siap.');
  }
  const webAppUrl = clampStr(config.webAppUrl, 400, '');
  if (!APPS_SCRIPT_URL_RE.test(webAppUrl)) {
    throw new Error('URL Web App Apps Script tidak valid.');
  }
  const rawSheetUrl = clampStr(config.spreadsheetUrl ?? '', 300, '');
  const safeSheetUrl = rawSheetUrl.startsWith('https://docs.google.com/spreadsheets/')
    ? rawSheetUrl
    : '';
  const payload = {
    webAppUrl,
    secretKey: clampStr(config.secretKey ?? '', 160, ''),
    autoSyncEnabled: config.autoSyncEnabled !== false,
    ...(clampStr(config.spreadsheetTitle ?? '', 160, '')
      ? { spreadsheetTitle: clampStr(config.spreadsheetTitle ?? '', 160, '') }
      : {}),
    ...(safeSheetUrl ? { spreadsheetUrl: safeSheetUrl } : {}),
    lastSyncedAt: clampStr(config.lastSyncedAt ?? '', 64, ''),
    ...(clampStr(config.lastSyncSummary ?? '', 240, '')
      ? { lastSyncSummary: clampStr(config.lastSyncSummary ?? '', 240, '') }
      : {}),
    ...(clampStr(config.lastSyncError ?? '', 240, '')
      ? { lastSyncError: clampStr(config.lastSyncError ?? '', 240, '') }
      : {}),
    updatedByUid: uid,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'integrations', 'appsScript'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'integrations/appsScript');
  }
}

export async function clearAppsScriptConfigFirestore(): Promise<void> {
  try {
    await deleteDoc(doc(db, 'integrations', 'appsScript'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'integrations/appsScript');
  }
}
