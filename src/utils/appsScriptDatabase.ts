import {
  DEFAULT_REPORT_FONT_SIZE,
  normalizeReportFontSize,
} from '../constants/defaultData';
import {
  InputRaporAccount,
  InputRaporEntry,
  PrintOptions,
  SasDatabase,
  SchoolClass,
  SchoolConfig,
  Student,
  Subject,
  WaliKelasAccount,
} from '../types/sas';

const APPS_SCRIPT_STORAGE_KEY = 'raporsas_apps_script_config_v1';

export const DEFAULT_APPS_SCRIPT_WEB_APP_URL =
  'https://script.google.com/macros/s/AKfycbwu1jsjZ4MLjHPcRsrge1Ns4xmhB4hoaU2Ne2VOb5ZuDQ1Nl59DqwLJ8POPvo8tr6DxJg/exec';

export interface AppsScriptConfig {
  webAppUrl: string;
  secretKey: string;
  autoSyncEnabled: boolean;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  lastSyncedAt: string | null;
  lastSyncSummary?: string | null;
  lastSyncError?: string | null;
}

export interface AppsScriptSyncResult {
  ok: boolean;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  syncedAt: string;
  counts: {
    classes: number;
    subjects: number;
    waliAccounts: number;
    inputRaporAccounts: number;
    students: number;
    sumatifEntries: number;
    finalEntries: number;
    ekskulEntries: number;
    personalEntries: number;
  };
  message?: string;
}

export const APPS_SCRIPT_TABS = [
  'Sekolah & Cetak',
  'Kelas',
  'Mata Pelajaran',
  'Akun Wali Kelas',
  'Akun Input Rapor',
  'Siswa & Absensi',
  'Nilai Sumatif',
  'Nilai Akhir & Kompetensi',
  'Ekstrakurikuler',
  'Entri Rapor Personal',
  'Format eRapor K13',
  'Identitas Peserta Didik',
  'Log Sinkronisasi',
] as const;

export interface K13AppsScriptRecord {
  key: string;
  studentId: string;
  studentName: string;
  nis: string;
  nisn: string;
  kelas: string;
  semester: string;
  tahunPelajaran: string;
  kkm: number;
  cMin?: number;
  intervalStep?: number;
  sakit: number;
  izin: number;
  tanpaKeterangan: number;
  catatanWali: string;
  tanggapanOrangTua: string;
  kenaikanKelas?: string;
  kotaTanggal?: string;
  skills: Array<{
    id: string;
    group: 'A' | 'B' | 'C';
    name: string;
    score?: number;
    predicate?: string;
    description: string;
  }>;
  ekskul: Array<{
    name: string;
    predicate: string;
    description: string;
  }>;
  prestasi: Array<{
    jenis: string;
    description: string;
  }>;
  updatedAt: string;
}

export interface IdentitasAppsScriptRecord {
  studentId: string;
  namaLengkap: string;
  nis: string;
  nisn: string;
  tempatTanggalLahir: string;
  jenisKelamin: string;
  agama: string;
  statusDalamKeluarga: string;
  anakKe: string;
  alamatPesertaDidik: string;
  telpPesertaDidik: string;
  sekolahAsal: string;
  diterimaDiKelas: string;
  diterimaPadaTanggal: string;
  namaAyah: string;
  namaIbu: string;
  alamatOrangTua: string;
  telpOrangTua: string;
  pekerjaanAyah: string;
  pekerjaanIbu: string;
  namaWali: string;
  alamatWali: string;
  telpWali: string;
  pekerjaanWali: string;
  kotaTanggal: string;
  fotoDataUrl: string;
  updatedAt: string;
}

export function isValidAppsScriptUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      /^\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

export function loadAppsScriptConfig(): AppsScriptConfig | null {
  try {
    const raw = localStorage.getItem(APPS_SCRIPT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppsScriptConfig>;
    if (!parsed.webAppUrl || !isValidAppsScriptUrl(parsed.webAppUrl)) return null;
    return {
      webAppUrl: parsed.webAppUrl.trim(),
      secretKey: typeof parsed.secretKey === 'string' ? parsed.secretKey.trim() : '',
      autoSyncEnabled: parsed.autoSyncEnabled !== false,
      spreadsheetTitle:
        typeof parsed.spreadsheetTitle === 'string' ? parsed.spreadsheetTitle : undefined,
      spreadsheetUrl:
        typeof parsed.spreadsheetUrl === 'string' ? parsed.spreadsheetUrl : undefined,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      lastSyncSummary:
        typeof parsed.lastSyncSummary === 'string' ? parsed.lastSyncSummary : null,
      lastSyncError: typeof parsed.lastSyncError === 'string' ? parsed.lastSyncError : null,
    };
  } catch {
    return null;
  }
}

export function saveAppsScriptConfig(config: AppsScriptConfig | null): void {
  try {
    if (!config) {
      localStorage.removeItem(APPS_SCRIPT_STORAGE_KEY);
      return;
    }
    localStorage.setItem(APPS_SCRIPT_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function computeDatabaseSignature(database: SasDatabase): string {
  return JSON.stringify({
    school: database.school,
    printOptions: database.printOptions,
    classes: database.classes ?? [],
    subjects: database.subjects,
    students: database.students,
    waliKelasAccounts: database.waliKelasAccounts ?? [],
    inputRaporAccounts: database.inputRaporAccounts ?? [],
    inputRaporEntries: database.inputRaporEntries ?? [],
  });
}

export function buildAppsScriptCode(params: {
  appName: string;
  schoolName: string;
  secretKey?: string;
}): string {
  const safeAppName = (params.appName || 'RaporSAS').replace(/"/g, '\\"');
  const safeSchoolName = (params.schoolName || 'Sekolah').replace(/"/g, '\\"');
  const safeSecret = (params.secretKey || '').trim().replace(/"/g, '\\"');

  return `/**
 * =========================================================================
 *  DATABASE LENGKAP GOOGLE SHEETS — ${safeAppName} (${safeSchoolName})
 *  Terhubung otomatis dengan aplikasi melalui Google Apps Script Web App.
 * =========================================================================
 *
 *  PETUNJUK PEMASANGAN:
 *  1. Buat Google Spreadsheet baru (misal: "Database ${safeAppName}").
 *  2. Buka menu Ekstensi -> Apps Script.
 *  3. Hapus semua kode bawaan, lalu tempel seluruh kode ini dan Simpan (Ctrl+S).
 *  4. Pilih fungsi "setupDatabase" di toolbar atas, lalu klik "Jalankan"
 *     (beri izin akses Google Sheets saat diminta).
 *  5. Klik "Deploy" -> "Deployment baru" -> pilih jenis "Aplikasi web":
 *       - Jalankan sebagai     : Saya (email Anda)
 *       - Yang memiliki akses  : Siapa saja
 *  6. Salin URL Aplikasi web (berakhiran /exec), lalu tempel ke menu
 *     Pengaturan -> Sekolah & Mapel -> Database Otomatis Apps Script di aplikasi.
 */

const SECRET_KEY = "${safeSecret}"; // Opsional: samakan dengan Kunci Rahasia di aplikasi.

const TABS = {
  SCHOOL: 'Sekolah & Cetak',
  CLASSES: 'Kelas',
  SUBJECTS: 'Mata Pelajaran',
  WALI: 'Akun Wali Kelas',
  INPUT_ACCOUNTS: 'Akun Input Rapor',
  STUDENTS: 'Siswa & Absensi',
  SUMATIF: 'Nilai Sumatif',
  FINAL: 'Nilai Akhir & Kompetensi',
  EKSKUL: 'Ekstrakurikuler',
  PERSONAL_ENTRIES: 'Entri Rapor Personal',
  K13_REPORTS: 'Format eRapor K13',
  IDENTITAS_SISWA: 'Identitas Peserta Didik',
  LOGS: 'Log Sinkronisasi',
};

const TAB_HEADERS = {
  [TABS.SCHOOL]: ['Kunci Pengaturan', 'Nilai'],
  [TABS.CLASSES]: [
    'ID Kelas',
    'ID Sekolah',
    'Nama Kelas',
    'ID Wali Kelas',
    'Username Wali Kelas',
    'Email Google Wali',
    'Jumlah Siswa',
    'Diperbarui',
  ],
  [TABS.SUBJECTS]: [
    'ID Mapel',
    'Urutan',
    'Nama Mata Pelajaran',
    'Kelompok Mapel',
    'Username Guru',
    'Email Google Guru',
    'Nama Guru',
    'NIP Guru',
    'Password Aktif',
  ],
  [TABS.WALI]: [
    'ID Akun',
    'Kelas Asuhan',
    'Username Login',
    'Email Google',
    'Nama Wali Kelas',
    'NIP',
    'Password Aktif',
  ],
  [TABS.INPUT_ACCOUNTS]: [
    'ID Akun',
    'Username',
    'Email Google',
    'Nama Lengkap',
    'Catatan',
    'Aktif',
    'Password Aktif',
  ],
  [TABS.STUDENTS]: [
    'ID Siswa',
    'Nama Lengkap',
    'NIS',
    'NISN',
    'Kelas',
    'Sekolah Khusus',
    'Alamat Sekolah Khusus',
    'Fase Khusus',
    'Semester Khusus',
    'Tahun Pelajaran Khusus',
    'Sakit',
    'Izin',
    'Tanpa Keterangan',
    'Catatan Wali Kelas',
    'Kokurikuler',
    'Tanggapan Orang Tua',
    'Mapel Diikuti (JSON)',
    'ID Input Terakhir',
    'Username Input Terakhir',
  ],
  [TABS.SUMATIF]: [
    'ID Siswa',
    'Nama Siswa',
    'Kelas',
    'ID Mapel',
    'Nama Mapel',
    'Daftar Nilai (JSON)',
    'Ringkasan Nilai',
    'Rata-Rata',
  ],
  [TABS.FINAL]: [
    'ID Siswa',
    'Nama Siswa',
    'Kelas',
    'ID Mapel',
    'Nama Mapel',
    'Nilai Akhir',
    'Capaian Kompetensi',
  ],
  [TABS.EKSKUL]: [
    'ID Siswa',
    'Nama Siswa',
    'Kelas',
    'No',
    'Nama Ekstrakurikuler',
    'Keterangan',
  ],
  [TABS.PERSONAL_ENTRIES]: [
    'ID Entri',
    'ID Akun',
    'Username Akun',
    'Nama Akun',
    'ID Siswa',
    'Nama Siswa',
    'NIS',
    'NISN',
    'Kelas',
    'Semester',
    'Tahun Pelajaran',
    'Jml Mapel Terisi',
    'Rerata Nilai Akhir',
    'Kokurikuler',
    'Tanggapan Orang Tua',
    'Sakit',
    'Izin',
    'Tanpa Keterangan',
    'Catatan',
    'Sumber',
    'Diperbarui',
    'Nilai Mapel (JSON)',
    'Ekstrakurikuler (JSON)',
    'Mapel Diikuti (JSON)',
  ],
  [TABS.K13_REPORTS]: [
    'Kunci Record',
    'ID Siswa',
    'Nama Siswa',
    'NIS',
    'NISN',
    'Kelas',
    'Semester',
    'Tahun Pelajaran',
    'KKM',
    'Batas Awal C',
    'Rentang Interval',
    'Sakit',
    'Izin',
    'Tanpa Keterangan',
    'Catatan Wali Kelas',
    'Tanggapan Orang Tua',
    'Keterangan Kenaikan Kelas',
    'Kota & Tanggal',
    'Keterampilan (JSON)',
    'Ekstrakurikuler (JSON)',
    'Prestasi (JSON)',
    'Diperbarui',
  ],
  [TABS.IDENTITAS_SISWA]: [
    'ID Siswa',
    'Nama Lengkap Peserta Didik',
    'NIS',
    'NISN',
    'Tempat Tanggal Lahir',
    'Jenis Kelamin',
    'Agama',
    'Status dalam Keluarga',
    'Anak ke',
    'Alamat Peserta Didik',
    'Telepon Peserta Didik',
    'Sekolah Asal',
    'Diterima Di Kelas',
    'Diterima Pada Tanggal',
    'Nama Ayah',
    'Nama Ibu',
    'Alamat Orang Tua',
    'Telepon Orang Tua',
    'Pekerjaan Ayah',
    'Pekerjaan Ibu',
    'Nama Wali Siswa',
    'Alamat Wali Peserta Didik',
    'Telepon Wali',
    'Pekerjaan Wali',
    'Kota & Tanggal',
    'Pas Foto (Data URL)',
    'Diperbarui',
  ],
  [TABS.LOGS]: [
    'Waktu Sinkron',
    'Sumber',
    'Jml Kelas',
    'Jml Mapel',
    'Jml Siswa',
    'Entri Sumatif',
    'Entri Nilai Akhir',
    'Entri Ekskul',
    'Entri Personal',
  ],
};

function setupDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TAB_HEADERS).forEach((tabName) => {
    let sh = ss.getSheetByName(tabName);
    if (!sh) {
      sh = ss.insertSheet(tabName);
    }
    const headers = TAB_HEADERS[tabName];
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
    styleHeader(sh, headers.length);
    sh.setFrozenRows(1);
  });

  // Hapus Sheet1 bawaan bila masih kosong
  const defaultSheet = ss.getSheetByName('Sheet1') || ss.getSheetByName('Lembar1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    ss.deleteSheet(defaultSheet);
  }
  return 'Database siap dengan ' + Object.keys(TAB_HEADERS).length + ' tab.';
}

function styleHeader(sheet, colCount) {
  const headerRange = sheet.getRange(1, 1, 1, colCount);
  headerRange
    .setFontWeight('bold')
    .setBackground('#0D4BE1')
    .setFontColor('#FFFFFF')
    .setVerticalAlignment('middle');
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function isAuthorized(providedKey) {
  if (!SECRET_KEY) return true;
  return String(providedKey || '').trim() === SECRET_KEY;
}

function sanitizeSheetCell(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    return isFinite(val) ? val : '';
  }
  if (typeof val === 'boolean') return val ? 'YA' : 'TIDAK';
  let s = String(val);
  if (s.length > 49000) {
    s = s.slice(0, 49000);
  }
  // Protect formulas & preserve leading zeros on NIS/NISN-like strings
  if (/^[=+\\-@\\t\\r]/.test(s) || /^0\\d+$/.test(s)) {
    return "'" + s;
  }
  return s;
}

function writeTab(ss, tabName, rows) {
  let sh = ss.getSheetByName(tabName);
  if (!sh) {
    sh = ss.insertSheet(tabName);
  }
  const headers = TAB_HEADERS[tabName];
  const safeRows = (rows || []).map((r) => {
    const padded = r.slice(0, headers.length).map(sanitizeSheetCell);
    while (padded.length < headers.length) padded.push('');
    return padded;
  });
  const allRows = [headers, ...safeRows];

  sh.clearContents();
  if (allRows.length > 0 && headers.length > 0) {
    sh.getRange(1, 1, allRows.length, headers.length).setValues(allRows);
  }
  styleHeader(sh, headers.length);
  sh.setFrozenRows(1);
}

function readTabRows(ss, tabName) {
  const sh = ss.getSheetByName(tabName);
  if (!sh || sh.getLastRow() <= 1) return [];
  const data = sh.getDataRange().getValues();
  return data.slice(1);
}

function parseBool(val, fallback) {
  if (typeof val === 'boolean') return val;
  const s = String(val || '').trim().toUpperCase();
  if (s === 'YA' || s === 'TRUE' || s === '1') return true;
  if (s === 'TIDAK' || s === 'FALSE' || s === '0') return false;
  return fallback;
}

function safeJsonParse(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  const s = String(raw).trim();
  if (!s) return fallback;
  try {
    return JSON.parse(s);
  } catch (err) {
    return fallback;
  }
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  if (!isAuthorized(params.secret)) {
    return jsonResponse({ ok: false, error: 'Kunci rahasia tidak cocok.' });
  }

  const action = String(params.action || 'ping').toLowerCase();
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  if (action === 'ping') {
    setupDatabase();
    return jsonResponse({
      ok: true,
      spreadsheetTitle: ss.getName(),
      spreadsheetUrl: ss.getUrl(),
      tabs: Object.values(TABS),
      timestamp: new Date().toISOString(),
    });
  }

  if (action === 'load') {
    try {
      const db = readFullDatabaseFromSheet(ss);
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        database: db,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      return jsonResponse({
        ok: false,
        error: err && err.message ? err.message : 'Gagal membaca database dari Google Sheets.',
      });
    }
  }

  if (action === 'load_k13') {
    try {
      const k13Reports = readK13ReportsFromSheet(ss);
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        k13Reports: k13Reports,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      return jsonResponse({
        ok: false,
        error: err && err.message ? err.message : 'Gagal membaca data Format eRapor K13.',
      });
    }
  }

  if (action === 'load_identitas') {
    try {
      const identitasReports = readIdentitasFromSheet(ss);
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        identitasReports: identitasReports,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      return jsonResponse({
        ok: false,
        error: err && err.message ? err.message : 'Gagal membaca data Identitas Peserta Didik.',
      });
    }
  }

  return jsonResponse({ ok: false, error: 'Aksi tidak dikenal: ' + action });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    const bodyText = (e && e.postData && e.postData.contents) || '{}';
    const payload = JSON.parse(bodyText);

    if (!isAuthorized(payload.secret)) {
      return jsonResponse({ ok: false, error: 'Kunci rahasia tidak cocok.' });
    }

    const action = String(payload.action || 'sync').toLowerCase();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    setupDatabase();

    if (action === 'ping') {
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        tabs: Object.values(TABS),
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'load') {
      const db = readFullDatabaseFromSheet(ss);
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        database: db,
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'sync') {
      const db = payload.database || {};
      const counts = syncFullDatabaseToSheet(ss, db, String(payload.source || 'auto'));
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        syncedAt: new Date().toISOString(),
        counts: counts,
      });
    }

    if (action === 'load_k13') {
      const k13Reports = readK13ReportsFromSheet(ss);
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        k13Reports: k13Reports,
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'save_k13') {
      const rec = payload.record;
      if (!rec || !rec.key) {
        return jsonResponse({ ok: false, error: 'Data eRapor K13 tidak lengkap (kunci record kosong).' });
      }
      const saved = upsertK13ReportRow(ss, rec);
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        record: saved,
        syncedAt: new Date().toISOString(),
      });
    }

    if (action === 'sync_k13') {
      const list = Array.isArray(payload.records) ? payload.records : [];
      const count = syncK13ReportsBatch(ss, list);
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        count: count,
        syncedAt: new Date().toISOString(),
      });
    }

    if (action === 'delete_k13') {
      const key = String(payload.key || '').trim();
      if (!key) {
        return jsonResponse({ ok: false, error: 'Kunci record wajib diisi untuk menghapus.' });
      }
      const deleted = deleteK13ReportRow(ss, key);
      return jsonResponse({
        ok: true,
        deleted: deleted,
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'load_identitas') {
      const identitasReports = readIdentitasFromSheet(ss);
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        identitasReports: identitasReports,
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'save_identitas') {
      const rec = payload.record;
      if (!rec || !rec.studentId) {
        return jsonResponse({ ok: false, error: 'Data Identitas Peserta Didik tidak lengkap (ID siswa kosong).' });
      }
      const saved = upsertIdentitasRow(ss, rec);
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        record: saved,
        syncedAt: new Date().toISOString(),
      });
    }

    if (action === 'sync_identitas') {
      const list = Array.isArray(payload.records) ? payload.records : [];
      const count = syncIdentitasBatch(ss, list);
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        count: count,
        syncedAt: new Date().toISOString(),
      });
    }

    if (action === 'delete_identitas') {
      const studentId = String(payload.studentId || '').trim();
      if (!studentId) {
        return jsonResponse({ ok: false, error: 'ID siswa wajib diisi untuk menghapus.' });
      }
      const deleted = deleteIdentitasRow(ss, studentId);
      return jsonResponse({
        ok: true,
        deleted: deleted,
        timestamp: new Date().toISOString(),
      });
    }

    return jsonResponse({ ok: false, error: 'Aksi tidak dikenal: ' + action });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : 'Terjadi kesalahan saat memproses Apps Script.',
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (ignore) {}
  }
}

function syncFullDatabaseToSheet(ss, db, source) {
  const school = db.school || {};
  const printOptions = db.printOptions || {};
  const classes = Array.isArray(db.classes) ? db.classes : [];
  const subjects = Array.isArray(db.subjects) ? db.subjects : [];
  const waliAccounts = Array.isArray(db.waliKelasAccounts) ? db.waliKelasAccounts : [];
  const inputAccounts = Array.isArray(db.inputRaporAccounts) ? db.inputRaporAccounts : [];
  const students = Array.isArray(db.students) ? db.students : [];
  const personalEntries = Array.isArray(db.inputRaporEntries) ? db.inputRaporEntries : [];
  const subjectById = {};
  subjects.forEach((s) => {
    subjectById[s.id] = s;
  });

  const nowIso = new Date().toISOString();

  // 1. Sekolah & Cetak
  const schoolRows = [
    ['appName', school.appName || '${safeAppName}'],
    ['appLogoUrl', school.appLogoUrl || ''],
    ['appLogoPreset', school.appLogoPreset || ''],
    ['appLogoColor', school.appLogoColor || ''],
    ['namaSekolah', school.namaSekolah || ''],
    ['alamatSekolah', school.alamatSekolah || ''],
    ['kelas', school.kelas || ''],
    ['fase', school.fase || ''],
    ['semester', school.semester || ''],
    ['tahunPelajaran', school.tahunPelajaran || ''],
    ['kotaTanggal', school.kotaTanggal || ''],
    ['waliKelasNama', school.waliKelasNama || ''],
    ['waliKelasNip', school.waliKelasNip || ''],
    ['kepalaSekolahNama', school.kepalaSekolahNama || ''],
    ['kepalaSekolahNip', school.kepalaSekolahNip || ''],
    ['kkmDefault', Number(school.kkmDefault) || 75],
    ['classesJson', JSON.stringify(school.classes || [])],
    ['showOverallAverageRow', printOptions.showOverallAverageRow ? 'YA' : 'TIDAK'],
    ['showQrSignatures', printOptions.showQrSignatures ? 'YA' : 'TIDAK'],
    ['showParentSignLine', printOptions.showParentSignLine ? 'YA' : 'TIDAK'],
    ['paperSize', printOptions.paperSize === 'F4' ? 'F4' : 'A4'],
    ['reportFormat', printOptions.reportFormat || 'sumatif'],
    ['fontSize', Number(printOptions.fontSize) || 10.5],
    ['terakhirDisinkronkan', nowIso],
  ];
  writeTab(ss, TABS.SCHOOL, schoolRows);

  // 2. Kelas
  const classRows = classes.map((c) => [
    c.id || '',
    c.schoolId || '',
    c.name || '',
    c.waliKelasId || '',
    c.waliKelasUsername || '',
    c.waliEmail || '',
    Number(c.studentCount) || 0,
    c.updatedAt || '',
  ]);
  writeTab(ss, TABS.CLASSES, classRows);

  // 3. Mata Pelajaran
  const subjectRows = subjects
    .slice()
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
    .map((s) => [
      s.id || '',
      Number(s.order) || 1,
      s.name || '',
      s.group || '',
      s.teacherUsername || '',
      s.teacherEmail || '',
      s.teacherName || '',
      s.teacherNip || '',
      s.hasPassword ? 'YA' : 'TIDAK',
    ]);
  writeTab(ss, TABS.SUBJECTS, subjectRows);

  // 4. Akun Wali Kelas
  const waliRows = waliAccounts.map((w) => [
    w.id || '',
    w.className || '',
    w.username || '',
    w.waliEmail || '',
    w.fullName || '',
    w.nip || '',
    w.hasPassword ? 'YA' : 'TIDAK',
  ]);
  writeTab(ss, TABS.WALI, waliRows);

  // 5. Akun Input Rapor (deduplikasi berdasarkan username, utamakan ID asli daripada irap_<username>)
  const isFallbackId = (id, uname) => {
    const cleanId = String(id || '').trim().toLowerCase();
    const cleanU = String(uname || '').trim().toLowerCase();
    return !cleanId || (cleanU && cleanId === 'irap_' + cleanU);
  };
  const mergedInputAccountMap = {};
  const registerMergedInputAccount = (aidRaw, unameRaw, email, fullName, note, active, hasPassword) => {
    const uname = String(unameRaw || '').trim().toLowerCase();
    const aid = String(aidRaw || (uname ? 'irap_' + uname : '')).trim();
    const key = uname || aid.toLowerCase();
    if (!key) return;
    const prev = mergedInputAccountMap[key];
    if (!prev) {
      mergedInputAccountMap[key] = {
        id: aid || key,
        username: uname || aid,
        email: email || '',
        fullName: fullName || uname || aid,
        note: note || '',
        active: active !== false,
        hasPassword: Boolean(hasPassword),
      };
      return;
    }
    const prevFallback = isFallbackId(prev.id, prev.username);
    const curFallback = isFallbackId(aid, uname);
    const bestId = prevFallback && !curFallback ? aid : prev.id;
    mergedInputAccountMap[key] = {
      id: bestId || aid || prev.id,
      username: prev.username || uname || aid,
      email: prev.email || email || '',
      fullName: prev.fullName || fullName || uname || aid,
      note: (prev.note && String(prev.note).toLowerCase().indexOf('otomatis') === -1) ? prev.note : (note || prev.note || ''),
      active: prev.active !== false && active !== false,
      hasPassword: Boolean(prev.hasPassword || hasPassword),
    };
  };
  inputAccounts.forEach((a) => {
    if (!a || (!a.id && !a.username)) return;
    registerMergedInputAccount(a.id, a.username, a.email, a.fullName, a.note, a.active, a.hasPassword);
  });
  personalEntries.forEach((en) => {
    if (!en) return;
    registerMergedInputAccount(
      en.accountId,
      en.accountUsername,
      '',
      en.accountName,
      'Tercatat otomatis dari entri rapor personal',
      true,
      true
    );
  });
  students.forEach((st) => {
    if (!st || (!st.lastInputByAccountId && !st.lastInputByUsername)) return;
    registerMergedInputAccount(
      st.lastInputByAccountId,
      st.lastInputByUsername,
      '',
      st.lastInputByUsername,
      'Tercatat otomatis dari data siswa personal',
      true,
      true
    );
  });
  const resolveCanonicalAccId = (rawId, rawUname) => {
    const uname = String(rawUname || '').trim().toLowerCase();
    if (uname && mergedInputAccountMap[uname]) return mergedInputAccountMap[uname].id;
    const cleaned = String(rawId || '').trim();
    if (cleaned.toLowerCase().indexOf('irap_') === 0) {
      const guess = cleaned.slice(5).toLowerCase();
      if (mergedInputAccountMap[guess]) return mergedInputAccountMap[guess].id;
    }
    return cleaned;
  };
  const inputAccountRows = Object.keys(mergedInputAccountMap).map((k) => {
    const a = mergedInputAccountMap[k];
    return [
      a.id || '',
      a.username || '',
      a.email || '',
      a.fullName || '',
      a.note || '',
      a.active === false ? 'TIDAK' : 'YA',
      a.hasPassword ? 'YA' : 'TIDAK',
    ];
  });
  writeTab(ss, TABS.INPUT_ACCOUNTS, inputAccountRows);

  // 6. Siswa & Absensi
  const studentRows = students.map((st) => [
    st.id || '',
    st.name || '',
    st.nis || '',
    st.nisn || '',
    st.kelas || school.kelas || '',
    st.namaSekolah || '',
    st.alamatSekolah || '',
    st.fase || '',
    st.semester || '',
    st.tahunPelajaran || '',
    Number(st.attendance && st.attendance.sakit) || 0,
    Number(st.attendance && st.attendance.izin) || 0,
    Number(st.attendance && st.attendance.tanpaKeterangan) || 0,
    st.catatan || '',
    st.kokurikuler || '',
    st.tanggapanOrangTua || '',
    JSON.stringify(st.enrolledSubjectIds || []),
    resolveCanonicalAccId(st.lastInputByAccountId, st.lastInputByUsername) || '',
    st.lastInputByUsername || '',
  ]);
  writeTab(ss, TABS.STUDENTS, studentRows);

  // 7. Nilai Sumatif, 8. Nilai Akhir & Kompetensi, 9. Ekstrakurikuler
  const sumatifRows = [];
  const finalRows = [];
  const ekskulRows = [];

  students.forEach((st) => {
    const scoresObj = st.scores || {};
    Object.keys(scoresObj).forEach((subjectId) => {
      const arr = Array.isArray(scoresObj[subjectId])
        ? scoresObj[subjectId].filter((n) => typeof n === 'number' && !isNaN(n))
        : [];
      if (arr.length === 0) return;
      const avg = Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2));
      sumatifRows.push([
        st.id || '',
        st.name || '',
        st.kelas || school.kelas || '',
        subjectId,
        (subjectById[subjectId] && subjectById[subjectId].name) || subjectId,
        JSON.stringify(arr),
        arr.join(', '),
        avg,
      ]);
    });

    const finalObj = st.finalScores || {};
    const notesObj = st.competencyNotes || {};
    const finalKeys = {};
    Object.keys(finalObj).forEach((k) => (finalKeys[k] = true));
    Object.keys(notesObj).forEach((k) => (finalKeys[k] = true));
    Object.keys(finalKeys).forEach((subjectId) => {
      const val = finalObj[subjectId];
      const note = notesObj[subjectId] || '';
      const hasVal = typeof val === 'number' && !isNaN(val);
      if (!hasVal && !String(note).trim()) return;
      finalRows.push([
        st.id || '',
        st.name || '',
        st.kelas || school.kelas || '',
        subjectId,
        (subjectById[subjectId] && subjectById[subjectId].name) || subjectId,
        hasVal ? val : '',
        note,
      ]);
    });

    const ekskulList = Array.isArray(st.ekstrakurikuler) ? st.ekstrakurikuler : [];
    ekskulList.forEach((item, idx) => {
      if (!item || (!String(item.name || '').trim() && !String(item.description || '').trim())) {
        return;
      }
      ekskulRows.push([
        st.id || '',
        st.name || '',
        st.kelas || school.kelas || '',
        idx + 1,
        item.name || '',
        item.description || '',
      ]);
    });
  });

  writeTab(ss, TABS.SUMATIF, sumatifRows);
  writeTab(ss, TABS.FINAL, finalRows);
  writeTab(ss, TABS.EKSKUL, ekskulRows);

  // 10. Entri Rapor Personal (lengkapi otomatis & canonicalize ID akun personal)
  const mergedPersonalEntryMap = {};
  personalEntries.forEach((en) => {
    if (!en || !en.studentId) return;
    const accUser = String(en.accountUsername || '').trim().toLowerCase();
    const canonicalId = resolveCanonicalAccId(en.accountId, accUser);
    const accMeta = accUser ? mergedInputAccountMap[accUser] : null;
    const accKey = accUser || String(canonicalId || en.accountId || '').trim().toLowerCase();
    const eKey = accKey + '__' + String(en.studentId).trim();
    const normalizedEn = Object.assign({}, en, {
      id: (canonicalId || accKey) + '__' + String(en.studentId).trim(),
      accountId: canonicalId || en.accountId,
      accountUsername: en.accountUsername || (accMeta && accMeta.username) || accKey,
      accountName: en.accountName || (accMeta && accMeta.fullName) || accKey,
    });
    const prev = mergedPersonalEntryMap[eKey];
    if (!prev || String(normalizedEn.updatedAt || '') >= String(prev.updatedAt || '')) {
      mergedPersonalEntryMap[eKey] = normalizedEn;
    }
  });
  students.forEach((st) => {
    if (!st || !st.id || (!st.lastInputByAccountId && !st.lastInputByUsername)) return;
    const uname = String(st.lastInputByUsername || '').trim().toLowerCase();
    const accMeta = mergedInputAccountMap[uname] || null;
    const accId = resolveCanonicalAccId(st.lastInputByAccountId, uname) || (uname ? 'irap_' + uname : '');
    const accUser = (accMeta && accMeta.username) || uname || accId;
    const eKey = accUser.toLowerCase() + '__' + String(st.id).trim();
    if (mergedPersonalEntryMap[eKey]) return;
    const fScores = st.finalScores || {};
    const cNotes = st.competencyNotes || {};
    const subKeysObj = {};
    Object.keys(fScores).forEach((k) => (subKeysObj[k] = true));
    Object.keys(cNotes).forEach((k) => (subKeysObj[k] = true));
    const subEntries = [];
    let sum = 0;
    let cnt = 0;
    Object.keys(subKeysObj).forEach((subId) => {
      const val = fScores[subId];
      const hasVal = typeof val === 'number' && !isNaN(val);
      const note = cNotes[subId] || '';
      if (!hasVal && !String(note).trim()) return;
      if (hasVal) {
        sum += val;
        cnt += 1;
      }
      subEntries.push({
        subjectId: subId,
        subjectName: (subjectById[subId] && subjectById[subId].name) || subId,
        ...(hasVal ? { finalScore: val } : {}),
        competencyNote: String(note || ''),
      });
    });
    mergedPersonalEntryMap[eKey] = {
      id: accId + '__' + st.id,
      accountId: accId,
      accountUsername: accUser,
      accountName: (accMeta && accMeta.fullName) || accUser,
      studentId: st.id,
      studentName: st.name || '',
      nis: st.nis || '',
      nisn: st.nisn || '',
      kelas: st.kelas || school.kelas || '',
      semester: st.semester || school.semester || '',
      tahunPelajaran: st.tahunPelajaran || school.tahunPelajaran || '',
      filledSubjectsCount: subEntries.length,
      averageFinalScore: cnt > 0 ? Number((sum / cnt).toFixed(2)) : undefined,
      kokurikuler: st.kokurikuler || '',
      tanggapanOrangTua: st.tanggapanOrangTua || '',
      sakit: Number(st.attendance && st.attendance.sakit) || 0,
      izin: Number(st.attendance && st.attendance.izin) || 0,
      tanpaKeterangan: Number(st.attendance && st.attendance.tanpaKeterangan) || 0,
      catatan: st.catatan || '',
      source: 'sync',
      updatedAt: nowIso,
      subjectEntries: subEntries,
      ekstrakurikuler: Array.isArray(st.ekstrakurikuler) ? st.ekstrakurikuler : [],
      enrolledSubjectIds: Array.isArray(st.enrolledSubjectIds) ? st.enrolledSubjectIds : [],
    };
  });
  const personalRows = Object.keys(mergedPersonalEntryMap).map((k) => {
    const en = mergedPersonalEntryMap[k];
    return [
      en.id || (en.accountId + '__' + en.studentId),
      en.accountId || '',
      en.accountUsername || '',
      en.accountName || '',
      en.studentId || '',
      en.studentName || '',
      en.nis || '',
      en.nisn || '',
      en.kelas || '',
      en.semester || '',
      en.tahunPelajaran || '',
      Number(en.filledSubjectsCount) || 0,
      en.averageFinalScore !== undefined && en.averageFinalScore !== null
        ? Number(en.averageFinalScore)
        : '',
      en.kokurikuler || '',
      en.tanggapanOrangTua || '',
      Number(en.sakit) || 0,
      Number(en.izin) || 0,
      Number(en.tanpaKeterangan) || 0,
      en.catatan || '',
      en.source || 'manual',
      en.updatedAt || '',
      JSON.stringify(en.subjectEntries || []),
      JSON.stringify(en.ekstrakurikuler || []),
      JSON.stringify(en.enrolledSubjectIds || []),
    ];
  });
  writeTab(ss, TABS.PERSONAL_ENTRIES, personalRows);

  // 11. Format eRapor K13 (hanya ditulis jika dikirim eksplisit agar sinkronisasi umum tidak menghapus data K13)
  let k13Count = readK13ReportsFromSheet(ss).length;
  if (Array.isArray(db.k13Reports)) {
    k13Count = syncK13ReportsBatch(ss, db.k13Reports);
  }

  // 12. Identitas Peserta Didik (hanya ditulis jika dikirim eksplisit agar sinkronisasi umum tidak menghapus data identitas)
  let identitasCount = readIdentitasFromSheet(ss).length;
  if (Array.isArray(db.identitasReports)) {
    identitasCount = syncIdentitasBatch(ss, db.identitasReports);
  }

  // 13. Log Sinkronisasi (simpan 100 riwayat terakhir)
  const logSheet = ss.getSheetByName(TABS.LOGS);
  if (logSheet) {
    logSheet.appendRow([
      nowIso,
      source,
      classRows.length,
      subjectRows.length,
      studentRows.length,
      sumatifRows.length,
      finalRows.length,
      ekskulRows.length,
      personalRows.length,
    ]);
    if (logSheet.getLastRow() > 101) {
      logSheet.deleteRows(2, logSheet.getLastRow() - 101);
    }
  }

  return {
    classes: classRows.length,
    subjects: subjectRows.length,
    waliAccounts: waliRows.length,
    inputRaporAccounts: inputAccountRows.length,
    students: studentRows.length,
    sumatifEntries: sumatifRows.length,
    finalEntries: finalRows.length,
    ekskulEntries: ekskulRows.length,
    personalEntries: personalRows.length,
    k13Reports: k13Count,
    identitasReports: identitasCount,
  };
}

function readFullDatabaseFromSheet(ss) {
  const schoolKv = {};
  readTabRows(ss, TABS.SCHOOL).forEach((r) => {
    const k = String(r[0] || '').trim();
    if (k) schoolKv[k] = String(r[1] !== undefined && r[1] !== null ? r[1] : '').trim();
  });

  const classes = readTabRows(ss, TABS.CLASSES)
    .filter((r) => String(r[0] || '').trim() && String(r[2] || '').trim())
    .map((r) => ({
      id: String(r[0]).trim(),
      schoolId: String(r[1] || '').trim(),
      name: String(r[2]).trim(),
      waliKelasId: String(r[3] || '').trim() || undefined,
      waliKelasUsername: String(r[4] || '').trim() || undefined,
      waliEmail: String(r[5] || '').trim().toLowerCase(),
      studentCount: Number(r[6]) || 0,
      updatedAt: String(r[7] || '').trim() || undefined,
    }));

  const subjects = readTabRows(ss, TABS.SUBJECTS)
    .filter((r) => String(r[0] || '').trim() && String(r[2] || '').trim())
    .map((r, idx) => ({
      id: String(r[0]).trim(),
      order: Number(r[1]) || idx + 1,
      name: String(r[2]).trim(),
      group: String(r[3] || '').trim() || 'A. Kelompok Mata Pelajaran Umum',
      teacherUsername: String(r[4] || '').trim().toLowerCase(),
      teacherEmail: String(r[5] || '').trim().toLowerCase(),
      teacherName: String(r[6] || '').trim(),
      teacherNip: String(r[7] || '').trim(),
      hasPassword: parseBool(r[8], false),
    }))
    .sort((a, b) => a.order - b.order);

  const waliKelasAccounts = readTabRows(ss, TABS.WALI)
    .filter((r) => String(r[1] || '').trim())
    .map((r) => ({
      id: String(r[0] || '').trim(),
      className: String(r[1]).trim(),
      username: String(r[2] || '').trim().toLowerCase(),
      waliEmail: String(r[3] || '').trim().toLowerCase(),
      fullName: String(r[4] || '').trim(),
      nip: String(r[5] || '').trim(),
      hasPassword: parseBool(r[6], false),
    }));

  const inputRaporAccMap = {};
  readTabRows(ss, TABS.INPUT_ACCOUNTS)
    .filter((r) => String(r[0] || '').trim() || String(r[1] || '').trim())
    .forEach((r) => {
      const uname = String(r[1] || r[0] || '').trim().toLowerCase();
      const candidateId = String(r[0] || ('irap_' + uname)).trim();
      const candidate = {
        id: candidateId,
        username: uname,
        email: String(r[2] || '').trim().toLowerCase(),
        fullName: String(r[3] || uname).trim(),
        note: String(r[4] || '').trim(),
        active: parseBool(r[5], true),
        hasPassword: parseBool(r[6], false),
      };
      const prev = inputRaporAccMap[uname];
      if (!prev) {
        inputRaporAccMap[uname] = candidate;
        return;
      }
      const prevIsFallback = !prev.id || prev.id.toLowerCase() === 'irap_' + uname;
      const curIsFallback = !candidateId || candidateId.toLowerCase() === 'irap_' + uname;
      inputRaporAccMap[uname] = {
        id: prevIsFallback && !curIsFallback ? candidateId : prev.id,
        username: uname,
        email: prev.email || candidate.email,
        fullName: prev.fullName || candidate.fullName,
        note: (prev.note && prev.note.toLowerCase().indexOf('otomatis') === -1) ? prev.note : (candidate.note || prev.note),
        active: prev.active && candidate.active,
        hasPassword: prev.hasPassword || candidate.hasPassword,
      };
    });
  const inputRaporAccounts = Object.keys(inputRaporAccMap).map((k) => inputRaporAccMap[k]);

  const sumatifMap = {};
  readTabRows(ss, TABS.SUMATIF).forEach((r) => {
    const sid = String(r[0] || '').trim();
    const mapelId = String(r[3] || '').trim();
    if (!sid || !mapelId) return;
    const nums = safeJsonParse(r[5], []);
    if (!Array.isArray(nums) || nums.length === 0) return;
    if (!sumatifMap[sid]) sumatifMap[sid] = {};
    sumatifMap[sid][mapelId] = nums.map(Number).filter((n) => !isNaN(n));
  });

  const finalMap = {};
  const notesMap = {};
  readTabRows(ss, TABS.FINAL).forEach((r) => {
    const sid = String(r[0] || '').trim();
    const mapelId = String(r[3] || '').trim();
    if (!sid || !mapelId) return;
    const rawVal = r[5];
    if (rawVal !== '' && rawVal !== null && rawVal !== undefined && !isNaN(Number(rawVal))) {
      if (!finalMap[sid]) finalMap[sid] = {};
      finalMap[sid][mapelId] = Number(rawVal);
    }
    const note = String(r[6] || '').trim();
    if (note) {
      if (!notesMap[sid]) notesMap[sid] = {};
      notesMap[sid][mapelId] = note;
    }
  });

  const ekskulMap = {};
  readTabRows(ss, TABS.EKSKUL).forEach((r) => {
    const sid = String(r[0] || '').trim();
    if (!sid) return;
    const name = String(r[4] || '').trim();
    const desc = String(r[5] || '').trim();
    if (!name && !desc) return;
    if (!ekskulMap[sid]) ekskulMap[sid] = [];
    ekskulMap[sid].push({ name: name, description: desc });
  });

  const students = readTabRows(ss, TABS.STUDENTS)
    .filter((r) => String(r[0] || '').trim() && String(r[1] || '').trim())
    .map((r) => {
      const id = String(r[0]).trim();
      return {
        id: id,
        name: String(r[1]).trim(),
        nis: String(r[2] || '').trim(),
        nisn: String(r[3] || '').trim(),
        kelas: String(r[4] || '').trim(),
        namaSekolah: String(r[5] || '').trim() || undefined,
        alamatSekolah: String(r[6] || '').trim() || undefined,
        fase: String(r[7] || '').trim() || undefined,
        semester: String(r[8] || '').trim() || undefined,
        tahunPelajaran: String(r[9] || '').trim() || undefined,
        attendance: {
          sakit: Math.max(0, Number(r[10]) || 0),
          izin: Math.max(0, Number(r[11]) || 0),
          tanpaKeterangan: Math.max(0, Number(r[12]) || 0),
        },
        catatan: String(r[13] || '').trim(),
        kokurikuler: String(r[14] || '').trim() || undefined,
        tanggapanOrangTua: String(r[15] || '').trim() || undefined,
        enrolledSubjectIds: safeJsonParse(r[16], []),
        lastInputByAccountId: String(r[17] || '').trim() || undefined,
        lastInputByUsername: String(r[18] || '').trim() || undefined,
        scores: sumatifMap[id] || {},
        finalScores: finalMap[id] || {},
        competencyNotes: notesMap[id] || {},
        ekstrakurikuler: ekskulMap[id] || [],
      };
    });

  const inputRaporEntries = readTabRows(ss, TABS.PERSONAL_ENTRIES)
    .filter((r) => String(r[4] || '').trim())
    .map((r) => {
      const accId = String(r[1] || '').trim();
      const accUser = String(r[2] || '').trim();
      const stuId = String(r[4]).trim();
      return {
        id: String(r[0] || ((accId || accUser || 'op') + '__' + stuId)).trim(),
        accountId: accId || (accUser ? 'irap_' + accUser.toLowerCase() : ''),
        accountUsername: accUser,
        accountName: String(r[3] || '').trim(),
        studentId: stuId,
      studentName: String(r[5] || '').trim(),
      nis: String(r[6] || '').trim(),
      nisn: String(r[7] || '').trim() || undefined,
      kelas: String(r[8] || '').trim(),
      semester: String(r[9] || '').trim() || undefined,
      tahunPelajaran: String(r[10] || '').trim() || undefined,
      filledSubjectsCount: Number(r[11]) || 0,
      averageFinalScore:
        r[12] !== '' && r[12] !== null && r[12] !== undefined && !isNaN(Number(r[12]))
          ? Number(r[12])
          : undefined,
      kokurikuler: String(r[13] || '').trim() || undefined,
      tanggapanOrangTua: String(r[14] || '').trim() || undefined,
      sakit: Math.max(0, Number(r[15]) || 0),
      izin: Math.max(0, Number(r[16]) || 0),
      tanpaKeterangan: Math.max(0, Number(r[17]) || 0),
      catatan: String(r[18] || '').trim(),
      source: String(r[19] || 'manual').trim(),
      updatedAt: String(r[20] || '').trim() || undefined,
      subjectEntries: safeJsonParse(r[21], []),
      ekstrakurikuler: safeJsonParse(r[22], []),
      enrolledSubjectIds: safeJsonParse(r[23], []),
      };
    });

  return {
    school: {
      appName: schoolKv.appName || undefined,
      appLogoUrl: schoolKv.appLogoUrl || undefined,
      appLogoPreset: schoolKv.appLogoPreset || undefined,
      appLogoColor: schoolKv.appLogoColor || undefined,
      namaSekolah: schoolKv.namaSekolah || '',
      alamatSekolah: schoolKv.alamatSekolah || '',
      kelas: schoolKv.kelas || '',
      fase: schoolKv.fase || '',
      semester: schoolKv.semester || '',
      tahunPelajaran: schoolKv.tahunPelajaran || '',
      kotaTanggal: schoolKv.kotaTanggal || '',
      waliKelasNama: schoolKv.waliKelasNama || '',
      waliKelasNip: schoolKv.waliKelasNip || '',
      kepalaSekolahNama: schoolKv.kepalaSekolahNama || '',
      kepalaSekolahNip: schoolKv.kepalaSekolahNip || '',
      kkmDefault: Number(schoolKv.kkmDefault) || 75,
      classes: safeJsonParse(schoolKv.classesJson, []),
    },
    printOptions: {
      showOverallAverageRow: parseBool(schoolKv.showOverallAverageRow, false),
      showQrSignatures: parseBool(schoolKv.showQrSignatures, true),
      showParentSignLine: parseBool(schoolKv.showParentSignLine, true),
      paperSize: schoolKv.paperSize === 'F4' ? 'F4' : 'A4',
      reportFormat: schoolKv.reportFormat === 'rapor_akhir' ? 'rapor_akhir' : 'sumatif',
      fontSize: Number(schoolKv.fontSize) || 10.5,
    },
    classes: classes,
    subjects: subjects,
    waliKelasAccounts: waliKelasAccounts,
    inputRaporAccounts: inputRaporAccounts,
    students: students,
      inputRaporEntries: inputRaporEntries,
      k13Reports: readK13ReportsFromSheet(ss),
    };
}

function toK13RowValues(rec) {
  const updated = rec.updatedAt || new Date().toISOString();
  return [
    String(rec.key || ''),
    String(rec.studentId || ''),
    String(rec.studentName || ''),
    String(rec.nis || ''),
    String(rec.nisn || ''),
    String(rec.kelas || ''),
    String(rec.semester || ''),
    String(rec.tahunPelajaran || ''),
    Number(rec.kkm) || 70,
    rec.cMin !== undefined && rec.cMin !== null && rec.cMin !== '' ? Number(rec.cMin) : '',
    rec.intervalStep !== undefined && rec.intervalStep !== null && rec.intervalStep !== ''
      ? Number(rec.intervalStep)
      : '',
    Math.max(0, Number(rec.sakit) || 0),
    Math.max(0, Number(rec.izin) || 0),
    Math.max(0, Number(rec.tanpaKeterangan) || 0),
    String(rec.catatanWali || ''),
    String(rec.tanggapanOrangTua || ''),
    String(rec.kenaikanKelas || ''),
    String(rec.kotaTanggal || ''),
    JSON.stringify(Array.isArray(rec.skills) ? rec.skills : []),
    JSON.stringify(Array.isArray(rec.ekskul) ? rec.ekskul : []),
    JSON.stringify(Array.isArray(rec.prestasi) ? rec.prestasi : []),
    updated,
  ];
}

function readK13ReportsFromSheet(ss) {
  const rows = readTabRows(ss, TABS.K13_REPORTS);
  const out = [];
  rows.forEach((r) => {
    const key = String(r[0] || '').trim();
    if (!key) return;
    const rawCMin = r[9];
    const rawStep = r[10];
    out.push({
      key: key,
      studentId: String(r[1] || '').trim(),
      studentName: String(r[2] || '').trim(),
      nis: String(r[3] || '').trim(),
      nisn: String(r[4] || '').trim(),
      kelas: String(r[5] || '').trim(),
      semester: String(r[6] || '').trim(),
      tahunPelajaran: String(r[7] || '').trim(),
      kkm: Number(r[8]) || 70,
      cMin: rawCMin !== '' && rawCMin !== null && rawCMin !== undefined && !isNaN(Number(rawCMin))
        ? Number(rawCMin)
        : undefined,
      intervalStep: rawStep !== '' && rawStep !== null && rawStep !== undefined && !isNaN(Number(rawStep))
        ? Number(rawStep)
        : undefined,
      sakit: Math.max(0, Number(r[11]) || 0),
      izin: Math.max(0, Number(r[12]) || 0),
      tanpaKeterangan: Math.max(0, Number(r[13]) || 0),
      catatanWali: String(r[14] || ''),
      tanggapanOrangTua: String(r[15] || ''),
      kenaikanKelas: String(r[16] || ''),
      kotaTanggal: String(r[17] || ''),
      skills: safeJsonParse(r[18], []),
      ekskul: safeJsonParse(r[19], []),
      prestasi: safeJsonParse(r[20], []),
      updatedAt: String(r[21] || '').trim(),
    });
  });
  return out;
}

function upsertK13ReportRow(ss, rec) {
  let sh = ss.getSheetByName(TABS.K13_REPORTS);
  const headers = TAB_HEADERS[TABS.K13_REPORTS];
  if (!sh) {
    sh = ss.insertSheet(TABS.K13_REPORTS);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    styleHeader(sh, headers.length);
    sh.setFrozenRows(1);
  }
  const key = String(rec.key || '').trim();
  const safeRow = toK13RowValues(rec).map(sanitizeSheetCell);
  const lastRow = sh.getLastRow();
  if (lastRow > 1) {
    const keys = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || '').trim() === key) {
        sh.getRange(i + 2, 1, 1, headers.length).setValues([safeRow]);
        return rec;
      }
    }
  }
  sh.appendRow(safeRow);
  return rec;
}

function syncK13ReportsBatch(ss, records) {
  const existing = readK13ReportsFromSheet(ss);
  const merged = {};
  existing.forEach((item) => {
    if (item && item.key) merged[item.key] = item;
  });
  (records || []).forEach((item) => {
    if (!item || !item.key) return;
    const prev = merged[item.key];
    if (!prev || String(item.updatedAt || '') >= String(prev.updatedAt || '')) {
      merged[item.key] = item;
    }
  });
  const rows = Object.keys(merged).map((k) => toK13RowValues(merged[k]));
  writeTab(ss, TABS.K13_REPORTS, rows);
  return rows.length;
}

function deleteK13ReportRow(ss, key) {
  const sh = ss.getSheetByName(TABS.K13_REPORTS);
  if (!sh || sh.getLastRow() <= 1) return false;
  const keys = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = keys.length - 1; i >= 0; i--) {
    if (String(keys[i][0] || '').trim() === key) {
      sh.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}

function toIdentitasRowValues(rec) {
  const safePhoto = typeof rec.fotoDataUrl === 'string' && rec.fotoDataUrl.length <= 48000 ? rec.fotoDataUrl : '';
  return [
    rec.studentId || '',
    rec.namaLengkap || '',
    rec.nis || '',
    rec.nisn || '',
    rec.tempatTanggalLahir || '',
    rec.jenisKelamin || '',
    rec.agama || '',
    rec.statusDalamKeluarga || '',
    rec.anakKe || '',
    rec.alamatPesertaDidik || '',
    rec.telpPesertaDidik || '',
    rec.sekolahAsal || '',
    rec.diterimaDiKelas || '',
    rec.diterimaPadaTanggal || '',
    rec.namaAyah || '',
    rec.namaIbu || '',
    rec.alamatOrangTua || '',
    rec.telpOrangTua || '',
    rec.pekerjaanAyah || '',
    rec.pekerjaanIbu || '',
    rec.namaWali || '',
    rec.alamatWali || '',
    rec.telpWali || '',
    rec.pekerjaanWali || '',
    rec.kotaTanggal || '',
    safePhoto,
    rec.updatedAt || new Date().toISOString(),
  ];
}

function readIdentitasFromSheet(ss) {
  const rows = readTabRows(ss, TABS.IDENTITAS_SISWA);
  const out = [];
  rows.forEach((r) => {
    const studentId = String(r[0] || '').trim();
    if (!studentId) return;
    out.push({
      studentId: studentId,
      namaLengkap: String(r[1] || ''),
      nis: String(r[2] || '').trim(),
      nisn: String(r[3] || '').trim(),
      tempatTanggalLahir: String(r[4] || ''),
      jenisKelamin: String(r[5] || ''),
      agama: String(r[6] || ''),
      statusDalamKeluarga: String(r[7] || ''),
      anakKe: String(r[8] || ''),
      alamatPesertaDidik: String(r[9] || ''),
      telpPesertaDidik: String(r[10] || '').trim(),
      sekolahAsal: String(r[11] || ''),
      diterimaDiKelas: String(r[12] || ''),
      diterimaPadaTanggal: String(r[13] || ''),
      namaAyah: String(r[14] || ''),
      namaIbu: String(r[15] || ''),
      alamatOrangTua: String(r[16] || ''),
      telpOrangTua: String(r[17] || '').trim(),
      pekerjaanAyah: String(r[18] || ''),
      pekerjaanIbu: String(r[19] || ''),
      namaWali: String(r[20] || ''),
      alamatWali: String(r[21] || ''),
      telpWali: String(r[22] || '').trim(),
      pekerjaanWali: String(r[23] || ''),
      kotaTanggal: String(r[24] || ''),
      fotoDataUrl: String(r[25] || ''),
      updatedAt: String(r[26] || '').trim(),
    });
  });
  return out;
}

function upsertIdentitasRow(ss, rec) {
  let sh = ss.getSheetByName(TABS.IDENTITAS_SISWA);
  const headers = TAB_HEADERS[TABS.IDENTITAS_SISWA];
  if (!sh) {
    sh = ss.insertSheet(TABS.IDENTITAS_SISWA);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    styleHeader(sh, headers.length);
    sh.setFrozenRows(1);
  }
  const id = String(rec.studentId || '').trim();
  const safeRow = toIdentitasRowValues(rec).map(sanitizeSheetCell);
  const lastRow = sh.getLastRow();
  if (lastRow > 1) {
    const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || '').trim() === id) {
        sh.getRange(i + 2, 1, 1, headers.length).setValues([safeRow]);
        return rec;
      }
    }
  }
  sh.appendRow(safeRow);
  return rec;
}

function syncIdentitasBatch(ss, records) {
  const existing = readIdentitasFromSheet(ss);
  const merged = {};
  existing.forEach((item) => {
    if (item && item.studentId) merged[item.studentId] = item;
  });
  (records || []).forEach((item) => {
    if (!item || !item.studentId) return;
    const prev = merged[item.studentId];
    if (!prev || String(item.updatedAt || '') >= String(prev.updatedAt || '')) {
      merged[item.studentId] = item;
    }
  });
  const rows = Object.keys(merged).map((k) => toIdentitasRowValues(merged[k]));
  writeTab(ss, TABS.IDENTITAS_SISWA, rows);
  return rows.length;
}

function deleteIdentitasRow(ss, studentId) {
  const sh = ss.getSheetByName(TABS.IDENTITAS_SISWA);
  if (!sh || sh.getLastRow() <= 1) return false;
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0] || '').trim() === studentId) {
      sh.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}
`;
}

async function callAppsScriptPost<T>(
  webAppUrl: string,
  payload: Record<string, unknown>
): Promise<T> {
  if (!isValidAppsScriptUrl(webAppUrl)) {
    throw new Error(
      'URL Web App Apps Script tidak valid. Pastikan diawali https://script.google.com/macros/s/ dan diakhiri /exec.'
    );
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 45000);
  let res: Response;
  try {
    res = await fetch(webAppUrl.trim(), {
      method: 'POST',
      // Use text/plain to keep CORS simple (no OPTIONS preflight blocked by Apps Script)
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        'Koneksi ke Google Apps Script terlalu lama (timeout 45 detik). Pastikan Web App aktif lalu coba lagi.'
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }

  const text = await res.text();
  let parsed: { ok?: boolean; error?: string } & T;
  try {
    parsed = JSON.parse(text) as { ok?: boolean; error?: string } & T;
  } catch {
    throw new Error(
      'Respon dari Apps Script bukan JSON valid. Pastikan Deployment disetel "Yang memiliki akses: Siapa saja" dan URL berakhiran /exec.'
    );
  }

  if (!res.ok || parsed.ok === false) {
    throw new Error(parsed.error || `Gagal menghubungi Apps Script (${res.status}).`);
  }

  return parsed;
}

export async function pingAppsScript(config: {
  webAppUrl: string;
  secretKey?: string;
}): Promise<{ ok: boolean; spreadsheetTitle?: string; spreadsheetUrl?: string }> {
  const res = await callAppsScriptPost<{
    ok: boolean;
    spreadsheetTitle?: string;
    spreadsheetUrl?: string;
  }>(config.webAppUrl, {
    action: 'ping',
    secret: config.secretKey?.trim() || '',
  });
  return res;
}

export async function syncDatabaseToAppsScript(
  config: { webAppUrl: string; secretKey?: string },
  database: SasDatabase,
  source: 'auto' | 'manual' = 'manual'
): Promise<AppsScriptSyncResult> {
  const res = await callAppsScriptPost<AppsScriptSyncResult>(config.webAppUrl, {
    action: 'sync',
    secret: config.secretKey?.trim() || '',
    source,
    database: {
      school: database.school,
      printOptions: database.printOptions,
      classes: database.classes ?? [],
      subjects: database.subjects,
      waliKelasAccounts: database.waliKelasAccounts ?? [],
      inputRaporAccounts: database.inputRaporAccounts ?? [],
      students: database.students,
      inputRaporEntries: database.inputRaporEntries ?? [],
    },
  });
  return res;
}

export async function loadDatabaseFromAppsScript(
  config: { webAppUrl: string; secretKey?: string },
  fallbackDb: SasDatabase
): Promise<{
  database: SasDatabase;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
}> {
  const res = await callAppsScriptPost<{
    ok: boolean;
    spreadsheetTitle?: string;
    spreadsheetUrl?: string;
    database?: Partial<SasDatabase>;
  }>(config.webAppUrl, {
    action: 'load',
    secret: config.secretKey?.trim() || '',
  });

  const remote = res.database ?? {};
  const school: SchoolConfig = {
    ...fallbackDb.school,
    ...(remote.school ?? {}),
    kkmDefault:
      typeof remote.school?.kkmDefault === 'number' && Number.isFinite(remote.school.kkmDefault)
        ? remote.school.kkmDefault
        : fallbackDb.school.kkmDefault,
    classes:
      Array.isArray(remote.school?.classes) && remote.school.classes.length > 0
        ? remote.school.classes
        : fallbackDb.school.classes,
  };

  const printOptions: PrintOptions = {
    showOverallAverageRow:
      typeof remote.printOptions?.showOverallAverageRow === 'boolean'
        ? remote.printOptions.showOverallAverageRow
        : fallbackDb.printOptions.showOverallAverageRow,
    showQrSignatures:
      typeof remote.printOptions?.showQrSignatures === 'boolean'
        ? remote.printOptions.showQrSignatures
        : fallbackDb.printOptions.showQrSignatures,
    showParentSignLine:
      typeof remote.printOptions?.showParentSignLine === 'boolean'
        ? remote.printOptions.showParentSignLine
        : fallbackDb.printOptions.showParentSignLine,
    paperSize: remote.printOptions?.paperSize === 'F4' ? 'F4' : 'A4',
    reportFormat: remote.printOptions?.reportFormat === 'rapor_akhir' ? 'rapor_akhir' : 'sumatif',
    fontSize: remote.printOptions?.fontSize
      ? normalizeReportFontSize(remote.printOptions.fontSize)
      : (fallbackDb.printOptions.fontSize ?? DEFAULT_REPORT_FONT_SIZE),
  };

  const subjects: Subject[] =
    Array.isArray(remote.subjects) && remote.subjects.length > 0
      ? remote.subjects
      : fallbackDb.subjects;
  const students: Student[] = Array.isArray(remote.students) ? remote.students : [];
  const classes: SchoolClass[] = Array.isArray(remote.classes) ? remote.classes : [];
  const waliKelasAccounts: WaliKelasAccount[] = Array.isArray(remote.waliKelasAccounts)
    ? remote.waliKelasAccounts
    : [];
  const inputRaporAccounts: InputRaporAccount[] = Array.isArray(remote.inputRaporAccounts)
    ? remote.inputRaporAccounts
    : [];
  const inputRaporEntries: InputRaporEntry[] = Array.isArray(remote.inputRaporEntries)
    ? remote.inputRaporEntries
    : [];

  return {
    spreadsheetTitle: res.spreadsheetTitle,
    spreadsheetUrl: res.spreadsheetUrl,
    database: {
      school,
      printOptions,
      classes,
      subjects,
      students,
      waliKelasAccounts,
      inputRaporAccounts,
      inputRaporEntries,
    },
  };
}

export async function loadK13ReportsFromAppsScript(config: {
  webAppUrl: string;
  secretKey?: string;
}): Promise<{
  ok: boolean;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  k13Reports: K13AppsScriptRecord[];
  needsScriptUpdate?: boolean;
}> {
  try {
    const res = await callAppsScriptPost<{
      ok: boolean;
      spreadsheetTitle?: string;
      spreadsheetUrl?: string;
      k13Reports?: K13AppsScriptRecord[];
    }>(config.webAppUrl, {
      action: 'load_k13',
      secret: config.secretKey?.trim() || '',
    });
    return {
      ok: true,
      spreadsheetTitle: res.spreadsheetTitle,
      spreadsheetUrl: res.spreadsheetUrl,
      k13Reports: Array.isArray(res.k13Reports) ? res.k13Reports : [],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/aksi tidak dikenal/i.test(msg)) {
      return { ok: false, k13Reports: [], needsScriptUpdate: true };
    }
    throw err;
  }
}

export async function saveK13ReportToAppsScript(
  config: { webAppUrl: string; secretKey?: string },
  record: K13AppsScriptRecord
): Promise<{
  ok: boolean;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  syncedAt?: string;
  needsScriptUpdate?: boolean;
}> {
  try {
    const res = await callAppsScriptPost<{
      ok: boolean;
      spreadsheetTitle?: string;
      spreadsheetUrl?: string;
      syncedAt?: string;
    }>(config.webAppUrl, {
      action: 'save_k13',
      secret: config.secretKey?.trim() || '',
      record,
    });
    return {
      ok: true,
      spreadsheetTitle: res.spreadsheetTitle,
      spreadsheetUrl: res.spreadsheetUrl,
      syncedAt: res.syncedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/aksi tidak dikenal/i.test(msg)) {
      return { ok: false, needsScriptUpdate: true };
    }
    throw err;
  }
}

export async function syncK13ReportsToAppsScript(
  config: { webAppUrl: string; secretKey?: string },
  records: K13AppsScriptRecord[]
): Promise<{
  ok: boolean;
  count?: number;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  syncedAt?: string;
  needsScriptUpdate?: boolean;
}> {
  try {
    const res = await callAppsScriptPost<{
      ok: boolean;
      count?: number;
      spreadsheetTitle?: string;
      spreadsheetUrl?: string;
      syncedAt?: string;
    }>(config.webAppUrl, {
      action: 'sync_k13',
      secret: config.secretKey?.trim() || '',
      records,
    });
    return {
      ok: true,
      count: res.count,
      spreadsheetTitle: res.spreadsheetTitle,
      spreadsheetUrl: res.spreadsheetUrl,
      syncedAt: res.syncedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/aksi tidak dikenal/i.test(msg)) {
      return { ok: false, needsScriptUpdate: true };
    }
    throw err;
  }
}

export async function loadIdentitasFromAppsScript(config: {
  webAppUrl: string;
  secretKey?: string;
}): Promise<{
  ok: boolean;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  identitasReports: IdentitasAppsScriptRecord[];
  needsScriptUpdate?: boolean;
}> {
  try {
    const res = await callAppsScriptPost<{
      ok: boolean;
      spreadsheetTitle?: string;
      spreadsheetUrl?: string;
      identitasReports?: IdentitasAppsScriptRecord[];
    }>(config.webAppUrl, {
      action: 'load_identitas',
      secret: config.secretKey?.trim() || '',
    });
    return {
      ok: true,
      spreadsheetTitle: res.spreadsheetTitle,
      spreadsheetUrl: res.spreadsheetUrl,
      identitasReports: Array.isArray(res.identitasReports) ? res.identitasReports : [],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/aksi tidak dikenal/i.test(msg)) {
      return { ok: false, identitasReports: [], needsScriptUpdate: true };
    }
    throw err;
  }
}

export async function saveIdentitasToAppsScript(
  config: { webAppUrl: string; secretKey?: string },
  record: IdentitasAppsScriptRecord
): Promise<{
  ok: boolean;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  syncedAt?: string;
  needsScriptUpdate?: boolean;
}> {
  try {
    const res = await callAppsScriptPost<{
      ok: boolean;
      spreadsheetTitle?: string;
      spreadsheetUrl?: string;
      syncedAt?: string;
    }>(config.webAppUrl, {
      action: 'save_identitas',
      secret: config.secretKey?.trim() || '',
      record,
    });
    return {
      ok: true,
      spreadsheetTitle: res.spreadsheetTitle,
      spreadsheetUrl: res.spreadsheetUrl,
      syncedAt: res.syncedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/aksi tidak dikenal/i.test(msg)) {
      return { ok: false, needsScriptUpdate: true };
    }
    throw err;
  }
}

export async function syncIdentitasToAppsScript(
  config: { webAppUrl: string; secretKey?: string },
  records: IdentitasAppsScriptRecord[]
): Promise<{
  ok: boolean;
  count?: number;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  syncedAt?: string;
  needsScriptUpdate?: boolean;
}> {
  try {
    const res = await callAppsScriptPost<{
      ok: boolean;
      count?: number;
      spreadsheetTitle?: string;
      spreadsheetUrl?: string;
      syncedAt?: string;
    }>(config.webAppUrl, {
      action: 'sync_identitas',
      secret: config.secretKey?.trim() || '',
      records,
    });
    return {
      ok: true,
      count: res.count,
      spreadsheetTitle: res.spreadsheetTitle,
      spreadsheetUrl: res.spreadsheetUrl,
      syncedAt: res.syncedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/aksi tidak dikenal/i.test(msg)) {
      return { ok: false, needsScriptUpdate: true };
    }
    throw err;
  }
}

export async function fetchAppsScriptSpreadsheetMeta(config: {
  webAppUrl: string;
  secretKey?: string;
}): Promise<{
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
}> {
  if (!isValidAppsScriptUrl(config.webAppUrl)) return {};
  const url = new URL(config.webAppUrl.trim());
  url.searchParams.set('action', 'load');
  if (config.secretKey?.trim()) {
    url.searchParams.set('secret', config.secretKey.trim());
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
    });
    const text = await res.text();
    const parsed = JSON.parse(text) as {
      ok?: boolean;
      spreadsheetTitle?: string;
      spreadsheetUrl?: string;
    };
    if (!res.ok || parsed.ok === false) return {};
    return {
      spreadsheetTitle:
        typeof parsed.spreadsheetTitle === 'string' ? parsed.spreadsheetTitle : undefined,
      spreadsheetUrl:
        typeof parsed.spreadsheetUrl === 'string' &&
        parsed.spreadsheetUrl.startsWith('https://docs.google.com/spreadsheets/')
          ? parsed.spreadsheetUrl
          : undefined,
    };
  } catch {
    return {};
  } finally {
    window.clearTimeout(timer);
  }
}
