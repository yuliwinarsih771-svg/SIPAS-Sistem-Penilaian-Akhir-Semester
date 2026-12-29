import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Unlink,
  UploadCloud,
} from 'lucide-react';
import { getAppName } from '../constants/defaultData';
import { SasDatabase } from '../types/sas';
import {
  APPS_SCRIPT_TABS,
  AppsScriptConfig,
  DEFAULT_APPS_SCRIPT_WEB_APP_URL,
  buildAppsScriptCode,
  isValidAppsScriptUrl,
  loadDatabaseFromAppsScript,
  pingAppsScript,
  saveAppsScriptConfig,
  syncDatabaseToAppsScript,
} from '../utils/appsScriptDatabase';

interface AppsScriptDatabaseCardProps {
  database: SasDatabase;
  config: AppsScriptConfig | null;
  onConfigChange: (next: AppsScriptConfig | null) => void;
  onRestoreDatabase: (db: SasDatabase) => Promise<void> | void;
}

function formatDateTimeId(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function generateRandomSecretKey(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const arr = new Uint8Array(18);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i += 1) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr, (b) => chars[b % chars.length]).join('');
}

export function AppsScriptDatabaseCard({
  database,
  config,
  onConfigChange,
  onRestoreDatabase,
}: AppsScriptDatabaseCardProps) {
  const appName = getAppName(database.school.appName);
  const [webAppUrl, setWebAppUrl] = useState(
    config?.webAppUrl ?? DEFAULT_APPS_SCRIPT_WEB_APP_URL
  );
  const [secretKey, setSecretKey] = useState(config?.secretKey ?? '');

  useEffect(() => {
    if (config?.webAppUrl) {
      setWebAppUrl(config.webAppUrl);
      setSecretKey(config.secretKey ?? '');
    }
  }, [config?.webAppUrl, config?.secretKey]);
  const [showCode, setShowCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const generatedCode = useMemo(
    () =>
      buildAppsScriptCode({
        appName,
        schoolName: database.school.namaSekolah,
        secretKey: secretKey || config?.secretKey || '',
      }),
    [appName, database.school.namaSekolah, secretKey, config?.secretKey]
  );

  const liveCounts = useMemo(() => {
    let sumatif = 0;
    let finalCount = 0;
    let ekskul = 0;
    for (const st of database.students) {
      for (const arr of Object.values(st.scores ?? {})) {
        if (Array.isArray(arr) && arr.length > 0) sumatif += 1;
      }
      const fKeys = new Set([
        ...Object.keys(st.finalScores ?? {}),
        ...Object.keys(st.competencyNotes ?? {}),
      ]);
      fKeys.forEach((k) => {
        const v = st.finalScores?.[k];
        const n = st.competencyNotes?.[k];
        if ((typeof v === 'number' && Number.isFinite(v)) || (typeof n === 'string' && n.trim())) {
          finalCount += 1;
        }
      });
      ekskul += (st.ekstrakurikuler ?? []).length;
    }
    return {
      classes: (database.classes ?? []).length,
      subjects: database.subjects.length,
      wali: (database.waliKelasAccounts ?? []).length,
      inputAcc: (database.inputRaporAccounts ?? []).length,
      students: database.students.length,
      sumatif,
      finalCount,
      ekskul,
      personalEntries: (database.inputRaporEntries ?? []).length,
    };
  }, [database]);

  async function handleCopyCode() {
    setFeedback(null);
    try {
      await navigator.clipboard.writeText(generatedCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2200);
      setFeedback({
        type: 'success',
        text: `Kode Apps Script (Code.gs) lengkap ${APPS_SCRIPT_TABS.length} tab berhasil disalin ke clipboard.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menyalin otomatis. Gunakan tombol "Lihat Kode" lalu salin manual, atau klik "Unduh Code.gs".',
      });
    }
  }

  function handleDownloadCode() {
    const blob = new Blob([generatedCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Code_${appName.replace(/[^a-zA-Z0-9_-]+/g, '_')}_Database.gs`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setFeedback({
      type: 'success',
      text: 'File Apps Script (.gs) berhasil diunduh.',
    });
  }

  async function handleConnectAndTest(e: React.FormEvent) {
    e.preventDefault();
    const cleanedUrl = webAppUrl.trim();
    if (!isValidAppsScriptUrl(cleanedUrl)) {
      setFeedback({
        type: 'error',
        text: 'URL tidak valid. Pastikan Anda menyalin URL Web App Google Apps Script yang diawali https://script.google.com/macros/s/ dan diakhiri /exec.',
      });
      return;
    }
    setBusyAction('connect');
    setFeedback(null);
    try {
      const ping = await pingAppsScript({ webAppUrl: cleanedUrl, secretKey: secretKey.trim() });
      const syncRes = await syncDatabaseToAppsScript(
        { webAppUrl: cleanedUrl, secretKey: secretKey.trim() },
        database,
        'manual'
      );
      const next: AppsScriptConfig = {
        webAppUrl: cleanedUrl,
        secretKey: secretKey.trim(),
        autoSyncEnabled: true,
        spreadsheetTitle: syncRes.spreadsheetTitle || ping.spreadsheetTitle || 'Database Google Sheets',
        spreadsheetUrl: syncRes.spreadsheetUrl || ping.spreadsheetUrl,
        lastSyncedAt: syncRes.syncedAt || new Date().toISOString(),
        lastSyncSummary: `${syncRes.counts.students} siswa · ${syncRes.counts.subjects} mapel · ${syncRes.counts.sumatifEntries + syncRes.counts.finalEntries} entri nilai`,
        lastSyncError: null,
      };
      saveAppsScriptConfig(next);
      onConfigChange(next);
      setFeedback({
        type: 'success',
        text: `Berhasil terhubung ke "${next.spreadsheetTitle}" dan seluruh ${APPS_SCRIPT_TABS.length} tab sudah terisi otomatis. Update otomatis kini aktif.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghubungkan ke Apps Script.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSyncNow() {
    if (!config) return;
    setBusyAction('sync');
    setFeedback(null);
    try {
      const syncRes = await syncDatabaseToAppsScript(config, database, 'manual');
      const next: AppsScriptConfig = {
        ...config,
        spreadsheetTitle: syncRes.spreadsheetTitle || config.spreadsheetTitle,
        spreadsheetUrl: syncRes.spreadsheetUrl || config.spreadsheetUrl,
        lastSyncedAt: syncRes.syncedAt || new Date().toISOString(),
        lastSyncSummary: `${syncRes.counts.students} siswa · ${syncRes.counts.subjects} mapel · ${syncRes.counts.sumatifEntries + syncRes.counts.finalEntries} entri nilai`,
        lastSyncError: null,
      };
      saveAppsScriptConfig(next);
      onConfigChange(next);
      setFeedback({
        type: 'success',
        text: `Seluruh ${APPS_SCRIPT_TABS.length} tab di "${next.spreadsheetTitle || 'Google Sheets'}" berhasil diperbarui (${syncRes.counts.students} siswa, ${syncRes.counts.subjects} mapel).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan ke Apps Script.';
      const next: AppsScriptConfig = { ...config, lastSyncError: msg };
      saveAppsScriptConfig(next);
      onConfigChange(next);
      setFeedback({ type: 'error', text: msg });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRestoreFromAppsScript() {
    if (!config) return;
    setBusyAction('restore');
    setFeedback(null);
    setConfirmRestore(false);
    try {
      const loaded = await loadDatabaseFromAppsScript(config, database);
      await onRestoreDatabase(loaded.database);
      const next: AppsScriptConfig = {
        ...config,
        spreadsheetTitle: loaded.spreadsheetTitle || config.spreadsheetTitle,
        spreadsheetUrl: loaded.spreadsheetUrl || config.spreadsheetUrl,
        lastSyncedAt: new Date().toISOString(),
        lastSyncError: null,
      };
      saveAppsScriptConfig(next);
      onConfigChange(next);
      setFeedback({
        type: 'success',
        text: `Data berhasil dimuat dari Google Sheets (${loaded.database.students.length} siswa, ${loaded.database.subjects.length} mapel).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat data dari Google Sheets.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  function handleToggleAutoSync(enabled: boolean) {
    if (!config) return;
    const next: AppsScriptConfig = { ...config, autoSyncEnabled: enabled };
    saveAppsScriptConfig(next);
    onConfigChange(next);
  }

  function handleDisconnect() {
    saveAppsScriptConfig(null);
    onConfigChange(null);
    setWebAppUrl('');
    setSecretKey('');
    setFeedback({
      type: 'success',
      text: 'Koneksi Web App Apps Script diputus dari perangkat ini.',
    });
  }

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-slate-900">
            <Database className="w-4 h-4 text-[#0D4BE1] shrink-0" />
            <h3 className="text-sm font-semibold">
              Database Otomatis Google Sheets (Apps Script — {APPS_SCRIPT_TABS.length} Tab Lengkap)
            </h3>
          </div>
          <p className="text-xs text-slate-500 max-w-2xl">
            Menyimpan seluruh data aplikasi (sekolah, pengaturan cetak, kelas, mapel, akun wali
            kelas, akun input rapor, siswa, absensi, nilai sumatif, nilai akhir &amp; capaian
            kompetensi, ekstrakurikuler, serta entri rapor personal) ke Google Sheets dan
            diperbarui otomatis setiap ada perubahan data tanpa perlu izin ulang per jam.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0D4BE1] hover:bg-[#0B33A8] rounded-md whitespace-nowrap cursor-pointer"
          >
            {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedCode ? 'Kode Disalin' : 'Salin Kode Apps Script'}
          </button>
          <button
            type="button"
            onClick={handleDownloadCode}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh Code.gs
          </button>
        </div>
      </div>

      {/* Ringkasan 11 Tab */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-2 pt-3 border-t border-slate-100 text-xs">
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Sekolah &amp; Cetak</span>
          <span className="font-mono-num font-semibold text-slate-900">1 profil</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Kelas</span>
          <span className="font-mono-num font-semibold text-slate-900">{liveCounts.classes}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Mata Pelajaran</span>
          <span className="font-mono-num font-semibold text-slate-900">{liveCounts.subjects}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Akun Wali Kelas</span>
          <span className="font-mono-num font-semibold text-slate-900">{liveCounts.wali}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Akun Input Rapor</span>
          <span className="font-mono-num font-semibold text-slate-900">{liveCounts.inputAcc}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Siswa &amp; Absensi</span>
          <span className="font-mono-num font-semibold text-slate-900">{liveCounts.students}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Nilai Sumatif</span>
          <span className="font-mono-num font-semibold text-slate-900">{liveCounts.sumatif}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Nilai Akhir &amp; Kompetensi</span>
          <span className="font-mono-num font-semibold text-slate-900">{liveCounts.finalCount}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Ekstrakurikuler</span>
          <span className="font-mono-num font-semibold text-slate-900">{liveCounts.ekskul}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Entri Rapor Personal</span>
          <span className="font-mono-num font-semibold text-slate-900">
            {liveCounts.personalEntries}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Format eRapor K13</span>
          <span className="font-mono-num font-semibold text-slate-900">Tersambung</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Identitas Peserta Didik</span>
          <span className="font-mono-num font-semibold text-slate-900">Tersambung</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-600">
          <span className="truncate">Log Sinkronisasi</span>
          <span className="font-mono-num font-semibold text-slate-900">Otomatis</span>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs leading-relaxed ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Connected Status Panel */}
      {config && (
        <div className="p-4 rounded-md bg-slate-50 border border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">
                Terhubung: {config.spreadsheetTitle || 'Google Sheets (Apps Script)'}
              </p>
              <p className="text-[11px] text-slate-600 font-mono-num">
                Sinkron terakhir: {formatDateTimeId(config.lastSyncedAt)}
                {config.lastSyncSummary ? ` · ${config.lastSyncSummary}` : ''}
              </p>
              {config.lastSyncError && (
                <p className="text-[11px] text-red-700">Kendala terakhir: {config.lastSyncError}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {config.spreadsheetUrl && (
                <a
                  href={config.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Buka Spreadsheet
                </a>
              )}
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={handleDisconnect}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 whitespace-nowrap disabled:opacity-50 cursor-pointer"
              >
                <Unlink className="w-3.5 h-3.5" />
                Putuskan
              </button>
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={config.autoSyncEnabled}
                onChange={(e) => handleToggleAutoSync(e.target.checked)}
                className="accent-[#0D4BE1] rounded"
              />
              Update otomatis ke Google Sheets setiap ada perubahan data
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleSyncNow()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0D4BE1] hover:bg-[#0B33A8] rounded-md whitespace-nowrap disabled:opacity-50 cursor-pointer"
              >
                <UploadCloud className={`w-3.5 h-3.5 ${busyAction === 'sync' ? 'animate-pulse' : ''}`} />
                {busyAction === 'sync' ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => setConfirmRestore(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'restore' ? 'animate-spin' : ''}`} />
                {busyAction === 'restore' ? 'Memuat...' : 'Muat dari Google Sheets'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Connection Form */}
      <form onSubmit={(e) => void handleConnectAndTest(e)} className="space-y-3 pt-2 border-t border-slate-100">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-8 space-y-1">
            <label htmlFor="apps-script-url" className="block text-xs font-medium text-slate-700">
              URL Web App Google Apps Script (berakhiran <code>/exec</code>)
            </label>
            <input
              id="apps-script-url"
              type="url"
              required
              value={webAppUrl}
              onChange={(e) => setWebAppUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/AKfycb.../exec"
              className="w-full px-3 py-2 text-xs font-mono-num text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0D4BE1]"
            />
          </div>

          <div className="lg:col-span-4 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="apps-script-secret" className="block text-xs font-medium text-slate-700">
                Kunci Rahasia (Opsional)
              </label>
              <button
                type="button"
                onClick={() => setSecretKey(generateRandomSecretKey())}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0D4BE1] hover:underline cursor-pointer"
              >
                <KeyRound className="w-3 h-3" />
                Acak
              </button>
            </div>
            <input
              id="apps-script-secret"
              type="text"
              value={secretKey}
              onChange={(e) => setSecretKey(e.target.value)}
              placeholder="Harus sama dengan SECRET_KEY"
              className="w-full px-3 py-2 text-xs font-mono-num text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0D4BE1]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setShowCode((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
          >
            <Code2 className="w-4 h-4" />
            {showCode ? 'Sembunyikan Kode Code.gs' : 'Lihat Kode Code.gs'}
          </button>

          <button
            type="submit"
            disabled={Boolean(busyAction)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            {busyAction === 'connect' ? 'Menghubungkan...' : 'Uji, Hubungkan & Sinkronkan'}
          </button>
        </div>
      </form>

      {/* Setup Steps */}
      <ol className="text-xs text-slate-600 space-y-1.5 list-decimal list-inside bg-slate-50 border border-slate-200 rounded-md p-3.5 leading-relaxed">
        <li>
          Buat Google Spreadsheet baru, lalu buka menu <strong>Ekstensi → Apps Script</strong>.
        </li>
        <li>
          Klik <strong>Salin Kode Apps Script</strong> di atas, tempel ke editor Apps Script, lalu
          simpan. (Jika mengisi Kunci Rahasia, isi dulu sebelum menyalin kode agar otomatis ikut
          tertanam.)
        </li>
        <li>
          Pilih fungsi <strong>setupDatabase</strong> lalu klik <strong>Jalankan</strong> untuk
          membuat {APPS_SCRIPT_TABS.length} tab database sekaligus.
        </li>
        <li>
          Klik <strong>Deploy → Deployment baru → Aplikasi web</strong>, atur{' '}
          <em>Jalankan sebagai: Saya</em> dan <em>Yang memiliki akses: Siapa saja</em>.
        </li>
        <li>
          Salin URL Web App (berakhiran <code>/exec</code>), tempel di kolom di atas, lalu klik{' '}
          <strong>Uji, Hubungkan &amp; Sinkronkan</strong>. Setelah terhubung, setiap perubahan
          data di aplikasi akan otomatis memperbarui Google Sheets.
        </li>
      </ol>

      {showCode && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-700">Pratinjau Kode Google Apps Script (Code.gs):</p>
          <pre className="max-h-72 overflow-auto p-3.5 rounded-md bg-slate-950 text-slate-100 text-[11px] leading-relaxed font-mono-num">
            {generatedCode}
          </pre>
        </div>
      )}

      {confirmRestore && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white text-slate-900 border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4">
            <h4 className="text-sm font-semibold text-slate-900">
              Muat Data dari Google Sheets (Apps Script)?
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Seluruh data siswa, mata pelajaran, nilai sumatif, nilai akhir, absensi, dan
              pengaturan di aplikasi akan diperbarui sesuai isi terbaru di Google Sheets.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRestore(false)}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleRestoreFromAppsScript()}
                className="px-3 py-2 text-xs font-semibold text-white bg-[#0D4BE1] hover:bg-[#0B33A8] rounded-md cursor-pointer"
              >
                Ya, Muat Data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
