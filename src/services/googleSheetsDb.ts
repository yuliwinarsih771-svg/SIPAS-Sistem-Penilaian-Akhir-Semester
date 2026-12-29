import { setGoogleAccessToken } from '../firebaseAuth';
import {
  EkstrakurikulerItem,
  GoogleSheetLinkConfig,
  InputRaporAccount,
  InputRaporEntry,
  PrintOptions,
  SasDatabase,
  SchoolConfig,
  Student,
  Subject,
  WaliKelasAccount,
} from '../types/sas';
import {
  DEFAULT_REPORT_FONT_SIZE,
  normalizeReportFontSize,
} from '../constants/defaultData';

export type { GoogleSheetLinkConfig };

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const CONFIG_STORAGE_KEY = 'raporsas_google_sheet_config';

export const SHEET_TABS = {
  SCHOOL: 'Sekolah & Cetak',
  SUBJECTS: 'Mata Pelajaran',
  WALI_ACCOUNTS: 'Akun Wali Kelas',
  INPUT_ACCOUNTS: 'Akun Input Rapor',
  STUDENTS: 'Siswa & Absensi',
  SCORES: 'Nilai Sumatif',
  FINAL_SCORES: 'Nilai Akhir & Kompetensi',
  EKSKUL: 'Ekstrakurikuler',
  PERSONAL_ENTRIES: 'Entri Rapor Personal',
} as const;

export interface SheetSyncSummary {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  lastSyncedAt: string;
  subjectsCount: number;
  waliAccountsCount: number;
  studentsCount: number;
  scoreEntriesCount: number;
}

export interface LoadedSheetResult {
  database: SasDatabase;
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  summary: {
    subjectsCount: number;
    waliAccountsCount: number;
    studentsCount: number;
    scoreEntriesCount: number;
  };
}

function quoteSheetTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

export function getSavedGoogleSheetConfig(): GoogleSheetLinkConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GoogleSheetLinkConfig>;
    if (!parsed.spreadsheetId || typeof parsed.spreadsheetId !== 'string') return null;
    return {
      spreadsheetId: parsed.spreadsheetId,
      spreadsheetUrl:
        typeof parsed.spreadsheetUrl === 'string' && parsed.spreadsheetUrl
          ? parsed.spreadsheetUrl
          : `https://docs.google.com/spreadsheets/d/${parsed.spreadsheetId}/edit`,
      title:
        typeof parsed.title === 'string' && parsed.title
          ? parsed.title
          : 'Database RaporSAS',
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      ...(typeof parsed.linkedByEmail === 'string' && parsed.linkedByEmail
        ? { linkedByEmail: parsed.linkedByEmail }
        : {}),
    };
  } catch {
    return null;
  }
}

export function saveGoogleSheetConfig(config: GoogleSheetLinkConfig | null): void {
  try {
    if (!config) {
      localStorage.removeItem(CONFIG_STORAGE_KEY);
      return;
    }
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });

  const payload = (await res.json().catch(() => ({}))) as {
    error?: { code?: number; message?: string; status?: string };
  };

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      setGoogleAccessToken(null);
      throw new Error(
        'Sesi izin Google Sheets berakhir atau belum diberikan. Klik "Hubungkan Google Sheets" untuk menyetujui akses.'
      );
    }
    throw new Error(payload?.error?.message || `Permintaan Google Sheets gagal (${res.status}).`);
  }

  return payload as T;
}

interface SpreadsheetMetadata {
  spreadsheetId: string;
  spreadsheetUrl?: string;
  properties?: { title?: string };
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
    };
  }>;
}

export async function inspectGoogleSpreadsheet(
  accessToken: string,
  spreadsheetId: string
): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  sheetTitles: string[];
}> {
  const meta = await sheetsFetch<SpreadsheetMetadata>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );

  return {
    spreadsheetId: meta.spreadsheetId || spreadsheetId,
    spreadsheetUrl:
      meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    title: meta.properties?.title || 'Database RaporSAS',
    sheetTitles: (meta.sheets ?? [])
      .map((s) => s.properties?.title ?? '')
      .filter(Boolean),
  };
}

async function ensureDatabaseTabs(
  accessToken: string,
  spreadsheetId: string
): Promise<{
  spreadsheetUrl: string;
  title: string;
  sheetIdsByTitle: Map<string, number>;
}> {
  const meta = await sheetsFetch<SpreadsheetMetadata>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );

  const existingTitles = new Set<string>();
  const sheetIdsByTitle = new Map<string, number>();

  for (const s of meta.sheets ?? []) {
    const title = s.properties?.title;
    const sheetId = s.properties?.sheetId;
    if (title) {
      existingTitles.add(title);
      if (typeof sheetId === 'number') {
        sheetIdsByTitle.set(title, sheetId);
      }
    }
  }

  const requiredTabs = Object.values(SHEET_TABS);
  const missingTabs = requiredTabs.filter((tab) => !existingTitles.has(tab));

  if (missingTabs.length > 0) {
    const batchRes = await sheetsFetch<{
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
    }>(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({
          addSheet: {
            properties: {
              title,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        })),
      }),
    });

    for (const reply of batchRes.replies ?? []) {
      const props = reply.addSheet?.properties;
      if (props?.title && typeof props.sheetId === 'number') {
        sheetIdsByTitle.set(props.title, props.sheetId);
      }
    }
  }

  return {
    spreadsheetUrl:
      meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    title: meta.properties?.title || 'Database RaporSAS',
    sheetIdsByTitle,
  };
}

async function styleHeaderRows(
  accessToken: string,
  spreadsheetId: string,
  sheetIdsByTitle: Map<string, number>
): Promise<void> {
  const requests: Array<Record<string, unknown>> = [];
  for (const tabTitle of Object.values(SHEET_TABS)) {
    const sheetId = sheetIdsByTitle.get(tabTitle);
    if (typeof sheetId !== 'number') continue;
    requests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.93, green: 0.96, blue: 1.0 },
            textFormat: { bold: true, foregroundColor: { red: 0.08, green: 0.16, blue: 0.36 } },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    });
  }

  if (requests.length === 0) return;

  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    }
  ).catch(() => {
    // Non-critical styling; data write already succeeded
  });
}

function buildRowsFromDatabase(database: SasDatabase) {
  const { school, printOptions, subjects, students } = database;
  const waliAccounts = database.waliKelasAccounts ?? [];
  const inputRaporAccounts = database.inputRaporAccounts ?? [];
  const inputRaporEntries = database.inputRaporEntries ?? [];
  const subjectById = new Map(subjects.map((s) => [s.id, s]));

  const schoolRows: Array<Array<string | number>> = [
    ['Kunci Pengaturan', 'Nilai'],
    ['namaSekolah', school.namaSekolah ?? ''],
    ['alamatSekolah', school.alamatSekolah ?? ''],
    ['kelas', school.kelas ?? ''],
    ['fase', school.fase ?? ''],
    ['semester', school.semester ?? ''],
    ['tahunPelajaran', school.tahunPelajaran ?? ''],
    ['kotaTanggal', school.kotaTanggal ?? ''],
    ['waliKelasNama', school.waliKelasNama ?? ''],
    ['waliKelasNip', school.waliKelasNip ?? ''],
    ['kepalaSekolahNama', school.kepalaSekolahNama ?? ''],
    ['kepalaSekolahNip', school.kepalaSekolahNip ?? ''],
    ['kkmDefault', Number(school.kkmDefault) || 75],
    ['classesJson', JSON.stringify(school.classes ?? (school.kelas ? [school.kelas] : []))],
    ['showOverallAverageRow', printOptions.showOverallAverageRow ? 'YA' : 'TIDAK'],
    ['showQrSignatures', printOptions.showQrSignatures ? 'YA' : 'TIDAK'],
    ['showParentSignLine', printOptions.showParentSignLine ? 'YA' : 'TIDAK'],
    ['paperSize', printOptions.paperSize === 'F4' ? 'F4' : 'A4'],
    ['fontSize', normalizeReportFontSize(printOptions.fontSize)],
    ['terakhirDisinkronkan', new Date().toISOString()],
  ];

  const subjectRows: Array<Array<string | number>> = [
    [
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
    ...subjects
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((s) => [
        s.id,
        Number(s.order) || 1,
        s.name ?? '',
        s.group ?? '',
        s.teacherUsername ?? '',
        s.teacherEmail ?? '',
        s.teacherName ?? '',
        s.teacherNip ?? '',
        s.hasPassword ? 'YA' : 'TIDAK',
      ]),
  ];

  const waliRows: Array<Array<string | number>> = [
    [
      'ID Akun',
      'Kelas Asuhan',
      'Username Login',
      'Email Google',
      'Nama Wali Kelas',
      'NIP',
      'Password Aktif',
    ],
    ...waliAccounts.map((w) => [
      w.id,
      w.className ?? '',
      w.username ?? '',
      w.waliEmail ?? '',
      w.fullName ?? '',
      w.nip ?? '',
      w.hasPassword ? 'YA' : 'TIDAK',
    ]),
  ];

  const inputAccountMap = new Map<string, InputRaporAccount>();
  for (const acc of inputRaporAccounts) {
    if (!acc?.id && !acc?.username) continue;
    const uname = (acc.username || '').trim().toLowerCase();
    const aid = acc.id || `irap_${uname}`;
    inputAccountMap.set(uname || aid, { ...acc, id: aid, username: uname || aid });
  }
  for (const en of inputRaporEntries) {
    const uname = (en.accountUsername || '').trim().toLowerCase();
    const aid = en.accountId || (uname ? `irap_${uname}` : '');
    const key = uname || aid;
    if (!key || inputAccountMap.has(key)) continue;
    inputAccountMap.set(key, {
      id: aid || key,
      username: uname || aid,
      email: '',
      fullName: en.accountName || uname || aid,
      note: 'Tercatat otomatis dari entri rapor personal',
      active: true,
      hasPassword: true,
    });
  }
  for (const st of students) {
    if (!st.lastInputByAccountId && !st.lastInputByUsername) continue;
    const uname = (st.lastInputByUsername || '').trim().toLowerCase();
    const aid = st.lastInputByAccountId || (uname ? `irap_${uname}` : '');
    const key = uname || aid;
    if (!key || inputAccountMap.has(key)) continue;
    inputAccountMap.set(key, {
      id: aid || key,
      username: uname || aid,
      email: '',
      fullName: uname || aid,
      note: 'Tercatat otomatis dari data siswa personal',
      active: true,
      hasPassword: true,
    });
  }

  const inputAccountRows: Array<Array<string | number>> = [
    ['ID Akun', 'Username', 'Email Google', 'Nama Lengkap', 'Catatan', 'Aktif', 'Password Aktif'],
    ...Array.from(inputAccountMap.values()).map((a) => [
      a.id,
      a.username ?? '',
      a.email ?? '',
      a.fullName ?? '',
      a.note ?? '',
      a.active === false ? 'TIDAK' : 'YA',
      a.hasPassword ? 'YA' : 'TIDAK',
    ]),
  ];

  const studentRows: Array<Array<string | number>> = [
    [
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
      'Mapel Diikuti (JSON)',
      'Kokurikuler',
      'Tanggapan Orang Tua',
      'ID Input Terakhir',
      'Username Input Terakhir',
    ],
    ...students.map((st) => [
      st.id,
      st.name ?? '',
      st.nis ?? '',
      st.nisn ?? '',
      st.kelas ?? school.kelas ?? '',
      st.namaSekolah ?? '',
      st.alamatSekolah ?? '',
      st.fase ?? '',
      st.semester ?? '',
      st.tahunPelajaran ?? '',
      Math.max(0, Number(st.attendance?.sakit) || 0),
      Math.max(0, Number(st.attendance?.izin) || 0),
      Math.max(0, Number(st.attendance?.tanpaKeterangan) || 0),
      st.catatan ?? '',
      JSON.stringify(st.enrolledSubjectIds ?? []),
      st.kokurikuler ?? '',
      st.tanggapanOrangTua ?? '',
      st.lastInputByAccountId ?? '',
      st.lastInputByUsername ?? '',
    ]),
  ];

  const scoreRows: Array<Array<string | number>> = [
    [
      'ID Siswa',
      'Nama Siswa',
      'Kelas',
      'ID Mapel',
      'Nama Mapel',
      'Daftar Nilai (JSON)',
      'Ringkasan Nilai',
      'Rata-Rata',
    ],
  ];

  let scoreEntriesCount = 0;
  for (const st of students) {
    for (const [subjectId, rawScores] of Object.entries(st.scores ?? {})) {
      const cleanScores = Array.isArray(rawScores)
        ? rawScores.filter((n) => typeof n === 'number' && Number.isFinite(n))
        : [];
      if (cleanScores.length === 0) continue;
      const subj = subjectById.get(subjectId);
      const avg = Number(
        (cleanScores.reduce((acc, n) => acc + n, 0) / cleanScores.length).toFixed(2)
      );
      scoreRows.push([
        st.id,
        st.name ?? '',
        st.kelas ?? school.kelas ?? '',
        subjectId,
        subj?.name ?? subjectId,
        JSON.stringify(cleanScores),
        cleanScores.join(', '),
        avg,
      ]);
      scoreEntriesCount += 1;
    }
  }

  const finalRows: Array<Array<string | number>> = [
    ['ID Siswa', 'Nama Siswa', 'Kelas', 'ID Mapel', 'Nama Mapel', 'Nilai Akhir', 'Capaian Kompetensi'],
  ];
  const ekskulRows: Array<Array<string | number>> = [
    ['ID Siswa', 'Nama Siswa', 'Kelas', 'No', 'Nama Ekstrakurikuler', 'Keterangan'],
  ];
  for (const st of students) {
    const fKeys = new Set([
      ...Object.keys(st.finalScores ?? {}),
      ...Object.keys(st.competencyNotes ?? {}),
    ]);
    for (const subId of fKeys) {
      const rawVal = st.finalScores?.[subId];
      const hasVal = typeof rawVal === 'number' && Number.isFinite(rawVal);
      const note = st.competencyNotes?.[subId] ?? '';
      if (!hasVal && !note.trim()) continue;
      finalRows.push([
        st.id,
        st.name ?? '',
        st.kelas ?? school.kelas ?? '',
        subId,
        subjectById.get(subId)?.name ?? subId,
        hasVal ? rawVal : '',
        note,
      ]);
    }
    (st.ekstrakurikuler ?? []).forEach((item, idx) => {
      if (!item?.name?.trim() && !item?.description?.trim()) return;
      ekskulRows.push([
        st.id,
        st.name ?? '',
        st.kelas ?? school.kelas ?? '',
        idx + 1,
        item.name ?? '',
        item.description ?? '',
      ]);
    });
  }

  const personalEntryMap = new Map<string, InputRaporEntry>();
  for (const en of inputRaporEntries) {
    if (!en?.studentId) continue;
    const key = `${(en.accountUsername || en.accountId || '').toLowerCase()}__${en.studentId}`;
    const prev = personalEntryMap.get(key);
    if (!prev || (en.updatedAt ?? '') >= (prev.updatedAt ?? '')) {
      personalEntryMap.set(key, en);
    }
  }
  const personalRows: Array<Array<string | number>> = [
    [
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
    ...Array.from(personalEntryMap.values()).map((en) => [
      en.id,
      en.accountId ?? '',
      en.accountUsername ?? '',
      en.accountName ?? '',
      en.studentId,
      en.studentName ?? '',
      en.nis ?? '',
      en.nisn ?? '',
      en.kelas ?? '',
      en.semester ?? '',
      en.tahunPelajaran ?? '',
      Number(en.filledSubjectsCount) || 0,
      en.averageFinalScore !== undefined ? Number(en.averageFinalScore) : '',
      en.kokurikuler ?? '',
      en.tanggapanOrangTua ?? '',
      Math.max(0, Number(en.sakit) || 0),
      Math.max(0, Number(en.izin) || 0),
      Math.max(0, Number(en.tanpaKeterangan) || 0),
      en.catatan ?? '',
      en.source ?? 'manual',
      en.updatedAt ?? '',
      JSON.stringify(en.subjectEntries ?? []).slice(0, 49000),
      JSON.stringify(en.ekstrakurikuler ?? []).slice(0, 49000),
      JSON.stringify(en.enrolledSubjectIds ?? []).slice(0, 49000),
    ]),
  ];

  return {
    schoolRows,
    subjectRows,
    waliRows,
    inputAccountRows,
    studentRows,
    scoreRows,
    finalRows,
    ekskulRows,
    personalRows,
    scoreEntriesCount,
  };
}

export async function createRaporSasSpreadsheet(
  accessToken: string,
  title: string,
  database: SasDatabase
): Promise<SheetSyncSummary> {
  const safeTitle = title.trim() || `Database RaporSAS - ${database.school.namaSekolah}`;
  const created = await sheetsFetch<SpreadsheetMetadata>(SHEETS_API_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title: safeTitle },
      sheets: Object.values(SHEET_TABS).map((tabTitle) => ({
        properties: {
          title: tabTitle,
          gridProperties: { frozenRowCount: 1 },
        },
      })),
    }),
  });

  if (!created.spreadsheetId) {
    throw new Error('Google Sheets tidak mengembalikan ID spreadsheet baru.');
  }

  return syncDatabaseToGoogleSheet(accessToken, created.spreadsheetId, database);
}

export async function syncDatabaseToGoogleSheet(
  accessToken: string,
  spreadsheetId: string,
  database: SasDatabase
): Promise<SheetSyncSummary> {
  const { spreadsheetUrl, title, sheetIdsByTitle } = await ensureDatabaseTabs(
    accessToken,
    spreadsheetId
  );

  const {
    schoolRows,
    subjectRows,
    waliRows,
    inputAccountRows,
    studentRows,
    scoreRows,
    finalRows,
    ekskulRows,
    personalRows,
    scoreEntriesCount,
  } = buildRowsFromDatabase(database);

  const tabRanges = Object.values(SHEET_TABS).map((tab) => `${quoteSheetTitle(tab)}!A:Z`);
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ ranges: tabRanges }),
    }
  );

  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          { range: `${quoteSheetTitle(SHEET_TABS.SCHOOL)}!A1`, values: schoolRows },
          { range: `${quoteSheetTitle(SHEET_TABS.SUBJECTS)}!A1`, values: subjectRows },
          { range: `${quoteSheetTitle(SHEET_TABS.WALI_ACCOUNTS)}!A1`, values: waliRows },
          { range: `${quoteSheetTitle(SHEET_TABS.INPUT_ACCOUNTS)}!A1`, values: inputAccountRows },
          { range: `${quoteSheetTitle(SHEET_TABS.STUDENTS)}!A1`, values: studentRows },
          { range: `${quoteSheetTitle(SHEET_TABS.SCORES)}!A1`, values: scoreRows },
          { range: `${quoteSheetTitle(SHEET_TABS.FINAL_SCORES)}!A1`, values: finalRows },
          { range: `${quoteSheetTitle(SHEET_TABS.EKSKUL)}!A1`, values: ekskulRows },
          { range: `${quoteSheetTitle(SHEET_TABS.PERSONAL_ENTRIES)}!A1`, values: personalRows },
        ],
      }),
    }
  );

  await styleHeaderRows(accessToken, spreadsheetId, sheetIdsByTitle);

  const lastSyncedAt = new Date().toISOString();
  saveGoogleSheetConfig({
    spreadsheetId,
    spreadsheetUrl,
    title,
    lastSyncedAt,
  });

  return {
    spreadsheetId,
    spreadsheetUrl,
    title,
    lastSyncedAt,
    subjectsCount: database.subjects.length,
    waliAccountsCount: (database.waliKelasAccounts ?? []).length,
    studentsCount: database.students.length,
    scoreEntriesCount,
  };
}

function parseBooleanCell(raw: string | undefined, fallback: boolean): boolean {
  if (!raw) return fallback;
  const upper = raw.trim().toUpperCase();
  if (upper === 'YA' || upper === 'TRUE' || upper === '1') return true;
  if (upper === 'TIDAK' || upper === 'FALSE' || upper === '0') return false;
  return fallback;
}

function parseJsonStringArray(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((v) => String(v).trim()).filter(Boolean);
    }
  } catch {
    // Fallback comma-separated
  }
  return raw
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

function parseScoresCell(jsonRaw: string | undefined, textRaw: string | undefined): number[] {
  const candidates = [jsonRaw, textRaw].filter((v): v is string => Boolean(v && v.trim()));
  for (const raw of candidates) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .map((n) => Number(n))
          .filter((n) => Number.isFinite(n))
          .map((n) => Number(Math.max(0, Math.min(100, n)).toFixed(2)));
      }
    } catch {
      const splitNums = raw
        .split(/[,;]+/)
        .map((part) => Number(part.trim()))
        .filter((n) => Number.isFinite(n));
      if (splitNums.length > 0) {
        return splitNums.map((n) => Number(Math.max(0, Math.min(100, n)).toFixed(2)));
      }
    }
  }
  return [];
}

export async function loadDatabaseFromGoogleSheet(
  accessToken: string,
  spreadsheetId: string,
  fallbackDb: SasDatabase
): Promise<LoadedSheetResult> {
  const meta = await inspectGoogleSpreadsheet(accessToken, spreadsheetId);
  const existingSet = new Set(meta.sheetTitles);

  const requiredTabs = [SHEET_TABS.SCHOOL, SHEET_TABS.SUBJECTS, SHEET_TABS.STUDENTS];
  const missingRequired = requiredTabs.filter((tab) => !existingSet.has(tab));
  if (missingRequired.length > 0) {
    throw new Error(
      `Spreadsheet "${meta.title}" belum memiliki tab RaporSAS (${missingRequired.join(', ')}). Gunakan "Simpan ke Google Sheets" terlebih dahulu atau pilih spreadsheet RaporSAS yang valid.`
    );
  }

  const tabsToRead = Object.values(SHEET_TABS).filter((tab) => existingSet.has(tab));
  const queryParams = new URLSearchParams();
  for (const tab of tabsToRead) {
    queryParams.append('ranges', `${quoteSheetTitle(tab)}!A1:Z5000`);
  }

  const res = await sheetsFetch<{
    valueRanges?: Array<{ range?: string; values?: string[][] }>;
  }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${queryParams.toString()}`,
    accessToken
  );

  const valuesByTab = new Map<string, string[][]>();
  tabsToRead.forEach((tab, idx) => {
    valuesByTab.set(tab, res.valueRanges?.[idx]?.values ?? []);
  });

  // 1. Parse School & PrintOptions
  const schoolKv = new Map<string, string>();
  for (const row of (valuesByTab.get(SHEET_TABS.SCHOOL) ?? []).slice(1)) {
    const k = String(row[0] ?? '').trim();
    const v = String(row[1] ?? '').trim();
    if (k) schoolKv.set(k, v);
  }

  const parsedClasses = parseJsonStringArray(schoolKv.get('classesJson'));
  const school: SchoolConfig = {
    namaSekolah: schoolKv.get('namaSekolah') || fallbackDb.school.namaSekolah,
    alamatSekolah: schoolKv.get('alamatSekolah') || fallbackDb.school.alamatSekolah,
    kelas: schoolKv.get('kelas') || fallbackDb.school.kelas,
    fase: schoolKv.get('fase') || fallbackDb.school.fase,
    semester: schoolKv.get('semester') || fallbackDb.school.semester,
    tahunPelajaran: schoolKv.get('tahunPelajaran') || fallbackDb.school.tahunPelajaran,
    kotaTanggal: schoolKv.get('kotaTanggal') || fallbackDb.school.kotaTanggal,
    waliKelasNama: schoolKv.get('waliKelasNama') || fallbackDb.school.waliKelasNama,
    waliKelasNip: schoolKv.get('waliKelasNip') ?? '',
    kepalaSekolahNama: schoolKv.get('kepalaSekolahNama') || fallbackDb.school.kepalaSekolahNama,
    kepalaSekolahNip: schoolKv.get('kepalaSekolahNip') ?? '',
    kkmDefault: Math.max(0, Math.min(100, Number(schoolKv.get('kkmDefault')) || 75)),
    classes:
      parsedClasses.length > 0
        ? parsedClasses
        : [schoolKv.get('kelas') || fallbackDb.school.kelas].filter(Boolean),
  };

  const printOptions: PrintOptions = {
    showOverallAverageRow: parseBooleanCell(
      schoolKv.get('showOverallAverageRow'),
      fallbackDb.printOptions.showOverallAverageRow
    ),
    showQrSignatures: parseBooleanCell(
      schoolKv.get('showQrSignatures'),
      fallbackDb.printOptions.showQrSignatures
    ),
    showParentSignLine: parseBooleanCell(
      schoolKv.get('showParentSignLine'),
      fallbackDb.printOptions.showParentSignLine
    ),
    paperSize: schoolKv.get('paperSize') === 'F4' ? 'F4' : 'A4',
    fontSize: schoolKv.get('fontSize')
      ? normalizeReportFontSize(schoolKv.get('fontSize'))
      : (fallbackDb.printOptions.fontSize ?? DEFAULT_REPORT_FONT_SIZE),
  };

  // 2. Parse Subjects
  const subjects: Subject[] = [];
  for (const row of (valuesByTab.get(SHEET_TABS.SUBJECTS) ?? []).slice(1)) {
    const id = String(row[0] ?? '').trim();
    const name = String(row[2] ?? '').trim();
    if (!id || !name) continue;
    subjects.push({
      id,
      order: Number(row[1]) || subjects.length + 1,
      name,
      group: String(row[3] ?? '').trim() || 'A. Kelompok Mata Pelajaran Umum',
      teacherUsername: String(row[4] ?? '').trim().toLowerCase() || `guru_${id}`,
      teacherEmail: String(row[5] ?? '').trim().toLowerCase(),
      teacherName: String(row[6] ?? '').trim(),
      teacherNip: String(row[7] ?? '').trim(),
      hasPassword: parseBooleanCell(row[8], false),
    });
  }
  subjects.sort((a, b) => a.order - b.order);

  // 3. Parse Wali Kelas Accounts
  const waliKelasAccounts: WaliKelasAccount[] = [];
  for (const row of (valuesByTab.get(SHEET_TABS.WALI_ACCOUNTS) ?? []).slice(1)) {
    const id = String(row[0] ?? '').trim();
    const className = String(row[1] ?? '').trim();
    if (!className) continue;
    waliKelasAccounts.push({
      id: id || `wali_${className.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      className,
      username:
        String(row[2] ?? '').trim().toLowerCase() ||
        `wali_${className.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      waliEmail: String(row[3] ?? '').trim().toLowerCase(),
      fullName: String(row[4] ?? '').trim() || `Wali Kelas ${className}`,
      nip: String(row[5] ?? '').trim(),
      hasPassword: parseBooleanCell(row[6], false),
    });
  }

  // 4. Parse Scores Map (studentId -> subjectId -> number[])
  const scoresByStudent = new Map<string, Record<string, number[]>>();
  let scoreEntriesCount = 0;
  for (const row of (valuesByTab.get(SHEET_TABS.SCORES) ?? []).slice(1)) {
    const studentId = String(row[0] ?? '').trim();
    const subjectId = String(row[3] ?? '').trim();
    if (!studentId || !subjectId) continue;
    const nums = parseScoresCell(row[5], row[6]);
    if (nums.length === 0) continue;
    if (!scoresByStudent.has(studentId)) {
      scoresByStudent.set(studentId, {});
    }
    scoresByStudent.get(studentId)![subjectId] = nums;
    scoreEntriesCount += 1;
  }

  const finalScoresByStudent = new Map<string, Record<string, number>>();
  const notesByStudent = new Map<string, Record<string, string>>();
  for (const row of (valuesByTab.get(SHEET_TABS.FINAL_SCORES) ?? []).slice(1)) {
    const sid = String(row[0] ?? '').trim();
    const subId = String(row[3] ?? '').trim();
    if (!sid || !subId) continue;
    const rawVal = row[5];
    if (rawVal !== undefined && String(rawVal).trim() !== '' && Number.isFinite(Number(rawVal))) {
      if (!finalScoresByStudent.has(sid)) finalScoresByStudent.set(sid, {});
      finalScoresByStudent.get(sid)![subId] = Number(rawVal);
    }
    const note = String(row[6] ?? '').trim();
    if (note) {
      if (!notesByStudent.has(sid)) notesByStudent.set(sid, {});
      notesByStudent.get(sid)![subId] = note;
    }
  }

  const ekskulByStudent = new Map<string, EkstrakurikulerItem[]>();
  for (const row of (valuesByTab.get(SHEET_TABS.EKSKUL) ?? []).slice(1)) {
    const sid = String(row[0] ?? '').trim();
    const name = String(row[4] ?? '').trim();
    const description = String(row[5] ?? '').trim();
    if (!sid || (!name && !description)) continue;
    if (!ekskulByStudent.has(sid)) ekskulByStudent.set(sid, []);
    ekskulByStudent.get(sid)!.push({ name, description });
  }

  const inputRaporAccounts: InputRaporAccount[] = [];
  for (const row of (valuesByTab.get(SHEET_TABS.INPUT_ACCOUNTS) ?? []).slice(1)) {
    const rawId = String(row[0] ?? '').trim();
    const uname = String(row[1] ?? '').trim().toLowerCase();
    if (!rawId && !uname) continue;
    inputRaporAccounts.push({
      id: rawId || `irap_${uname}`,
      username: uname || rawId,
      email: String(row[2] ?? '').trim().toLowerCase(),
      fullName: String(row[3] ?? '').trim() || uname || rawId,
      note: String(row[4] ?? '').trim(),
      active: parseBooleanCell(row[5], true),
      hasPassword: parseBooleanCell(row[6], false),
    });
  }

  // 5. Parse Students
  const defaultEnrolled = subjects.map((s) => s.id);
  const students: Student[] = [];
  for (const row of (valuesByTab.get(SHEET_TABS.STUDENTS) ?? []).slice(1)) {
    const id = String(row[0] ?? '').trim();
    const name = String(row[1] ?? '').trim();
    if (!id || !name) continue;
    const enrolled = parseJsonStringArray(row[14]);
    const finalScores = finalScoresByStudent.get(id);
    const competencyNotes = notesByStudent.get(id);
    const ekstrakurikuler = ekskulByStudent.get(id);
    students.push({
      id,
      name,
      nis: String(row[2] ?? '').trim() || '-',
      nisn: String(row[3] ?? '').trim(),
      kelas: String(row[4] ?? '').trim() || school.kelas,
      ...(String(row[5] ?? '').trim() ? { namaSekolah: String(row[5]).trim() } : {}),
      ...(String(row[6] ?? '').trim() ? { alamatSekolah: String(row[6]).trim() } : {}),
      ...(String(row[7] ?? '').trim() ? { fase: String(row[7]).trim() } : {}),
      ...(String(row[8] ?? '').trim() ? { semester: String(row[8]).trim() } : {}),
      ...(String(row[9] ?? '').trim() ? { tahunPelajaran: String(row[9]).trim() } : {}),
      attendance: {
        sakit: Math.max(0, Math.min(365, Math.floor(Number(row[10]) || 0))),
        izin: Math.max(0, Math.min(365, Math.floor(Number(row[11]) || 0))),
        tanpaKeterangan: Math.max(0, Math.min(365, Math.floor(Number(row[12]) || 0))),
      },
      catatan: String(row[13] ?? '').trim(),
      enrolledSubjectIds: enrolled.length > 0 ? enrolled : [...defaultEnrolled],
      scores: scoresByStudent.get(id) ?? {},
      ...(finalScores && Object.keys(finalScores).length > 0 ? { finalScores } : {}),
      ...(competencyNotes && Object.keys(competencyNotes).length > 0 ? { competencyNotes } : {}),
      ...(String(row[15] ?? '').trim() ? { kokurikuler: String(row[15]).trim() } : {}),
      ...(String(row[16] ?? '').trim() ? { tanggapanOrangTua: String(row[16]).trim() } : {}),
      ...(ekstrakurikuler && ekstrakurikuler.length > 0 ? { ekstrakurikuler } : {}),
      ...(String(row[17] ?? '').trim() ? { lastInputByAccountId: String(row[17]).trim() } : {}),
      ...(String(row[18] ?? '').trim() ? { lastInputByUsername: String(row[18]).trim() } : {}),
    });
  }

  const inputRaporEntries: InputRaporEntry[] = [];
  for (const row of (valuesByTab.get(SHEET_TABS.PERSONAL_ENTRIES) ?? []).slice(1)) {
    const stuId = String(row[4] ?? '').trim();
    if (!stuId) continue;
    const accId = String(row[1] ?? '').trim();
    const accUser = String(row[2] ?? '').trim();
    const rawSubEntries = row[21];
    const rawEkskul = row[22];
    let subjectEntries: InputRaporEntry['subjectEntries'];
    let ekstrakurikuler: EkstrakurikulerItem[] | undefined;
    try {
      const parsed = rawSubEntries ? JSON.parse(rawSubEntries) : [];
      if (Array.isArray(parsed) && parsed.length > 0) subjectEntries = parsed;
    } catch {
      // ignore invalid json
    }
    try {
      const parsed = rawEkskul ? JSON.parse(rawEkskul) : [];
      if (Array.isArray(parsed) && parsed.length > 0) ekstrakurikuler = parsed;
    } catch {
      // ignore invalid json
    }
    const avgRaw = row[12];
    const sourceRaw = String(row[19] ?? 'manual').trim();
    inputRaporEntries.push({
      id: String(row[0] ?? '').trim() || `${accId || accUser || 'op'}__${stuId}`,
      accountId: accId || (accUser ? `irap_${accUser.toLowerCase()}` : ''),
      accountUsername: accUser,
      accountName: String(row[3] ?? '').trim(),
      studentId: stuId,
      studentName: String(row[5] ?? '').trim(),
      nis: String(row[6] ?? '').trim(),
      ...(String(row[7] ?? '').trim() ? { nisn: String(row[7]).trim() } : {}),
      kelas: String(row[8] ?? '').trim(),
      ...(String(row[9] ?? '').trim() ? { semester: String(row[9]).trim() } : {}),
      ...(String(row[10] ?? '').trim() ? { tahunPelajaran: String(row[10]).trim() } : {}),
      filledSubjectsCount: Math.max(0, Number(row[11]) || 0),
      ...(avgRaw !== undefined && String(avgRaw).trim() !== '' && Number.isFinite(Number(avgRaw))
        ? { averageFinalScore: Number(avgRaw) }
        : {}),
      ...(String(row[13] ?? '').trim() ? { kokurikuler: String(row[13]).trim() } : {}),
      ...(String(row[14] ?? '').trim() ? { tanggapanOrangTua: String(row[14]).trim() } : {}),
      sakit: Math.max(0, Number(row[15]) || 0),
      izin: Math.max(0, Number(row[16]) || 0),
      tanpaKeterangan: Math.max(0, Number(row[17]) || 0),
      catatan: String(row[18] ?? '').trim(),
      source: sourceRaw === 'import' || sourceRaw === 'sync' ? sourceRaw : 'manual',
      ...(String(row[20] ?? '').trim() ? { updatedAt: String(row[20]).trim() } : {}),
      ...(subjectEntries ? { subjectEntries } : {}),
      ...(ekstrakurikuler ? { ekstrakurikuler } : {}),
      ...(row[23] ? { enrolledSubjectIds: parseJsonStringArray(row[23]) } : {}),
    });
  }

  const nextDb: SasDatabase = {
    school,
    printOptions,
    subjects: subjects.length > 0 ? subjects : fallbackDb.subjects,
    students,
    waliKelasAccounts,
    inputRaporAccounts,
    inputRaporEntries,
  };

  saveGoogleSheetConfig({
    spreadsheetId: meta.spreadsheetId,
    spreadsheetUrl: meta.spreadsheetUrl,
    title: meta.title,
    lastSyncedAt: new Date().toISOString(),
  });

  return {
    database: nextDb,
    spreadsheetId: meta.spreadsheetId,
    spreadsheetUrl: meta.spreadsheetUrl,
    title: meta.title,
    summary: {
      subjectsCount: nextDb.subjects.length,
      waliAccountsCount: waliKelasAccounts.length,
      studentsCount: students.length,
      scoreEntriesCount,
    },
  };
}

// --- Isolated Format eRapor K13 Sheet Tab Helpers (never wiped by regular SHEET_TABS sync) ---

export const K13_SHEET_TAB = 'Format eRapor K13';

export const K13_SHEET_HEADERS = [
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
] as const;

export interface K13SheetRowRecord {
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

function sanitizeK13SheetCell(val: unknown): string | number {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return Number.isFinite(val) ? val : '';
  let s = String(val);
  if (s.length > 49000) s = s.slice(0, 49000);
  if (/^[=+\-@\t\r]/.test(s) || /^0\d+$/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function toK13SheetRow(rec: K13SheetRowRecord): Array<string | number> {
  return [
    rec.key || '',
    rec.studentId || '',
    rec.studentName || '',
    rec.nis || '',
    rec.nisn || '',
    rec.kelas || '',
    rec.semester || '',
    rec.tahunPelajaran || '',
    Number(rec.kkm) || 70,
    rec.cMin !== undefined && Number.isFinite(Number(rec.cMin)) ? Number(rec.cMin) : '',
    rec.intervalStep !== undefined && Number.isFinite(Number(rec.intervalStep))
      ? Number(rec.intervalStep)
      : '',
    Math.max(0, Math.floor(Number(rec.sakit) || 0)),
    Math.max(0, Math.floor(Number(rec.izin) || 0)),
    Math.max(0, Math.floor(Number(rec.tanpaKeterangan) || 0)),
    rec.catatanWali || '',
    rec.tanggapanOrangTua || '',
    rec.kenaikanKelas || '',
    rec.kotaTanggal || '',
    JSON.stringify(Array.isArray(rec.skills) ? rec.skills : []),
    JSON.stringify(Array.isArray(rec.ekskul) ? rec.ekskul : []),
    JSON.stringify(Array.isArray(rec.prestasi) ? rec.prestasi : []),
    rec.updatedAt || new Date().toISOString(),
  ].map(sanitizeK13SheetCell);
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export async function ensureK13SheetTab(
  accessToken: string,
  spreadsheetId: string
): Promise<{
  created: boolean;
  spreadsheetUrl: string;
  title: string;
  sheetId: number;
}> {
  const meta = await sheetsFetch<SpreadsheetMetadata>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );

  const existing = (meta.sheets ?? []).find((s) => s.properties?.title === K13_SHEET_TAB);
  let sheetId = existing?.properties?.sheetId;
  let created = false;

  if (typeof sheetId !== 'number') {
    const batchRes = await sheetsFetch<{
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
    }>(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: K13_SHEET_TAB,
                gridProperties: { frozenRowCount: 1, columnCount: K13_SHEET_HEADERS.length },
              },
            },
          },
        ],
      }),
    });
    sheetId = batchRes.replies?.[0]?.addSheet?.properties?.sheetId;
    created = true;
  }

  // Ensure header row is present and styled
  const headerRange = `${quoteSheetTitle(K13_SHEET_TAB)}!A1:V1`;
  const existingHeader = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(headerRange)}`,
    accessToken
  );
  if (!existingHeader.values?.[0]?.[0]) {
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(headerRange)}?valueInputOption=USER_ENTERED`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [[...K13_SHEET_HEADERS]] }),
      }
    );
  }

  if (typeof sheetId === 'number') {
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              repeatCell: {
                range: {
                  sheetId,
                  startRowIndex: 0,
                  endRowIndex: 1,
                  startColumnIndex: 0,
                  endColumnIndex: K13_SHEET_HEADERS.length,
                },
                cell: {
                  userEnteredFormat: {
                    backgroundColor: { red: 0.051, green: 0.294, blue: 0.882 },
                    textFormat: {
                      bold: true,
                      foregroundColor: { red: 1, green: 1, blue: 1 },
                    },
                    verticalAlignment: 'MIDDLE',
                  },
                },
                fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)',
              },
            },
          ],
        }),
      }
    ).catch(() => {});
  }

  return {
    created,
    spreadsheetUrl:
      meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    title: meta.properties?.title || 'Database RaporSAS',
    sheetId: typeof sheetId === 'number' ? sheetId : 0,
  };
}

export async function loadK13ReportsFromGoogleSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<{
  exists: boolean;
  title: string;
  spreadsheetUrl: string;
  k13Reports: K13SheetRowRecord[];
}> {
  const meta = await sheetsFetch<SpreadsheetMetadata>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );
  const exists = (meta.sheets ?? []).some((s) => s.properties?.title === K13_SHEET_TAB);
  const spreadsheetUrl =
    meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  const title = meta.properties?.title || 'Database RaporSAS';
  if (!exists) {
    return { exists: false, title, spreadsheetUrl, k13Reports: [] };
  }

  const range = `${quoteSheetTitle(K13_SHEET_TAB)}!A2:V`;
  const res = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    accessToken
  );

  const k13Reports: K13SheetRowRecord[] = [];
  for (const r of res.values ?? []) {
    const key = String(r[0] ?? '').trim();
    if (!key) continue;
    const rawCMin = String(r[9] ?? '').trim();
    const rawStep = String(r[10] ?? '').trim();
    k13Reports.push({
      key,
      studentId: String(r[1] ?? '').trim(),
      studentName: String(r[2] ?? '').trim(),
      nis: String(r[3] ?? '').trim(),
      nisn: String(r[4] ?? '').trim(),
      kelas: String(r[5] ?? '').trim(),
      semester: String(r[6] ?? '').trim(),
      tahunPelajaran: String(r[7] ?? '').trim(),
      kkm: Number(r[8]) || 70,
      cMin: rawCMin && !Number.isNaN(Number(rawCMin)) ? Number(rawCMin) : undefined,
      intervalStep: rawStep && !Number.isNaN(Number(rawStep)) ? Number(rawStep) : undefined,
      sakit: Math.max(0, Math.floor(Number(r[11]) || 0)),
      izin: Math.max(0, Math.floor(Number(r[12]) || 0)),
      tanpaKeterangan: Math.max(0, Math.floor(Number(r[13]) || 0)),
      catatanWali: String(r[14] ?? ''),
      tanggapanOrangTua: String(r[15] ?? ''),
      kenaikanKelas: String(r[16] ?? ''),
      kotaTanggal: String(r[17] ?? ''),
      skills: safeParseJson(r[18], []),
      ekskul: safeParseJson(r[19], []),
      prestasi: safeParseJson(r[20], []),
      updatedAt: String(r[21] ?? '').trim(),
    });
  }

  return { exists: true, title, spreadsheetUrl, k13Reports };
}

export async function upsertK13ReportToGoogleSheet(
  accessToken: string,
  spreadsheetId: string,
  record: K13SheetRowRecord
): Promise<{ spreadsheetUrl: string; title: string; count: number }> {
  const loaded = await ensureK13SheetTab(accessToken, spreadsheetId);
  const existing = await loadK13ReportsFromGoogleSheet(accessToken, spreadsheetId);
  const merged = new Map<string, K13SheetRowRecord>();
  for (const item of existing.k13Reports) {
    if (item.key) merged.set(item.key, item);
  }
  merged.set(record.key, record);
  const rows = Array.from(merged.values()).map(toK13SheetRow);
  const clearRange = `${quoteSheetTitle(K13_SHEET_TAB)}!A2:V`;
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(clearRange)}:clear`,
    accessToken,
    { method: 'POST' }
  );
  if (rows.length > 0) {
    const writeRange = `${quoteSheetTitle(K13_SHEET_TAB)}!A2:V${rows.length + 1}`;
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(writeRange)}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: rows }),
      }
    );
  }
  return {
    spreadsheetUrl: loaded.spreadsheetUrl,
    title: loaded.title,
    count: rows.length,
  };
}

export async function syncK13ReportsToGoogleSheet(
  accessToken: string,
  spreadsheetId: string,
  records: K13SheetRowRecord[]
): Promise<{ spreadsheetUrl: string; title: string; count: number }> {
  const ensured = await ensureK13SheetTab(accessToken, spreadsheetId);
  const existing = await loadK13ReportsFromGoogleSheet(accessToken, spreadsheetId);
  const merged = new Map<string, K13SheetRowRecord>();
  for (const item of existing.k13Reports) {
    if (item.key) merged.set(item.key, item);
  }
  for (const item of records) {
    if (!item?.key) continue;
    const prev = merged.get(item.key);
    if (!prev || String(item.updatedAt || '') >= String(prev.updatedAt || '')) {
      merged.set(item.key, item);
    }
  }
  const rows = Array.from(merged.values()).map(toK13SheetRow);
  const clearRange = `${quoteSheetTitle(K13_SHEET_TAB)}!A2:V`;
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(clearRange)}:clear`,
    accessToken,
    { method: 'POST' }
  );
  if (rows.length > 0) {
    const writeRange = `${quoteSheetTitle(K13_SHEET_TAB)}!A2:V${rows.length + 1}`;
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(writeRange)}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: rows }),
      }
    );
  }
  return {
    spreadsheetUrl: ensured.spreadsheetUrl,
    title: ensured.title,
    count: rows.length,
  };
}

// --- Isolated Identitas Peserta Didik Sheet Tab Helpers (never wiped by regular SHEET_TABS sync) ---

export const IDENTITAS_SHEET_TAB = 'Identitas Peserta Didik';

export const IDENTITAS_SHEET_HEADERS = [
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
] as const;

export interface IdentitasSheetRowRecord {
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

function toIdentitasSheetRow(rec: IdentitasSheetRowRecord): Array<string | number> {
  const safePhoto =
    typeof rec.fotoDataUrl === 'string' && rec.fotoDataUrl.length <= 48000 ? rec.fotoDataUrl : '';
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
  ].map(sanitizeK13SheetCell);
}

export async function ensureIdentitasSheetTab(
  accessToken: string,
  spreadsheetId: string
): Promise<{ created: boolean; spreadsheetUrl: string; title: string }> {
  const meta = (await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=properties.title,spreadsheetUrl,sheets.properties(sheetId,title)`,
    accessToken
  )) as {
    properties?: { title?: string };
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };

  const title = meta.properties?.title || 'Database RaporSAS';
  const spreadsheetUrl =
    meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  const existing = (meta.sheets ?? []).find((s) => s.properties?.title === IDENTITAS_SHEET_TAB);

  let created = false;
  let sheetId = existing?.properties?.sheetId;

  if (!existing) {
    const addRes = (await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: IDENTITAS_SHEET_TAB,
                  gridProperties: {
                    frozenRowCount: 1,
                    columnCount: IDENTITAS_SHEET_HEADERS.length,
                  },
                },
              },
            },
          ],
        }),
      }
    )) as {
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number } } }>;
    };
    sheetId = addRes.replies?.[0]?.addSheet?.properties?.sheetId;
    created = true;
  }

  const headerRange = `${quoteSheetTitle(IDENTITAS_SHEET_TAB)}!A1:AA1`;
  const headerCheck = (await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(headerRange)}`,
    accessToken
  )) as { values?: string[][] };

  if (!headerCheck.values || headerCheck.values.length === 0 || !headerCheck.values[0]?.[0]) {
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(headerRange)}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [[...IDENTITAS_SHEET_HEADERS]] }),
      }
    );
  }

  if (created && typeof sheetId === 'number') {
    try {
      await sheetsFetch(
        `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: [
              {
                repeatCell: {
                  range: {
                    sheetId,
                    startRowIndex: 0,
                    endRowIndex: 1,
                    startColumnIndex: 0,
                    endColumnIndex: IDENTITAS_SHEET_HEADERS.length,
                  },
                  cell: {
                    userEnteredFormat: {
                      backgroundColor: { red: 0.05, green: 0.29, blue: 0.88 },
                      textFormat: {
                        bold: true,
                        foregroundColor: { red: 1, green: 1, blue: 1 },
                      },
                      verticalAlignment: 'MIDDLE',
                    },
                  },
                  fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)',
                },
              },
            ],
          }),
        }
      );
    } catch {
      // Non-fatal styling error
    }
  }

  return { created, spreadsheetUrl, title };
}

export async function loadIdentitasFromGoogleSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<{
  exists: boolean;
  title: string;
  spreadsheetUrl: string;
  identitasReports: IdentitasSheetRowRecord[];
}> {
  const meta = (await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=properties.title,spreadsheetUrl,sheets.properties(title)`,
    accessToken
  )) as {
    properties?: { title?: string };
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  const title = meta.properties?.title || 'Database RaporSAS';
  const spreadsheetUrl =
    meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  const exists = (meta.sheets ?? []).some((s) => s.properties?.title === IDENTITAS_SHEET_TAB);
  if (!exists) {
    return { exists: false, title, spreadsheetUrl, identitasReports: [] };
  }

  const range = `${quoteSheetTitle(IDENTITAS_SHEET_TAB)}!A2:AA`;
  const res = (await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    accessToken
  )) as { values?: string[][] };

  const identitasReports: IdentitasSheetRowRecord[] = [];
  for (const r of res.values ?? []) {
    const studentId = String(r[0] ?? '').trim();
    if (!studentId) continue;
    identitasReports.push({
      studentId,
      namaLengkap: String(r[1] ?? ''),
      nis: String(r[2] ?? '').trim(),
      nisn: String(r[3] ?? '').trim(),
      tempatTanggalLahir: String(r[4] ?? ''),
      jenisKelamin: String(r[5] ?? ''),
      agama: String(r[6] ?? ''),
      statusDalamKeluarga: String(r[7] ?? ''),
      anakKe: String(r[8] ?? ''),
      alamatPesertaDidik: String(r[9] ?? ''),
      telpPesertaDidik: String(r[10] ?? '').trim(),
      sekolahAsal: String(r[11] ?? ''),
      diterimaDiKelas: String(r[12] ?? ''),
      diterimaPadaTanggal: String(r[13] ?? ''),
      namaAyah: String(r[14] ?? ''),
      namaIbu: String(r[15] ?? ''),
      alamatOrangTua: String(r[16] ?? ''),
      telpOrangTua: String(r[17] ?? '').trim(),
      pekerjaanAyah: String(r[18] ?? ''),
      pekerjaanIbu: String(r[19] ?? ''),
      namaWali: String(r[20] ?? ''),
      alamatWali: String(r[21] ?? ''),
      telpWali: String(r[22] ?? '').trim(),
      pekerjaanWali: String(r[23] ?? ''),
      kotaTanggal: String(r[24] ?? ''),
      fotoDataUrl: String(r[25] ?? ''),
      updatedAt: String(r[26] ?? '').trim(),
    });
  }

  return { exists: true, title, spreadsheetUrl, identitasReports };
}

export async function upsertIdentitasToGoogleSheet(
  accessToken: string,
  spreadsheetId: string,
  record: IdentitasSheetRowRecord
): Promise<{ spreadsheetUrl: string; title: string; count: number }> {
  const ensured = await ensureIdentitasSheetTab(accessToken, spreadsheetId);
  const existing = await loadIdentitasFromGoogleSheet(accessToken, spreadsheetId);
  const merged = new Map<string, IdentitasSheetRowRecord>();
  for (const item of existing.identitasReports) {
    if (item.studentId) merged.set(item.studentId, item);
  }
  merged.set(record.studentId, record);
  const rows = Array.from(merged.values()).map(toIdentitasSheetRow);
  const clearRange = `${quoteSheetTitle(IDENTITAS_SHEET_TAB)}!A2:AA`;
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(clearRange)}:clear`,
    accessToken,
    { method: 'POST' }
  );
  if (rows.length > 0) {
    const writeRange = `${quoteSheetTitle(IDENTITAS_SHEET_TAB)}!A2:AA${rows.length + 1}`;
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(writeRange)}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: rows }),
      }
    );
  }
  return {
    spreadsheetUrl: ensured.spreadsheetUrl,
    title: ensured.title,
    count: rows.length,
  };
}

export async function syncIdentitasToGoogleSheet(
  accessToken: string,
  spreadsheetId: string,
  records: IdentitasSheetRowRecord[]
): Promise<{ spreadsheetUrl: string; title: string; count: number }> {
  const ensured = await ensureIdentitasSheetTab(accessToken, spreadsheetId);
  const existing = await loadIdentitasFromGoogleSheet(accessToken, spreadsheetId);
  const merged = new Map<string, IdentitasSheetRowRecord>();
  for (const item of existing.identitasReports) {
    if (item.studentId) merged.set(item.studentId, item);
  }
  for (const item of records) {
    if (!item?.studentId) continue;
    const prev = merged.get(item.studentId);
    if (!prev || String(item.updatedAt || '') >= String(prev.updatedAt || '')) {
      merged.set(item.studentId, item);
    }
  }
  const rows = Array.from(merged.values()).map(toIdentitasSheetRow);
  const clearRange = `${quoteSheetTitle(IDENTITAS_SHEET_TAB)}!A2:AA`;
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(clearRange)}:clear`,
    accessToken,
    { method: 'POST' }
  );
  if (rows.length > 0) {
    const writeRange = `${quoteSheetTitle(IDENTITAS_SHEET_TAB)}!A2:AA${rows.length + 1}`;
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(writeRange)}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: rows }),
      }
    );
  }
  return {
    spreadsheetUrl: ensured.spreadsheetUrl,
    title: ensured.title,
    count: rows.length,
  };
}

