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
