import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  Plus,
  RefreshCw,
  Unlink,
  UploadCloud,
} from 'lucide-react';
import { auth, getGoogleAccessToken, requestGoogleSheetsToken } from '../firebaseAuth';
import {
  createRaporSasSpreadsheet,
  extractSpreadsheetId,
  getSavedGoogleSheetConfig,
  GoogleSheetLinkConfig,
  inspectGoogleSpreadsheet,
  loadDatabaseFromGoogleSheet,
  LoadedSheetResult,
  saveGoogleSheetConfig,
  SHEET_TABS,
  syncDatabaseToGoogleSheet,
} from '../services/googleSheetsDb';
import { SasDatabase } from '../types/sas';
import { getAppName } from '../constants/defaultData';

interface GoogleSheetsDatabaseCardProps {
  database: SasDatabase;
  onRestoreDatabase: (db: SasDatabase) => Promise<void> | void;
  sheetConfig?: GoogleSheetLinkConfig | null;
  isCloudMode?: boolean;
  onSaveSheetConfig?: (config: GoogleSheetLinkConfig | null) => Promise<void> | void;
}

type PendingDialog =
  | { type: 'create'; title: string }
  | { type: 'sync' }
  | { type: 'restore'; loaded: LoadedSheetResult }
  | { type: 'unlink' }
  | null;

export function GoogleSheetsDatabaseCard({
  database,
  onRestoreDatabase,
  sheetConfig: cloudSheetConfig,
  isCloudMode = false,
  onSaveSheetConfig,
}: GoogleSheetsDatabaseCardProps) {
  const [localSheetConfig, setLocalSheetConfig] = useState<GoogleSheetLinkConfig | null>(() =>
    getSavedGoogleSheetConfig()
  );
  const sheetConfig = onSaveSheetConfig ? (cloudSheetConfig ?? null) : localSheetConfig;
  const appName = getAppName(database.school.appName);
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getGoogleAccessToken()));
  const [newTitle, setNewTitle] = useState(
    () => `Database ${appName} - ${database.school.namaSekolah}`
  );
  const [linkInput, setLinkInput] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [pendingDialog, setPendingDialog] = useState<PendingDialog>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  async function persistSheetConfig(nextConfig: GoogleSheetLinkConfig | null): Promise<void> {
    if (onSaveSheetConfig) {
      await onSaveSheetConfig(nextConfig);
    } else {
      saveGoogleSheetConfig(nextConfig);
      setLocalSheetConfig(nextConfig);
    }
  }

  const totalScoreEntries = useMemo(() => {
    let count = 0;
    for (const st of database.students) {
      for (const arr of Object.values(st.scores ?? {})) {
        if (Array.isArray(arr) && arr.length > 0) count += 1;
      }
    }
    return count;
  }, [database.students]);

  async function handleConnectGoogle(): Promise<string | null> {
    setBusyAction('auth');
    setFeedback(null);
    try {
      const token = await requestGoogleSheetsToken();
      setHasToken(true);
      setFeedback({
        type: 'success',
        text: `Terhubung ke Google Sheets (${auth.currentUser?.email || 'Akun Google'}).`,
      });
      return token;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghubungkan Google Sheets.';
      setFeedback({ type: 'error', text: msg });
      return null;
    } finally {
      setBusyAction(null);
    }
  }

  async function ensureTokenInteractive(): Promise<string | null> {
    const existing = getGoogleAccessToken();
    if (existing) {
      setHasToken(true);
      return existing;
    }
    return handleConnectGoogle();
  }

  async function handleLinkExisting(e: React.FormEvent) {
    e.preventDefault();
    const id = extractSpreadsheetId(linkInput);
    if (!id) {
      setFeedback({
        type: 'error',
        text: 'Masukkan link URL Google Spreadsheet atau ID Spreadsheet yang valid.',
      });
      return;
    }
    const token = await ensureTokenInteractive();
    if (!token) return;

    setBusyAction('link');
    setFeedback(null);
    try {
      const meta = await inspectGoogleSpreadsheet(token, id);
      const nextConfig: GoogleSheetLinkConfig = {
        spreadsheetId: meta.spreadsheetId,
        spreadsheetUrl: meta.spreadsheetUrl,
        title: meta.title,
        lastSyncedAt: null,
        ...(auth.currentUser?.email ? { linkedByEmail: auth.currentUser.email } : {}),
      };
      await persistSheetConfig(nextConfig);
      setLinkInput('');
      setFeedback({
        type: 'success',
        text: `Spreadsheet "${meta.title}" berhasil ditautkan secara permanen${isCloudMode ? ' ke semua perangkat' : ''}.`,
      });
    } catch (err) {
      setHasToken(Boolean(getGoogleAccessToken()));
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memeriksa spreadsheet.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePrepareRestore() {
    if (!sheetConfig) return;
    const token = await ensureTokenInteractive();
    if (!token) return;

    setBusyAction('read');
    setFeedback(null);
    try {
      const loaded = await loadDatabaseFromGoogleSheet(token, sheetConfig.spreadsheetId, database);
      setPendingDialog({ type: 'restore', loaded });
    } catch (err) {
      setHasToken(Boolean(getGoogleAccessToken()));
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca data dari Google Sheets.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmDialog() {
    if (!pendingDialog) return;

    if (pendingDialog.type === 'unlink') {
      setBusyAction('unlink');
      setFeedback(null);
      try {
        await persistSheetConfig(null);
        setPendingDialog(null);
        setFeedback({
          type: 'success',
          text: 'Tautan Google Spreadsheet dilepaskan. File di Google Drive Anda tetap aman.',
        });
      } catch (err) {
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal melepaskan tautan spreadsheet.',
        });
      } finally {
        setBusyAction(null);
      }
      return;
    }

    if (pendingDialog.type === 'restore') {
      const { loaded } = pendingDialog;
      setBusyAction('restore');
      setFeedback(null);
      try {
        await onRestoreDatabase(loaded.database);
        await persistSheetConfig({
          spreadsheetId: loaded.spreadsheetId,
          spreadsheetUrl: loaded.spreadsheetUrl,
          title: loaded.title,
          lastSyncedAt: new Date().toISOString(),
          ...(auth.currentUser?.email ? { linkedByEmail: auth.currentUser.email } : {}),
        });
        setPendingDialog(null);
        setFeedback({
          type: 'success',
          text: `Berhasil memuat ${loaded.summary.studentsCount} siswa, ${loaded.summary.subjectsCount} mapel, ${loaded.summary.waliAccountsCount} akun wali kelas, dan ${loaded.summary.scoreEntriesCount} entri nilai dari "${loaded.title}".`,
        });
      } catch (err) {
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal menerapkan data dari Google Sheets.',
        });
      } finally {
        setBusyAction(null);
      }
      return;
    }

    const token = await ensureTokenInteractive();
    if (!token) return;

    if (pendingDialog.type === 'create') {
      setBusyAction('create');
      setFeedback(null);
      try {
        const res = await createRaporSasSpreadsheet(token, pendingDialog.title, database);
        await persistSheetConfig({
          spreadsheetId: res.spreadsheetId,
          spreadsheetUrl: res.spreadsheetUrl,
          title: res.title,
          lastSyncedAt: res.lastSyncedAt,
          ...(auth.currentUser?.email ? { linkedByEmail: auth.currentUser.email } : {}),
        });
        setPendingDialog(null);
        setFeedback({
          type: 'success',
          text: `Database Google Sheets "${res.title}" berhasil dibuat, diisi (${res.studentsCount} siswa, ${res.subjectsCount} mapel, ${res.scoreEntriesCount} entri nilai), dan tersambung permanen di semua perangkat.`,
        });
      } catch (err) {
        setHasToken(Boolean(getGoogleAccessToken()));
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal membuat Google Spreadsheet baru.',
        });
      } finally {
        setBusyAction(null);
      }
      return;
    }

    if (pendingDialog.type === 'sync' && sheetConfig) {
      setBusyAction('sync');
      setFeedback(null);
      try {
        const res = await syncDatabaseToGoogleSheet(token, sheetConfig.spreadsheetId, database);
        await persistSheetConfig({
          spreadsheetId: res.spreadsheetId,
          spreadsheetUrl: res.spreadsheetUrl,
          title: res.title,
          lastSyncedAt: res.lastSyncedAt,
          ...(auth.currentUser?.email ? { linkedByEmail: auth.currentUser.email } : {}),
        });
        setPendingDialog(null);
        setFeedback({
          type: 'success',
          text: `Seluruh data (${res.studentsCount} siswa, ${res.subjectsCount} mapel, ${res.waliAccountsCount} akun wali kelas, ${res.scoreEntriesCount} entri nilai) berhasil disimpan ke "${res.title}".`,
        });
      } catch (err) {
        setHasToken(Boolean(getGoogleAccessToken()));
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal menyimpan data ke Google Sheets.',
        });
      } finally {
        setBusyAction(null);
      }
    }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Database Google Sheets (Semua Data)
            </h3>
            <p className="text-xs text-slate-500">
              Simpan dan pulihkan seluruh data sekolah, mata pelajaran, akun wali kelas, siswa,
              absensi, catatan, dan nilai sumatif ke 5 tab Google Sheets Anda.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleConnectGoogle}
          disabled={busyAction !== null}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60 shrink-0 shadow-2xs"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
          </svg>
          {busyAction === 'auth'
            ? 'Menghubungkan...'
            : hasToken
              ? 'Perbarui Izin Google Sheets'
              : 'Hubungkan Google Sheets'}
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 text-xs rounded-md border flex items-start gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {sheetConfig ? (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {sheetConfig.title}
                </p>
                {isCloudMode && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-900 rounded">
                    <CheckCircle2 className="w-3 h-3" />
                    Terhubung Permanen di Semua Perangkat
                  </span>
                )}
              </div>
              <p className="text-[11px] font-mono-num text-slate-500 truncate">
                ID: {sheetConfig.spreadsheetId}
              </p>
              {sheetConfig.lastSyncedAt && (
                <p className="text-[11px] text-slate-500">
                  Sinkronisasi terakhir:{' '}
                  {new Date(sheetConfig.lastSyncedAt).toLocaleString('id-ID')}
                </p>
              )}
              {!hasToken && (
                <p className="text-[11px] text-blue-800 pt-0.5">
                  Tautan database sudah otomatis aktif di perangkat ini. Klik tombol Simpan/Muat
                  di bawah untuk menyetujui akses Google Sheets pada sesi browser ini.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={sheetConfig.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Buka Spreadsheet
              </a>
              <button
                type="button"
                onClick={() => setPendingDialog({ type: 'unlink' })}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:text-red-700 hover:border-red-200 disabled:opacity-60"
              >
                <Unlink className="w-3.5 h-3.5" />
                Lepas Tautan
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setPendingDialog({ type: 'sync' })}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-60"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              {busyAction === 'sync' ? 'Menyimpan...' : 'Simpan Semua Data ke Google Sheets'}
            </button>

            <button
              type="button"
              onClick={handlePrepareRestore}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-60"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {busyAction === 'read' || busyAction === 'restore'
                ? 'Membaca...'
                : 'Muat Data dari Google Sheets ke Aplikasi'}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
            <p className="text-xs font-semibold text-slate-900">
              1. Buat Spreadsheet Database Baru
            </p>
            <p className="text-[11px] text-slate-500">
              Otomatis membuat file Google Sheets baru berisi 5 tab terstruktur dan menyalin
              seluruh data aplikasi saat ini.
            </p>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Nama file Google Spreadsheet..."
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
            <button
              type="button"
              onClick={() =>
                setPendingDialog({
                  type: 'create',
                  title: newTitle.trim() || `Database ${appName} - ${database.school.namaSekolah}`,
                })
              }
              disabled={busyAction !== null}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" />
              {busyAction === 'create' ? 'Membuat Spreadsheet...' : 'Buat Database Google Sheets'}
            </button>
          </div>

          <form
            onSubmit={handleLinkExisting}
            className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3"
          >
            <p className="text-xs font-semibold text-slate-900">
              2. Atau Hubungkan Spreadsheet yang Sudah Ada
            </p>
            <p className="text-[11px] text-slate-500">
              Tempel link URL Google Sheets atau ID Spreadsheet yang sudah pernah dibuat
              sebelumnya.
            </p>
            <input
              type="text"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
            <button
              type="submit"
              disabled={busyAction !== null || !linkInput.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-60"
            >
              <Link2 className="w-3.5 h-3.5" />
              {busyAction === 'link' ? 'Menghubungkan...' : 'Tautkan Spreadsheet'}
            </button>
          </form>
        </div>
      )}

      <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
        <span>
          Tab yang dikelola: {Object.values(SHEET_TABS).join(' · ')}
        </span>
        <span>
          Data siap sinkron: {database.students.length} siswa · {database.subjects.length} mapel ·{' '}
          {(database.waliKelasAccounts ?? []).length} akun wali kelas · {totalScoreEntries} entri
          nilai
        </span>
      </div>

      {/* Explicit Confirmation Modal for Mutating / Destructive Operations */}
      {pendingDialog && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="space-y-1.5">
                <h4 className="text-sm font-semibold text-slate-900">
                  {pendingDialog.type === 'create' && 'Konfirmasi Buat Database Google Sheets'}
                  {pendingDialog.type === 'sync' && 'Konfirmasi Simpan ke Google Sheets'}
                  {pendingDialog.type === 'restore' && 'Konfirmasi Muat Data dari Google Sheets'}
                  {pendingDialog.type === 'unlink' && 'Konfirmasi Lepas Tautan Spreadsheet'}
                </h4>

                {pendingDialog.type === 'create' && (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Aplikasi akan membuat spreadsheet baru berjudul{' '}
                    <span className="font-semibold text-slate-900">
                      &ldquo;{pendingDialog.title}&rdquo;
                    </span>{' '}
                    di Google Drive Anda dengan 5 tab data dan menuliskan seluruh{' '}
                    <span className="font-semibold">
                      {database.students.length} siswa, {database.subjects.length} mapel,{' '}
                      {(database.waliKelasAccounts ?? []).length} akun wali kelas, dan{' '}
                      {totalScoreEntries} nilai
                    </span>
                    .
                  </p>
                )}

                {pendingDialog.type === 'sync' && sheetConfig && (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Seluruh isi 5 tab pada spreadsheet{' '}
                    <span className="font-semibold text-slate-900">
                      &ldquo;{sheetConfig.title}&rdquo;
                    </span>{' '}
                    akan dibersihkan dan diperbarui dengan data aplikasi saat ini (
                    {database.students.length} siswa, {database.subjects.length} mapel,{' '}
                    {(database.waliKelasAccounts ?? []).length} akun wali kelas, dan{' '}
                    {totalScoreEntries} entri nilai).
                  </p>
                )}

                {pendingDialog.type === 'restore' && (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Data dari spreadsheet{' '}
                    <span className="font-semibold text-slate-900">
                      &ldquo;{pendingDialog.loaded.title}&rdquo;
                    </span>{' '}
                    ({pendingDialog.loaded.summary.studentsCount} siswa,{' '}
                    {pendingDialog.loaded.summary.subjectsCount} mapel,{' '}
                    {pendingDialog.loaded.summary.waliAccountsCount} akun wali kelas, dan{' '}
                    {pendingDialog.loaded.summary.scoreEntriesCount} entri nilai) akan{' '}
                    <span className="font-semibold text-red-700">
                      menggantikan data aktif aplikasi saat ini
                    </span>
                    . Akun &amp; password Wali Kelas/Guru yang sudah aktif tetap dipertahankan.
                  </p>
                )}

                {pendingDialog.type === 'unlink' && sheetConfig && (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Tautan ke spreadsheet{' '}
                    <span className="font-semibold text-slate-900">
                      &ldquo;{sheetConfig.title}&rdquo;
                    </span>{' '}
                    akan dilepaskan dari aplikasi. File asli di Google Drive Anda tidak akan
                    dihapus.
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingDialog(null)}
                disabled={busyAction !== null}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDialog}
                disabled={busyAction !== null}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-md disabled:opacity-60 ${
                  pendingDialog.type === 'restore' || pendingDialog.type === 'unlink'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {busyAction
                  ? 'Memproses...'
                  : pendingDialog.type === 'create'
                    ? 'Konfirmasi & Buat'
                    : pendingDialog.type === 'sync'
                      ? 'Konfirmasi & Timpa Sheet'
                      : pendingDialog.type === 'restore'
                        ? 'Konfirmasi & Terapkan'
                        : 'Ya, Lepas Tautan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
