import { setGoogleAccessToken } from '../firebaseAuth';
import {
  GoogleSheetLinkConfig,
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
  STUDENTS: 'Siswa & Absensi',
  SCORES: 'Nilai Sumatif',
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

  return {
    schoolRows,
    subjectRows,
    waliRows,
    studentRows,
    scoreRows,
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

  const { schoolRows, subjectRows, waliRows, studentRows, scoreRows, scoreEntriesCount } =
    buildRowsFromDatabase(database);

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
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `${quoteSheetTitle(SHEET_TABS.SCHOOL)}!A1`, values: schoolRows },
          { range: `${quoteSheetTitle(SHEET_TABS.SUBJECTS)}!A1`, values: subjectRows },
          { range: `${quoteSheetTitle(SHEET_TABS.WALI_ACCOUNTS)}!A1`, values: waliRows },
          { range: `${quoteSheetTitle(SHEET_TABS.STUDENTS)}!A1`, values: studentRows },
          { range: `${quoteSheetTitle(SHEET_TABS.SCORES)}!A1`, values: scoreRows },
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

  // 5. Parse Students
  const defaultEnrolled = subjects.map((s) => s.id);
  const students: Student[] = [];
  for (const row of (valuesByTab.get(SHEET_TABS.STUDENTS) ?? []).slice(1)) {
    const id = String(row[0] ?? '').trim();
    const name = String(row[1] ?? '').trim();
    if (!id || !name) continue;
    const enrolled = parseJsonStringArray(row[14]);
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
    });
  }

  const nextDb: SasDatabase = {
    school,
    printOptions,
    subjects: subjects.length > 0 ? subjects : fallbackDb.subjects,
    students,
    waliKelasAccounts,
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
